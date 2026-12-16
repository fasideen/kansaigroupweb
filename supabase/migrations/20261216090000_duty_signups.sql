-- Duty calculator sign-ups.
--
-- Visitors get 2 free duty checks per browser. After that they sign up free with a name, a
-- WhatsApp number (with its country code) and a 4-digit PIN. It is the same account as the
-- auctions (bidders + bidder_sessions), so one sign-up works on both, and the PIN sign-in,
-- 30-day sign-in and Forgot PIN are unchanged.
--
-- * bidders.source: where the account was made ('auction' or 'duty').
-- * An account made on the duty calculator has not accepted the Auction Terms
--   (terms_version 'duty-…'). It must accept them (account_accept_terms) before it can join an
--   auction or bid; a trigger on bids and auction_entries makes sure of that.
-- * duty_checks: the cars each signed-in person checked, for the "Duty sign-ups" list in the
--   Auction Manager. The 2 free checks made before signing up are sent right after sign-up.
--
-- Additive and re-runnable. account_register gets a 5th argument with a default, so the live
-- auction pages (4 arguments) keep working.

begin;

alter table public.bidders add column if not exists source text not null default 'auction';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'bidders_source_check') then
    alter table public.bidders add constraint bidders_source_check check (source in ('auction', 'duty'));
  end if;
end $$;

-- ── Cars checked on the duty calculator ─────────────────────────────────────
create table if not exists public.duty_checks (
  id bigint generated always as identity primary key,
  bidder_id uuid not null references public.bidders(id) on delete cascade,
  car_no int,
  car text not null,
  cc int,
  cur text,
  duty_rm numeric(12, 2),
  checked_at timestamptz not null default now()
);
create index if not exists duty_checks_bidder_idx on public.duty_checks(bidder_id, checked_at desc);
alter table public.duty_checks enable row level security;
drop policy if exists "staff read duty checks" on public.duty_checks;
create policy "staff read duty checks" on public.duty_checks
  for select to authenticated using (public.is_staff());
drop policy if exists "staff delete duty checks" on public.duty_checks;
create policy "staff delete duty checks" on public.duty_checks
  for delete to authenticated using (public.is_staff());
revoke all on public.duty_checks from anon;
grant select, delete on public.duty_checks to authenticated;

-- ── Account JSON: says whether the Auction Terms were accepted ──────────────
create or replace function public.kg_account_json(p_bidder uuid, p_token text)
returns json language sql stable security definer set search_path = public as $$
  select json_build_object(
    'ok', true,
    'token', p_token,
    'name', b.name,
    'phone', b.phone,
    'blocked', b.status = 'blocked',
    'auction_terms', coalesce(b.terms_version, '') not like 'duty-%',
    'entries', coalesce((select json_object_agg(e.auction_id, e.status) from auction_entries e where e.bidder_id = b.id), '{}'::json))
  from bidders b where b.id = p_bidder;
$$;
revoke all on function public.kg_account_json(uuid, text) from public, anon, authenticated;

-- ── Register: from the auctions (Auction Terms) or the duty calculator ──────
drop function if exists public.account_register(text, text, text, text);
create or replace function public.account_register(p_name text, p_phone text, p_pin text, p_terms text, p_source text default 'auction')
returns json language plpgsql security definer set search_path = public as $$
declare
  n text := regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g');
  d text := public.kg_norm_phone(p_phone);
  duty boolean := p_terms = 'duty-2026-12-16';
  b record;
begin
  if length(n) < 2 or length(n) > 80 then raise exception 'Please enter your name (2 to 80 characters).'; end if;
  if length(d) < 10 or length(d) > 14 then raise exception 'Please enter a valid WhatsApp number.'; end if;
  if coalesce(p_pin, '') !~ '^\d{4}$' then return json_build_object('ok', false, 'reason', 'pin_format'); end if;
  if not public.kg_pin_ok(p_pin) then return json_build_object('ok', false, 'reason', 'weak_pin'); end if;
  if p_terms is distinct from '2026-12-12-auction-2' and not duty then
    raise exception 'Refresh the page and accept the current terms.';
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
    -- A registration from before PINs: this number sets its PIN now. Auction Terms it accepted
    -- before are kept when it signs up on the duty calculator.
    update bidders set name = n, pin_hash = extensions.crypt(p_pin, extensions.gen_salt('bf', 8)),
           pin_set_at = now(), pin_failed = 0, pin_locked_until = null,
           status = case when status = 'blocked' then 'blocked' else 'approved' end,
           approved_at = coalesce(approved_at, now()),
           terms_version = case when duty and terms_version is not null then terms_version else p_terms end,
           terms_accepted_at = case when duty and terms_version is not null then terms_accepted_at else now() end
     where id = b.id;
  else
    insert into bidders(name, phone, status, approved_at, terms_version, terms_accepted_at, pin_hash, pin_set_at, source)
      values (n, d, 'approved', now(), p_terms, now(), extensions.crypt(p_pin, extensions.gen_salt('bf', 8)), now(),
              case when duty then 'duty' else 'auction' end)
      returning * into b;
  end if;
  perform public.notify_staff(case when duty then 'New duty calculator sign-up: ' else 'New bidder account: ' end
    || n || ' (+' || d || ').');
  return public.kg_account_json(b.id, public.kg_new_session(b.id));
