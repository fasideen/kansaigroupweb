-- Scheduled auctions, register-first bidding and private bidder numbers.
--
--  1. auctions.starts_at: the manager sets when bidding opens. Before it, the listing is in its
--     registration window: people register and pay the RM 500 deposit, but no bid is accepted.
--     NULL means "open now", so every existing listing keeps working exactly as before.
--  2. validate_bid() refuses bids before starts_at (covers place_bid, bid_with_code, submit_offer).
--  3. Leaderboard privacy: every bid is labelled "Bidder #<registration number>" instead of the
--     first letters of the name. A BEFORE INSERT trigger sets it, so place_bid / bid_with_code /
--     submit_offer are unchanged. Existing bids are relabelled.
--  4. register_for_auction(): register with name + WhatsApp number only (no offer). Returns the
--     bidder code to the device that creates a NEW registration, like submit_offer does.
--  5. register_bidder() also accepts terms version 2026-12-11-auction-1.
--
-- Additive and re-runnable. One transaction.

begin;

-- 1 ───────────────────────────────────────────────────────────────────────────
alter table public.auctions add column if not exists starts_at timestamptz;

-- 2 ───────────────────────────────────────────────────────────────────────────
create or replace function public.validate_bid()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare a record; top numeric; minimum numeric;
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
  select greatest(coalesce(max(amount),0),coalesce(a.starting_price,0)) into top
    from bids where auction_id=new.auction_id and deleted_at is null and verified;
  minimum:=ceil((top+500)/500)*500;
  if new.amount<minimum or mod(new.amount,500)<>0 then
    raise exception 'Bid at least RM %, using whole RM 500 steps.',minimum;
  end if;
  return new;
end;
$function$;

-- 3 ───────────────────────────────────────────────────────────────────────────
create or replace function public.bid_public_label()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare n bigint;
begin
  if new.bidder_id is not null then
    select registration_number into n from bidders where id = new.bidder_id;
    if n is not null then new.bidder_label := 'Bidder #' || n; end if;
  end if;
  return new;
end;
$function$;
revoke all on function public.bid_public_label() from public, anon, authenticated;

drop trigger if exists bids_public_label on public.bids;
create trigger bids_public_label
  before insert on public.bids
  for each row execute function public.bid_public_label();

update public.bids b
   set bidder_label = 'Bidder #' || r.registration_number
  from public.bidders r
 where r.id = b.bidder_id
   and r.registration_number is not null
   and b.bidder_label is distinct from 'Bidder #' || r.registration_number;

-- 5 ───────────────────────────────────────────────────────────────────────────
create or replace function public.register_bidder(p_name text, p_phone text, p_terms text, p_auction uuid default null::uuid)
 returns json
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  n text:=btrim(coalesce(p_name,''));
  d text:=regexp_replace(coalesce(p_phone,''),'\D','','g');
  b record;
begin
  if n='' or length(n)>80 then raise exception 'Please enter your name (up to 80 characters).'; end if;
  if left(d,1)='0' then d:='60'||substr(d,2); end if;
  if length(d)<10 or length(d)>14 then raise exception 'Please enter a valid WhatsApp number.'; end if;
  if p_auction is not null and not exists(select 1 from auctions where id=p_auction) then
    raise exception 'Listing not found. Please refresh and try again.';
  end if;
  if p_terms is null or p_terms not in ('2026-12-11-auction-1','2026-11-28-offer-1','2026-11-offers-1','2026-11-whatsapp-2') then
    raise exception 'Refresh the page and accept the current auction terms.';
  end if;
  perform pg_advisory_xact_lock(7419202601);
  select * into b from bidders where phone=d;
  if found then
    -- A reference identifies a registration; it is never a bidder credential.
    return json_build_object('ok',true,'status',b.status,'existing',true,
      'registration_ref','KG-'||lpad(b.registration_number::text,greatest(6,length(b.registration_number::text)),'0'));
  end if;
  if (select count(*) from bidders where created_at>clock_timestamp()-interval '10 minutes')>=30 then
    raise exception 'We are receiving many registrations. Please WhatsApp us or try again shortly.';
  end if;
  for attempt in 1..5 loop
    begin
      insert into bidders(name,phone,terms_version,registration_auction_id)
        values(n,d,p_terms,p_auction) returning * into b;
      exit;
    exception when unique_violation then
      if attempt=5 then raise exception 'Could not allocate your bidder code. Please try again.'; end if;
    end;
  end loop;
  return json_build_object('ok',true,'status','pending','existing',false,
    'registration_ref','KG-'||lpad(b.registration_number::text,greatest(6,length(b.registration_number::text)),'0'));
end;
$function$;

-- 4 ───────────────────────────────────────────────────────────────────────────
create or replace function public.register_for_auction(p_auction uuid, p_name text, p_phone text, p_terms text)
 returns json
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  n text := regexp_replace(btrim(coalesce(p_name,'')), '\s+', ' ', 'g');
  d text := regexp_replace(coalesce(p_phone,''), '\D', '', 'g');
  reg json; b record; is_new boolean; car text;
begin
  if left(d,1)='0' then d := '60'||substr(d,2); end if;   -- same rule as register_bidder
  reg := public.register_bidder(n, d, p_terms, p_auction); -- validates, rate-limits, holds the lock
  is_new := not coalesce((reg->>'existing')::boolean, false);
  select * into b from bidders where phone = d;
  if not found then raise exception 'We could not save your registration. Please try again.'; end if;
  if b.status = 'blocked' then
    raise exception 'This number cannot register online. Please contact Kansai Group on WhatsApp.';
  end if;
  if is_new then
    select car_name into car from auctions where id = p_auction;
    perform public.notify_staff(
      'New auction registration ' || (reg->>'registration_ref') || ': ' || b.name || ' (+' || b.phone || ')'
      || coalesce(' for ' || car, '') || '. Confirm the RM 500 deposit on WhatsApp, then approve in the Auction Manager.');
  end if;
  return json_build_object(
    'ok', true,
    'reference', reg->>'registration_ref',
    'bidder_number', b.registration_number,
    'status', b.status,
    'can_bid', b.status = 'approved' and b.deposit_confirmed,
    'existing', not is_new,
    -- Only the device that creates the registration receives the code (never for a known number).
    'code', case when is_new then b.code end);
end;
$function$;

revoke all on function public.register_for_auction(uuid, text, text, text) from public;
grant execute on function public.register_for_auction(uuid, text, text, text) to anon, authenticated;

commit;

notify pgrst, 'reload schema';
