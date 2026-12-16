// Today's exchange rates for the duty calculator: RM per 1 JPY, GBP and AUD.
// First choice is the Royal Malaysian Customs rate page, the rate Customs uses for duty.
// If that page is down or can't be read, Bank Negara's daily rates (BNM Open API) are used,
// and the answer says so. Vercel's edge cache keeps the answer for 6 hours, so neither
// source is asked more than a few times a day.
const CODES = ['JPY', 'GBP', 'AUD'];
const CUSTOMS = 'http://customsgc.gov.my/cgi-bin/exchange.cgi';
const BNM = 'https://api.bnm.gov.my/public/exchange-rate';
// Words the Customs page may use for each currency, besides its code.
const NAMES = { JPY: /JAPAN|YEN/, GBP: /POUND|STERLING|BRITAIN|UNITED KINGDOM/, AUD: /AUSTRALIA/ };

async function get(url, opts) {
  const r = await fetch(url, { ...opts, signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error(url + ' ' + r.status);
  return r;
}

// Bank Negara: rates come per unit (100 for JPY); the selling rate is what an importer pays for the currency.
async function fromBNM() {
  const r = await get(BNM, { headers: { Accept: 'application/vnd.BNM.API.v1+json' } });
  const body = await r.json();
  const out = {};
  let date = null;
  for (const row of body.data || []) {
    if (!CODES.includes(row.currency_code)) continue;
    const rate = row.rate || {};
    const v = Number(rate.selling_rate || rate.middle_rate) / (Number(row.unit) || 1);
    if (v > 0) out[row.currency_code] = v;
    date = date || rate.date || null;
  }
  return { ...out, date: date || (body.meta && body.meta.last_updated) || null };
}

// Customs: an old CGI page whose layout isn't documented. Read each currency's line and take the
// first number on it, divided by 100 when the line says the rate is per 100 units.
function parseCustoms(html) {
  // Each table row's cells sit on separate source lines, so flatten all whitespace first and then
  // start a new line at each row end.
  const text = html.replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/\s+/g, ' ')
    .replace(/<\/(tr|p|div|li)>|<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ');
  const lines = text.split('\n').map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const out = {};
  for (const c of CODES) {
    const line = lines.find(l => new RegExp('\\b' + c + '\\b').test(l.toUpperCase())) || lines.find(l => NAMES[c].test(l.toUpperCase()));
    if (!line) continue;
    const rest = line.toUpperCase().split(new RegExp('\\b' + c + '\\b|' + NAMES[c].source)).slice(1).join(' ') || line;
    const per100 = /\b100\b/.test(rest);
    const nums = (rest.match(/\d+\.\d+/g) || []).map(Number).filter(n => n > 0);
    if (nums.length) out[c] = per100 && nums[0] > 1 ? nums[0] / 100 : nums[0];
  }
  // The page reads "Effective Date: 14/12/2026 to 20/12/2026"; the date list above it must not be mistaken for it.
  const D = '(\\d{1,2}[./-]\\d{1,2}[./-]\\d{2,4})';
  const d = text.match(new RegExp('EFFECTIVE\\s*DATE\\s*:?\\s*' + D + '(?:\\s*(?:-|–|TO)\\s*' + D + ')?', 'i'))
    || text.match(new RegExp(D + '(?:\\s*(?:-|–|TO|HINGGA|SEHINGGA)\\s*' + D + ')?', 'i'));
  return { ...out, date: d ? (d[2] ? d[1] + ' – ' + d[2] : d[1]) : null };
}

// The page opens on the newest week it has, which is often next week's (Customs posts it early).
// Pick the week in force today in Malaysia and ask for that one; the page's form posts FileName.
function weekInForce(html, now = new Date()) {
  const today = new Date(now.getTime() + 8 * 3600e3).toISOString().slice(0, 10).replace(/-/g, '');
  const weeks = [...html.matchAll(/value='(KCFEX_(\d{8})_IMPORT)'/g)].map(m => ({ file: m[1], day: m[2] }))
    .filter(w => w.day <= today).sort((a, b) => a.day < b.day ? -1 : 1);
  return weeks.length ? weeks[weeks.length - 1].file : null;
}

async function fromCustoms() {
  const html = await (await get(CUSTOMS)).text();
  const file = weekInForce(html);
  const shown = (html.match(/EFFECTIVE\s*DATE\s*:?\s*(\d{2})\/(\d{2})\/(\d{4})/i) || []).slice(1);
  if (file && !(shown.length && file.includes(shown[2] + shown[1] + shown[0]))) {
    try {
      const r = await get(CUSTOMS, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'FileName=' + file });
      const week = parseCustoms(await r.text());
      if (week.JPY) return week;
    } catch (e) { /* fall back to the page as first shown */ }
  }
  return parseCustoms(html);
}

// A Customs figure is trusted only when it is within 10% of Bank Negara's (or plausible on its own
// when Bank Negara is down), so a misread page never reaches a visitor.
const RANGE = { JPY: [0.01, 0.08], GBP: [3, 10], AUD: [1.5, 5] };
const sane = (c, v, ref) => v > 0 && v >= RANGE[c][0] && v <= RANGE[c][1] && (!ref || Math.abs(v / ref - 1) <= 0.1);

async function rates() {
  const [cu, bn] = await Promise.allSettled([fromCustoms(), fromBNM()]);
  const c = cu.status === 'fulfilled' ? cu.value : {};
  const b = bn.status === 'fulfilled' ? bn.value : {};
  if (CODES.every(k => sane(k, c[k], b[k]))) return { source: 'customs', date: c.date, JPY: c.JPY, GBP: c.GBP, AUD: c.AUD };
  // Say why Customs wasn't used, so a failure can be traced from the live site.
  const why = cu.status === 'rejected' ? String(cu.reason && cu.reason.message || cu.reason).slice(0, 120)
    : 'customs figures failed the check: ' + JSON.stringify({ JPY: c.JPY, GBP: c.GBP, AUD: c.AUD });
  if (CODES.every(k => sane(k, b[k]))) return { source: 'bnm', date: b.date, JPY: b.JPY, GBP: b.GBP, AUD: b.AUD, customs_error: why };
  return null;
}

module.exports = async (req, res) => {
  // ?debug=customs shows what the Customs page returned to the server (no caching), to trace read failures.
  if (/[?&]debug=customs\b/.test(req.url || '')) {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    try {
      const r = await fetch(CUSTOMS, { signal: AbortSignal.timeout(8000) });
      const body = await r.text();
      return res.end(JSON.stringify({ status: r.status, type: r.headers.get('content-type'), length: body.length, start: body.slice(0, 1500), jpy: body.slice(Math.max(0, body.indexOf('JPY') - 300), body.indexOf('JPY') + 200) }));
    } catch (e) { return res.end(JSON.stringify({ error: String(e && e.message || e) })); }
  }
  let out = null;
  try { out = await rates(); } catch (e) { console.error(e); }
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  if (!out) {
    res.setHeader('Cache-Control', 'public, s-maxage=300');
    res.statusCode = 503;
    return res.end(JSON.stringify({ error: 'rates unavailable' }));
  }
  res.setHeader('Cache-Control', 'public, max-age=600, s-maxage=21600, stale-while-revalidate=86400');
  res.end(JSON.stringify(out));
};
module.exports.parseCustoms = parseCustoms;
module.exports.weekInForce = weekInForce;
module.exports.rates = rates;
