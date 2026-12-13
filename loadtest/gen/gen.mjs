// Load generator for the Kansai auction pages, run against a LOCAL copy only.
// Each simulated visitor follows the same request pattern as the real pages
// (auctions.html, auction-car.html, offer-car.html): same tables, same RPCs, same polling timers.
import { Pool } from 'undici';
import hdr from 'hdr-histogram-js';
import fs from 'node:fs';

const env = (k, d) => process.env[k] ?? d;
const API = env('API', 'http://127.0.0.1:3000');
const OUT = env('OUT', 'out.json');
const DURATION = +env('DURATION', 120);           // seconds after the last ramp step
const STEPS = env('STEPS', '100').split(',').map(Number); // total visitors per step
const STEP_SECS = +env('STEP_SECS', 60);
const BUYER_SHARE = +env('BUYER_SHARE', 0.3);
const MODE = env('MODE', 'browse');                // browse | final | signup
const LIVE = env('LIVE');                           // live auction id
const OFFERS = (env('OFFERS', '')).split(',').filter(Boolean);
const TOKENS = env('TOKENS') ? JSON.parse(fs.readFileSync(env('TOKENS'))) : [];
const BID_FROM = +env('BID_FROM', 0);              // ms epoch: buyers start bidding (final mode)
const BID_EVERY = +env('BID_EVERY', 8);            // seconds between a buyer's taps (average)
const TIMEOUT = +env('TIMEOUT', 30000);

const pool = new Pool(API, { connections: +env('CONNS', 256), pipelining: 1, keepAliveTimeout: 30000 });
const T0 = Date.now();
const sleep = ms => new Promise(r => setTimeout(r, ms));
const jitter = (ms, f = 0.2) => ms * (1 - f + Math.random() * 2 * f);
const pick = a => a[Math.floor(Math.random() * a.length)];

// ── metrics ──
const H = () => hdr.build({ lowestDiscernibleValue: 1, highestTrackableValue: 120000, numberOfSignificantValueDigits: 2 });
const byLabel = {}; const buckets = {}; const bidLog = []; const clockLog = [];
let active = 0, activeBuyers = 0;
function rec(label, ms, ok, status, bytes, msg) {
  const L = byLabel[label] ??= { n: 0, err: 0, bytes: 0, h: H(), codes: {}, msgs: {} };
  L.n++; L.bytes += bytes; L.h.recordValue(Math.max(1, Math.round(ms)));
  L.codes[status] = (L.codes[status] || 0) + 1;
  if (!ok) { L.err++; if (msg) L.msgs[msg] = (L.msgs[msg] || 0) + 1; }
  const b = Math.floor((Date.now() - T0) / 5000);
  const B = buckets[b] ??= { n: 0, err: 0, h: H(), active: 0, bytes: 0 };
  B.n++; if (!ok) B.err++; B.bytes += bytes; B.h.recordValue(Math.max(1, Math.round(ms))); B.active = active;
}
async function call(label, method, path, body) {
  const t = performance.now();
  try {
    const r = await pool.request({ method, path, headersTimeout: TIMEOUT, bodyTimeout: TIMEOUT,
      headers: { 'content-type': 'application/json', 'accept': 'application/json', 'prefer': 'count=none' },
      body: body ? JSON.stringify(body) : undefined });
    const txt = await r.body.text(); const ms = performance.now() - t;
    let data = null; try { data = txt ? JSON.parse(txt) : null; } catch {}
    const ok = r.statusCode < 400;
    let msg = ok ? null : (data && data.message) || ('HTTP ' + r.statusCode);
    if (msg && msg.length > 90) msg = msg.slice(0, 90);
    rec(label, ms, ok, r.statusCode, txt.length, msg);
    return { ok, status: r.statusCode, data, ms };
  } catch (e) {
    const ms = performance.now() - t; rec(label, ms, false, 'ERR', 0, e.code || e.name || 'network');
    return { ok: false, status: 0, data: null, ms, err: e.code || e.name };
  }
}
const get = (label, path) => call(label, 'GET', path);
const rpc = (name, args) => call('rpc:' + name, 'POST', '/rpc/' + name, args || {});
async function readAll(label, path) {   // auction-car / auctions pages: pages of 500 until an empty page
  const rows = [];
  for (let off = 0; ; ) {
    const r = await get(label, path + `&offset=${off}&limit=500`);
    if (!r.ok || !Array.isArray(r.data)) return null;
    if (!r.data.length) return rows;
    rows.push(...r.data); off += r.data.length;
    if (off > 50000) return rows;
  }
}