end;
$$;

-- An account from the duty calculator accepts the Auction Terms (once) before joining or bidding.
create or replace function public.account_accept_terms(p_token text, p_terms text)
returns json language plpgsql security definer set search_path = public as $$
declare bid uuid := public.kg_session_bidder(p_token);
begin
  if bid is null then return json_build_object('ok', false, 'reason', 'signed_out'); end if;
  if p_terms is distinct from '2026-12-12-auction-2' then
    raise exception 'Refresh the page and accept the current auction terms.';
  end if;
  update bidders set terms_version = p_terms, terms_accepted_at = now()
   where id = bid and coalesce(terms_version, '') like 'duty-%';
  return public.kg_account_json(bid, null);
end;
$$;

-- Save one duty check for the signed-in person. Repeats of the same car within 10 minutes are
-- skipped, and at most 300 checks a day are kept per account.
create or replace function public.duty_log_check(p_token text, p_car_no int, p_car text, p_cc int, p_cur text, p_duty numeric)
returns json language plpgsql security definer set search_path = public as $$
declare bid uuid := public.kg_session_bidder(p_token); c text := left(btrim(coalesce(p_car, '')), 120);
begin
  if bid is null then return json_build_object('ok', false, 'reason', 'signed_out'); end if;
  if c = '' then return json_build_object('ok', false, 'reason', 'no_car'); end if;
  if exists (select 1 from duty_checks where bidder_id = bid and car is not distinct from c
               and coalesce(car_no, -1) = coalesce(p_car_no, -1) and checked_at > now() - interval '10 minutes') then
    return json_build_object('ok', true, 'repeat', true);
  end if;
  if (select count(*) from duty_checks where bidder_id = bid and checked_at > now() - interval '1 day') >= 300 then
    return json_build_object('ok', true, 'limit', true);
  end if;
  insert into duty_checks(bidder_id, car_no, car, cc, cur, duty_rm)
    values (bid, p_car_no, c,
            case when p_cc between 0 and 20000 then p_cc end,
            case when p_cur ~ '^[A-Z]{3}$' then p_cur end,
            case when p_duty between 0 and 100000000 then round(p_duty, 2) end);
  return json_build_object('ok', true);
end;
$$;

-- Joining or bidding needs the Auction Terms. Staff adding someone from the dashboard is allowed.
create or replace function public.kg_require_auction_terms()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.bidder_id is not null and not public.is_staff()
     and exists (select 1 from bidders where id = new.bidder_id and coalesce(terms_version, '') like 'duty-%') then
    raise exception 'Please accept the Auction Terms first. Refresh the page to see them.';
  end if;
  return new;
end;
$$;
drop trigger if exists bids_require_auction_terms on public.bids;
create trigger bids_require_auction_terms before insert on public.bids
  for each row execute function public.kg_require_auction_terms();
drop trigger if exists entries_require_auction_terms on public.auction_entries;
create trigger entries_require_auction_terms before insert on public.auction_entries
  for each row execute function public.kg_require_auction_terms();

-- ── Who may call what ───────────────────────────────────────────────────────
revoke all on function public.kg_require_auction_terms() from public, anon, authenticated;
revoke all on function public.account_register(text, text, text, text, text) from public;
revoke all on function public.account_accept_terms(text, text) from public;
revoke all on function public.duty_log_check(text, int, text, int, text, numeric) from public;
grant execute on function public.account_register(text, text, text, text, text) to anon, authenticated;
grant execute on function public.account_accept_terms(text, text) to anon, authenticated;
grant execute on function public.duty_log_check(text, int, text, int, text, numeric) to anon, authenticated;

commit;

notify pgrst, 'reload schema';
