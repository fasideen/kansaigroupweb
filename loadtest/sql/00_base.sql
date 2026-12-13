-- Reconstructed base schema for a LOCAL load-test copy of the Kansai auction backend.
-- The repo's migrations start from an existing Supabase database; this file recreates the
-- pieces they assume (Supabase roles, auth/extensions schemas, the original tables) so the
-- real migrations can then be applied unchanged, in order.
create extension if not exists pgcrypto with schema public;
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions cascade;
-- pgcrypto can live in one schema only; expose the functions under extensions.* too.
do $$ begin
  if not exists (select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='extensions' and p.proname='crypt') then
    execute 'create function extensions.crypt(text,text) returns text language sql immutable as $f$ select public.crypt($1,$2) $f$';
    execute 'create function extensions.gen_salt(text,int) returns text language sql volatile as $f$ select public.gen_salt($1,$2) $f$';
    execute 'create function extensions.gen_random_bytes(int) returns bytea language sql volatile as $f$ select public.gen_random_bytes($1) $f$';
    execute 'create function extensions.digest(text,text) returns bytea language sql immutable as $f$ select public.digest($1,$2) $f$';
  end if;
end $$;
create extension if not exists pg_stat_statements;

do $$ begin
  if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role nologin bypassrls; end if;
  if not exists (select 1 from pg_roles where rolname='authenticator') then create role authenticator login noinherit password 'loadtest'; end if;
end $$;
grant anon, authenticated, service_role to authenticator;
grant usage on schema public, extensions to anon, authenticated, service_role;
grant execute on all functions in schema extensions to anon, authenticated, service_role;

create schema if not exists auth;
grant usage on schema auth to anon, authenticated, service_role;
create or replace function auth.jwt() returns jsonb language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(auth.jwt()->>'sub','')::uuid $$;

create table public.private_config (key text primary key, value text);
alter table public.private_config enable row level security;
revoke all on public.private_config from anon, authenticated;

-- Staff check: nobody is staff in the load test.
create or replace function public.is_staff() returns boolean language sql stable as $$ select false $$;
grant execute on function public.is_staff() to anon, authenticated;
-- Telegram alerts are a no-op in production too (keys not set).
create or replace function public.notify_staff(msg text) returns void language plpgsql security definer as $$ begin null; end $$;

create table public.auctions (
  id uuid primary key default gen_random_uuid(),
  car_name text, year text, specs text,
  photos jsonb not null default '[]'::jsonb,
  starting_price numeric,
  extra_lines jsonb not null default '[]'::jsonb,
  duty_est numeric, ap_est numeric,
  deadline timestamptz,
  status text not null default 'live',
  description text,
  created_at timestamptz not null default now()
);
alter table public.auctions enable row level security;
create policy "public read auctions" on public.auctions for select to anon, authenticated using (true);
create policy "staff manage auctions" on public.auctions for all to authenticated using (public.is_staff()) with check (public.is_staff());
grant select on public.auctions to anon;
grant select, insert, update, delete on public.auctions to authenticated;

create sequence public.bidders_registration_number_seq;
create table public.bidders (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  phone text not null unique,
  status text not null default 'pending',
  deposit_confirmed boolean not null default false,
  code text unique default upper(encode(gen_random_bytes(4),'hex')),
  approved_at timestamptz,
  registration_number bigint default nextval('public.bidders_registration_number_seq'),
  registration_auction_id uuid references public.auctions(id) on delete set null,
  terms_version text, terms_accepted_at timestamptz default now(),
  created_at timestamptz not null default now()
);
alter table public.bidders enable row level security;
create policy "staff manage bidders" on public.bidders for all to authenticated using (public.is_staff()) with check (public.is_staff());
revoke all on public.bidders from anon;
grant select, update on public.bidders to authenticated;

create table public.bids (
  id uuid primary key default gen_random_uuid(),
  auction_id uuid not null references public.auctions(id) on delete cascade,
  amount numeric not null,
  bidder_id uuid references public.bidders(id) on delete set null,
  bidder_name text, bidder_phone text, bidder_label text,
  created_at timestamptz not null default now(),
  deleted_at timestamptz, deleted_by text, delete_reason text
);
create index bids_auction_idx on public.bids(auction_id);
alter table public.bids enable row level security;
create policy "staff manage bids" on public.bids for all to authenticated using (public.is_staff()) with check (public.is_staff());
revoke all on public.bids from anon;
grant select, update on public.bids to authenticated;

create or replace function public.validate_bid() returns trigger language plpgsql as $$ begin return new; end $$;
create trigger bids_validate before insert on public.bids for each row execute function public.validate_bid();

create view public.public_bids as
  select id, auction_id, amount, bidder_label, created_at from public.bids where deleted_at is null;
grant select on public.public_bids to anon, authenticated;

create table public.auction_events (
  id bigserial primary key,
  event text not null,
  auction_id uuid,
  visitor_id text, device text, referrer text, path text,
  created_at timestamptz not null default now()
);
alter table public.auction_events enable row level security;
create policy "anyone logs events" on public.auction_events for insert to anon, authenticated with check (true);
grant insert on public.auction_events to anon, authenticated;
grant usage on sequence public.auction_events_id_seq to anon, authenticated;

-- Old code-path functions referenced (revoked) by later migrations.
create or replace function public.verify_bidder(p_code text) returns json language sql as $$ select json_build_object('ok',false) $$;
create or replace function public.remove_bidder_registration(p_bidder uuid) returns json language sql as $$ select json_build_object('ok',true) $$;

-- Main stock site (index.html / car.html)
create table public.cars (
  id uuid primary key default gen_random_uuid(),
  brand text, model text, grade text, year int, price numeric, mileage int,
  photos jsonb default '[]', status text default 'available', featured boolean default false,
  description text, created_at timestamptz default now()
);
alter table public.cars enable row level security;
create policy "public read cars" on public.cars for select to anon using (true);
grant select on public.cars to anon;
