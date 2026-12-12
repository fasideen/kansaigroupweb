-- Offer Auction: a second auction mode for ordinary buyers, next to the Live Auction.
--
--  * auctions.mode = 'live' (existing behaviour, unchanged) or 'offer'.
--  * Offer auctions need only a signed-in account to bid (no per-car deposit). Bids are typed
--    amounts above a minimum step that grows with the price (RM 100 / 250 / 500 / 1,000).
--  * A bid in the last 2 minutes moves the end to 2 minutes from that bid.
--  * The public sees "Reserve" / "No reserve" and "Reserve met", never the amount.
--  * Public comments (signed-in buyers; staff answer as "Kansai"), Watch, viewing / test drive /
--    trade-in / loan check requests, and an after-sale record per car for staff
--    (RM 1,000 booking fee within 24 hours, confirmed by hand on WhatsApp).
--  * Notifications: outbid and won (to that buyer's own subscriptions), plus 24 hours and 1 hour left.
--  * auctions.listing holds the listing sections (highlights, flaws, auction sheet, documents, video,
--    on-the-road costs ...). It is public like the rest of the auctions row.
--
-- Additive and re-runnable. Live auctions keep working exactly as before. One transaction.

begin;

-- ── 1. Auctions ──────────────────────────────────────────────────────────────
alter table public.auctions add column if not exists mode text not null default 'live';
alter table public.auctions drop constraint if exists auctions_mode_check;
alter table public.auctions add constraint auctions_mode_check check (mode in ('live', 'offer'));
alter table public.auctions add column if not exists listing jsonb not null default '{}'::jsonb;
alter table public.auctions add column if not exists booking_fee numeric not null default 1000;
alter table public.auctions add column if not exists original_deadline timestamptz;

-- ── 2. Bidding rules ─────────────────────────────────────────────────────────
-- Must match offerStep() in offer-car.html.
create or replace function public.kg_offer_step(p numeric)
returns numeric language sql immutable set search_path = public as $$
  select (case when p < 50000 then 100 when p < 100000 then 250 when p < 200000 then 500 else 1000 end)::numeric;
$$;

create or replace function public.validate_bid()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare a record; top numeric; hi numeric; minimum numeric;
begin
  select * into a from auctions where id=new.auction_id for update;
  if not found then raise exception 'Listing not found.'; end if;
  if a.status='closed' or (a.deadline is not null and a.deadline<=clock_timestamp()) then
    raise exception 'This listing is closed to new offers.';
  end if;
  if a.starts_at is not null and a.starts_at>clock_timestamp() then
    raise exception 'Bidding has not started yet. It opens at % (Malaysia time).',
      to_char(a.starts_at at time zone 'Asia/Kuala_Lumpur', 'DD Mon YYYY, HH12:MI AM');
  end if;
  if new.amount is null or new.amount::text in ('NaN','Infinity','-Infinity')
     or new.amount<=0 or new.amount>100000000 then
    raise exception 'Enter a valid offer up to RM 100,000,000.';
  end if;
  if coalesce(a.mode,'live')='offer' then
    select max(amount) into hi from bids where auction_id=new.auction_id and deleted_at is null and verified;
    if hi is null then
      minimum := greatest(coalesce(a.starting_price,0), 100);
    else
      top := greatest(hi, coalesce(a.starting_price,0));
      minimum := top + public.kg_offer_step(top);
    end if;
    if new.amount<minimum or new.amount<>trunc(new.amount) then
      raise exception 'Bid at least RM %.', to_char(minimum, 'FM999,999,999');
    end if;
    -- Late bid: the auction ends 2 minutes after the last bid.
    if a.deadline is not null and a.deadline - clock_timestamp() < interval '2 minutes' then
      update auctions set deadline = clock_timestamp() + interval '2 minutes',
                          original_deadline = coalesce(original_deadline, a.deadline)
       where id = a.id;
    end if;
    return new;
  end if;
  select greatest(coalesce(max(amount),0),coalesce(a.starting_price,0)) into top
    from bids where auction_id=new.auction_id and deleted_at is null and verified;
  minimum:=ceil((top+500)/500)*500;
  if new.amount<minimum or mod(new.amount,500)<>0 then
    raise exception 'Bid at least RM %, using whole RM 500 steps.',minimum;
  end if;
  return new;
end;
$function$;

-- Same as before, except that an Offer Auction needs no deposit: a signed-in, active account bids.
create or replace function public.bid_with_session(p_token text, p_auction uuid, p_amount numeric)
returns json language plpgsql security definer set search_path = public as $$
declare bid uuid := public.kg_session_bidder(p_token); b record; a record; topb record; car text;
begin
  if bid is null then raise exception 'SIGNED_OUT'; end if;
  select * into b from bidders where id = bid for update;
  if b.status = 'blocked' then raise exception 'Your bidder account is not active. Please contact Kansai Group.'; end if;
  select * into a from auctions where id = p_auction for update;
  if not found then raise exception 'Listing not found.'; end if;
  if coalesce(a.mode, 'live') <> 'offer'
     and not exists (select 1 from auction_entries where auction_id = p_auction and bidder_id = bid and status = 'confirmed') then
    raise exception 'NO_DEPOSIT';
  end if;
  if a.status = 'closed' or (a.deadline is not null and a.deadline <= clock_timestamp()) then
    raise exception 'This listing is closed to new offers.';
  end if;
  if exists (select 1 from bids where bidder_id = bid and created_at > clock_timestamp() - interval '3 seconds') then
    raise exception 'Please wait a few seconds before bidding again.';
  end if;
  select * into topb from bids where auction_id = p_auction and deleted_at is null and verified
    order by amount desc, created_at asc limit 1;
  if found and topb.bidder_id = bid then raise exception 'You already have the highest bid.'; end if;

  insert into bids (auction_id, amount, bidder_id, bidder_name, bidder_phone, bidder_label, verified, created_at)
    values (p_auction, p_amount, bid, b.name, b.phone, public.kg_bidder_label(b.name), true, clock_timestamp());

  car := a.car_name;
  perform public.notify_staff('New bid RM ' || to_char(p_amount, 'FM999,999,999') || ' by ' || b.name || ' on ' || coalesce(car, 'an auction'));
  return json_build_object('ok', true, 'verified', true);
end;
$$;

-- ── 3. Watch, comments, requests, after-sale ─────────────────────────────────
create table if not exists public.auction_watchers (
  auction_id uuid not null references public.auctions(id) on delete cascade,
  bidder_id uuid not null references public.bidders(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (auction_id, bidder_id)
);
alter table public.auction_watchers enable row level security;
revoke all on public.auction_watchers from anon;
drop policy if exists "staff read watchers" on public.auction_watchers;
create policy "staff read watchers" on public.auction_watchers for select to authenticated using (public.is_staff());

create table if not exists public.auction_comments (
  id uuid primary key default gen_random_uuid(),
  auction_id uuid not null references public.auctions(id) on delete cascade,
  parent_id uuid references public.auction_comments(id) on delete cascade,
  bidder_id uuid references public.bidders(id) on delete set null,
  author_label text not null,
  is_staff boolean not null default false,
  body text not null check (length(body) between 1 and 1500),
  hidden boolean not null default false,
  hidden_by text,
  created_at timestamptz not null default now()
);
create index if not exists auction_comments_auction_idx on public.auction_comments(auction_id, created_at desc);
create index if not exists auction_comments_bidder_idx on public.auction_comments(bidder_id, created_at desc);
alter table public.auction_comments enable row level security;
revoke all on public.auction_comments from anon;
grant select, update on public.auction_comments to authenticated;
drop policy if exists "staff manage comments" on public.auction_comments;
create policy "staff manage comments" on public.auction_comments
  for all to authenticated using (public.is_staff()) with check (public.is_staff());

create or replace view public.public_comments as
  select id, auction_id, parent_id, author_label, is_staff, body, created_at
    from public.auction_comments
   where not hidden;
grant select on public.public_comments to anon, authenticated;

create table if not exists public.auction_requests (
  id uuid primary key default gen_random_uuid(),
  auction_id uuid not null references public.auctions(id) on delete cascade,
  bidder_id uuid not null references public.bidders(id) on delete cascade,
  kind text not null check (kind in ('viewing', 'test_drive', 'trade_in', 'loan_check')),
  preferred_at timestamptz,
  details jsonb not null default '{}'::jsonb,
  status text not null default 'new' check (status in ('new', 'contacted', 'done', 'cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz,
  updated_by text
);
create index if not exists auction_requests_status_idx on public.auction_requests(status, created_at desc);
alter table public.auction_requests enable row level security;
revoke all on public.auction_requests from anon;
grant select, update on public.auction_requests to authenticated;
drop policy if exists "staff manage requests" on public.auction_requests;
create policy "staff manage requests" on public.auction_requests
  for all to authenticated using (public.is_staff()) with check (public.is_staff());

-- One row per finished Offer Auction, kept by staff.
create table if not exists public.auction_outcomes (
  auction_id uuid primary key references public.auctions(id) on delete cascade,
  bidder_id uuid references public.bidders(id) on delete set null,
  amount numeric,
  stage text not null default 'booking_due' check (stage in
    ('reserve_talks', 'booking_due', 'booking_paid', 'balance_paid', 'sold', 'forfeited', 'relisted', 'no_sale')),
  booking_due_at timestamptz,
  booking_paid_at timestamptz,
  notes text,
  updated_at timestamptz not null default now(),
  updated_by text
);
alter table public.auction_outcomes enable row level security;
revoke all on public.auction_outcomes from anon;
grant select, insert, update, delete on public.auction_outcomes to authenticated;
drop policy if exists "staff manage outcomes" on public.auction_outcomes;
create policy "staff manage outcomes" on public.auction_outcomes
  for all to authenticated using (public.is_staff()) with check (public.is_staff());

do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'auction_requests') then
      alter publication supabase_realtime add table public.auction_requests;
    end if;
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'auction_comments') then
      alter publication supabase_realtime add table public.auction_comments;
    end if;
  end if;
end $$;

-- ── 4. Website functions ─────────────────────────────────────────────────────
-- Public numbers for Offer Auction cards and pages. Never the reserve amount.
create or replace function public.offer_public_stats(p_ids uuid[])
returns table (auction_id uuid, has_reserve boolean, reserve_met boolean, watchers int, views int, comments int)
language sql stable security definer set search_path = public as $$
  select a.id,
         r.reserve_price is not null,
         r.reserve_price is null or coalesce(t.top, 0) >= r.reserve_price,
         (select count(*)::int from auction_watchers w where w.auction_id = a.id),
         (select count(distinct e.visitor_id)::int from auction_events e where e.auction_id = a.id and e.event = 'view'),
         (select count(*)::int from auction_comments c where c.auction_id = a.id and not c.hidden)
    from auctions a
    left join auction_reserves r on r.auction_id = a.id
    left join lateral (select max(b.amount) top from bids b
                        where b.auction_id = a.id and b.deleted_at is null and b.verified) t on true
   where a.id = any(p_ids) and a.mode = 'offer';
$$;

-- The signed-in buyer's own view of one Offer Auction.
create or replace function public.offer_me(p_token text, p_auction uuid)
returns json language plpgsql stable security definer set search_path = public as $$
declare bid uuid := public.kg_session_bidder(p_token); o record; lead uuid;
begin
  if bid is null then return json_build_object('ok', false); end if;
  select bidder_id into lead from bids where auction_id = p_auction and deleted_at is null and verified
   order by amount desc, created_at asc limit 1;
  select * into o from auction_outcomes where auction_id = p_auction and bidder_id = bid;
  return json_build_object(
    'ok', true,
    'watching', exists (select 1 from auction_watchers where auction_id = p_auction and bidder_id = bid),
    'leading', lead is not distinct from bid and lead is not null,
    'my_max', (select max(amount) from bids where auction_id = p_auction and bidder_id = bid and deleted_at is null and verified),
    'outcome', case when o.auction_id is null then null else json_build_object(
      'stage', o.stage, 'amount', o.amount, 'booking_due_at', o.booking_due_at) end,
    'requests', coalesce((select json_agg(json_build_object('kind', kind, 'status', status, 'created_at', created_at) order by created_at)
                            from auction_requests where auction_id = p_auction and bidder_id = bid), '[]'::json));
end;
$$;

create or replace function public.offer_watch(p_token text, p_auction uuid, p_on boolean)
returns json language plpgsql security definer set search_path = public as $$
declare bid uuid := public.kg_session_bidder(p_token);
begin
  if bid is null then raise exception 'SIGNED_OUT'; end if;
  if not exists (select 1 from auctions where id = p_auction and mode = 'offer') then
    raise exception 'Listing not found.';
  end if;
  if p_on then
    insert into auction_watchers(auction_id, bidder_id) values (p_auction, bid) on conflict do nothing;
  else
    delete from auction_watchers where auction_id = p_auction and bidder_id = bid;
  end if;
  return json_build_object('ok', true, 'watching', p_on,
    'watchers', (select count(*) from auction_watchers where auction_id = p_auction));
end;
$$;

-- Comment rules: signed in, no phone numbers, links or e-mail addresses, a short pause between
-- comments and at most 30 a day. Staff can hide any comment and block the account.
create or replace function public.offer_comment(p_token text, p_auction uuid, p_body text, p_parent uuid default null)
returns json language plpgsql security definer set search_path = public as $$
declare
  bid uuid := public.kg_session_bidder(p_token); b record; a record;
  t text := btrim(regexp_replace(coalesce(p_body, ''), '[ \t]+', ' ', 'g'));
begin
  if bid is null then raise exception 'SIGNED_OUT'; end if;
  select * into b from bidders where id = bid;
  if b.status = 'blocked' then raise exception 'Your account is not active. Please contact Kansai Group.'; end if;
  select * into a from auctions where id = p_auction;
  if not found or a.mode <> 'offer' then raise exception 'Listing not found.'; end if;
  if a.status = 'closed' or (a.deadline is not null and a.deadline <= clock_timestamp()) then
    raise exception 'Comments are closed because this auction has ended.';
  end if;
  if length(t) < 2 or length(t) > 1000 then raise exception 'Write a comment of 2 to 1,000 characters.'; end if;
  if regexp_replace(t, '[\s\-\.\(\)\+/]', '', 'g') ~ '\d{8,}'
     or t ~* '(https?://|www\.|wa\.me|\.com\b|\.my\b|[a-z0-9._%+-]+@[a-z0-9-]+\.)' then
    raise exception 'Please do not share phone numbers, links or e-mail addresses in comments.';
  end if;
  if p_parent is not null and not exists (select 1 from auction_comments where id = p_parent and auction_id = p_auction) then
    raise exception 'The comment you replied to was removed.';
  end if;
  if exists (select 1 from auction_comments where bidder_id = bid and created_at > clock_timestamp() - interval '15 seconds') then
    raise exception 'Please wait a few seconds before commenting again.';
  end if;
  if (select count(*) from auction_comments where bidder_id = bid and created_at > clock_timestamp() - interval '1 day') >= 30 then
    raise exception 'You have reached today''s comment limit.';
  end if;
  insert into auction_comments(auction_id, parent_id, bidder_id, author_label, body)
    values (p_auction, p_parent, bid, 'Bidder #' || coalesce(b.registration_number::text, '?'), t);
  perform public.notify_staff('New comment on ' || coalesce(a.car_name, 'an offer auction') || ' from ' || b.name || ': ' || left(t, 200));
  return json_build_object('ok', true);
end;
$$;

create or replace function public.offer_request(p_token text, p_auction uuid, p_kind text, p_preferred timestamptz, p_details jsonb)
returns json language plpgsql security definer set search_path = public as $$
declare bid uuid := public.kg_session_bidder(p_token); b record; a record; label text;
begin
  if bid is null then raise exception 'SIGNED_OUT'; end if;
  select * into b from bidders where id = bid;
  if b.status = 'blocked' then raise exception 'Your account is not active. Please contact Kansai Group.'; end if;
  select * into a from auctions where id = p_auction;
  if not found or a.mode <> 'offer' then raise exception 'Listing not found.'; end if;
  if p_kind not in ('viewing', 'test_drive', 'trade_in', 'loan_check') then raise exception 'Unknown request.'; end if;
  if length(coalesce(p_details, '{}'::jsonb)::text) > 2000 then raise exception 'Please shorten the details.'; end if;
  if p_preferred is not null and (p_preferred < now() - interval '1 day' or p_preferred > now() + interval '60 days') then
    raise exception 'Choose a date in the next 60 days.';
  end if;
  if (select count(*) from auction_requests where bidder_id = bid and created_at > now() - interval '1 day') >= 10 then
    raise exception 'You have sent many requests today. Our team will WhatsApp you shortly.';
  end if;
  insert into auction_requests(auction_id, bidder_id, kind, preferred_at, details)
    values (p_auction, bid, p_kind, p_preferred, coalesce(p_details, '{}'::jsonb));
  label := case p_kind when 'viewing' then 'a viewing' when 'test_drive' then 'a test drive'
                       when 'trade_in' then 'a trade-in valuation' else 'a loan check' end;
  perform public.notify_staff(b.name || ' (+' || b.phone || ') asked for ' || label || ' on the '
    || coalesce(a.car_name, 'car') || ' offer auction.');
  return json_build_object('ok', true);
end;
$$;

-- Staff reply in the comments as "Kansai".
create or replace function public.staff_comment(p_auction uuid, p_body text, p_parent uuid default null)
returns json language plpgsql security definer set search_path = public as $$
declare t text := btrim(coalesce(p_body, ''));
begin
  if not coalesce(public.is_staff(), false) then raise exception 'Owner access required.'; end if;
  if length(t) < 1 or length(t) > 1500 then raise exception 'Write a reply of up to 1,500 characters.'; end if;
  insert into auction_comments(auction_id, parent_id, author_label, is_staff, body)
    values (p_auction, p_parent, 'Kansai', true, t);
  return json_build_object('ok', true);
end;
$$;

-- ── 5. Notifications ─────────────────────────────────────────────────────────
alter table public.push_subscriptions add column if not exists bidder_id uuid references public.bidders(id) on delete set null;
create index if not exists push_subscriptions_bidder_idx on public.push_subscriptions(bidder_id, auction_id);

create table if not exists public.push_queue (
  id bigserial primary key,
  sub_id uuid not null references public.push_subscriptions(id) on delete cascade,
  payload jsonb not null,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index if not exists push_queue_unsent_idx on public.push_queue(id) where sent_at is null;
alter table public.push_queue enable row level security;
revoke all on public.push_queue from anon, authenticated;

-- Subscribe while signed in, so outbid and won alerts reach this buyer.
create or replace function public.push_subscribe_account(p_token text, p_auction uuid, p_endpoint text, p_p256dh text, p_auth text, p_lang text default 'en')
returns json language plpgsql security definer set search_path = public as $$
declare bid uuid := public.kg_session_bidder(p_token);
begin
  perform public.push_subscribe(p_auction, p_endpoint, p_p256dh, p_auth, p_lang);
  if bid is not null then
    update push_subscriptions set bidder_id = bid where auction_id = p_auction and endpoint = p_endpoint;
  end if;
  return json_build_object('ok', true, 'linked', bid is not null);
end;
$$;

create or replace function public.kg_car_url(p_auction uuid)
returns text language sql stable security definer set search_path = public as $$
  select 'https://www.kansaigroup.my/'
         || case when coalesce((select mode from auctions where id = p_auction), 'live') = 'offer' then 'offer-car.html' else 'auction-car.html' end
         || '?id=' || p_auction::text;
$$;

create or replace function public.kg_queue_push(p_auction uuid, p_bidder uuid, p_kind text, p_amount numeric)
returns void language plpgsql security definer set search_path = public as $$
declare nm text; amt text := to_char(coalesce(p_amount, 0), 'FM999,999,999'); fee text;
begin
  select trim(car_name || ' ' || coalesce(year, '')), to_char(coalesce(booking_fee, 1000), 'FM999,999,999')
    into nm, fee from auctions where id = p_auction;
  insert into push_queue(sub_id, payload)
  select s.id, jsonb_build_object(
    'kind', p_kind,
    'tag', p_auction::text || '-' || p_kind,
    'url', public.kg_car_url(p_auction),
    'title', case s.lang when 'bm' then 'Lelongan Kansai: ' when 'zh' then 'Kansai 拍卖：' else 'Kansai Auction: ' end || nm,
    'body', case p_kind
      when 'outbid' then case s.lang
        when 'bm' then 'Bidaan anda telah dipintas. Bidaan tertinggi baharu RM ' || amt || '. Ketik untuk membida semula.'
        when 'zh' then '您的出价已被超越。最新最高出价 RM ' || amt || '。点击再次出价。'
        else 'You have been outbid. New highest bid RM ' || amt || '. Tap to bid again.' end
      else case s.lang
        when 'bm' then 'Tahniah, anda menang pada RM ' || amt || '. Sila bayar yuran tempahan RM ' || fee || ' melalui WhatsApp dalam masa 24 jam.'
        when 'zh' then '恭喜，您以 RM ' || amt || ' 中标。请在 24 小时内通过 WhatsApp 支付 RM ' || fee || ' 订金。'
        else 'You won at RM ' || amt || '. Please pay the RM ' || fee || ' booking fee on WhatsApp within 24 hours.' end
    end)
  from push_subscriptions s
  where s.auction_id = p_auction and s.bidder_id = p_bidder;
end;
$$;

-- Outbid alert to the buyer who just lost the lead on an Offer Auction.
create or replace function public.offer_bid_alerts()
returns trigger language plpgsql security definer set search_path = public as $$
declare prev uuid;
begin
  if not new.verified or new.deleted_at is not null then return new; end if;
  if coalesce((select mode from auctions where id = new.auction_id), 'live') <> 'offer' then return new; end if;
  select bidder_id into prev from bids
   where auction_id = new.auction_id and id <> new.id and deleted_at is null and verified
   order by amount desc, created_at asc limit 1;
  if prev is not null and prev is distinct from new.bidder_id then
    perform public.kg_queue_push(new.auction_id, prev, 'outbid', new.amount);
  end if;
  return new;
end;
$$;
drop trigger if exists bids_offer_alerts on public.bids;
create trigger bids_offer_alerts after insert on public.bids
  for each row execute function public.offer_bid_alerts();

-- Won alert when staff record the winner (stage booking_due). Booking fee due in 24 hours.
create or replace function public.offer_outcome_defaults()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.updated_at := now();
  if new.stage = 'booking_due' and new.booking_due_at is null then new.booking_due_at := now() + interval '24 hours'; end if;
  if new.stage = 'booking_paid' and new.booking_paid_at is null then new.booking_paid_at := now(); end if;
  return new;
end;
$$;
drop trigger if exists auction_outcomes_defaults on public.auction_outcomes;
create trigger auction_outcomes_defaults before insert or update on public.auction_outcomes
  for each row execute function public.offer_outcome_defaults();

create or replace function public.offer_outcome_alerts()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.stage = 'booking_due' and new.bidder_id is not null
     and (tg_op = 'INSERT' or old.stage is distinct from new.stage or old.bidder_id is distinct from new.bidder_id) then
    perform public.kg_queue_push(new.auction_id, new.bidder_id, 'won', new.amount);
  end if;
  return new;
end;
$$;
drop trigger if exists auction_outcomes_alerts on public.auction_outcomes;
create trigger auction_outcomes_alerts after insert or update on public.auction_outcomes
  for each row execute function public.offer_outcome_alerts();

-- Broadcast moments: Offer Auctions also get "24 hours left" and "1 hour left".
create or replace function public.push_events_due()
returns table (auction_id uuid, kind text)
language sql stable security definer set search_path = public as $$
  select a.id, k.kind
    from auctions a
    cross join lateral (values
      ('soon', a.starts_at is not null and now() >= a.starts_at - interval '5 minutes' and now() < a.starts_at),
      ('open', a.starts_at is not null and now() >= a.starts_at and now() < a.starts_at + interval '5 minutes'),
      ('day',  a.mode = 'offer' and a.deadline is not null and now() >= a.deadline - interval '24 hours' and now() < a.deadline - interval '23 hours'
               and (a.starts_at is null or a.starts_at < a.deadline - interval '25 hours')),
      ('hour', a.mode = 'offer' and a.deadline is not null and now() >= a.deadline - interval '60 minutes' and now() < a.deadline - interval '50 minutes'),
      ('last', a.deadline is not null and now() >= a.deadline - interval '80 seconds' and now() < a.deadline - interval '10 seconds'),
      ('end',  a.deadline is not null and now() >= a.deadline and now() < a.deadline + interval '30 minutes')
    ) as k(kind, due)
   where k.due and (a.status is distinct from 'closed' or k.kind = 'end');
$$;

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
    'url', public.kg_car_url(t.auction_id),
    'title', case t.lang when 'bm' then 'Lelongan Kansai: ' when 'zh' then 'Kansai 拍卖：' else 'Kansai Auction: ' end || t.nm,
    'body', case t.lang
      when 'bm' then case t.kind
        when 'soon' then 'Bidaan dibuka dalam 5 minit. Ketik untuk bersedia.'
        when 'open' then 'Bidaan kini dibuka. Bermula RM ' || to_char(t.price, 'FM999,999,999') || '. Ketik untuk membida.'
        when 'day' then 'Kurang 24 jam lagi. Bidaan tertinggi RM ' || to_char(t.price, 'FM999,999,999') || '.'
        when 'hour' then 'Tinggal 1 jam. Bidaan tertinggi RM ' || to_char(t.price, 'FM999,999,999') || '. Ketik untuk membida.'
        when 'last' then 'Tinggal 1 minit. Bidaan tertinggi RM ' || to_char(t.price, 'FM999,999,999') || '. Ketik untuk membida sekarang.'
        else case when t.top is null then 'Lelongan tamat tanpa bidaan.'
                  when t.sold then 'Lelongan tamat. Bidaan yang menang RM ' || to_char(t.price, 'FM999,999,999') || '.'
                  else 'Lelongan tamat, tidak terjual. Bidaan tertinggi RM ' || to_char(t.price, 'FM999,999,999') || '. Anda boleh membuat tawaran di WhatsApp.' end end
      when 'zh' then case t.kind
        when 'soon' then '竞拍将在 5 分钟后开始。点击做好准备。'
        when 'open' then '竞拍现已开始。起价 RM ' || to_char(t.price, 'FM999,999,999') || '。点击出价。'
        when 'day' then '剩余不到 24 小时。最高出价 RM ' || to_char(t.price, 'FM999,999,999') || '。'
        when 'hour' then '仅剩 1 小时。最高出价 RM ' || to_char(t.price, 'FM999,999,999') || '。点击出价。'
        when 'last' then '仅剩 1 分钟。最高出价 RM ' || to_char(t.price, 'FM999,999,999') || '。立即点击出价。'
        else case when t.top is null then '拍卖结束，无人出价。'
                  when t.sold then '拍卖结束。成交出价 RM ' || to_char(t.price, 'FM999,999,999') || '。'
                  else '拍卖结束，未售出。最高出价 RM ' || to_char(t.price, 'FM999,999,999') || '。您可通过 WhatsApp 出价。' end end
      else case t.kind
        when 'soon' then 'Bidding opens in 5 minutes. Tap to get ready.'
        when 'open' then 'Bidding is open now. Starting at RM ' || to_char(t.price, 'FM999,999,999') || '. Tap to bid.'
        when 'day' then 'Less than 24 hours left. Highest bid RM ' || to_char(t.price, 'FM999,999,999') || '.'
        when 'hour' then '1 hour left. Highest bid RM ' || to_char(t.price, 'FM999,999,999') || '. Tap to bid.'
        when 'last' then '1 minute left. Highest bid RM ' || to_char(t.price, 'FM999,999,999') || '. Tap to bid now.'
        else case when t.top is null then 'The auction ended with no bids.'
                  when t.sold then 'The auction has ended. Winning bid RM ' || to_char(t.price, 'FM999,999,999') || '.'
                  else 'The auction ended, not sold. Highest bid RM ' || to_char(t.price, 'FM999,999,999') || '. You can still make an offer on WhatsApp.' end end
    end)
  from tgt t join ins i on i.sub_id = t.sub_id and i.kind = t.kind;

  -- Personal alerts (outbid, won), each sent once.
  return query
  with q as (
    update push_queue set sent_at = now()
     where id in (select id from push_queue where sent_at is null and created_at > now() - interval '2 hours'
                   order by id limit 500 for update skip locked)
    returning push_queue.sub_id, push_queue.payload
  )
  select s.endpoint, s.p256dh, s.auth, q.payload from q join push_subscriptions s on s.id = q.sub_id;
end $$;

create or replace function public.push_kick()
returns void language plpgsql security definer set search_path = public as $$
declare k text;
begin
  if not exists (
    select 1 from push_events_due() e join push_subscriptions s on s.auction_id = e.auction_id
     where not exists (select 1 from push_sent p where p.sub_id = s.id and p.kind = e.kind))
     and not exists (select 1 from push_queue where sent_at is null and created_at > now() - interval '2 hours') then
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

-- ── 6. Who may call what ─────────────────────────────────────────────────────
revoke all on function public.kg_offer_step(numeric) from public, anon, authenticated;
revoke all on function public.kg_car_url(uuid) from public, anon, authenticated;
revoke all on function public.kg_queue_push(uuid, uuid, text, numeric) from public, anon, authenticated;
revoke all on function public.offer_bid_alerts() from public, anon, authenticated;
revoke all on function public.offer_outcome_defaults() from public, anon, authenticated;
revoke all on function public.offer_outcome_alerts() from public, anon, authenticated;
revoke all on function public.push_events_due() from public, anon, authenticated;
revoke all on function public.push_claim_due() from public, anon, authenticated;
revoke all on function public.push_kick() from public, anon, authenticated;
grant execute on function public.push_claim_due() to service_role;

revoke all on function public.offer_public_stats(uuid[]) from public;
revoke all on function public.offer_me(text, uuid) from public;
revoke all on function public.offer_watch(text, uuid, boolean) from public;
revoke all on function public.offer_comment(text, uuid, text, uuid) from public;
revoke all on function public.offer_request(text, uuid, text, timestamptz, jsonb) from public;
revoke all on function public.push_subscribe_account(text, uuid, text, text, text, text) from public;
revoke all on function public.staff_comment(uuid, text, uuid) from public, anon;
grant execute on function public.offer_public_stats(uuid[]) to anon, authenticated;
grant execute on function public.offer_me(text, uuid) to anon, authenticated;
grant execute on function public.offer_watch(text, uuid, boolean) to anon, authenticated;
grant execute on function public.offer_comment(text, uuid, text, uuid) to anon, authenticated;
grant execute on function public.offer_request(text, uuid, text, timestamptz, jsonb) to anon, authenticated;
grant execute on function public.push_subscribe_account(text, uuid, text, text, text, text) to anon, authenticated;
grant execute on function public.staff_comment(uuid, text, uuid) to authenticated;
revoke all on function public.bid_with_session(text, uuid, numeric) from public;
grant execute on function public.bid_with_session(text, uuid, numeric) to anon, authenticated;

commit;
notify pgrst, 'reload schema';
