// Stand-in for a CDN / edge cache in front of the public read API: GET responses are shared
// by everyone for TTL ms (one database request per URL per TTL). POSTs (bids, sign-in) pass through.
import http from 'node:http'; import { Pool } from 'undici';
const TTL = +(process.env.TTL || 2000); const up = new Pool('http://127.0.0.1:3000', { connections: 32 });
const cache = new Map(); let hits = 0, miss = 0;
http.createServer(async (req, res) => {
  let body = ''; for await (const c of req) body += c;
  const fwd = async () => { const r = await up.request({ method: req.method, path: req.url, headers: { 'content-type': 'application/json' }, body: body || undefined });
    return { status: r.statusCode, text: await r.body.text() }; };
  try {
    let out;
    if (req.method === 'GET' || (req.method === 'POST' && /^\/rpc\/(offer_public_stats|auction_results|auction_public_stats)$/.test(req.url))) {
      const k = req.url + body; let e = cache.get(k);
      if (!e || Date.now() - e.at > TTL) { miss++; e = { at: Date.now(), p: fwd() }; cache.set(k, e); } else hits++;
      out = await e.p;
    } else out = await fwd();
    res.writeHead(out.status, { 'content-type': 'application/json' }); res.end(out.text);
  } catch (e) { res.writeHead(502); res.end('{}'); }
}).listen(3001, '127.0.0.1');
setInterval(() => console.error(`hits=${hits} miss=${miss}`), 30000);
