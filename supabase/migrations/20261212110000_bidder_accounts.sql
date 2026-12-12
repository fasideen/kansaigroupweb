-- Bidder accounts with a PIN, and a deposit per car.
--
-- Buyers register once (name, WhatsApp number, 4-digit PIN) and sign in with number + PIN on
-- any phone or browser. A sign-in lasts 30 days. Codes are gone for buyers.
-- To bid on a car they tap "Join this auction": that creates a pending entry, staff discuss the
-- RM 500 deposit on WhatsApp and press "Confirm deposit". Only a confirmed entry can bid on
-- that car. After the auction staff mark each deposit refunded, applied to the car or forfeited.
--
-- The old code-based functions stay in the database for the records but can no longer be
-- called from the website.

begin;

-- ── Accounts ────────────────────────────────────────────────────────────────
alter table public.bidders add column if not exists pin_hash text;
alter table public.bidders add column if not exists pin_failed int not null default 0;
alter table public.bidders add column if not exists pin_locked_until timestamptz;
alter table public.bidders add column if not exists pin_set_at timestamptz;
alter table public.bidders add column if not exists pin_reset_hash text;
alter table public.bidders add column if not exists pin_reset_expires timestamptz;
alter table public.bidders add column if not exists pin_reset_failed int not null default 0;

-- Sign-ins. Only a SHA-256 of each token is kept; the browser holds the token.
create table if not exists public.bidder_sessions (
  token_hash text primary key,
  bidder_id uuid not null references public.bidders(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  last_seen_at timestamptz not null default now()
);
create index if not exists bidder_sessions_bidder_idx on public.bidder_sessions(bidder_id);
alter table public.bidder_sessions enable row level security;   -- no policies: functions only
revoke all on public.bidder_sessions from anon, authenticated;

-- ── One entry per bidder per car ────────────────────────────────────────────
create table if not exists public.auction_entries (
  id uuid primary key default gen_random_uuid(),
  auction_id uuid not null references public.auctions(id) on delete cascade,
  bidder_id uuid not null references public.bidders(id) on delete cascade,
  status text not null default 'pending'
    check (status in ('pending','confirmed','refunded','applied','forfeited')),
  created_at timestamptz not null default now(),
  confirmed_at timestamptz,
  settled_at timestamptz,
  updated_by text,
  unique (auction_id, bidder_id)
);
create index if not exists auction_entries_bidder_idx on public.auction_entries(bidder_id);
alter table public.auction_entries enable row level security;
drop policy if exists "staff manage entries" on public.auction_entries;
create policy "staff manage entries" on public.auction_entries
  for all to authenticated using (public.is_staff()) with check (public.is_staff());
revoke all on public.auction_entries from anon;

-- Instant join alerts on the dashboard (the dashboard also polls every 10 seconds).
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables
                      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'auction_entries') then
    alter publication supabase_realtime add table public.auction_entries;
  end if;
end $$;

-- ── Internal helpers (not callable from the website) ────────────────────────
create or replace function public.kg_norm_phone(p text)
returns text language sql immutable set search_path = public as $$
  select case when left(d, 1) = '0' then '60' || substr(d, 2) else d end
    from (select regexp_replace(coalesce(p, ''), '\D', '', 'g') d) t;
$$;

create or replace function public.kg_pin_ok(p text)
returns boolean language sql immutable set search_path = public as $$
  select coalesce(p, '') ~ '^\d{4}$'
     and p !~ '^(\d)\1{3}$'
     and p not in ('1234','2345','3456','4567','5678','6789','0123','9876','8765','7654','6543','5432','4321','3210');
$$;

create or replace function public.kg_bidder_label(n text)
returns text language sql immutable set search_path = public as $$
  select case when length(n) <= 3
              then upper(left(n, 1)) || substr(n, 2) || '***'
              else upper(left(n, 1)) || lower(substr(n, 2, 2)) || '***' end;
$$;

create or replace function public.kg_new_session(p_bidder uuid)
returns text language plpgsql security definer set search_path = public as $$
declare tok text := encode(extensions.gen_random_bytes(32), 'hex');
begin
  delete from bidder_sessions where bidder_id = p_bidder and expires_at < now();
  -- Keep at most 10 signed-in browsers per account.
  delete from bidder_sessions where token_hash in (
    select token_hash from bidder_sessions where bidder_id = p_bidder
     order by last_seen_at desc offset 9);
  insert into bidder_sessions(token_hash, bidder_id, expires_at)
    values (encode(extensions.digest(tok, 'sha256'), 'hex'), p_bidder, now() + interval '30 days');
  return tok;
