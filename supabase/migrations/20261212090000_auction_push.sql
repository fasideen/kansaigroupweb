-- "Notify me" phone notifications for an auction: 5 minutes before bidding opens, when it opens,
-- with about 1 minute left, and when it ends (with the result). Sent by the auction-push Edge
-- Function, which pg_cron wakes every 30 seconds only when something is due.
-- VAPID keys and the cron key live in private_config (no public access); set them separately.
begin;

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  auction_id uuid not null references public.auctions(id) on delete cascade,
  endpoint text not null,
  p256dh text not null,
  auth text not null,
  lang text not null default 'en',
  created_at timestamptz not null default now(),
  unique (endpoint, auction_id)
);
create table if not exists public.push_sent (
  sub_id uuid not null references public.push_subscriptions(id) on delete cascade,
  kind text not null,
  sent_at timestamptz not null default now(),
  primary key (sub_id, kind)
);
alter table public.push_subscriptions enable row level security;
alter table public.push_sent enable row level security;
revoke all on public.push_subscriptions, public.push_sent from anon, authenticated;
grant select on public.push_subscriptions to authenticated;
drop policy if exists "staff read subscriptions" on public.push_subscriptions;
create policy "staff read subscriptions" on public.push_subscriptions for select to authenticated using (public.is_staff());

create or replace function public.push_subscribe(p_auction uuid, p_endpoint text, p_p256dh text, p_auth text, p_lang text default 'en')
returns json language plpgsql security definer set search_path = public as $$
begin
  if p_endpoint is null or p_endpoint !~ '^https://' or length(p_endpoint) > 1000
     or coalesce(length(p_p256dh),0) not between 20 and 200 or coalesce(length(p_auth),0) not between 8 and 100 then
    raise exception 'Invalid notification subscription.';
  end if;
  if not exists (select 1 from auctions where id = p_auction and status is distinct from 'closed'
                 and (deadline is null or deadline > now())) then
    raise exception 'This auction has ended.';
  end if;
  if (select count(*) from push_subscriptions where created_at > now() - interval '10 minutes') > 500 then
    raise exception 'Too many requests. Please try again shortly.';
  end if;
  insert into push_subscriptions (auction_id, endpoint, p256dh, auth, lang)
  values (p_auction, p_endpoint, p_p256dh, p_auth, case when p_lang in ('en','bm','zh') then p_lang else 'en' end)
  on conflict (endpoint, auction_id) do update set p256dh = excluded.p256dh, auth = excluded.auth, lang = excluded.lang;
  return json_build_object('ok', true);
end $$;

create or replace function public.push_unsubscribe(p_auction uuid, p_endpoint text)
returns json language sql security definer set search_path = public as $$
  with d as (delete from push_subscriptions where auction_id = p_auction and endpoint = p_endpoint returning 1)
  select json_build_object('ok', true, 'removed', (select count(*) from d));
$$;

-- Which (auction, moment) pairs are due right now.
create or replace function public.push_events_due()
returns table (auction_id uuid, kind text)
language sql stable security definer set search_path = public as $$
  select a.id, k.kind
    from auctions a
    cross join lateral (values
      ('soon', a.starts_at is not null and now() >= a.starts_at - interval '5 minutes' and now() < a.starts_at),
      ('open', a.starts_at is not null and now() >= a.starts_at and now() < a.starts_at + interval '5 minutes'),
      ('last', a.deadline is not null and now() >= a.deadline - interval '80 seconds' and now() < a.deadline - interval '10 seconds'),
      ('end',  a.deadline is not null and now() >= a.deadline and now() < a.deadline + interval '30 minutes')
    ) as k(kind, due)
   where k.due and (a.status is distinct from 'closed' or k.kind = 'end');
$$;

