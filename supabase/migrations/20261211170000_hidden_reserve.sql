-- Hidden minimum selling price (USS-style reserve). Staff only: the public can never read the
-- amount. After an auction ends, auction_results() tells the public only whether it was sold.
begin;

create table if not exists public.auction_reserves (
  auction_id uuid primary key references public.auctions(id) on delete cascade,
  reserve_price numeric not null check (reserve_price > 0),
  updated_at timestamptz not null default now()
);
alter table public.auction_reserves enable row level security;
revoke all on public.auction_reserves from anon;
grant select, insert, update, delete on public.auction_reserves to authenticated;
drop policy if exists "staff manage reserves" on public.auction_reserves;
create policy "staff manage reserves" on public.auction_reserves
  for all to authenticated using (public.is_staff()) with check (public.is_staff());

-- sold = null while running; true/false once ended. No reserve set = sold if there is any bid.
create or replace function public.auction_results(p_ids uuid[])
returns table (auction_id uuid, ended boolean, sold boolean)
language sql stable security definer set search_path = public as $$
  select a.id,
         (a.status = 'closed' or (a.deadline is not null and a.deadline <= now())) as ended,
         case when not (a.status = 'closed' or (a.deadline is not null and a.deadline <= now())) then null
              else coalesce(t.top, 0) > 0 and coalesce(t.top, 0) >= coalesce(r.reserve_price, 0)
         end as sold
    from public.auctions a
    left join public.auction_reserves r on r.auction_id = a.id
    left join lateral (select max(b.amount) top from public.bids b
                        where b.auction_id = a.id and b.deleted_at is null and b.verified) t on true
   where a.id = any(p_ids);
$$;
revoke all on function public.auction_results(uuid[]) from public;
grant execute on function public.auction_results(uuid[]) to anon, authenticated;

commit;
notify pgrst, 'reload schema';