end;
$$;

-- The bidder behind a sign-in token, or null. Extends the 30 days once a day.
create or replace function public.kg_session_bidder(p_token text)
returns uuid language plpgsql security definer set search_path = public as $$
declare s record;
begin
  if coalesce(p_token, '') !~ '^[0-9a-f]{64}$' then return null; end if;
  select * into s from bidder_sessions
   where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex') and expires_at > now();
  if not found then return null; end if;
  if s.last_seen_at < now() - interval '1 day' then
    update bidder_sessions set last_seen_at = now(), expires_at = now() + interval '30 days'
     where token_hash = s.token_hash;
  end if;
  return s.bidder_id;
end;
$$;

create or replace function public.kg_account_json(p_bidder uuid, p_token text)
returns json language sql stable security definer set search_path = public as $$
  select json_build_object(
    'ok', true,
    'token', p_token,
    'name', b.name,
    'phone', b.phone,
    'blocked', b.status = 'blocked',
    'entries', coalesce((select json_object_agg(e.auction_id, e.status) from auction_entries e where e.bidder_id = b.id), '{}'::json))
  from bidders b where b.id = p_bidder;
$$;

-- ── Website functions ───────────────────────────────────────────────────────
-- Register once. Returns a sign-in token.
create or replace function public.account_register(p_name text, p_phone text, p_pin text, p_terms text)
returns json language plpgsql security definer set search_path = public as $$
declare
  n text := regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g');
  d text := public.kg_norm_phone(p_phone);
  b record;
begin
  if length(n) < 2 or length(n) > 80 then raise exception 'Please enter your name (2 to 80 characters).'; end if;
  if length(d) < 10 or length(d) > 14 then raise exception 'Please enter a valid WhatsApp number.'; end if;
  if coalesce(p_pin, '') !~ '^\d{4}$' then return json_build_object('ok', false, 'reason', 'pin_format'); end if;
  if not public.kg_pin_ok(p_pin) then return json_build_object('ok', false, 'reason', 'weak_pin'); end if;
  if p_terms is distinct from '2026-12-12-auction-2' then
    raise exception 'Refresh the page and accept the current auction terms.';
  end if;
  perform pg_advisory_xact_lock(7419202601);
  select * into b from bidders where phone = d for update;
  if found and b.pin_hash is not null then
    return json_build_object('ok', false, 'reason', 'exists');
  end if;
  if (select count(*) from bidders where created_at > clock_timestamp() - interval '10 minutes') >= 30 then
    raise exception 'We are receiving many registrations. Please WhatsApp us or try again shortly.';
  end if;
  if found then
    -- A registration from before PINs: this number sets its PIN now.
    update bidders set name = n, pin_hash = extensions.crypt(p_pin, extensions.gen_salt('bf', 8)),
           pin_set_at = now(), pin_failed = 0, pin_locked_until = null,
           status = case when status = 'blocked' then 'blocked' else 'approved' end,
           approved_at = coalesce(approved_at, now()),
           terms_version = p_terms, terms_accepted_at = now()
     where id = b.id;
  else
    insert into bidders(name, phone, status, approved_at, terms_version, terms_accepted_at, pin_hash, pin_set_at)
      values (n, d, 'approved', now(), p_terms, now(), extensions.crypt(p_pin, extensions.gen_salt('bf', 8)), now())
      returning * into b;
  end if;
  perform public.notify_staff('New bidder account: ' || n || ' (+' || d || ').');
  return public.kg_account_json(b.id, public.kg_new_session(b.id));
end;
$$;

