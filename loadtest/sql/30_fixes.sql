-- Proposed fixes, applied to the LOCAL copy only.
-- 1. "Views" count on offer cars: read from an index instead of scanning every visit event.
create index if not exists auction_events_views_idx on public.auction_events (auction_id, visitor_id) where event = 'view';
-- 2. One row per car with the top bid and bid count, for the auctions list and "other cars" strips.
create or replace view public.auction_tops as
  select auction_id, max(amount) as top, count(*)::int as n from public.bids
   where deleted_at is null and verified group by auction_id;
grant select on public.auction_tops to anon, authenticated;
create index if not exists bids_public_idx on public.bids (auction_id, amount desc, id) where deleted_at is null and verified;
analyze;
notify pgrst, 'reload schema';
-- 1b. Keep a running count of unique viewers per car, so the page never counts visit rows.
create table if not exists public.auction_unique_views (auction_id uuid, visitor_id text, primary key (auction_id, visitor_id));
create table if not exists public.auction_view_totals (auction_id uuid primary key, views int not null default 0);
insert into auction_unique_views select distinct auction_id, visitor_id from auction_events where event='view' and auction_id is not null on conflict do nothing;
insert into auction_view_totals select auction_id, count(*) from auction_unique_views group by auction_id
  on conflict (auction_id) do update set views = excluded.views;
create or replace function public.kg_count_view() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.event = 'view' and new.auction_id is not null and new.visitor_id is not null then
    insert into auction_unique_views values (new.auction_id, new.visitor_id) on conflict do nothing;
    if found then
      insert into auction_view_totals values (new.auction_id, 1)
      on conflict (auction_id) do update set views = auction_view_totals.views + 1;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists auction_events_count_view on public.auction_events;
create trigger auction_events_count_view after insert on public.auction_events for each row execute function public.kg_count_view();
create or replace function public.offer_public_stats(p_ids uuid[])
returns table (auction_id uuid, has_reserve boolean, reserve_met boolean, watchers int, views int, comments int)
language sql stable security definer set search_path = public as $$
  select a.id,
         r.reserve_price is not null,
         r.reserve_price is null or coalesce(t.top, 0) >= r.reserve_price,
         (select count(*)::int from auction_watchers w where w.auction_id = a.id),
         coalesce((select v.views from auction_view_totals v where v.auction_id = a.id), 0),
         (select count(*)::int from auction_comments c where c.auction_id = a.id and not c.hidden)
    from auctions a
    left join auction_reserves r on r.auction_id = a.id
    left join lateral (select max(b.amount) top from bids b
                        where b.auction_id = a.id and b.deleted_at is null and b.verified) t on true
   where a.id = any(p_ids) and a.mode = 'offer';
$$;
analyze;
notify pgrst, 'reload schema';
