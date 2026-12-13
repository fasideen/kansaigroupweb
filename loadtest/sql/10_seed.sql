-- Test data for the local copy. Everything here is fake.
begin;
truncate public.auctions, public.bidders, public.auction_events, public.cars restart identity cascade;

-- 60 earlier bidders (accounts from before the test), PIN 4821
insert into bidders(name, phone, status, approved_at, pin_hash, pin_set_at, terms_version, created_at)
select 'Old Buyer '||g, '6019'||lpad(g::text,7,'0'), 'approved', now()-interval '20 days',
       crypt('4821', gen_salt('bf',8)), now()-interval '20 days', '2026-12-12-auction-2', now()-interval '20 days'
  from generate_series(1,60) g;

-- Photos: 15 per car, Supabase Storage style URLs
create temp table ph as
select jsonb_agg(jsonb_build_object('url','https://ieqflqzcurwfyxobprro.supabase.co/storage/v1/object/public/car-photos/auction/'||gen_random_uuid()||'.jpg')) j
  from generate_series(1,15);

-- 6 finished auctions (3 live, 3 offer) with 40 bids each
insert into auctions(car_name, year, specs, photos, starting_price, extra_lines, deadline, status, description, mode, listing, created_at, starts_at)
select (array['Toyota Alphard 2.5 SC','Honda Civic Type R FL5','Toyota GR Yaris','Lexus NX350h','Mazda CX-5 2.5T','Toyota Vellfire 2.5 ZG'])[g],
       '202'||(g%4+1), '2.5L petrol, auto, 12,000 km, grade 4.5', (select j from ph), 150000+g*10000,
       '[{"label":"Road tax","amount":1200},{"label":"Insurance","amount":3800}]',
       now()-(g||' days')::interval, 'live', repeat('Clean Japan import, full service history. ',20),
       case when g<=3 then 'live' else 'offer' end, '{}'::jsonb, now()-((g+10)||' days')::interval, null
  from generate_series(1,6) g;

-- 4 auctions open now: 1 LIVE car (the final-minute test), 3 OFFER cars
insert into auctions(car_name, year, specs, photos, starting_price, extra_lines, deadline, status, description, mode, listing, created_at, starts_at)
values
 ('TEST LIVE Toyota Alphard 2.5 SC Package','2023','2.5L, auto, 8,900 km, grade 5', (select j from ph), 215000,
  '[{"label":"Road tax","amount":1200}]', now()+interval '3 hours', 'live', repeat('One owner, Japan auction grade 5. ',25), 'live', '{}', now()-interval '2 days', now()-interval '1 hour'),
 ('TEST OFFER Honda Civic Type R','2023','2.0T, manual, 11,000 km', (select j from ph), 280000, '[]', now()+interval '3 days', 'live',
  repeat('Championship White, full options. ',25), 'offer', '{}', now()-interval '1 day', null),
 ('TEST OFFER Toyota GR Yaris','2022','1.6T, manual, 23,000 km', (select j from ph), 190000, '[]', now()+interval '5 days', 'live',
  repeat('Circuit pack, no track use. ',25), 'offer', '{}', now()-interval '1 day', null),
 ('TEST OFFER Mazda CX-5 2.5T','2021','2.5T, auto, 30,000 km', (select j from ph), 120000, '[]', now()+interval '3 hours', 'live',
  repeat('Family SUV, Bose, 360 camera. ',25), 'offer', '{}', now()-interval '1 day', null);

-- Listing content on offer cars (about 4 KB each, like a filled-in listing)
update auctions set listing = jsonb_build_object(
  'headline','Low mileage, one owner',
  'highlights', (select jsonb_agg('Highlight line number '||g||' with some detail about the car') from generate_series(1,12) g),
  'equipment', (select jsonb_agg('Equipment item '||g) from generate_series(1,40) g),
  'flaws', (select jsonb_agg(jsonb_build_object('text','Small scratch on panel '||g,'photo',(select j->0->>'url' from ph))) from generate_series(1,6) g),
  'auction_sheet', (select jsonb_agg(j->g) from ph, generate_series(0,1) g),
  'otr', jsonb_build_object('road_tax',1200,'insurance',3800,'registration',800))
 where mode='offer';

-- 40 historical bids on each finished car
alter table bids disable trigger user;
insert into bids(auction_id, amount, bidder_id, bidder_name, bidder_phone, bidder_label, verified, created_at)
select a.id, a.starting_price + g*1000, b.id, b.name, b.phone, kg_bidder_label(b.name), true, a.deadline - ((40-g)||' minutes')::interval
  from auctions a cross join generate_series(1,40) g
  join lateral (select * from bidders order by registration_number offset (g%60) limit 1) b on true
 where a.deadline < now();
alter table bids enable trigger user;

-- About 3 weeks of visitor events (30,000 rows)
insert into auction_events(event, auction_id, visitor_id, device, referrer, path, created_at)
select (array['view','view','view','list_view','bid_open'])[1+g%5], a.id, 'v'||(g%9000), 'mobile', 'direct', '/offer-car.html',
       now() - (random()*21||' days')::interval
  from generate_series(1,30000) g
  join lateral (select id from auctions order by created_at offset (g%10) limit 1) a on true;

-- Stock list (main site): 300 cars
insert into cars(brand, model, grade, year, price, mileage, photos, description)
select 'Toyota','Model '||g,'G',2018+g%6, 80000+g*500, 10000+g*100, (select j from ph), 'Stock car '||g from generate_series(1,300) g;

analyze;
commit;
select mode, count(*), sum((deadline>now())::int) open from auctions group by mode;