-- Sign in with number + PIN. 5 wrong PINs lock the account for 15 minutes; 15 in a row lock it
-- for 24 hours. Returns a reason instead of raising so the count is saved.
create or replace function public.account_signin(p_phone text, p_pin text)
returns json language plpgsql security definer set search_path = public as $$
declare d text := public.kg_norm_phone(p_phone); b record; tries int;
begin
  select * into b from bidders where phone = d for update;
  if not found then
    perform pg_sleep(0.4);
    return json_build_object('ok', false, 'reason', 'no_account');
  end if;
  if b.pin_hash is null then return json_build_object('ok', false, 'reason', 'no_pin'); end if;
  if b.pin_locked_until is not null and b.pin_locked_until > now() then
    return json_build_object('ok', false, 'reason', 'locked',
      'minutes', ceil(extract(epoch from b.pin_locked_until - now()) / 60));
  end if;
  if coalesce(p_pin, '') !~ '^\d{4}$' or extensions.crypt(p_pin, b.pin_hash) <> b.pin_hash then
    tries := b.pin_failed + 1;
    update bidders set pin_failed = tries,
           pin_locked_until = case when tries >= 15 then now() + interval '24 hours'
                                   when tries % 5 = 0 then now() + interval '15 minutes'
                                   else pin_locked_until end
     where id = b.id;
    perform pg_sleep(0.4);
    if tries % 5 = 0 or tries >= 15 then
      return json_build_object('ok', false, 'reason', 'locked', 'minutes', case when tries >= 15 then 1440 else 15 end);
    end if;
    return json_build_object('ok', false, 'reason', 'wrong', 'left', 5 - tries % 5);
  end if;
  update bidders set pin_failed = 0, pin_locked_until = null where id = b.id;
  return public.kg_account_json(b.id, public.kg_new_session(b.id));
end;
$$;

-- Who is signed in, with their entry status for every car they joined. With p_auction it also
-- returns their own bid amounts on that car, so "You're leading" shows on every device.
create or replace function public.account_me(p_token text, p_auction uuid default null)
returns json language plpgsql security definer set search_path = public as $$
declare bid uuid := public.kg_session_bidder(p_token); j jsonb;
begin
  if bid is null then return json_build_object('ok', false); end if;
  j := public.kg_account_json(bid, null)::jsonb;
  if p_auction is not null then
    j := j || jsonb_build_object('mine_auction', p_auction, 'mine',
      coalesce((select jsonb_agg(amount order by amount) from bids
                 where auction_id = p_auction and bidder_id = bid and deleted_at is null and verified), '[]'::jsonb));
  end if;
  return j::json;
end;
$$;

create or replace function public.account_signout(p_token text)
returns json language plpgsql security definer set search_path = public as $$
begin
  if coalesce(p_token, '') ~ '^[0-9a-f]{64}$' then
    delete from bidder_sessions where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex');
  end if;
  return json_build_object('ok', true);
end;
$$;

-- Set a new PIN with the 6-digit reset code staff sent on WhatsApp.
create or replace function public.account_reset_pin(p_phone text, p_code text, p_pin text)
returns json language plpgsql security definer set search_path = public as $$
declare d text := public.kg_norm_phone(p_phone); b record;
begin
  select * into b from bidders where phone = d for update;
  if not found or b.pin_reset_hash is null or b.pin_reset_expires < now() then
    perform pg_sleep(0.4);
    return json_build_object('ok', false, 'reason', 'expired');
  end if;
  if coalesce(p_code, '') !~ '^\d{6}$' or extensions.crypt(p_code, b.pin_reset_hash) <> b.pin_reset_hash then
    update bidders set pin_reset_failed = pin_reset_failed + 1,
           pin_reset_hash = case when pin_reset_failed + 1 >= 5 then null else pin_reset_hash end
     where id = b.id;
    perform pg_sleep(0.4);
    return json_build_object('ok', false, 'reason', case when b.pin_reset_failed + 1 >= 5 then 'expired' else 'wrong' end);
  end if;
  if coalesce(p_pin, '') !~ '^\d{4}$' then return json_build_object('ok', false, 'reason', 'pin_format'); end if;
  if not public.kg_pin_ok(p_pin) then return json_build_object('ok', false, 'reason', 'weak_pin'); end if;
  update bidders set pin_hash = extensions.crypt(p_pin, extensions.gen_salt('bf', 8)), pin_set_at = now(),
         pin_failed = 0, pin_locked_until = null,
         pin_reset_hash = null, pin_reset_expires = null, pin_reset_failed = 0
   where id = b.id;
  delete from bidder_sessions where bidder_id = b.id;   -- sign out every other browser
  return public.kg_account_json(b.id, public.kg_new_session(b.id));
