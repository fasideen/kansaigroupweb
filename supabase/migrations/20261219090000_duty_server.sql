-- Duty calculator: the Customs values live on the server.
--
-- Before, the whole Customs price guide (every car's FOB at every age) was one public file,
-- cars.json, and the duty was worked out in the browser, so anyone could download the guide and
-- the sign-up only hid the result. Now:
--
-- * duty_cars: the price guide (car number, brand, model, cc, currency, FOB for the 5 ages).
--   No one but staff can read it. The public cars.json keeps only number, brand, model, cc and
--   currency, which the page needs for its search list.
-- * duty_quote(token, car, age): the FOB of ONE car at ONE age, for a signed-in account only.
--   Limits: 60 new cars an hour and 300 a day per account, 600 a day per internet address.
--   Asking again for a car already quoted in the last day is free, so changing the rates, the
--   language or opening the comparison never uses up the limit.
-- * duty_quotes: what was quoted, for the limits (staff can read it).
--
-- The rows of duty_cars are NOT in this file: the repository is public. They are loaded from
-- duty-cars-seed.sql, kept in the project's private files. Additive and re-runnable.

begin;

create table if not exists public.duty_cars (
  no int primary key,
  brand text not null,
  model text not null,
  cc int not null,
  cur text not null check (cur in ('JPY', 'GBP', 'AUD')),
  fob numeric[] not null check (array_length(fob, 1) = 5),   -- 12–24, 24–36, 36–48, 48–60, 60+ months
  updated_at timestamptz not null default now()
);
alter table public.duty_cars enable row level security;

create table if not exists public.duty_quotes (
  id bigint generated always as identity primary key,
  bidder_id uuid not null references public.bidders(id) on delete cascade,
  car_no int not null,
  age int not null,
  ip text,
  quoted_at timestamptz not null default now()
);
create index if not exists duty_quotes_bidder_idx on public.duty_quotes(bidder_id, quoted_at desc);
create index if not exists duty_quotes_ip_idx on public.duty_quotes(ip, quoted_at desc);
alter table public.duty_quotes enable row level security;

-- Staff (Auction Manager) may read both; the public may read neither.
drop policy if exists duty_cars_staff on public.duty_cars;
create policy duty_cars_staff on public.duty_cars for select to authenticated using (public.is_staff());
drop policy if exists duty_quotes_staff on public.duty_quotes;
create policy duty_quotes_staff on public.duty_quotes for select to authenticated using (public.is_staff());
revoke all on public.duty_cars, public.duty_quotes from public, anon, authenticated;
grant select on public.duty_cars, public.duty_quotes to authenticated;

-- The visitor's internet address, as the API gateway passes it on.
create or replace function public.kg_request_ip()
returns text language plpgsql stable as $$
declare h json; v text;
begin
  begin h := current_setting('request.headers', true)::json; exception when others then return null; end;
  if h is null then return null; end if;
  v := coalesce(h->>'cf-connecting-ip', h->>'x-real-ip', split_part(coalesce(h->>'x-forwarded-for', ''), ',', 1));
  return nullif(left(btrim(v), 64), '');
end;
$$;

create or replace function public.duty_quote(p_token text, p_car_no int, p_age int)
returns json language plpgsql security definer set search_path = public as $$
declare bid uuid := public.kg_session_bidder(p_token); c record; v_ip text := public.kg_request_ip();
begin
  if bid is null then return json_build_object('ok', false, 'reason', 'signed_out'); end if;
  if p_age is null or p_age not between 0 and 4 then return json_build_object('ok', false, 'reason', 'bad_age'); end if;
  select * into c from duty_cars where no = p_car_no;
  if not found then return json_build_object('ok', false, 'reason', 'no_car'); end if;
  if not exists (select 1 from duty_quotes where bidder_id = bid and car_no = p_car_no and age = p_age
                   and quoted_at > now() - interval '1 day') then
    if (select count(*) from duty_quotes where bidder_id = bid and quoted_at > now() - interval '1 hour') >= 60
       or (select count(*) from duty_quotes where bidder_id = bid and quoted_at > now() - interval '1 day') >= 300
       or (v_ip is not null and (select count(*) from duty_quotes q where q.ip = v_ip and quoted_at > now() - interval '1 day') >= 600) then
      return json_build_object('ok', false, 'reason', 'limit');
    end if;
    insert into duty_quotes(bidder_id, car_no, age, ip) values (bid, p_car_no, p_age, v_ip);
  end if;
  return json_build_object('ok', true, 'no', c.no, 'cc', c.cc, 'cur', c.cur, 'fob', c.fob[p_age + 1]);
end;
$$;

revoke all on function public.duty_quote(text, int, int) from public;
revoke all on function public.kg_request_ip() from public, anon, authenticated;
grant execute on function public.duty_quote(text, int, int) to anon, authenticated;

commit;

notify pgrst, 'reload schema';
