// Builds car and auction pages on the server, so Google and AI search (ChatGPT, Perplexity, Claude),
// which often read the page without running its scripts, see the car's name, price, facts and photos.
//
//   /cars/<slug>          stock car        (template car.html)
//   /auction/<slug>       Make an Offer    (template offer-car.html)
//   /live-auction/<slug>  Live Auction     (template auction-car.html)
//   /ms/… and /zh/…       the same pages in Bahasa Malaysia and Chinese
//
// vercel.json rewrites those paths here and forwards old ?id= links to them. The page's own script
// still loads and takes over (gallery, bidding, live updates); window.KG_ID tells it which record
// and window.KG_LANG which language.
const fs = require('fs');
const path = require('path');
const KGW = require('../kg-site-i18n.js');
const { KGURL, SITE, WA, DEALER, L, langOf, esc, json, rm, clip, fitTitle, when, sb, crumbs, alternates, langLinks, send, redirect, busy, keptQuery } = require('./_lib.js');

const FALLBACK_IMG = SITE + '/og-image.jpg';
const SECTIONS = { cars: 'car.html', auction: 'offer-car.html', 'live-auction': 'auction-car.html' };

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
// the <base> (so the template's relative links still work under /cars/…), hreflang links,
// structured data, and the record id and language for the page's script.
function head(html, m) {
  const lg = L(m.lang);
  html = html
    .replace(/<html lang="[^"]*">/i, `<html lang="${lg.html}">`)
    .replace(/<title[^>]*>[\s\S]*?<\/title>\s*/i, '')
    .replace(/<meta\b[^>]*\b(?:name|property)="(?:description|robots|keywords|og:type|og:title|og:description|og:url|og:image|og:image:alt|og:locale|og:site_name|twitter:card|twitter:title|twitter:description|twitter:image)"[^>]*>\s*/gi, '')
    .replace(/<link\b[^>]*\brel="(?:canonical|alternate)"[^>]*>\s*/gi, '');
  const alt = {}; ['en', 'bm', 'zh'].forEach(c => { alt[c] = m.pathFor(c); });
  const tags = [
    '<base href="/">',
    `<title id="pageTitle">${esc(m.title)}</title>`,
    `<meta id="metaDesc" name="description" content="${esc(m.desc)}">`,
    `<meta name="robots" content="${m.robots || 'index, follow, max-image-preview:large'}">`,
    `<link id="canonicalLink" rel="canonical" href="${esc(SITE + m.pathFor(m.lang))}">`,
    alternates(m.pathFor),
    `<meta property="og:type" content="product">`,
    `<meta property="og:site_name" content="Kansai Group Malaysia">`,
    `<meta property="og:locale" content="${{ en: 'en_MY', bm: 'ms_MY', zh: 'zh_MY' }[m.lang]}">`,
    `<meta id="ogUrl" property="og:url" content="${esc(SITE + m.pathFor(m.lang))}">`,
    `<meta id="ogTitleProp" property="og:title" content="${esc(m.title)}">`,
    `<meta id="ogDesc" property="og:description" content="${esc(m.desc)}">`,
    `<meta id="ogImage" property="og:image" content="${esc(m.image)}">`,
    `<meta property="og:image:alt" content="${esc(m.name)}">`,
    `<meta name="twitter:card" content="summary_large_image">`,
    `<meta id="twTitle" name="twitter:title" content="${esc(m.title)}">`,
    `<meta id="twDesc" name="twitter:description" content="${esc(m.desc)}">`,
    `<meta name="twitter:image" content="${esc(m.image)}">`,
    `<script type="application/ld+json" id="${m.ldId}">${json(m.ld)}</script>`,
    `<script>window.KG_ID=${json(m.id)};window.KG_LANG=${json(m.lang)};window.KG_ALT=${json(alt)};</script>`
  ].join('\n');
  return html.replace(/(<meta charset="[^"]*">)/i, '$1\n' + tags);
}

// ── Stock car (car.html) ──
function carPage(tpl, car, lang) {
  const T = (k, ...a) => KGW.t(lang, k, ...a);
  const pathFor = l => KGURL.car(car, l);
  const url = SITE + pathFor(lang);
  const fam = KGURL.of(car);
  const name = [car.year, fam.make || car.brand, KGURL.tidy(car.model)].filter(Boolean).join(' ');
  const photos = (car.photos || []).map(p => p && p.url).filter(Boolean);
  const image = photos[0] || FALLBACK_IMG;
  const priced = Number(car.price) > 0;
  const price = priced ? 'RM ' + rm(car.price) : T('price_request');
  const status = car.status || 'Available';
  const where = status === 'Stock in Japan' ? T('w_japan')
    : status === 'Incoming' ? T('w_incoming') + (car.eta ? T('w_eta', car.eta) : '')
    : T('w_ready');
  const bits = [car.engine && (/^\d+$/.test(String(car.engine)) ? car.engine + 'cc' : car.engine),
    Number(car.mileage) > 0 && rm(car.mileage) + ' km', car.grade && T('d_grade', car.grade), car.transmission].filter(Boolean);
  const title = fitTitle([`${name} ${status === 'Sold' ? '(' + T('t_sold') + ')' : T('t_recond')}`, price, T('t_city')]);
  const desc = clip(`${name} ${T('d_recond')}${bits.length ? ', ' + bits.join(', ') : ''}. ${price}. ${where}. ${T('d_tail')}`, 300);
  const availability = { Available: 'InStock', Reserved: 'LimitedAvailability', Sold: 'SoldOut', Incoming: 'PreOrder', 'Stock in Japan': 'PreOrder' }[status] || 'InStock';
  const ld = { '@context': 'https://schema.org', '@graph': [
    { '@type': 'Car', '@id': url + '#car', name, url, image: photos.slice(0, 8).length ? photos.slice(0, 8) : [image], description: desc,
      inLanguage: L(lang).html, brand: { '@type': 'Brand', name: fam.make || car.brand }, model: car.model,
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
    crumbs([['Kansai Group', SITE + '/'], [fam.make, SITE + KGURL.makeUrl(fam.makeSlug, lang)],
      [fam.make + ' ' + fam.model, SITE + KGURL.modelUrl(fam.makeSlug, fam.modelSlug, lang)], [name, url]])
  ] };

  let html = head(tpl, { title, desc, image, name, ld, ldId: 'carSchema', id: car.id, lang, pathFor });

  // Words in the template, in the page's language.
  html = html.replace(/(<(\w+)\b[^>]*\bdata-i18n="(\w+)"[^>]*>)[^<]*(<\/\2>)/g, (m0, open, tag, key, close) => open + esc(T(key)) + close);

  // Fill the same elements the page's script fills, so the first paint already shows the car.
  const statusClass = { Available: 'st-available', Reserved: 'st-reserved', Sold: 'st-sold', Incoming: 'st-incoming' }[status] || 'st-available';
  const statusLabel = { Available: T('st_available'), Reserved: T('st_reserved'), Sold: T('st_sold'), Incoming: T('st_incoming', car.eta || 'TBA'), 'Stock in Japan': T('st_japan') }[status] || status;
  const specs = [[car.engine, T('sp_engine')], [car.transmission, T('sp_trans')], [car.fuel, T('sp_fuel')], [car.seats ? T('sp_seats', car.seats) : null, T('sp_seating')],
    [car.drive, T('sp_drive')], [car.body_type, T('sp_body')], [car.grade ? T('grade_n', car.grade) : null, T('sp_cond')]].filter(s => s[0]);
  const specIcon = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 3"/></svg>';
  const waText = encodeURIComponent(T('wa_msg', `${car.brand} ${car.model}`, car.year, Number(car.price).toLocaleString()));
  const fill = (h, id, inner) => h.replace(new RegExp('(<(\\w+)\\b[^>]*\\bid="' + id + '"[^>]*>)[\\s\\S]*?(</\\2>)'), (m0, open, tag, close) => open + inner + close);

  html = html
    .replace('id="loadingScreen" class="loading-screen"', 'id="loadingScreen" class="loading-screen hidden"')
    .replace('<div id="carContent" class="hidden">', '<div id="carContent">')
    .replace(/<img src="" alt="" id="mainImg">/, `<img src="${esc(image)}" alt="${esc(name)}" id="mainImg">`)
    .replace(/<div class="info-status" id="infoStatus"><\/div>/, `<div class="info-status ${statusClass}" id="infoStatus"><span class="dot"></span>${esc(statusLabel)}</div>`)
    .replace(/id="waBtn" href="#"/, `id="waBtn" href="https://wa.me/${WA}?text=${waText}"`)
    .replace('<a id="bcBrand" href="/recond">', `<a id="bcBrand" href="${esc(KGURL.makeUrl(fam.makeSlug, lang))}">`)
    .replace('<a id="bcFamily" href="/recond">', `<a id="bcFamily" href="${esc(KGURL.modelUrl(fam.makeSlug, fam.modelSlug, lang))}">`)
    .replace('<a href="/recond" id="navModels"', `<a href="${KGURL.pre(lang)}/recond" id="navModels"`);
  if (car.featured) html = html.replace('class="gallery-badge hidden" id="featuredBadge"', 'class="gallery-badge" id="featuredBadge"');
  html = fill(html, 'langLinks', langLinks(pathFor, lang));
  html = fill(html, 'bcBrand', esc(fam.make));
  html = fill(html, 'bcFamily', esc(fam.model));
  html = fill(html, 'bcModel', esc(car.model));
  html = fill(html, 'infoMake', esc(car.brand));
  html = fill(html, 'infoModel', esc(car.model));
  html = fill(html, 'infoPrice', esc(Number(car.price).toLocaleString()));
  html = fill(html, 'gradeVal', esc(car.grade || '–'));
  html = fill(html, 'mileageVal', esc(status === 'Incoming' ? (car.eta || 'TBA') : Number(car.mileage || 0).toLocaleString()));
  html = fill(html, 'yearVal', esc(car.year));
  html = fill(html, 'galleryCount', photos.length ? '1 / ' + photos.length : '');
  html = fill(html, 'thumbStrip', photos.map((u, i) => `<div class="thumb${i ? '' : ' active'}" data-idx="${i}"><img src="${esc(u)}" alt="${esc(name)} ${i + 1}" loading="lazy"></div>`).join(''));
  html = fill(html, 'specsGrid', specs.map(([v, k]) => `<div class="spec-tile"><div class="st-icon">${specIcon}</div><div class="st-val rajdhani">${esc(v)}</div><div class="st-key">${esc(k)}</div></div>`).join(''));
  if (car.description) {
    html = html.replace('<div class="desc-box hidden" id="descBox"></div>', `<div class="desc-box" id="descBox">${esc(car.description).replace(/\n/g, '<br>')}</div>`);
  }
  return html;
}

// ── Auction car (offer-car.html / auction-car.html) ──
const AW = {
  en: { offer: 'Make an Offer auction', live: 'Live auction', final: 'Final bid RM {0}', ended: 'Auction ended', current: 'Current bid RM {0}', starts: 'Bidding starts at RM {0}',
    endedAt: 'Ended {0}', opens: 'Bidding opens {0}', ends: 'Ends {0} (Malaysia time)', t_offer: 'Auction', t_live: 'Live Auction', site: 'Kansai Group Malaysia',
    d_car: 'Japanese recond car', d_in: 'in Kuala Lumpur', crumb: 'Car Auction Malaysia',
    about: 'Imported directly from Japan by Kansai Group. The car is in Malaysia and can be viewed at 3 Towers, Jalan Ampang, Kuala Lumpur.', all: 'See all car auctions' },
  bm: { offer: 'Lelongan Tawaran', live: 'Lelongan Langsung', final: 'Bidaan akhir RM {0}', ended: 'Lelongan tamat', current: 'Bidaan semasa RM {0}', starts: 'Bidaan bermula RM {0}',
    endedAt: 'Tamat {0}', opens: 'Bidaan dibuka {0}', ends: 'Tamat {0} (waktu Malaysia)', t_offer: 'Lelongan', t_live: 'Lelongan Langsung', site: 'Kansai Group Malaysia',
    d_car: 'Kereta recond Jepun', d_in: 'di Kuala Lumpur', crumb: 'Lelong Kereta Malaysia',
    about: 'Diimport terus dari Jepun oleh Kansai Group. Kereta berada di Malaysia dan boleh dilihat di 3 Towers, Jalan Ampang, Kuala Lumpur.', all: 'Lihat semua lelongan kereta' },
  zh: { offer: '出价拍卖', live: '实时拍卖', final: '最终出价 RM {0}', ended: '拍卖已结束', current: '当前出价 RM {0}', starts: '起拍价 RM {0}',
    endedAt: '已于 {0} 结束', opens: '{0} 开始出价', ends: '{0} 结束（马来西亚时间）', t_offer: '拍卖', t_live: '实时拍卖', site: 'Kansai Group 马来西亚',
    d_car: '日本进口 recon 车', d_in: '吉隆坡', crumb: '马来西亚汽车拍卖',
    about: '由 Kansai Group 从日本直接进口。车辆已在马来西亚，可到吉隆坡 Jalan Ampang 3 Towers 看车。', all: '查看全部汽车拍卖' }
};
const FACT_LABELS = [['make', 'Make', 'Jenama', '品牌'], ['model', 'Model', 'Model', '型号'], ['year', 'Year', 'Tahun', '年份'], ['mileage', 'Mileage', 'Perbatuan', '里程'],
  ['engine', 'Engine', 'Enjin', '引擎'], ['transmission', 'Transmission', 'Transmisi', '变速箱'], ['drivetrain', 'Drivetrain', 'Pacuan', '驱动'], ['body', 'Body style', 'Jenis badan', '车身'],
  ['exterior', 'Exterior colour', 'Warna luar', '外观颜色'], ['interior', 'Interior', 'Dalaman', '内饰'], ['grade', 'Auction grade', 'Gred lelongan', '拍卖评级'],
  ['registration', 'Registration', 'Pendaftaran', '注册'], ['location', 'Location', 'Lokasi', '地点']];
const lines = v => Array.isArray(v) ? v.map(String).map(s => s.trim()).filter(Boolean)
  : String(v || '').split('\n').map(s => s.replace(/^\s*[-•*]\s*/, '').trim()).filter(Boolean);

function auctionPage(tpl, a, topBid, lang) {
  const W = AW[lang] || AW.en;
  const T = (k, ...x) => String(W[k]).replace(/\{(\d+)\}/g, (m, i) => x[i] != null ? x[i] : '');
  const pathFor = l => KGURL.auction(a, l);
  const url = SITE + pathFor(lang);
  const offer = a.mode === 'offer';
  const Ls = a.listing || {};
  const name = [a.year, KGURL.tidy(a.car_name)].filter(Boolean).join(' ');
  const photos = (a.photos || []).map(p => p && p.url).filter(Boolean);
  const image = photos[0] || FALLBACK_IMG;
  const price = Math.max(Number(topBid) || 0, Number(a.starting_price) || 0);
  const closed = a.status === 'closed' || (a.deadline && new Date(a.deadline).getTime() <= Date.now());
  const upcoming = !closed && a.starts_at && new Date(a.starts_at).getTime() > Date.now();
  const kind = offer ? T('offer') : T('live');
  const plain = clip(String(a.description || '').replace(/\s*•\s*/g, ', '), 400);
  const priceLine = closed ? (topBid ? T('final', rm(price)) : T('ended')) : (topBid ? T('current', rm(price)) : T('starts', rm(price)));
  const timing = closed ? (a.deadline ? T('endedAt', when(a.deadline, lang)) : '')
    : upcoming ? T('opens', when(a.starts_at, lang)) : a.deadline ? T('ends', when(a.deadline, lang)) : '';
  const title = fitTitle([`${name} ${offer ? T('t_offer') : T('t_live')}`, priceLine, T('site')]);
  const desc = clip(`${name}: ${T('d_car')}, ${kind.toLowerCase()} ${T('d_in')}. ${priceLine}. ${timing ? timing + '. ' : ''}${Ls.headline || a.specs || plain}`, 300);
  const facts = Object.assign({ year: a.year }, Ls.facts || {});
  const li = lang === 'bm' ? 2 : lang === 'zh' ? 3 : 1;
  const factRows = FACT_LABELS.filter(f => facts[f[0]]);
  const highlights = lines(Ls.highlights).length ? lines(Ls.highlights) : (String(a.description || '').includes('•') ? lines(String(a.description).split('•').slice(1).join('\n')) : []);
  const fam = KGURL.of(a);

  const ld = { '@context': 'https://schema.org', '@graph': [
    { '@type': 'Car', '@id': url + '#car', name, url, image: photos.slice(0, 8).length ? photos.slice(0, 8) : [image], inLanguage: L(lang).html,
      description: clip(Ls.headline || a.specs || plain || name, 1000), itemCondition: 'https://schema.org/UsedCondition',
      ...(/^\d{4}$/.test(String(a.year || '')) ? { vehicleModelDate: String(a.year) } : {}),
      ...(fam.make ? { brand: { '@type': 'Brand', name: fam.make } } : {}),
      ...(facts.model ? { model: String(facts.model) } : {}),
      offers: { '@type': 'Offer', url, price: String(price), priceCurrency: 'MYR', itemCondition: 'https://schema.org/UsedCondition',
        availability: closed ? 'https://schema.org/SoldOut' : 'https://schema.org/InStock',
        ...(a.deadline ? { priceValidUntil: new Date(a.deadline).toISOString().slice(0, 10) } : {}), seller: DEALER } },
    crumbs([['Kansai Group', SITE + '/'], [T('crumb'), SITE + '/auctions.html'], [name, url]])
  ] };

  let html = head(tpl, { title, desc, image, name, ld, ldId: offer ? 'ld-car' : 'ld-auction', id: a.id, lang, pathFor,
    robots: (!offer && closed) ? 'noindex, follow' : null });

  const modelLink = fam.modelSlug ? ` · <a href="${esc(KGURL.modelUrl(fam.makeSlug, fam.modelSlug, lang))}">${esc(fam.make + ' ' + fam.model)}</a>` : '';
  const article = `<style>.kg-ssr{max-width:1100px;margin:0 auto;padding:24px 20px 8px;font-family:Inter,sans-serif;color:#111827}.kg-ssr h1{font-family:'Bebas Neue',sans-serif;font-size:40px;letter-spacing:1px;line-height:1.05;margin:6px 0 8px}.kg-ssr .k{color:#E60012;font-weight:700;font-size:12px;letter-spacing:2px;text-transform:uppercase}.kg-ssr img{width:100%;max-width:760px;aspect-ratio:16/10;object-fit:cover;border-radius:12px;margin:12px 0}.kg-ssr .p{font-size:20px;font-weight:700}.kg-ssr dl{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:4px 24px;max-width:760px;margin:16px 0}.kg-ssr dt{color:#5B6472;font-size:12px;text-transform:uppercase;letter-spacing:1px}.kg-ssr dd{margin:0 0 8px;font-weight:600}.kg-ssr ul{margin:8px 0 16px 20px;max-width:760px}.kg-ssr p{max-width:760px;line-height:1.6;margin:8px 0}</style>
<article class="kg-ssr" id="kgSsr">
  <div class="k">${esc(kind)} · Kansai Group Malaysia</div>
  <h1>${esc(name)}</h1>
  ${Ls.headline ? `<p>${esc(Ls.headline)}</p>` : ''}
  <p class="p">${esc(priceLine)}</p>
  ${timing ? `<p>${esc(timing)}</p>` : ''}
  ${photos[0] ? `<img src="${esc(photos[0])}" alt="${esc(name)}" fetchpriority="high">` : ''}
  ${factRows.length ? `<dl>${factRows.map(f => `<div><dt>${esc(f[li])}</dt><dd>${esc(facts[f[0]])}</dd></div>`).join('')}</dl>` : ''}
  ${a.specs ? `<p>${esc(a.specs)}</p>` : ''}
  ${highlights.length ? `<ul>${highlights.slice(0, 20).map(h => `<li>${esc(h)}</li>`).join('')}</ul>` : (plain ? `<p>${esc(plain)}</p>` : '')}
  <p>${esc(T('about'))} <a href="/auctions.html">${esc(T('all'))}</a>${modelLink}</p>
</article>`;
  // The page's script replaces this container's content once it has loaded the live bids.
  html = offer
    ? html.replace('<div id="app"><div class="msg" id="loading">Loading…</div></div>', `<div id="app">${article}<div class="msg" id="loading"></div></div>`)
    : html.replace('<div class="loading" id="loading"></div>', `${article}<div class="loading" id="loading"></div>`);
  return html;
}

module.exports = async function handler(req, res) {
  const u = new URL(req.url, SITE);
  const section = u.searchParams.get('section');
  const lang = langOf(u.searchParams.get('lang'));
  const slugIn = String(u.searchParams.get('slug') || '').toLowerCase();
  const tplName = SECTIONS[section];
  const here = L(lang).path + '/' + section + '/' + slugIn;
  const qs = keptQuery(u);
  if (!tplName) return send(res, 404, 'Not found', 'no-store', 'text/plain');
  const key = KGURL.key(slugIn);

  try {
    const tpl = await template(tplName);
    const notFound = () => send(res, 404,
      tpl.replace(/(<meta charset="[^"]*">)/i, '$1\n<base href="/">\n<meta name="robots" content="noindex">'), 'public, s-maxage=60');
    if (!key) return notFound();

    if (section === 'cars') {
      const rows = await sb('cars?select=*&' + idFilter(key));
      const car = rows.find(c => KGURL.car(c, lang) === here) || rows[0];
      if (!car) return notFound();
      const canon = KGURL.car(car, lang);
      if (canon !== here) return redirect(res, canon + qs);
      return send(res, 200, carPage(tpl, car, lang), 'public, max-age=0, s-maxage=300, stale-while-revalidate=86400');
    }

    const rows = await sb('auctions?select=*&' + idFilter(key));
    const a = rows.find(r => KGURL.auction(r, lang) === here) || rows[0];
    if (!a) return notFound();
    const canon = KGURL.auction(a, lang);
    if (canon !== here) return redirect(res, canon + qs);
    const tplFor = await template(a.mode === 'offer' ? 'offer-car.html' : 'auction-car.html');
    let top = 0;
    try { const b = await sb('public_bids?select=amount&auction_id=eq.' + a.id + '&order=amount.desc&limit=1'); top = b[0] ? Number(b[0].amount) : 0; } catch (e) { /* price falls back to the starting price */ }
    return send(res, 200, auctionPage(tplFor, a, top, lang), 'public, max-age=0, s-maxage=30, stale-while-revalidate=600');
  } catch (err) {
    console.error('page render failed', section, slugIn, err);
    return busy(res);
  }
};
module.exports.carPage = carPage;
module.exports.auctionPage = auctionPage;