end;
$$;

-- "Join this auction": a pending entry and an alert for staff to arrange the deposit.
create or replace function public.auction_join(p_token text, p_auction uuid)
returns json language plpgsql security definer set search_path = public as $$
declare bid uuid := public.kg_session_bidder(p_token); b record; a record; e record;
begin
  if bid is null then raise exception 'SIGNED_OUT'; end if;
  select * into b from bidders where id = bid;
  if b.status = 'blocked' then raise exception 'Your bidder account is not active. Please contact Kansai Group.'; end if;
  select * into a from auctions where id = p_auction;
  if not found then raise exception 'Listing not found. Please refresh and try again.'; end if;
  if a.status = 'closed' or (a.deadline is not null and a.deadline <= clock_timestamp()) then
    raise exception 'This auction has ended.';
  end if;
  select * into e from auction_entries where auction_id = p_auction and bidder_id = bid;
  if found then return json_build_object('ok', true, 'status', e.status, 'existing', true); end if;
  if (select count(*) from auction_entries where bidder_id = bid and status = 'pending') >= 20 then
    raise exception 'You have many requests waiting. Our team will WhatsApp you shortly.';
  end if;
  insert into auction_entries(auction_id, bidder_id) values (p_auction, bid);
  perform public.notify_staff(b.name || ' (+' || b.phone || ') wants to join the '
    || coalesce(nullif(btrim(coalesce(a.car_name, '') || ' ' || coalesce(a.year, '')), ''), 'car')
    || ' auction. Discuss the RM 500 deposit on WhatsApp, then press Confirm deposit.');
  return json_build_object('ok', true, 'status', 'pending', 'existing', false);
end;
$$;

-- Bid. Needs a confirmed deposit for this car. Same checks as before: listing open, one bid
-- every 3 seconds, not already the highest. validate_bid() still checks the amount and start.
create or replace function public.bid_with_session(p_token text, p_auction uuid, p_amount numeric)
returns json language plpgsql security definer set search_path = public as $$
declare bid uuid := public.kg_session_bidder(p_token); b record; a record; topb record; car text;
begin
  if bid is null then raise exception 'SIGNED_OUT'; end if;
  select * into b from bidders where id = bid for update;
  if b.status = 'blocked' then raise exception 'Your bidder account is not active. Please contact Kansai Group.'; end if;
  if not exists (select 1 from auction_entries where auction_id = p_auction and bidder_id = bid and status = 'confirmed') then
    raise exception 'NO_DEPOSIT';
  end if;
  select * into a from auctions where id = p_auction for update;
  if not found then raise exception 'Listing not found.'; end if;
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

-- ── Staff functions ─────────────────────────────────────────────────────────
-- Confirm a deposit, or settle it after the auction (refunded / applied / forfeited).
create or replace function public.staff_set_entry(p_entry uuid, p_status text)
returns json language plpgsql security definer set search_path = public as $$
declare e record; who text := coalesce(auth.jwt() ->> 'email', 'staff');
begin
  if not public.is_staff() then raise exception 'Owner access required.'; end if;
  if p_status not in ('pending','confirmed','refunded','applied','forfeited') then raise exception 'Unknown status.'; end if;
  update auction_entries set status = p_status, updated_by = who,
         confirmed_at = case when p_status = 'confirmed' then now()
                             when p_status = 'pending' then null else confirmed_at end,
         settled_at = case when p_status in ('refunded','applied','forfeited') then now() else null end
   where id = p_entry returning * into e;
  if not found then raise exception 'This request no longer exists. Refresh the list.'; end if;
  return json_build_object('ok', true, 'status', e.status);
end;
$$;

-- Add a bidder to a car from the dashboard (for a deposit agreed on WhatsApp first).
create or replace function public.staff_add_entry(p_auction uuid, p_bidder uuid, p_status text default 'confirmed')
returns json language plpgsql security definer set search_path = public as $$
declare who text := coalesce(auth.jwt() ->> 'email', 'staff');
begin
  if not public.is_staff() then raise exception 'Owner access required.'; end if;
  if p_status not in ('pending','confirmed') then raise exception 'Unknown status.'; end if;
  insert into auction_entries(auction_id, bidder_id, status, confirmed_at, updated_by)
    values (p_auction, p_bidder, p_status, case when p_status = 'confirmed' then now() end, who)
    on conflict (auction_id, bidder_id) do update set status = excluded.status,
      confirmed_at = excluded.confirmed_at, settled_at = null, updated_by = who;
  return json_build_object('ok', true);