// ── visitor ──
class Visitor {
  constructor(id, buyer) { this.id = id; this.buyer = buyer; this.stop = false; this.vid = 'lt-' + id;
    this.token = buyer ? TOKENS[id % Math.max(1, TOKENS.length)] : null; this.clockOffset = 0; }
  async syncClock(n) {
    let best = null;
    for (let i = 0; i < n; i++) {
      const t0 = Date.now(); const r = await rpc('server_now'); const t1 = Date.now();
      if (!r.ok) break; const off = new Date(r.data).getTime() + (t1 - t0) / 2 - t1;
      if (!best || t1 - t0 < best.rtt) best = { rtt: t1 - t0, off };
    }
    if (best) { this.clockOffset = best.off; if (Math.random() < 0.05) clockLog.push({ t: Date.now() - T0, rtt: best.rtt, off: best.off }); }
  }
  track(event, auction, path) {
    return call('insert:auction_events', 'POST', '/auction_events', { event, auction_id: auction, visitor_id: this.vid,
      device: 'mobile', referrer: 'direct', path });
  }
  // auctions.html
  async listPage(until) {
    await this.syncClock(3);
    this.track('list_view', null, '/auctions.html');
    let nextClock = Date.now() + 60000;
    while (!this.stop && Date.now() < until) {
      const a = await readAll('list:auctions', '/auctions?select=*&order=created_at.desc,id');
      if (a) {
        await readAll('list:public_bids(all)', '/public_bids?select=id,auction_id,amount&order=id');
        const now = Date.now();
        const closed = a.filter(x => x.status === 'closed' || (x.deadline && new Date(x.deadline) <= now)).map(x => x.id);
        const offer = a.filter(x => x.mode === 'offer').map(x => x.id);
        await Promise.all([closed.length && rpc('auction_results', { p_ids: closed }), offer.length && rpc('offer_public_stats', { p_ids: offer })]);
      }
      if (Date.now() > nextClock) { nextClock += 60000; await this.syncClock(3); }
      await sleep(jitter(30000, 0.05));
    }
  }
  // auction-car.html (Live auction)
  async livePage(id, until) {
    await this.syncClock(3);
    const refresh = async () => {
      const [a, b] = await Promise.all([
        get('live:auction', `/auctions?select=*&id=eq.${id}`),
        readAll('live:public_bids', `/public_bids?select=*&auction_id=eq.${id}&order=amount.desc,id`)]);
      if (a.ok && b) { this.auction = a.data[0]; this.bids = b; }
    };
    await refresh();
    this.track('view', id, '/auction-car.html');
    const others = async () => {
      const a = await readAll('live:others_auctions', `/auctions?select=*&id=neq.${id}&order=created_at.desc,id`);
      if (a) { const ids = a.slice(0, 14).map(x => x.id); await readAll('live:others_bids', `/public_bids?select=id,auction_id,amount&auction_id=in.(${ids.join(',')})&order=id`); }
    };
    await Promise.all([rpc('auction_results', { p_ids: [id] }), others(), rpc('auction_public_stats'),
      this.token ? rpc('account_me', { p_token: this.token, p_auction: id }) : null]);
    let nextOthers = Date.now() + 30000, nextClock = Date.now() + 60000, nextBid = BID_FROM ? BID_FROM + Math.random() * BID_EVERY * 1000 : Infinity;
    const polls = [];
    // Poll every 5 s (setInterval: does not wait for the previous poll, but refreshPromise de-duplicates)
    let inflight = null;
    const timer = setInterval(() => { if (!inflight) inflight = refresh().finally(() => inflight = null); }, 5000 + Math.random() * 10);
    try {
      while (!this.stop && Date.now() < until) {
        await sleep(250);
        const now = Date.now();
        if (now > nextOthers) { nextOthers += 30000; others(); }
        if (now > nextClock) { nextClock += 60000; this.syncClock(3); }
        if (this.buyer && this.token && now >= nextBid && this.auction) {
          nextBid = now + jitter(BID_EVERY * 1000, 0.6);
          const top = (this.bids || []).reduce((m, b) => Math.max(m, +b.amount), 0);
          const price = Math.max(top, +this.auction.starting_price || 0);
          const amount = Math.ceil((price + 500) / 500) * 500 + pick([0, 0, 0, 500, 1500]); // +500 / +1k / +2k buttons
          const sent = Date.now();
          const r = await rpc('bid_with_session', { p_token: this.token, p_auction: id, p_amount: amount });
          bidLog.push({ v: this.id, amount, sent: sent - T0, ms: Math.round(r.ms), ok: r.ok, msg: r.ok ? null : (r.data && r.data.message) || r.err || r.status,
            seenTop: top, clientDeadlineLeft: this.auction.deadline ? new Date(this.auction.deadline).getTime() - (sent + this.clockOffset) : null });
          if (r.ok) refresh();
        }
      }
    } finally { clearInterval(timer); }
  }
  // offer-car.html (Make an offer)
  async offerPage(id, until) {
    await this.syncClock(1);
    const refresh = async () => {
      const [a, b] = await Promise.all([
        get('offer:auction', `/auctions?select=*&id=eq.${id}`),
        get('offer:public_bids', `/public_bids?select=id,amount,bidder_label,created_at&auction_id=eq.${id}&order=created_at.desc&limit=1000`),
        get('offer:public_comments', `/public_comments?select=id,parent_id,author_label,is_staff,body,created_at&auction_id=eq.${id}&order=created_at.desc&limit=500`),
        rpc('offer_public_stats', { p_ids: [id] })]);
      if (a.ok) this.auction = a.data[0]; if (b.ok) this.bids = b.data;
    };
    const more = async () => {
      const r = await get('offer:more_auctions', `/auctions?select=id,car_name,year,photos,starting_price,deadline,starts_at,status,mode&id=neq.${id}&order=created_at.desc&limit=60`);
      if (r.ok) { const ids = r.data.map(x => x.id); await get('offer:more_bids', `/public_bids?select=auction_id,amount&auction_id=in.(${ids.join(',')})&limit=5000`); }
    };
    await Promise.all([refresh(), this.token ? rpc('offer_me', { p_token: this.token, p_auction: id }) : null]);
    this.track('view', id, '/offer-car.html'); more();
    let nextMore = Date.now() + 20000, nextClock = Date.now() + 120000, nextBid = Date.now() + 20000 + Math.random() * 120000;
    while (!this.stop && Date.now() < until) {
      const left = this.auction && this.auction.deadline ? new Date(this.auction.deadline).getTime() - Date.now() : Infinity;
      await sleep(left < 6e5 && left > -6e4 ? 3000 : 12000);
      if (this.stop) break;
      await refresh(); if (this.token) await rpc('offer_me', { p_token: this.token, p_auction: id });
      const now = Date.now();
      if (now > nextMore) { nextMore += 20000; more(); }
      if (now > nextClock) { nextClock += 120000; this.syncClock(1); }
      // Buyers on an offer car: an occasional offer (a few per buyer per hour)
      if (this.buyer && this.token && now > nextBid && this.auction && MODE === 'browse') {
        nextBid = now + jitter(600000, 0.5);
        const top = (this.bids || []).reduce((m, b) => Math.max(m, +b.amount), 0);
        const p = Math.max(top, +this.auction.starting_price || 0);
        const step = p < 50000 ? 100 : p < 100000 ? 250 : p < 200000 ? 500 : 1000;
        await rpc('bid_with_session', { p_token: this.token, p_auction: id, p_amount: top ? p + step : p });
      }
    }
  }
  async run(endAt) {
    // Browsing visitors move between pages every 1-3 minutes; in "final" mode everyone stays on the live car.
    if (MODE === 'final') return this.livePage(LIVE, endAt);
    while (!this.stop && Date.now() < endAt) {
      const stay = Date.now() + jitter(120000, 0.5);
      const r = Math.random();
      const until = Math.min(stay, endAt);
      if (r < 0.35) await this.listPage(until);
      else if (r < 0.65 && LIVE) await this.livePage(LIVE, until);
      else await this.offerPage(pick(OFFERS), until);
    }
  }
}

