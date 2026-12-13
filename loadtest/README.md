# Load test kit (local copy only)

Never point this at the live site or the production Supabase project.

1. Postgres 16 on 127.0.0.1:5432: `createdb kansai`, then `sql/00_base.sql` (reconstructed base schema), every file in `../supabase/migrations` in order, `sql/10_seed.sql` (fake cars), `sql/20_buyers.sql` (3,000 fake buyers; writes `gen/tokens.json`).
2. PostgREST 12 with `pgrst.conf`. We pinned Postgres + PostgREST to 2 cores (`taskset -c 0,1`) and the generator to the other 2.
3. `cd gen && npm i undici@6 hdr-histogram-js`, then for example
   `LIVE=<live id> OFFERS=<offer ids> TOKENS=tokens.json STEPS=500,1000,2000,4000,7000,10000 STEP_SECS=90 DURATION=90 node gen.mjs`
   - `gen.mjs` follows the request pattern of auctions.html, auction-car.html and offer-car.html as of 13 Dec 2026.
   - `gen_fixed.mjs` is the same with the proposed page changes; `sql/30_fixes.sql` the proposed database changes.
   - `signup.mjs`: sign-up rush. `final.sh` / `final_cached.sh`: final minute of a live auction (`cache.mjs` is a 2-second shared cache stand-in).
4. `python3 analyze_final.py <name>` checks bid order, late bids and lost taps.

Results of the 13 Dec 2026 run are in `results/`.
