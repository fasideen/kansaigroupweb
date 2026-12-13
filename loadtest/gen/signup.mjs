// Sign-up rush: N new buyers create accounts (name + number + PIN) at RATE per second,
// then each one taps "Join this auction" on the live car.
import { Pool } from 'undici';
import fs from 'node:fs';
const N = +(process.env.N || 3000), RATE = +(process.env.RATE || 5), LIVE = process.env.LIVE, PREFIX = process.env.PREFIX || '6012';
const pool = new Pool('http://127.0.0.1:3000', { connections: 128 });
const res = []; const T0 = Date.now();
async function rpc(name, args) {
  const t = performance.now();
  const r = await pool.request({ method: 'POST', path: '/rpc/' + name, headers: { 'content-type': 'application/json' }, body: JSON.stringify(args) });
  const txt = await r.body.text(); let d = null; try { d = JSON.parse(txt); } catch {}
  return { status: r.statusCode, d, ms: performance.now() - t };
}
const jobs = [];
for (let i = 0; i < N; i++) {
  jobs.push(new Promise(resolve => setTimeout(async () => {
    const phone = '0' + PREFIX.slice(2) + String(i).padStart(7, '0');
    const r = await rpc('account_register', { p_name: 'Signup Buyer ' + i, p_phone: phone, p_pin: String(1000 + (i % 9000)), p_terms: '2026-12-12-auction-2' });
    const row = { i, t: Date.now() - T0, ms: Math.round(r.ms), status: r.status, ok: r.status < 400 && r.d && r.d.ok, reason: r.status >= 400 ? r.d && r.d.message : (r.d && r.d.ok ? 'ok' : r.d && r.d.reason) };
    if (row.ok && LIVE) { const j = await rpc('auction_join', { p_token: r.d.token, p_auction: LIVE }); row.join = j.status < 400 ? 'ok' : j.d && j.d.message; row.joinMs = Math.round(j.ms); }
    res.push(row); resolve();
  }, (i / RATE) * 1000)));
}
await Promise.all(jobs);
fs.writeFileSync(process.env.OUT || 'signup.json', JSON.stringify(res));
const ok = res.filter(r => r.ok).length; const reasons = {};
res.forEach(r => reasons[r.reason] = (reasons[r.reason] || 0) + 1);
const ms = res.map(r => r.ms).sort((a, b) => a - b);
console.log(JSON.stringify({ n: N, ok, reasons, p50: ms[Math.floor(ms.length * .5)], p95: ms[Math.floor(ms.length * .95)], secs: (Date.now() - T0) / 1000 }, null, 1));
process.exit(0);
