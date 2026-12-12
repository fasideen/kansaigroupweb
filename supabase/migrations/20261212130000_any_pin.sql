-- Any 4-digit PIN is allowed (the owner asked to drop the 0000 / 1234 style restriction).
begin;
create or replace function public.kg_pin_ok(p text)
returns boolean language sql immutable set search_path = public as $$
  select coalesce(p, '') ~ '^\d{4}$';
$$;
revoke all on function public.kg_pin_ok(text) from public, anon, authenticated;
commit;