-- Claim every notification that is due (marks it sent) and return what to send.
create or replace function public.push_claim_due()
returns table (endpoint text, p256dh text, auth text, payload jsonb)
language plpgsql security definer set search_path = public as $$
begin
  return query
  with ev as (
    select e.auction_id, e.kind,
           trim(a.car_name || ' ' || coalesce(a.year, '')) as nm,
           t.top,
           greatest(coalesce(t.top, 0), coalesce(a.starting_price, 0)) as price,
           (coalesce(t.top, 0) > 0 and coalesce(t.top, 0) >= coalesce(r.reserve_price, 0)) as sold
      from push_events_due() e
      join auctions a on a.id = e.auction_id
      left join auction_reserves r on r.auction_id = a.id
      left join lateral (select max(b.amount) top from bids b
                          where b.auction_id = a.id and b.deleted_at is null and b.verified) t on true
  ), tgt as (
    select s.id as sub_id, s.endpoint as ep, s.p256dh as pk, s.auth as au, s.lang, ev.*
      from ev join push_subscriptions s on s.auction_id = ev.auction_id
     where not exists (select 1 from push_sent p where p.sub_id = s.id and p.kind = ev.kind)
  ), ins as (
    insert into push_sent (sub_id, kind) select tgt.sub_id, tgt.kind from tgt
    on conflict do nothing returning push_sent.sub_id, push_sent.kind
  )
  select t.ep, t.pk, t.au, jsonb_build_object(
    'kind', t.kind,
    'tag', t.auction_id::text || '-' || t.kind,
    'url', 'https://www.kansaigroup.my/auction-car.html?id=' || t.auction_id::text,
    'title', case t.lang when 'bm' then 'Lelongan Kansai: ' when 'zh' then 'Kansai 拍卖：' else 'Kansai Auction: ' end || t.nm,
    'body', case t.lang
      when 'bm' then case t.kind
        when 'soon' then 'Bidaan dibuka dalam 5 minit. Ketik untuk bersedia.'
        when 'open' then 'Bidaan kini dibuka. Bermula RM ' || to_char(t.price, 'FM999,999,999') || '. Ketik untuk membida.'
        when 'last' then 'Tinggal 1 minit. Bidaan tertinggi RM ' || to_char(t.price, 'FM999,999,999') || '. Ketik untuk membida sekarang.'
        else case when t.top is null then 'Lelongan tamat tanpa bidaan.'
                  when t.sold then 'Lelongan tamat. Bidaan yang menang RM ' || to_char(t.price, 'FM999,999,999') || '.'
                  else 'Lelongan tamat, tidak terjual. Bidaan tertinggi RM ' || to_char(t.price, 'FM999,999,999') || '. Anda boleh membuat tawaran di WhatsApp.' end end
      when 'zh' then case t.kind
        when 'soon' then '竞拍将在 5 分钟后开始。点击做好准备。'
        when 'open' then '竞拍现已开始。起价 RM ' || to_char(t.price, 'FM999,999,999') || '。点击出价。'
        when 'last' then '仅剩 1 分钟。最高出价 RM ' || to_char(t.price, 'FM999,999,999') || '。立即点击出价。'
        else case when t.top is null then '拍卖结束，无人出价。'
                  when t.sold then '拍卖结束。成交出价 RM ' || to_char(t.price, 'FM999,999,999') || '。'
                  else '拍卖结束，未售出。最高出价 RM ' || to_char(t.price, 'FM999,999,999') || '。您可通过 WhatsApp 出价。' end end
      else case t.kind
        when 'soon' then 'Bidding opens in 5 minutes. Tap to get ready.'
        when 'open' then 'Bidding is open now. Starting at RM ' || to_char(t.price, 'FM999,999,999') || '. Tap to bid.'
        when 'last' then '1 minute left. Highest bid RM ' || to_char(t.price, 'FM999,999,999') || '. Tap to bid now.'
        else case when t.top is null then 'The auction ended with no bids.'
                  when t.sold then 'The auction has ended. Winning bid RM ' || to_char(t.price, 'FM999,999,999') || '.'
                  else 'The auction ended, not sold. Highest bid RM ' || to_char(t.price, 'FM999,999,999') || '. You can still make an offer on WhatsApp.' end end
    end)
  from tgt t join ins i on i.sub_id = t.sub_id and i.kind = t.kind;
end $$;

-- Called by pg_cron. Wakes the Edge Function only when a notification is actually due.
create or replace function public.push_kick()
returns void language plpgsql security definer set search_path = public as $$
declare k text;
begin
  if not exists (
    select 1 from push_events_due() e join push_subscriptions s on s.auction_id = e.auction_id
     where not exists (select 1 from push_sent p where p.sub_id = s.id and p.kind = e.kind)) then
    return;
  end if;
  select value into k from private_config where key = 'push_cron_key';
  if k is null then return; end if;
  perform net.http_post(
    url := 'https://ieqflqzcurwfyxobprro.supabase.co/functions/v1/auction-push',
    body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-key', k),
    timeout_milliseconds := 20000);
end $$;

-- The page reads only the public half of the VAPID key pair.
create or replace function public.push_public_key()
returns text language sql stable security definer set search_path = public as $$
  select value from private_config where key = 'vapid_public';
$$;
grant execute on function public.push_public_key() to anon, authenticated;
-- A random key the cron call must present (created here, never shown).
insert into private_config (key, value) values ('push_cron_key', encode(gen_random_bytes(24), 'hex'))
on conflict (key) do nothing;

revoke all on function public.push_subscribe(uuid, text, text, text, text) from public;
revoke all on function public.push_unsubscribe(uuid, text) from public;
revoke all on function public.push_events_due() from public;
revoke all on function public.push_claim_due() from public;
revoke all on function public.push_kick() from public;
grant execute on function public.push_subscribe(uuid, text, text, text, text) to anon, authenticated;
grant execute on function public.push_unsubscribe(uuid, text) to anon, authenticated;
revoke execute on function public.push_events_due() from anon, authenticated;
revoke execute on function public.push_claim_due() from anon, authenticated;
revoke execute on function public.push_kick() from anon, authenticated;
grant execute on function public.push_claim_due() to service_role;

commit;

-- Every 30 seconds (needs pg_cron; run once):
-- create extension if not exists pg_cron;
-- select cron.schedule('auction-push', '30 seconds', 'select public.push_kick()');
notify pgrst, 'reload schema';
