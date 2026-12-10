-- Direct bidding: register once, then bid directly once approved.
--
-- Problem (seen in production 10 Dec 2026): an approved bidder whose device had no bidder code
-- went through the name + number form again, so every offer was saved UNVERIFIED and opened
-- WhatsApp again.
--
-- Fix:
--  1. submit_offer() returns the new bidder's code to the device that created the registration
--     (only when the registration is NEW in that call; never for a number that already exists).
--     The device keeps it, so it never has to type name/number again.
--  2. bid_with_code(): one entry point for a device that has a code.
--       approved + deposit confirmed → place_bid() (live at once, no WhatsApp)
--       pending                      → unverified offer on that registration (no form, no WhatsApp)
--       blocked                      → refused
-- A code still only gives live bidding after staff approve the WhatsApp-verified number.
-- Additive: place_bid, register_bidder and verify_bidder are unchanged.

begin;

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. submit_offer(): same as before, plus "code" for a NEW registration
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.submit_offer(p_auction uuid, p_amount numeric, p_name text, p_phone text, p_terms text)
 returns json
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  n text := regexp_replace(btrim(coalesce(p_name,'')), '\s+', ' ', 'g');
  d text := regexp_replace(coalesce(p_phone,''), '\D', '', 'g');
  reg json; b record; lbl text; car text; new_id uuid; is_new boolean;
begin
  if p_auction is null then raise exception 'Listing not found. Please refresh and try again.'; end if;
  if left(d,1)='0' then d := '60'||substr(d,2); end if;   -- same rule as register_bidder

  -- Validates name, number, listing and terms; creates the bidder when new (pending);
  -- holds the registration lock until this transaction ends.
  reg := public.register_bidder(n, d, p_terms, p_auction);
  is_new := not coalesce((reg->>'existing')::boolean, false);

  select * into b from bidders where phone = d for update;
  if not found then raise exception 'We could not save your offer. Please try again.'; end if;
  if b.status = 'blocked' then
    raise exception 'This number cannot make offers online. Please contact Kansai Group on WhatsApp.';
  end if;

  -- Spam guards
  if exists (select 1 from bids where bidder_id=b.id and created_at>clock_timestamp()-interval '3 seconds') then
    raise exception 'Please wait a few seconds before sending another offer.';
  end if;
  if (select count(*) from bids where bidder_id=b.id and created_at>clock_timestamp()-interval '1 hour') >= 10 then
    raise exception 'Too many offers from this number. Please try again later or message us on WhatsApp.';
  end if;
  if (select count(*) from bids where not verified and created_at>clock_timestamp()-interval '10 minutes') >= 60 then
    raise exception 'We are receiving many offers. Please WhatsApp us or try again shortly.';
  end if;

  lbl := case when length(b.name) <= 3
              then upper(left(b.name, 1)) || substr(b.name, 2) || '***'
              else upper(left(b.name, 1)) || lower(substr(b.name, 2, 2)) || '***' end;

  -- Always unverified: a typed number proves nothing. validate_bid() checks open listing + minimum.
  insert into bids (auction_id, amount, bidder_id, bidder_name, bidder_phone, bidder_label, verified, created_at)
    values (p_auction, p_amount, b.id, b.name, b.phone, lbl, false, clock_timestamp())
    returning id into new_id;

  select car_name into car from auctions where id = p_auction;
  perform public.notify_staff(
    'New UNVERIFIED offer RM ' || to_char(p_amount, 'FM999,999,999') || ' by ' || b.name || ' (+' || b.phone || ')'
    || case when lower(n) <> lower(b.name) then ' [typed name: ' || n || ']' else '' end
    || ' on ' || coalesce(car, 'an auction')
    || '. Verify on WhatsApp, then approve in the Auction Manager.');

  return json_build_object(
    'ok', true,
    'bid_id', new_id,
    'reference', reg->>'registration_ref',
    'bidder_status', b.status,
    'existing', not is_new,
    'verified', false,
    -- Only the device that created this registration receives the code. It becomes useful for
    -- live bidding only after staff approve the number they verified on WhatsApp.
    'code', case when is_new then b.code end);
end;
$function$;

revoke all on function public.submit_offer(uuid, numeric, text, text, text) from public;
grant execute on function public.submit_offer(uuid, numeric, text, text, text) to anon, authenticated;


-- ─────────────────────────────────────────────────────────────────────────────
-- 2. bid_with_code(): bid from a device that holds a bidder code
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.bid_with_code(p_auction uuid, p_amount numeric, p_code text)
 returns json
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  c text := upper(btrim(coalesce(p_code, '')));
  b record; lbl text; car text; new_id uuid;
