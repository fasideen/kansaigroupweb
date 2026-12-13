#!/bin/bash
# usage: final.sh NAME VISITORS BUYER_SHARE GENFILE
set -e
LIVE=7cc05e1e-852e-43c6-befe-cb18d2f74747
P="psql -q -h 127.0.0.1 -U postgres -d kansai"
$P -c "delete from bids where auction_id='$LIVE';
insert into auction_entries(auction_id,bidder_id,status,confirmed_at) select '$LIVE', id, 'confirmed', now() from bidders where phone like '6011%' on conflict (auction_id,bidder_id) do update set status='confirmed';
update auctions set starting_price=215000, starts_at=now()-interval '1 hour', deadline=now()+interval '150 seconds', status='live' where id='$LIVE';"
BID_FROM=$(( $(date +%s%3N) + 90000 ))
API=http://127.0.0.1:3001 LIVE=$LIVE MODE=final TOKENS=tokens.json BUYER_SHARE=$3 STEPS=$2 STEP_SECS=30 DURATION=150 BID_FROM=$BID_FROM BID_EVERY=6 OUT=../results/final_$1.json taskset -c 2,3 node --max-old-space-size=6000 $4 > ../results/final_$1.log 2>&1
$P -A -F, -c "\copy (select b.amount, b.created_at, a.deadline, b.bidder_id from bids b join auctions a on a.id=b.auction_id where b.auction_id='$LIVE' order by b.created_at) to '../results/final_$1_bids.csv' csv header"
$P -c "select count(*) bids, max(amount) top, max(created_at) last_bid, (select deadline from auctions where id='$LIVE') deadline from bids where auction_id='$LIVE'"
