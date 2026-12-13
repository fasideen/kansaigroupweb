// Builds car and auction pages on the server, so Google and AI search (ChatGPT, Perplexity, Claude),
// which often read the page without running its scripts, see the car's name, price, facts and photos.
//
//   /cars/<slug>          stock car        (template car.html)
//   /auction/<slug>       Make an Offer    (template offer-car.html)
//   /live-auction/<slug>  Live Auction     (template auction-car.html)
//
// vercel.json rewrites those paths here and forwards old ?id= links to them. The page's own script
// still loads and takes over (gallery, bidding, live updates); window.KG_ID tells it which record.
const fs = require('fs');
const path = require('path');
const KGURL = require('../kg-url.js');

const SUPABASE_URL = 'https://ieqflqzcurwfyxobprro.supabase.co';
// Public (publishable) key, the same one every page already ships; reads follow row-level security.
const SUPABASE_KEY = 'sb_publishable_G0uQ0UdiYw78SaDOcoKRbQ_CPm6r-t_';
const SITE = 'https://www.kansaigroup.my';
const FALLBACK_IMG = SITE + '/og-image.jpg';
const WA = '601151177026';
const DEALER = {
  '@type': 'AutoDealer', '@id': SITE + '/#dealer', name: 'Kansai Group Malaysia', url: SITE + '/',
  telephone: '+60 11-5117 7026',
  address: { '@type': 'PostalAddress', streetAddress: 'Unit T3-15-20, 15/F, Tower 3, 3 Towers, Jalan Ampang',
    addressLocality: 'Kuala Lumpur', postalCode: '50450', addressCountry: 'MY' }
};
const SECTIONS = { cars: 'car.html', auction: 'offer-car.html', 'live-auction': 'auction-car.html' };

const esc = s => s == null ? '' : String(s).replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
const json = o => JSON.stringify(o).replace(/</g, '\\u003c');
const rm = n => Number(n || 0).toLocaleString('en-MY', { maximumFractionDigits: 0 });
const clip = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1).replace(/\s+\S*$/, '') + '…' : s; };
// Page title: drop the least important trailing parts until it fits Google's ~70 characters.
const fitTitle = parts => { parts = parts.filter(Boolean); while (parts.length > 1 && parts.join(' | ').length > 70) parts.pop(); return clip(parts.join(' | '), 90); };
const when = d => new Date(d).toLocaleString('en-MY', { timeZone: 'Asia/Kuala_Lumpur', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });

async function sb(query) {
  const r = await fetch(SUPABASE_URL + '/rest/v1/' + query, { headers: { apikey: SUPABASE_KEY, Accept: 'application/json' } });
  if (!r.ok) throw new Error('Supabase ' + r.status + ' ' + (await r.text()).slice(0, 200));
  return r.json();
}
function idFilter(key) {
  return key.length === 36 ? 'id=eq.' + key
    : 'id=gte.' + key + '-0000-0000-0000-000000000000&id=lte.' + key + '-ffff-ffff-ffff-ffffffffffff';
}

const templates = {};
async function template(name) {
  if (templates[name]) return templates[name];
  let html;
  try { html = fs.readFileSync(path.join(process.cwd(), name), 'utf8'); }
  catch (e) { const r = await fetch(SITE + '/' + name); if (!r.ok) throw new Error('template ' + name + ' ' + r.status); html = await r.text(); }
  return (templates[name] = html);
}

