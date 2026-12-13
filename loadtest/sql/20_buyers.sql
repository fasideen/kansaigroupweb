-- 3,000 test buyer accounts (registered before the test) with a 30-day sign-in each.
begin;
delete from bidder_sessions; delete from auction_entries; delete from bidders where phone like '6011%';
create temp table h as select crypt('4821', gen_salt('bf',8)) ph;
insert into bidders(name, phone, status, approved_at, pin_hash, pin_set_at, terms_version, created_at)
select 'Load Buyer '||g, '6011'||lpad(g::text,7,'0'), 'approved', now()-interval '3 days', (select ph from h), now()-interval '3 days',
       '2026-12-12-auction-2', now()-interval '3 days' from generate_series(1,3000) g;
create temp table toks as select b.id, encode(gen_random_bytes(32),'hex') tok from bidders b where phone like '6011%';
insert into bidder_sessions(token_hash, bidder_id, expires_at) select encode(digest(tok,'sha256'),'hex'), id, now()+interval '30 days' from toks;
commit;
\copy (select json_agg(tok) from toks) to '/home/user/lt/gen/tokens.json'
