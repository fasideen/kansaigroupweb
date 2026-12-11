-- Lets the auction pages measure how far each phone's clock is off, so every countdown
-- shows server time. The database remains the authority on when bids are accepted.
create or replace function public.server_now()
returns timestamptz language sql stable as $$ select clock_timestamp() $$;
grant execute on function public.server_now() to anon, authenticated;
notify pgrst, 'reload schema';