end;
$$;

-- A 6-digit code for the bidder to set a new PIN, valid for 48 hours. Staff send it on WhatsApp.
create or replace function public.staff_reset_pin(p_bidder uuid)
returns json language plpgsql security definer set search_path = public as $$
declare c text; b record;
begin
  if not public.is_staff() then raise exception 'Owner access required.'; end if;
  c := lpad(((('x' || encode(extensions.gen_random_bytes(4), 'hex'))::bit(32)::bigint) % 1000000)::text, 6, '0');
  update bidders set pin_reset_hash = extensions.crypt(c, extensions.gen_salt('bf', 8)),
         pin_reset_expires = now() + interval '48 hours', pin_reset_failed = 0,
         pin_failed = 0, pin_locked_until = null
   where id = p_bidder returning * into b;
  if not found then raise exception 'Bidder not found. Refresh the list.'; end if;
  return json_build_object('ok', true, 'code', c, 'phone', b.phone, 'name', b.name);
end;
$$;

-- Trust strip: bidders who have paid a deposit for at least one car.
create or replace function public.auction_public_stats()
returns json language sql stable security definer set search_path = public as $$
  select json_build_object(
    'verified_bidders', (select count(distinct e.bidder_id) from auction_entries e
                          join bidders b on b.id = e.bidder_id
                         where b.status <> 'blocked' and e.status in ('confirmed','applied','refunded'))
  );
$$;

-- ── Who may call what ───────────────────────────────────────────────────────
revoke all on function public.kg_norm_phone(text) from public, anon, authenticated;
revoke all on function public.kg_pin_ok(text) from public, anon, authenticated;
revoke all on function public.kg_bidder_label(text) from public, anon, authenticated;
revoke all on function public.kg_new_session(uuid) from public, anon, authenticated;
revoke all on function public.kg_session_bidder(text) from public, anon, authenticated;
revoke all on function public.kg_account_json(uuid, text) from public, anon, authenticated;

revoke all on function public.account_register(text, text, text, text) from public;
revoke all on function public.account_signin(text, text) from public;
revoke all on function public.account_me(text, uuid) from public;
revoke all on function public.account_signout(text) from public;
revoke all on function public.account_reset_pin(text, text, text) from public;
revoke all on function public.auction_join(text, uuid) from public;
revoke all on function public.bid_with_session(text, uuid, numeric) from public;
grant execute on function public.account_register(text, text, text, text) to anon, authenticated;
grant execute on function public.account_signin(text, text) to anon, authenticated;
grant execute on function public.account_me(text, uuid) to anon, authenticated;
grant execute on function public.account_signout(text) to anon, authenticated;
grant execute on function public.account_reset_pin(text, text, text) to anon, authenticated;
grant execute on function public.auction_join(text, uuid) to anon, authenticated;
grant execute on function public.bid_with_session(text, uuid, numeric) to anon, authenticated;

revoke all on function public.staff_set_entry(uuid, text) from public, anon;
revoke all on function public.staff_add_entry(uuid, uuid, text) from public, anon;
revoke all on function public.staff_reset_pin(uuid) from public, anon;
grant execute on function public.staff_set_entry(uuid, text) to authenticated;
grant execute on function public.staff_add_entry(uuid, uuid, text) to authenticated;
grant execute on function public.staff_reset_pin(uuid) to authenticated;

-- The old code-based path would let a bidder approved once bid on every car. Close it.
revoke all on function public.verify_bidder(text) from public, anon, authenticated;
revoke all on function public.register_bidder(text, text, text, uuid) from public, anon, authenticated;
revoke all on function public.register_for_auction(uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.bid_with_code(uuid, numeric, text) from public, anon, authenticated;
revoke all on function public.place_bid(uuid, numeric, text) from public, anon, authenticated;
revoke all on function public.submit_offer(uuid, numeric, text, text, text) from public, anon, authenticated;

commit;
