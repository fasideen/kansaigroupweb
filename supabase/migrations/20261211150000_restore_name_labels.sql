-- Leaderboard shows shortened names again ("Ahm***") instead of "Bidder #N".
-- place_bid / bid_with_code / submit_offer already compute the masked label; the
-- bids_public_label trigger from 20261211130000 overwrote it. Remove the trigger and
-- restore masked labels on existing bids that came from a registered bidder.
begin;

drop trigger if exists bids_public_label on public.bids;
drop function if exists public.bid_public_label();

update public.bids b
   set bidder_label = case when length(r.name) <= 3
                           then upper(left(r.name, 1)) || substr(r.name, 2) || '***'
                           else upper(left(r.name, 1)) || lower(substr(r.name, 2, 2)) || '***' end
  from public.bidders r
 where b.bidder_id = r.id
   and b.bidder_label like 'Bidder #%';

commit;
notify pgrst, 'reload schema';
