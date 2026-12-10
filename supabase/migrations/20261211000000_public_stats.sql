-- Public, read-only auction stats for the trust details on the auction page.
-- Returns only an aggregate count: no names, numbers or bidder data.
-- The page shows "✓ N verified bidders" once N reaches MIN_VERIFIED_TO_SHOW (auction-car.html).

begin;

create or replace function public.auction_public_stats()
 returns json
 language sql
 stable
 security definer
 set search_path to 'public'
as $function$
  select json_build_object(
    'verified_bidders', (select count(*) from bidders where status = 'approved' and deposit_confirmed)
  );
$function$;

revoke all on function public.auction_public_stats() from public;
grant execute on function public.auction_public_stats() to anon, authenticated;

commit;