// Replace the page's title, description, canonical, robots, Open Graph and Twitter tags, and add
// the <base> (so the template's relative links still work under /cars/…), structured data and id.
function head(html, m) {
  html = html
    .replace(/<title[^>]*>[\s\S]*?<\/title>\s*/i, '')
    .replace(/<meta\b[^>]*\b(?:name|property)="(?:description|robots|keywords|og:type|og:title|og:description|og:url|og:image|og:image:alt|og:locale|og:site_name|twitter:card|twitter:title|twitter:description|twitter:image)"[^>]*>\s*/gi, '')
    .replace(/<link\b[^>]*\brel="(?:canonical|alternate)"[^>]*>\s*/gi, '');
  const tags = [
    '<base href="/">',
    `<title id="pageTitle">${esc(m.title)}</title>`,
    `<meta id="metaDesc" name="description" content="${esc(m.desc)}">`,
    `<meta name="robots" content="${m.robots || 'index, follow, max-image-preview:large'}">`,
    `<link id="canonicalLink" rel="canonical" href="${esc(m.url)}">`,
    `<meta property="og:type" content="product">`,
    `<meta property="og:site_name" content="Kansai Group Malaysia">`,
    `<meta property="og:locale" content="en_MY">`,
    `<meta id="ogUrl" property="og:url" content="${esc(m.url)}">`,
    `<meta id="ogTitleProp" property="og:title" content="${esc(m.title)}">`,
    `<meta id="ogDesc" property="og:description" content="${esc(m.desc)}">`,
    `<meta id="ogImage" property="og:image" content="${esc(m.image)}">`,
    `<meta property="og:image:alt" content="${esc(m.name)}">`,
    `<meta name="twitter:card" content="summary_large_image">`,
    `<meta id="twTitle" name="twitter:title" content="${esc(m.title)}">`,
    `<meta id="twDesc" name="twitter:description" content="${esc(m.desc)}">`,
    `<meta name="twitter:image" content="${esc(m.image)}">`,
    `<script type="application/ld+json" id="${m.ldId}">${json(m.ld)}</script>`,
    `<script>window.KG_ID=${json(m.id)};</script>`
  ].join('\n');
  return html.replace(/(<meta charset="[^"]*">)/i, '$1\n' + tags);
}

function crumbs(items) {
  return { '@type': 'BreadcrumbList', itemListElement: items.map((it, i) => ({ '@type': 'ListItem', position: i + 1, name: it[0], item: it[1] })) };
}

// ── Stock car (car.html) ──
// "GR YARIS HIGH PERFORMANCE" → "GR Yaris High Performance": long all-capital words read as shouting in search results.
const tidy = s => String(s || '').replace(/\b[A-Z]{4,}\b/g, w => w[0] + w.slice(1).toLowerCase());

function carPage(tpl, car, url) {
  const name = [car.year, car.brand, tidy(car.model)].filter(Boolean).join(' ');
  const photos = (car.photos || []).map(p => p && p.url).filter(Boolean);
  const image = photos[0] || FALLBACK_IMG;
  const priced = Number(car.price) > 0;
  const price = priced ? 'RM ' + rm(car.price) : 'Price on request';
  const status = car.status || 'Available';
  const where = status === 'Stock in Japan' ? 'In Japan, ships to Malaysia in about 4–8 weeks'
    : status === 'Incoming' ? 'Arriving in Kuala Lumpur' + (car.eta ? ' (ETA ' + car.eta + ')' : '')
    : 'Ready stock in Kuala Lumpur';
  const bits = [car.engine && (/^\d+$/.test(String(car.engine)) ? car.engine + 'cc' : car.engine),
    Number(car.mileage) > 0 && rm(car.mileage) + ' km', car.grade && 'auction grade ' + car.grade, car.transmission].filter(Boolean);
  const title = fitTitle([`${name} ${status === 'Sold' ? '(Sold)' : 'Recond'}`, price, 'Kansai Group KL']);
  const desc = clip(`${name} Japanese recond${bits.length ? ', ' + bits.join(', ') : ''}. ${price}. ${where}. Original Japanese auction sheet, imported directly by Kansai Group.`, 300);
  const availability = { Available: 'InStock', Reserved: 'LimitedAvailability', Sold: 'SoldOut', Incoming: 'PreOrder', 'Stock in Japan': 'PreOrder' }[status] || 'InStock';
  const ld = { '@context': 'https://schema.org', '@graph': [
    { '@type': 'Car', '@id': url + '#car', name, url, image: photos.slice(0, 8).length ? photos.slice(0, 8) : [image], description: desc,
      brand: { '@type': 'Brand', name: car.brand }, model: car.model,
      ...(/^\d{4}$/.test(String(car.year || '')) ? { vehicleModelDate: String(car.year) } : {}),
      itemCondition: 'https://schema.org/UsedCondition',
      ...(Number(car.mileage) > 0 ? { mileageFromOdometer: { '@type': 'QuantitativeValue', value: Number(car.mileage), unitCode: 'KMT' } } : {}),
      ...(car.engine ? { vehicleEngine: { '@type': 'EngineSpecification', name: String(car.engine) } } : {}),
      ...(car.fuel ? { fuelType: car.fuel } : {}),
      ...(car.transmission ? { vehicleTransmission: car.transmission } : {}),
      ...(car.body_type ? { bodyType: car.body_type } : {}),
      ...(car.drive ? { driveWheelConfiguration: car.drive } : {}),
      ...(Number(car.seats) > 0 ? { seatingCapacity: Number(car.seats) } : {}),
      offers: { '@type': 'Offer', url, priceCurrency: 'MYR', ...(priced ? { price: Number(car.price) } : {}),
        availability: 'https://schema.org/' + availability, itemCondition: 'https://schema.org/UsedCondition', seller: DEALER } },
    crumbs([['Home', SITE + '/'], ['Stock', SITE + '/#stock'], [car.brand, SITE + '/find.html'], [name, url]])
  ] };

  let html = head(tpl, { title, desc, url, image, name, ld, ldId: 'carSchema', id: car.id });

  // Fill the same elements the page's script fills, so the first paint already shows the car.
  const statusClass = { Available: 'st-available', Reserved: 'st-reserved', Sold: 'st-sold', Incoming: 'st-incoming' }[status] || 'st-available';
  const statusLabel = { Available: 'Available Now', Reserved: 'Reserved', Sold: 'Sold', Incoming: 'Incoming · ETA ' + (car.eta || 'TBA') }[status] || status;
  const specs = [[car.engine, 'Engine'], [car.transmission, 'Transmission'], [car.fuel, 'Fuel'], [car.seats ? car.seats + ' Seats' : null, 'Seating'],
    [car.drive, 'Drive'], [car.body_type, 'Body Type'], [car.grade ? 'Grade ' + car.grade : null, 'Condition']].filter(s => s[0]);
  const specIcon = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 3"/></svg>';
  const waText = encodeURIComponent(`Hi Kansai Group, I'm interested in the ${car.brand} ${car.model} (${car.year}) listed at RM ${Number(car.price).toLocaleString()}. Could you share more details?`);
  const fill = (h, id, inner) => h.replace(new RegExp('(<(\\w+)\\b[^>]*\\bid="' + id + '"[^>]*>)[\\s\\S]*?(</\\2>)'), (m0, open, tag, close) => open + inner + close);

  html = html
    .replace('id="loadingScreen" class="loading-screen"', 'id="loadingScreen" class="loading-screen hidden"')
    .replace('<div id="carContent" class="hidden">', '<div id="carContent">')
    .replace(/<img src="" alt="" id="mainImg">/, `<img src="${esc(image)}" alt="${esc(name)}" id="mainImg">`)
    .replace(/<div class="info-status" id="infoStatus"><\/div>/, `<div class="info-status ${statusClass}" id="infoStatus"><span class="dot"></span>${esc(statusLabel)}</div>`)
    .replace(/id="waBtn" href="#"/, `id="waBtn" href="https://wa.me/${WA}?text=${waText}"`);
  if (car.featured) html = html.replace('class="gallery-badge hidden" id="featuredBadge"', 'class="gallery-badge" id="featuredBadge"');
  html = fill(html, 'bcBrand', esc(car.brand));
  html = fill(html, 'bcModel', esc(car.model));
  html = fill(html, 'infoMake', esc(car.brand));
  html = fill(html, 'infoModel', esc(car.model));
  html = fill(html, 'infoPrice', esc(Number(car.price).toLocaleString()));
  html = fill(html, 'gradeVal', esc(car.grade || '–'));
  html = fill(html, 'mileageVal', esc(status === 'Incoming' ? (car.eta || 'TBA') : Number(car.mileage || 0).toLocaleString()));
  html = fill(html, 'yearVal', esc(car.year));
  html = fill(html, 'galleryCount', photos.length ? '1 / ' + photos.length : '');
  html = fill(html, 'thumbStrip', photos.map((u, i) => `<div class="thumb${i ? '' : ' active'}" data-idx="${i}"><img src="${esc(u)}" alt="${esc(name)} photo ${i + 1}" loading="lazy"></div>`).join(''));
  html = fill(html, 'specsGrid', specs.map(([v, k]) => `<div class="spec-tile"><div class="st-icon">${specIcon}</div><div class="st-val rajdhani">${esc(v)}</div><div class="st-key">${k}</div></div>`).join(''));
  if (car.description) {
    html = html.replace('<div class="desc-box hidden" id="descBox"></div>', `<div class="desc-box" id="descBox">${esc(car.description).replace(/\n/g, '<br>')}</div>`);
  }
  return html;
}

// ── Auction car (offer-car.html / auction-car.html) ──
const FACT_LABELS = [['make', 'Make'], ['model', 'Model'], ['year', 'Year'], ['mileage', 'Mileage'], ['engine', 'Engine'],
  ['transmission', 'Transmission'], ['drivetrain', 'Drivetrain'], ['body', 'Body style'], ['exterior', 'Exterior colour'],
  ['interior', 'Interior'], ['grade', 'Auction grade'], ['registration', 'Registration'], ['location', 'Location']];
const lines = v => Array.isArray(v) ? v.map(String).map(s => s.trim()).filter(Boolean)
  : String(v || '').split('\n').map(s => s.replace(/^\s*[-•*]\s*/, '').trim()).filter(Boolean);

function auctionPage(tpl, a, topBid, url) {
  const offer = a.mode === 'offer';
  const L = a.listing || {};
  const name = [a.year, a.car_name].filter(Boolean).join(' ');
  const photos = (a.photos || []).map(p => p && p.url).filter(Boolean);
  const image = photos[0] || FALLBACK_IMG;
  const price = Math.max(Number(topBid) || 0, Number(a.starting_price) || 0);
  const closed = a.status === 'closed' || (a.deadline && new Date(a.deadline).getTime() <= Date.now());
  const upcoming = !closed && a.starts_at && new Date(a.starts_at).getTime() > Date.now();
  const kind = offer ? 'Make an Offer auction' : 'Live auction';
  const plain = clip(String(a.description || '').replace(/\s*•\s*/g, ', '), 400);
  const priceLine = closed ? (topBid ? 'Final bid RM ' + rm(price) : 'Auction ended')
    : (topBid ? 'Current bid RM ' + rm(price) : 'Bidding starts at RM ' + rm(price));
  const timing = closed ? 'Ended' + (a.deadline ? ' ' + when(a.deadline) : '')
    : upcoming ? 'Bidding opens ' + when(a.starts_at) : a.deadline ? 'Ends ' + when(a.deadline) + ' (Malaysia time)' : '';
  const title = fitTitle([`${name} ${offer ? 'Auction' : 'Live Auction'}`, priceLine, 'Kansai Group Malaysia']);
  const desc = clip(`${name} Japanese recond car, ${kind.toLowerCase()} in Kuala Lumpur. ${priceLine}. ${timing ? timing + '. ' : ''}${L.headline || a.specs || plain}`, 300);
  const facts = Object.assign({ year: a.year }, L.facts || {});
  const factRows = FACT_LABELS.filter(f => facts[f[0]]);
  const highlights = lines(L.highlights).length ? lines(L.highlights) : (String(a.description || '').includes('•') ? lines(String(a.description).split('•').slice(1).join('\n')) : []);

  const ld = { '@context': 'https://schema.org', '@graph': [
    { '@type': 'Car', '@id': url + '#car', name, url, image: photos.slice(0, 8).length ? photos.slice(0, 8) : [image],
      description: clip(L.headline || a.specs || plain || name, 1000), itemCondition: 'https://schema.org/UsedCondition',
      ...(/^\d{4}$/.test(String(a.year || '')) ? { vehicleModelDate: String(a.year) } : {}),
      ...(facts.make ? { brand: { '@type': 'Brand', name: String(facts.make) } } : {}),
      ...(facts.model ? { model: String(facts.model) } : {}),
      offers: { '@type': 'Offer', url, price: String(price), priceCurrency: 'MYR', itemCondition: 'https://schema.org/UsedCondition',
        availability: closed ? 'https://schema.org/SoldOut' : 'https://schema.org/InStock',
        ...(a.deadline ? { priceValidUntil: new Date(a.deadline).toISOString().slice(0, 10) } : {}), seller: DEALER } },
    crumbs([['Home', SITE + '/'], ['Car Auction Malaysia', SITE + '/auctions.html'], [name, url]])
  ] };

  let html = head(tpl, { title, desc, url, image, name, ld, ldId: offer ? 'ld-car' : 'ld-auction', id: a.id,
    robots: (!offer && closed) ? 'noindex, follow' : null });

  const article = `<style>.kg-ssr{max-width:1100px;margin:0 auto;padding:24px 20px 8px;font-family:Inter,sans-serif;color:#111827}.kg-ssr h1{font-family:'Bebas Neue',sans-serif;font-size:40px;letter-spacing:1px;line-height:1.05;margin:6px 0 8px}.kg-ssr .k{color:#E60012;font-weight:700;font-size:12px;letter-spacing:2px;text-transform:uppercase}.kg-ssr img{width:100%;max-width:760px;aspect-ratio:16/10;object-fit:cover;border-radius:12px;margin:12px 0}.kg-ssr .p{font-size:20px;font-weight:700}.kg-ssr dl{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:4px 24px;max-width:760px;margin:16px 0}.kg-ssr dt{color:#5B6472;font-size:12px;text-transform:uppercase;letter-spacing:1px}.kg-ssr dd{margin:0 0 8px;font-weight:600}.kg-ssr ul{margin:8px 0 16px 20px;max-width:760px}.kg-ssr p{max-width:760px;line-height:1.6;margin:8px 0}</style>
<article class="kg-ssr" id="kgSsr">
  <div class="k">${esc(kind)} · Kansai Group Malaysia</div>
  <h1>${esc(name)}</h1>
  ${L.headline ? `<p>${esc(L.headline)}</p>` : ''}
  <p class="p">${esc(priceLine)}</p>
  ${timing ? `<p>${esc(timing)}</p>` : ''}
  ${photos[0] ? `<img src="${esc(photos[0])}" alt="${esc(name)}" fetchpriority="high">` : ''}
  ${factRows.length ? `<dl>${factRows.map(f => `<div><dt>${f[1]}</dt><dd>${esc(facts[f[0]])}</dd></div>`).join('')}</dl>` : ''}
  ${a.specs ? `<p>${esc(a.specs)}</p>` : ''}
  ${highlights.length ? `<ul>${highlights.slice(0, 20).map(h => `<li>${esc(h)}</li>`).join('')}</ul>` : (plain ? `<p>${esc(plain)}</p>` : '')}
  <p>Imported directly from Japan by Kansai Group. The car is in Malaysia and can be viewed at 3 Towers, Jalan Ampang, Kuala Lumpur. <a href="/auctions.html">See all car auctions</a>.</p>
</article>`;
  // The page's script replaces this container's content once it has loaded the live bids.
  html = offer
    ? html.replace('<div id="app"><div class="msg" id="loading">Loading…</div></div>', `<div id="app">${article}<div class="msg" id="loading"></div></div>`)
    : html.replace('<div class="loading" id="loading"></div>', `${article}<div class="loading" id="loading"></div>`);
  return html;
}

function send(res, status, body, cache, type) {
  res.statusCode = status;
  res.setHeader('Content-Type', type || 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', cache);
  res.end(body);
}
function redirect(res, to) {
  res.statusCode = 301;
  res.setHeader('Location', to);
  res.setHeader('Cache-Control', 'public, max-age=3600, s-maxage=86400');
  res.end();
}

module.exports = async function handler(req, res) {
  const u = new URL(req.url, SITE);
  const section = u.searchParams.get('section');
  const slugIn = String(u.searchParams.get('slug') || '').toLowerCase();
  const tplName = SECTIONS[section];
  const keep = new URLSearchParams(u.search);
  ['section', 'slug', 'id'].forEach(k => keep.delete(k));
  const qs = keep.toString() ? '?' + keep.toString() : '';
  if (!tplName) return send(res, 404, 'Not found', 'no-store', 'text/plain');
  const key = KGURL.key(slugIn);

  try {
    const tpl = await template(tplName);
    const notFound = async () => send(res, 404,
      tpl.replace(/(<meta charset="[^"]*">)/i, '$1\n<base href="/">\n<meta name="robots" content="noindex">'), 'public, s-maxage=60');
    if (!key) return notFound();

    if (section === 'cars') {
      const rows = await sb('cars?select=*&' + idFilter(key));
      const car = rows.find(c => KGURL.car(c) === '/cars/' + slugIn) || rows[0];
      if (!car) return notFound();
      const canon = KGURL.car(car);
      if (canon !== '/cars/' + slugIn) return redirect(res, canon + qs);
      return send(res, 200, carPage(tpl, car, SITE + canon), 'public, max-age=0, s-maxage=300, stale-while-revalidate=86400');
    }

    const rows = await sb('auctions?select=*&' + idFilter(key));
    const a = rows.find(r => KGURL.auction(r) === '/' + section + '/' + slugIn) || rows[0];
    if (!a) return notFound();
    const canon = KGURL.auction(a);
    if (canon !== '/' + section + '/' + slugIn) return redirect(res, canon + qs);
    const tplFor = await template(a.mode === 'offer' ? 'offer-car.html' : 'auction-car.html');
    let top = 0;
    try { const b = await sb('public_bids?select=amount&auction_id=eq.' + a.id + '&order=amount.desc&limit=1'); top = b[0] ? Number(b[0].amount) : 0; } catch (e) { /* price falls back to the starting price */ }
    return send(res, 200, auctionPage(tplFor, a, top, SITE + canon), 'public, max-age=0, s-maxage=30, stale-while-revalidate=600');
  } catch (err) {
    console.error('page render failed', section, slugIn, err);
    res.setHeader('Retry-After', '60');
    return send(res, 503, '<!DOCTYPE html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Kansai Group</title><p style="font-family:sans-serif;padding:40px;text-align:center">This page is busy. Please <a href="">reload</a> in a moment, or <a href="https://wa.me/' + WA + '">WhatsApp Kansai Group</a>.</p>', 'no-store');
  }
};
module.exports.carPage = carPage;
module.exports.auctionPage = auctionPage;