// ── run ──
const visitors = [];
const totalSecs = STEPS.length * STEP_SECS + DURATION;
const endAt = T0 + totalSecs * 1000;
console.error(`mode=${MODE} steps=${STEPS} step=${STEP_SECS}s hold=${DURATION}s`);
(async () => {
  for (let s = 0; s < STEPS.length; s++) {
    const target = STEPS[s]; const add = target - visitors.length; const spread = Math.min(STEP_SECS * 1000 * 0.5, 30000);
    for (let i = 0; i < add; i++) {
      const id = visitors.length; const buyer = Math.random() < BUYER_SHARE;
      const v = new Visitor(id, buyer); visitors.push(v);
      setTimeout(() => { active++; if (buyer) activeBuyers++; v.run(endAt).catch(e => console.error(e)).finally(() => { active--; }); }, Math.random() * spread);
    }
    console.error(`t=${Math.round((Date.now() - T0) / 1000)}s step ${s + 1}: ${target} visitors`);
    await sleep(STEP_SECS * 1000);
  }
})();
const prog = setInterval(() => {
  const b = buckets[Math.floor((Date.now() - T0) / 5000) - 1];
  if (b) console.error(`t=${Math.round((Date.now() - T0) / 1000)}s active=${active} rps=${(b.n / 5).toFixed(0)} err=${b.err} p50=${b.h.getValueAtPercentile(50)} p95=${b.h.getValueAtPercentile(95)} MB/s=${(b.bytes / 5 / 1e6).toFixed(1)}`);
}, 10000);
setTimeout(async () => {
  visitors.forEach(v => v.stop = true); clearInterval(prog);
  await sleep(3000);
  const q = h => ({ p50: h.getValueAtPercentile(50), p95: h.getValueAtPercentile(95), p99: h.getValueAtPercentile(99), max: h.maxValue });
  const out = {
    mode: MODE, steps: STEPS, stepSecs: STEP_SECS, hold: DURATION, t0: T0,
    labels: Object.fromEntries(Object.entries(byLabel).map(([k, L]) => [k, { n: L.n, err: L.err, bytes: L.bytes, ...q(L.h), codes: L.codes, msgs: L.msgs }])),
    series: Object.entries(buckets).map(([k, B]) => ({ t: +k * 5, n: B.n, err: B.err, bytes: B.bytes, active: B.active, ...q(B.h) })),
    bids: bidLog, clock: clockLog,
  };
  fs.writeFileSync(OUT, JSON.stringify(out));
  console.error('wrote', OUT); process.exit(0);
}, totalSecs * 1000);