begin
  select * into b from bidders where code = c;
  if not found then
    perform pg_sleep(0.6);   -- slows down code guessing
    raise exception 'Your bidder code is not recognised. Please make an offer with your name and number.';
  end if;
  if b.status = 'blocked' then
    raise exception 'Your bidder account is not active. Please contact Kansai Group.';
  end if;

  -- Verified bidder: the existing live path (locks, throttle, alert, "already highest").
  if b.status = 'approved' and b.deposit_confirmed then
    perform public.place_bid(p_auction, p_amount, c);
    return json_build_object('ok', true, 'verified', true, 'bidder_status', 'approved');
  end if;

  -- Pending registration: save as unverified on that registration. No form, no WhatsApp.
  select * into b from bidders where id = b.id for update;
  if p_auction is null then raise exception 'Listing not found. Please refresh and try again.'; end if;
  if exists (select 1 from bids where bidder_id=b.id and created_at>clock_timestamp()-interval '3 seconds') then
    raise exception 'Please wait a few seconds before sending another offer.';
  end if;
  if (select count(*) from bids where bidder_id=b.id and created_at>clock_timestamp()-interval '1 hour') >= 10 then
    raise exception 'Too many offers from this number. Please try again later or message us on WhatsApp.';
  end if;
  if (select count(*) from bids where not verified and created_at>clock_timestamp()-interval '10 minutes') >= 60 then
    raise exception 'We are receiving many offers. Please WhatsApp us or try again shortly.';
  end if;

  lbl := case when length(b.name) <= 3
              then upper(left(b.name, 1)) || substr(b.name, 2) || '***'
              else upper(left(b.name, 1)) || lower(substr(b.name, 2, 2)) || '***' end;

  insert into bids (auction_id, amount, bidder_id, bidder_name, bidder_phone, bidder_label, verified, created_at)
    values (p_auction, p_amount, b.id, b.name, b.phone, lbl, false, clock_timestamp())
    returning id into new_id;

  select car_name into car from auctions where id = p_auction;
  perform public.notify_staff(
    'New UNVERIFIED offer RM ' || to_char(p_amount, 'FM999,999,999') || ' by ' || b.name || ' (+' || b.phone || ')'
    || ' on ' || coalesce(car, 'an auction') || ' (registration still pending approval).');

  return json_build_object(
    'ok', true,
    'bid_id', new_id,
    'verified', false,
    'bidder_status', b.status,
    'reference', 'KG-'||lpad(b.registration_number::text, greatest(6, length(b.registration_number::text)), '0'));
end;
$function$;

revoke all on function public.bid_with_code(uuid, numeric, text) from public;
grant execute on function public.bid_with_code(uuid, numeric, text) to anon, authenticated;

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. place_bid(): on equal amounts the EARLIER offer leads, the same rule as the
--    leaderboard, so "You already have the highest bid" matches what bidders see.
--    One line changed (order by … created_at asc).
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.place_bid(p_auction uuid, p_amount numeric, p_code text)
 returns json
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  b record; topb record; a record; lbl text; car text;
begin
  select * into b from bidders where code = upper(btrim(coalesce(p_code, ''))) for update;
  if not found then
    perform pg_sleep(0.6);
    raise exception 'Bidder code not recognised. Please check it and try again.';
  end if;
  if b.status = 'blocked' then
    raise exception 'Your bidder account is not active. Please contact Kansai Group.';
  end if;
  if b.status <> 'approved' or not b.deposit_confirmed then
    raise exception 'Your account is awaiting approval and deposit confirmation. Our team will contact you on WhatsApp.';
  end if;
  select * into a from auctions where id=p_auction for update;
  if not found then raise exception 'Listing not found.'; end if;
  if a.status='closed' or (a.deadline is not null and a.deadline<=clock_timestamp()) then
    raise exception 'This listing is closed to new offers.';
  end if;
  if exists (select 1 from bids where bidder_id=b.id and created_at>clock_timestamp()-interval '3 seconds') then
    raise exception 'Please wait a few seconds before bidding again.';
  end if;

  select * into topb from bids where auction_id = p_auction and deleted_at is null and verified
    order by amount desc, created_at asc limit 1;
  if found and topb.bidder_id = b.id then
    raise exception 'You already have the highest bid.';
  end if;

  lbl := case when length(b.name) <= 3
              then upper(left(b.name, 1)) || substr(b.name, 2) || '***'
              else upper(left(b.name, 1)) || lower(substr(b.name, 2, 2)) || '***' end;

  insert into bids (auction_id, amount, bidder_id, bidder_name, bidder_phone, bidder_label, created_at)
    values (p_auction, p_amount, b.id, b.name, b.phone, lbl, clock_timestamp());

  select car_name into car from auctions where id = p_auction;
  perform public.notify_staff('New bid RM ' || p_amount || ' by ' || b.name || ' on ' || coalesce(car, 'an auction'));
  return json_build_object('ok', true);
end;
$function$;

commit;
