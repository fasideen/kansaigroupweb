-- Where each account was made, so the Auction Manager can show it.
--
-- * bidders.signup_auction: the car page the person was on when they registered (null on the
--   auctions list, the duty calculator, or for accounts made before this change).
-- * bidders.signup_reason: what they were doing: join (Live Auction), offer, comment, watch,
--   request (viewing, test drive, trade-in, loan), nav (the Sign in button), duty.
-- * bidders.signup_page: the page path, e.g. /auctions.html.
-- * The staff alert for a new account names the car and what they were doing.
--
-- Additive and re-runnable. account_register gets 3 more arguments with defaults, so pages that
-- send 4 or 5 arguments keep working. The pages also retry without the new arguments if this
-- has not been applied yet.

begin;

alter table public.bidders add column if not exists signup_auction uuid references public.auctions(id) on delete set null;
alter table public.bidders add column if not exists signup_reason text;
alter table public.bidders add column if not exists signup_page text;

drop function if exists public.account_register(text, text, text, text, text);
drop function if exists public.account_register(text, text, text, text, text, uuid, text, text);
create or replace function public.account_register(p_name text, p_phone text, p_pin text, p_terms text, p_source text default 'auction',
  p_auction uuid default null, p_reason text default null, p_page text default null)
returns json language plpgsql security definer set search_path = public as $$
declare
  n text := regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g');
  d text := public.kg_norm_phone(p_phone);
  duty boolean := p_terms = 'duty-2026-12-16';
  why text := nullif(left(regexp_replace(lower(coalesce(p_reason, '')), '[^a-z_]', '', 'g'), 20), '');
  pg text := nullif(left(regexp_replace(coalesce(p_page, ''), '[^A-Za-z0-9/._-]', '', 'g'), 80), '');
  car_id uuid; car text; mode text;
  b record;
begin
  if length(n) < 2 or length(n) > 80 then raise exception 'Please enter your name (2 to 80 characters).'; end if;
  if length(d) < 10 or length(d) > 14 then raise exception 'Please enter a valid WhatsApp number.'; end if;
  if coalesce(p_pin, '') !~ '^\d{4}$' then return json_build_object('ok', false, 'reason', 'pin_format'); end if;
  if not public.kg_pin_ok(p_pin) then return json_build_object('ok', false, 'reason', 'weak_pin'); end if;
  if p_terms is distinct from '2026-12-12-auction-2' and not duty then
    raise exception 'Refresh the page and accept the current terms.';
  end if;
  if p_auction is not null then
    select a.id, concat_ws(' ', a.car_name, a.year), a.mode into car_id, car, mode from auctions a where a.id = p_auction;
  end if;
  if duty then why := 'duty'; end if;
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
           terms_accepted_at = case when duty and terms_version is not null then terms_accepted_at else now() end,
           signup_auction = coalesce(signup_auction, car_id), signup_reason = coalesce(signup_reason, why), signup_page = coalesce(signup_page, pg)
     where id = b.id;
  else
    insert into bidders(name, phone, status, approved_at, terms_version, terms_accepted_at, pin_hash, pin_set_at, source,
                        signup_auction, signup_reason, signup_page)
      values (n, d, 'approved', now(), p_terms, now(), extensions.crypt(p_pin, extensions.gen_salt('bf', 8)), now(),
              case when duty then 'duty' else 'auction' end, car_id, why, pg)
      returning * into b;
  end if;
  perform public.notify_staff(
    case when duty then 'New duty calculator sign-up: ' else 'New bidder account: ' end || n || ' (+' || d || ')'
    || case when car is not null then ' on the ' || car || ' ' || case when mode = 'offer' then 'Offer Auction' else 'Live Auction' end || ' page'
            || case why when 'join' then ', to join the auction' when 'offer' then ', to make an offer' when 'comment' then ', to comment'
                        when 'watch' then ', to follow the car' when 'request' then ', to send a request' else '' end
            else case when not duty and pg like '/auctions%' then ' on the auctions list' else '' end end || '.');
  return public.kg_account_json(b.id, public.kg_new_session(b.id));
end;
$$;

revoke all on function public.account_register(text, text, text, text, text, uuid, text, text) from public;
grant execute on function public.account_register(text, text, text, text, text, uuid, text, text) to anon, authenticated;

commit;

notify pgrst, 'reload schema';
