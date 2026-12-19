// Make and model pages, built on the server from the live stock and auctions:
//   /recond                    every make and model we have
//   /recond/toyota             one make
//   /recond/toyota/alphard     one model family: stock, incoming, Japan stock, auctions, sold, guide, FAQ
//   /ms/recond/…, /zh/recond/… the same pages in Bahasa Malaysia and Chinese
// These are the pages that can rank for searches such as "Alphard recond price Malaysia".
const KGW = require('../kg-site-i18n.js');
const { KGURL, SITE, WA, DEALER, L, langOf, esc, json, rm, clip, sb, crumbs, alternates, langLinks, send, redirect, busy, keptQuery } = require('./_lib.js');

const W = {
  en: {
    home: 'Home', all: 'All makes & models', label: 'Japanese recond · Kansai Group',
    h_model: '{0} Recond for Sale in Malaysia', h_make: '{0} Recond Cars for Sale in Malaysia', h_hub: 'Japanese Recond Cars by Make & Model',
    t_model: '{0} Recond for Sale in Malaysia', t_make: '{0} Recond Cars Malaysia', t_hub: 'Japanese Recond Cars by Make & Model', t_site: 'Kansai Group',
    lead: 'Japanese recond {0} imported directly from Japan by Kansai Group, each with its original auction sheet. See what is ready in Kuala Lumpur, what is arriving, and what we can ship from Japan.',
    lead_hub: 'Every car Kansai Group has listed, by make and model. All imported directly from Japan with the original auction sheet, ready in Kuala Lumpur or shipped to order.',
    range: 'Prices for {0} at Kansai Group currently range from RM {1} to RM {2}.', one: 'The {0} we have listed now is RM {1}.',
    s_ready: 'Ready in Kuala Lumpur', s_incoming: 'Arriving soon', s_japan: 'In Japan, order now', s_auction: 'Up for auction', s_sold: 'Recently sold',
    k_ready: 'Ready in KL', k_from: 'From', k_years: 'Years', k_auction: 'In auction', models: 'Models',
    poa: 'Price on request', sold: 'Sold', eta: 'ETA {0}', japan: 'In Japan', bid_from: 'Bids from RM {0}', live: 'Live auction', offer: 'Make an Offer', cars: '{0} cars', car1: '1 car',
    g_title: 'Buying a recond {0}: what to check', g1h: 'Read the auction sheet', g1: 'The original Japanese auction sheet records the grade, mileage and any repairs. Check any sheet with our free tool.', g1l: 'Verify an auction sheet',
    g2h: 'Know the full cost', g2: 'Our prices include import duty and shipping. Registration is separate. Estimate duty for any car from Japan.', g2l: 'Duty calculator',
    g3h: 'Ready stock or order from Japan', g3: 'Cars in Kuala Lumpur can be viewed and driven now. Cars in Japan arrive in about 4 to 8 weeks.', g3l: 'Ask on WhatsApp',
    g4h: 'Set your own price', g4: 'In our auctions you bid what the car is worth to you, with the full listing and auction sheet in front of you.', g4l: 'See the auctions',
    faq: 'Questions', q1: 'How much is a recond {0} in Malaysia?', a1x: 'Prices include import duty and shipping; registration is separate.', a1none: 'We have no {0} priced on the site right now. Message us on WhatsApp for current prices from Japan.',
    q2: 'Can I order a {0} directly from Japan?', a2: 'Yes. Tell us the year, grade and colour you want on WhatsApp. We buy from Japan’s auction houses and ship to Malaysia, usually in 4 to 8 weeks.',
    q3: 'How do I know the mileage and condition are genuine?', a3: 'Every car comes with its original Japanese auction sheet, which records the grade, mileage and any damage found at auction. You can check a sheet with our Verify Auction Sheet tool.',
    cta: 'Looking for a {0}?', cta_sub: 'Tell us the year, grade and budget. We’ll show you what is in stock or find one in Japan.', cta_btn: 'WhatsApp us',
    wa: 'Hi Kansai Group, I am looking for a {0}.', none: 'No cars listed for this model right now.', nav_auction: 'Auctions'
  },
  bm: {
    home: 'Utama', all: 'Semua jenama & model', label: 'Recond Jepun · Kansai Group',
    h_model: '{0} Recond Untuk Dijual di Malaysia', h_make: 'Kereta Recond {0} Untuk Dijual di Malaysia', h_hub: 'Kereta Recond Jepun Mengikut Jenama & Model',
    t_model: '{0} Recond Untuk Dijual di Malaysia', t_make: 'Kereta Recond {0} Malaysia', t_hub: 'Kereta Recond Jepun Mengikut Jenama & Model', t_site: 'Kansai Group',
    lead: '{0} recond Jepun yang diimport terus dari Jepun oleh Kansai Group, setiap satu dengan helaian lelongan asal. Lihat stok sedia di Kuala Lumpur, yang akan tiba, dan yang boleh dihantar dari Jepun.',
    lead_hub: 'Semua kereta Kansai Group mengikut jenama dan model. Semuanya diimport terus dari Jepun dengan helaian lelongan asal, sedia di Kuala Lumpur atau dihantar mengikut tempahan.',
    range: 'Harga {0} di Kansai Group kini antara RM {1} hingga RM {2}.', one: '{0} yang kami iklankan sekarang berharga RM {1}.',
    s_ready: 'Sedia di Kuala Lumpur', s_incoming: 'Akan tiba', s_japan: 'Di Jepun, tempah sekarang', s_auction: 'Dalam lelongan', s_sold: 'Baru dijual',
    k_ready: 'Sedia di KL', k_from: 'Dari', k_years: 'Tahun', k_auction: 'Dalam lelongan', models: 'Model',
    poa: 'Harga atas permintaan', sold: 'Telah dijual', eta: 'ETA {0}', japan: 'Di Jepun', bid_from: 'Bidaan dari RM {0}', live: 'Lelongan langsung', offer: 'Lelongan Tawaran', cars: '{0} kereta', car1: '1 kereta',
    g_title: 'Membeli {0} recond: apa yang perlu disemak', g1h: 'Baca helaian lelongan', g1: 'Helaian lelongan Jepun asal mencatat gred, perbatuan dan sebarang pembaikan. Semak mana-mana helaian dengan alat percuma kami.', g1l: 'Semak helaian lelongan',
    g2h: 'Ketahui kos penuh', g2: 'Harga kami termasuk duti import dan penghantaran. Pendaftaran berasingan. Anggar duti untuk mana-mana kereta dari Jepun.', g2l: 'Kalkulator duti',
    g3h: 'Stok sedia atau tempah dari Jepun', g3: 'Kereta di Kuala Lumpur boleh dilihat dan dipandu uji sekarang. Kereta di Jepun tiba dalam kira-kira 4 hingga 8 minggu.', g3l: 'Tanya di WhatsApp',
    g4h: 'Tetapkan harga anda sendiri', g4: 'Dalam lelongan kami, anda bida mengikut nilai kereta bagi anda, dengan iklan penuh dan helaian lelongan di depan mata.', g4l: 'Lihat lelongan',
    faq: 'Soalan', q1: 'Berapa harga {0} recond di Malaysia?', a1x: 'Harga termasuk duti import dan penghantaran; pendaftaran berasingan.', a1none: 'Tiada {0} berharga di laman ini sekarang. Hubungi kami di WhatsApp untuk harga terkini dari Jepun.',
    q2: 'Bolehkah saya tempah {0} terus dari Jepun?', a2: 'Boleh. Beritahu kami tahun, gred dan warna yang anda mahu di WhatsApp. Kami membeli dari rumah lelongan Jepun dan menghantar ke Malaysia, biasanya dalam 4 hingga 8 minggu.',
    q3: 'Bagaimana saya tahu perbatuan dan keadaannya tulen?', a3: 'Setiap kereta disertakan helaian lelongan Jepun asal, yang mencatat gred, perbatuan dan sebarang kerosakan semasa lelongan. Anda boleh menyemak helaian dengan alat Semak Helaian Lelongan kami.',
    cta: 'Mencari {0}?', cta_sub: 'Beritahu kami tahun, gred dan bajet. Kami tunjukkan stok yang ada atau carikan dari Jepun.', cta_btn: 'WhatsApp kami',
    wa: 'Hai Kansai Group, saya mencari {0}.', none: 'Tiada kereta untuk model ini sekarang.', nav_auction: 'Lelongan'
  },
  zh: {
    home: '首页', all: '全部品牌与车型', label: '日本进口 recon 车 · Kansai Group',
    h_model: '马来西亚 {0} 日本进口 Recon 车出售', h_make: '马来西亚 {0} 日本进口 Recon 车出售', h_hub: '按品牌和车型浏览日本进口 Recon 车',
    t_model: '{0} Recon 车出售 马来西亚', t_make: '{0} Recon 车 马来西亚', t_hub: '日本进口 Recon 车 品牌与车型', t_site: 'Kansai Group',
    lead: '由 Kansai Group 从日本直接进口的 {0} recon 车，每辆附日本原版拍卖评级表。查看吉隆坡现货、即将到货的车辆，以及可从日本订购的车辆。',
    lead_hub: 'Kansai Group 全部车辆，按品牌和车型分类。全部从日本直接进口并附原版拍卖评级表，吉隆坡现货或按订单运送。',
    range: 'Kansai Group 的 {0} 目前价格介于 RM {1} 至 RM {2}。', one: '我们目前在售的 {0} 价格为 RM {1}。',
    s_ready: '吉隆坡现货', s_incoming: '即将到货', s_japan: '车在日本，可预订', s_auction: '拍卖中', s_sold: '最近售出',
    k_ready: '吉隆坡现货', k_from: '起价', k_years: '年份', k_auction: '拍卖中', models: '车型',
    poa: '价格面议', sold: '已售出', eta: '预计 {0}', japan: '车在日本', bid_from: '起拍 RM {0}', live: '实时拍卖', offer: '出价拍卖', cars: '{0} 辆', car1: '1 辆',
    g_title: '购买 {0} recon 车要注意什么', g1h: '查看拍卖评级表', g1: '日本原版拍卖评级表记录了评级、里程和维修情况。可用我们的免费工具查询任何评级表。', g1l: '查询拍卖评级表',
    g2h: '了解全部费用', g2: '我们的价格已包含进口税和运费，注册费另计。可估算任何日本车的关税。', g2l: '关税计算器',
    g3h: '现货还是从日本订购', g3: '吉隆坡现货可立即看车和试驾。日本的车辆约 4 至 8 周运抵。', g3l: 'WhatsApp 咨询',
    g4h: '自己定价', g4: '在我们的拍卖中，您可查看完整资料和拍卖评级表，按您认为合理的价格出价。', g4l: '查看拍卖',
    faq: '常见问题', q1: '马来西亚 {0} recon 车多少钱？', a1x: '价格已包含进口税和运费，注册费另计。', a1none: '网站目前没有标价的 {0}。请通过 WhatsApp 联系我们获取日本最新价格。',
    q2: '可以直接从日本订购 {0} 吗？', a2: '可以。在 WhatsApp 告诉我们您想要的年份、评级和颜色。我们从日本拍卖场购车并运到马来西亚，通常需要 4 至 8 周。',
    q3: '如何确认里程和车况是真实的？', a3: '每辆车都附日本原版拍卖评级表，记录拍卖时的评级、里程和任何损伤。您可以用我们的拍卖评级表查询工具核对。',
    cta: '在找 {0} 吗？', cta_sub: '告诉我们年份、评级和预算，我们会为您介绍现货或从日本寻车。', cta_btn: 'WhatsApp 联系我们',
    wa: '您好 Kansai Group，我在找 {0}。', none: '此车型目前没有车辆。', nav_auction: '拍卖'
  }
};
const SITE_W = KGW.words;
const STATUS_ORDER = { Available: 0, Reserved: 1, Incoming: 2, 'Stock in Japan': 3, Sold: 4 };

function tx(lang, k, ...a) { const v = (W[lang] && W[lang][k] != null) ? W[lang][k] : W.en[k]; return String(v).replace(/\{(\d+)\}/g, (m, i) => a[i] != null ? a[i] : ''); }

async function load() {
  const [cars, auctions] = await Promise.all([
    sb('cars?select=id,brand,model,year,price,status,mileage,grade,photos,eta,created_at&order=created_at.desc'),
    sb('auctions?select=id,car_name,year,mode,status,deadline,starts_at,starting_price,photos,listing,created_at&order=created_at.desc')
  ]);
  const now = Date.now();
  const open = auctions.filter(a => !(a.status === 'closed' || (a.deadline && new Date(a.deadline).getTime() <= now)));
  const items = cars.map(c => ({ kind: 'car', x: c, f: KGURL.of(c) }))
    .concat(open.map(a => ({ kind: 'auction', x: a, f: KGURL.of(a) })))
    .filter(i => i.f.makeSlug);
  return items;
}
// make slug → { name, models: { model slug → { name, items } }, items }
function group(items) {
  const makes = {};
  items.forEach(i => {
    const m = makes[i.f.makeSlug] || (makes[i.f.makeSlug] = { slug: i.f.makeSlug, name: i.f.make, models: {}, items: [] });
    m.items.push(i);
    if (!i.f.modelSlug) return;
    const md = m.models[i.f.modelSlug] || (m.models[i.f.modelSlug] = { slug: i.f.modelSlug, name: i.f.model, items: [] });
    md.items.push(i);
  });
  return makes;
}
const countText = (lang, n) => n === 1 ? tx(lang, 'car1') : tx(lang, 'cars', n);

function card(i, lang) {
  const c = i.x;
  const ph = (c.photos || []).map(p => p && p.url).filter(Boolean)[0];
  if (i.kind === 'auction') {
    const name = [c.year, c.car_name].filter(Boolean).join(' ');
    return `<a class="card" href="${esc(KGURL.auction(c, lang))}"><div class="im">${ph ? `<img src="${esc(ph)}" alt="${esc(name)}" loading="lazy">` : ''}<span class="tag au">${esc(c.mode === 'offer' ? tx(lang, 'offer') : tx(lang, 'live'))}</span></div>
      <div class="bd"><div class="nm">${esc(name)}</div><div class="pr">${esc(tx(lang, 'bid_from', rm(c.starting_price)))}</div></div></a>`;
  }
  const name = [c.year, i.f.make, KGURL.tidy(c.model)].filter(Boolean).join(' ');
  const T = k => KGW.t(lang, k);
  const tag = c.status === 'Sold' ? `<span class="tag sold">${esc(tx(lang, 'sold'))}</span>`
    : c.status === 'Incoming' ? `<span class="tag in">${esc(tx(lang, 'eta', c.eta || 'TBA'))}</span>`
    : c.status === 'Stock in Japan' ? `<span class="tag jp">${esc(tx(lang, 'japan'))}</span>`
    : c.status === 'Reserved' ? `<span class="tag in">${esc(T('st_reserved'))}</span>` : '';
  const meta = [Number(c.mileage) > 0 && rm(c.mileage) + ' km', c.grade && KGW.t(lang, 'grade_n', c.grade)].filter(Boolean).join(' · ');
  const price = c.status === 'Sold' ? '' : Number(c.price) > 0 ? 'RM ' + rm(c.price) : tx(lang, 'poa');
  return `<a class="card" href="${esc(KGURL.car(c, lang))}"><div class="im">${ph ? `<img src="${esc(ph)}" alt="${esc(name)}" loading="lazy">` : ''}${tag}</div>
    <div class="bd"><div class="nm">${esc(name)}</div>${meta ? `<div class="mt">${esc(meta)}</div>` : ''}${price ? `<div class="pr">${esc(price)}</div>` : ''}</div></a>`;
}
function sections(items, lang) {
  const sort = (a, b) => (STATUS_ORDER[a.x.status] ?? 0) - (STATUS_ORDER[b.x.status] ?? 0) || String(b.x.created_at).localeCompare(String(a.x.created_at));
  const cars = items.filter(i => i.kind === 'car').sort(sort);
  const groups = [
    ['s_ready', cars.filter(i => i.x.status === 'Available' || i.x.status === 'Reserved' || !STATUS_ORDER.hasOwnProperty(i.x.status))],
    ['s_incoming', cars.filter(i => i.x.status === 'Incoming')],
    ['s_japan', cars.filter(i => i.x.status === 'Stock in Japan')],
    ['s_auction', items.filter(i => i.kind === 'auction')],
    ['s_sold', cars.filter(i => i.x.status === 'Sold').slice(0, 8)]
  ].filter(g => g[1].length);
  if (!groups.length) return `<p class="none">${esc(tx(lang, 'none'))}</p>`;
  return groups.map(g => `<section class="grp"><h2>${esc(tx(lang, g[0]))} <small>${g[1].length}</small></h2><div class="grid">${g[1].map(i => card(i, lang)).join('')}</div></section>`).join('');
}
function stats(items, lang) {
  const cars = items.filter(i => i.kind === 'car');
  const forSale = cars.filter(i => i.x.status !== 'Sold' && Number(i.x.price) > 0).map(i => Number(i.x.price));
  const years = cars.map(i => Number(i.x.year)).filter(y => y > 1950);
  const ready = cars.filter(i => i.x.status === 'Available' || i.x.status === 'Reserved').length;
  const auc = items.filter(i => i.kind === 'auction').length;
  return { min: forSale.length ? Math.min(...forSale) : 0, max: forSale.length ? Math.max(...forSale) : 0, n: forSale.length,
    y1: years.length ? Math.min(...years) : 0, y2: years.length ? Math.max(...years) : 0, ready, auc };
}
function priceSentence(st, name, lang) {
  if (!st.n) return '';
  return st.min === st.max ? tx(lang, 'one', name, rm(st.min)) : tx(lang, 'range', name, rm(st.min), rm(st.max));
}

const CSS = `*{box-sizing:border-box;margin:0;padding:0}body{font-family:Inter,system-ui,sans-serif;color:#111827;background:#F8F9FA;-webkit-font-smoothing:antialiased}a{color:inherit;text-decoration:none}
nav{position:sticky;top:0;z-index:10;background:rgba(255,255,255,.96);backdrop-filter:blur(10px);border-bottom:1px solid #E5E7EB;display:flex;align-items:center;gap:20px;padding:0 24px;height:64px}
.logo{display:flex;align-items:center;gap:10px}.mark{width:36px;height:36px;background:#E60012;clip-path:polygon(50% 0,100% 25%,100% 75%,50% 100%,0 75%,0 25%);display:flex;align-items:center;justify-content:center;color:#fff;font:700 14px 'Bebas Neue',sans-serif;letter-spacing:1px}
.lt{font:20px 'Bebas Neue',sans-serif;letter-spacing:2px}.nl{display:flex;gap:22px;margin-left:12px}.nl a{font-size:12px;letter-spacing:1.4px;text-transform:uppercase;font-weight:600;color:#6B7280}.nl a:hover{color:#E60012}
.langs{display:flex;gap:2px;margin-left:auto;font-size:12px;font-weight:600}.langs a{padding:6px 8px;border-radius:4px;color:#6B7280}.langs a.on{background:#111827;color:#fff}
.cta-n{background:#E60012;color:#fff;padding:9px 18px;border-radius:4px;font:700 13px Rajdhani,sans-serif;letter-spacing:1.5px;text-transform:uppercase}
.wrap{max-width:1180px;margin:0 auto;padding:0 24px}.bc{font-size:13px;color:#6B7280;padding:20px 0 0}.bc a:hover{color:#E60012}.bc span{margin:0 8px;color:#D1D5DB}
.hero{padding:22px 0 8px}.lbl{color:#E60012;font-weight:700;font-size:12px;letter-spacing:2px;text-transform:uppercase}
h1{font:400 clamp(34px,5vw,56px)/1.02 'Bebas Neue',sans-serif;letter-spacing:1px;margin:10px 0 14px}.lead{max-width:760px;color:#374151;font-size:17px;line-height:1.6}.lead+.lead{margin-top:8px}
.stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;margin:24px 0 8px;max-width:820px}.st{background:#111827;color:#fff;border-radius:10px;padding:14px 16px}.st b{display:block;font:400 28px 'Bebas Neue',sans-serif;letter-spacing:1px;color:#C8A23C}.st span{font-size:11px;letter-spacing:1.5px;text-transform:uppercase;color:#9CA3AF}
.chips{display:flex;flex-wrap:wrap;gap:8px;margin:18px 0 4px}.chip{border:1px solid #E5E7EB;background:#fff;border-radius:999px;padding:8px 14px;font-size:14px;font-weight:600}.chip small{color:#6B7280;font-weight:500;margin-left:6px}.chip:hover{border-color:#E60012;color:#E60012}
.grp{margin:34px 0 0}.grp h2,.guide h2,.faq h2{font:400 30px 'Bebas Neue',sans-serif;letter-spacing:1px;margin-bottom:14px}.grp h2 small{font:600 14px Inter,sans-serif;color:#6B7280;margin-left:6px}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:16px}.card{background:#fff;border:1px solid #E5E7EB;border-radius:10px;overflow:hidden;transition:box-shadow .2s}.card:hover{box-shadow:0 10px 30px rgba(17,24,39,.1)}
.im{position:relative;aspect-ratio:16/10;background:#E5E7EB}.im img{width:100%;height:100%;object-fit:cover;display:block}.tag{position:absolute;left:10px;top:10px;background:#111827;color:#fff;font-size:11px;font-weight:700;letter-spacing:1px;text-transform:uppercase;padding:4px 8px;border-radius:4px}.tag.sold{background:#6B7280}.tag.jp{background:#fff;color:#111827}.tag.au{background:#C8A23C}.tag.in{background:#2563EB}
.bd{padding:12px 14px 14px}.nm{font:600 17px/1.25 Rajdhani,sans-serif;text-transform:uppercase}.mt{font-size:13px;color:#6B7280;margin-top:4px}.pr{font:400 24px 'Bebas Neue',sans-serif;letter-spacing:1px;margin-top:8px}
.guide{margin:44px 0 0}.gg{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:14px}.g{background:#fff;border:1px solid #E5E7EB;border-radius:10px;padding:18px}.g h3{font-size:16px;margin-bottom:6px}.g p{font-size:14px;color:#4B5563;line-height:1.55}.g a{display:inline-block;margin-top:10px;color:#E60012;font-weight:600;font-size:14px}
.faq{margin:44px 0 0;max-width:820px}.faq details{background:#fff;border:1px solid #E5E7EB;border-radius:10px;padding:14px 18px;margin-bottom:10px}.faq summary{font-weight:600;cursor:pointer}.faq p{margin-top:8px;color:#4B5563;line-height:1.6}
.cta{margin:44px 0;background:#111827;color:#fff;border-radius:14px;padding:28px;display:flex;align-items:center;justify-content:space-between;gap:20px;flex-wrap:wrap}.cta h2{font:400 32px 'Bebas Neue',sans-serif;letter-spacing:1px}.cta p{color:#D1D5DB;margin-top:4px}.cta a{background:#25D366;color:#fff;padding:13px 22px;border-radius:6px;font-weight:700}
.makes{display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:14px;margin-top:24px}.mk{background:#fff;border:1px solid #E5E7EB;border-radius:10px;padding:18px}.mk h2{font:400 28px 'Bebas Neue',sans-serif;letter-spacing:1px}.mk h2 a:hover{color:#E60012}.mk .chips{margin-top:10px}
.none{color:#6B7280;margin:30px 0}footer{background:#111827;color:#9CA3AF;font-size:13px;text-align:center;padding:28px 20px;line-height:1.7}
@media(max-width:860px){.nl{display:none}.stats{grid-template-columns:repeat(2,minmax(0,1fr))}nav{gap:10px;padding:0 14px}.lt{display:none}.cta-n{padding:8px 12px}}`;

function page({ lang, pathFor, title, desc, h1, label, bc, body, ld, robots }) {
  const lg = L(lang), S = k => KGW.t(lang, k);
  return `<!DOCTYPE html>
<html lang="${lg.html}">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<style id="kg-phone-safe">html,body{overflow-x:clip}html{-webkit-text-size-adjust:100%;text-size-adjust:100%}img,video,iframe,canvas,svg{max-width:100%}</style>
<link rel="stylesheet" href="/kg-header.css">
<script src="/kg-header.js" defer></script>
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<meta name="robots" content="${robots || 'index, follow, max-image-preview:large'}">
<link rel="canonical" href="${SITE}${esc(pathFor(lang))}">
${alternates(pathFor)}
<meta property="og:type" content="website"><meta property="og:site_name" content="Kansai Group Malaysia">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${SITE}${esc(pathFor(lang))}"><meta property="og:image" content="${SITE}/og-image.jpg">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" type="image/png" href="/favicon.png">
<link href="https://fonts.googleapis.com/css2?family=Bebas+Neue&family=Rajdhani:wght@500;600;700&family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet">
<script async src="https://www.googletagmanager.com/gtag/js?id=G-LKKF936237"></script>
<script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());gtag('config','G-LKKF936237');</script>
<script type="application/ld+json">${json(ld)}</script>
<style>${CSS}</style>
</head>
<body>
<nav class="kgh" data-langs="links" aria-label="Main"><a href="/" class="kgh-logo" aria-label="Kansai Group home"><span class="kgh-mark">KG</span><span class="kgh-name">KANSAI GROUP</span></a><div class="kgh-links"><a href="/#stock" data-kgh="stock">Stock</a><a href="/auctions.html" class="kgh-live" data-kgh="live">Live Auctions</a><a href="/find.html" data-kgh="find">Find My Car</a><a href="/verify.html" data-kgh="verify_s">Verify</a><a href="/duty-calculator.html" data-kgh="duty_s">Duty Calc</a></div><div class="kgh-r"><div class="kgh-langslot"></div><a class="kgh-cta" href="https://wa.me/601151177026" target="_blank" rel="noopener"><svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M17.5 14.4c-.3-.1-1.8-.9-2-1-.3-.1-.5-.1-.7.1-.2.3-.8 1-.9 1.2-.2.2-.3.2-.6.1-.3-.1-1.2-.5-2.4-1.5-.9-.8-1.5-1.8-1.6-2.1-.2-.3 0-.5.1-.6l.4-.5c.2-.2.2-.3.3-.5.1-.2 0-.4 0-.5l-.9-2.2c-.2-.6-.5-.5-.7-.5h-.6c-.2 0-.5.1-.8.4-.3.3-1 1-1 2.5s1.1 2.9 1.2 3.1c.1.2 2.1 3.2 5.1 4.5 2.5 1 3 .8 3.6.8.6-.1 1.8-.7 2-1.4.2-.7.2-1.3.2-1.4-.1-.2-.3-.3-.6-.4zM12 2C6.5 2 2 6.5 2 12c0 1.8.5 3.5 1.3 4.9L2 22l5.3-1.4c1.4.8 3 1.2 4.7 1.2 5.5 0 10-4.5 10-10S17.5 2 12 2z"/></svg><span class="kgh-cta-t">WhatsApp</span></a><button type="button" class="kgh-menu" aria-label="Menu" aria-expanded="false" aria-controls="kghDrawer"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/></svg></button></div><div id="langLinks" hidden>${langLinks(pathFor, lang)}</div></nav>
<div class="kgh-drawer" id="kghDrawer"><div class="kgh-panel"><a href="/" data-kgh="home">Home</a><a href="/#stock" data-kgh="stock">Stock</a><a href="/auctions.html" class="kgh-live" data-kgh="live">Live Auctions</a><a href="/find.html" data-kgh="find">Find My Car</a><a href="/verify.html" data-kgh="verify">Verify Auction Sheet</a><a href="/duty-calculator.html" data-kgh="duty">Duty Calculator</a><a href="${KGURL.pre(lang)}/recond" data-kgh="models">Makes &amp; Models</a><a class="kgh-wa" href="https://wa.me/601151177026" target="_blank" rel="noopener"><svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M17.5 14.4c-.3-.1-1.8-.9-2-1-.3-.1-.5-.1-.7.1-.2.3-.8 1-.9 1.2-.2.2-.3.2-.6.1-.3-.1-1.2-.5-2.4-1.5-.9-.8-1.5-1.8-1.6-2.1-.2-.3 0-.5.1-.6l.4-.5c.2-.2.2-.3.3-.5.1-.2 0-.4 0-.5l-.9-2.2c-.2-.6-.5-.5-.7-.5h-.6c-.2 0-.5.1-.8.4-.3.3-1 1-1 2.5s1.1 2.9 1.2 3.1c.1.2 2.1 3.2 5.1 4.5 2.5 1 3 .8 3.6.8.6-.1 1.8-.7 2-1.4.2-.7.2-1.3.2-1.4-.1-.2-.3-.3-.6-.4zM12 2C6.5 2 2 6.5 2 12c0 1.8.5 3.5 1.3 4.9L2 22l5.3-1.4c1.4.8 3 1.2 4.7 1.2 5.5 0 10-4.5 10-10S17.5 2 12 2z"/></svg><span data-kgh="wa">WhatsApp us</span></a></div></div>
<main class="wrap">
  <div class="bc">${bc.map((b, i) => i < bc.length - 1 ? `<a href="${esc(b[1])}">${esc(b[0])}</a><span>/</span>` : `<b>${esc(b[0])}</b>`).join('')}</div>
  <header class="hero"><div class="lbl">${esc(label)}</div><h1>${esc(h1)}</h1>${body.lead}</header>
  ${body.main}
</main>
<footer>Kansai Group Malaysia Sdn. Bhd. · SSM 202601018333 · Unit T3-15-20, Tower 3, 3 Towers, Jalan Ampang, 50450 Kuala Lumpur · +60 11-5117 7026</footer>
</body>
</html>`;
}

function itemList(items, lang) {
  return { '@type': 'ItemList', numberOfItems: items.length, itemListElement: items.slice(0, 50).map((i, n) => ({ '@type': 'ListItem', position: n + 1,
    url: SITE + (i.kind === 'car' ? KGURL.car(i.x, lang) : KGURL.auction(i.x, lang)) })) };
}

// The duty calculator link for a model page: opens on this make and model when the Customs guide
// (cars.json, the calculator's own list) has them, so the visitor never lands on "0 found".
let DUTY = null;
function dutyLink(makeName, modelName, lang) {
  if (!DUTY) { DUTY = {}; try { for (const c of require('../cars.json')) (DUTY[c[1]] = DUTY[c[1]] || []).push(String(c[2]).toUpperCase()); } catch (e) {} }
  const b = String(makeName).toUpperCase().replace(/-/g, ' '), m = String(modelName).toUpperCase();
  const q = { lang };
  if (DUTY[b]) { q.b = b; if (DUTY[b].some(x => x.startsWith(m + ' ') || x === m)) q.m = modelName; }
  return '/duty-calculator.html?' + new URLSearchParams(q);
}

function modelPage(make, model, lang) {
  const pathFor = l => KGURL.modelUrl(make.slug, model.slug, l);
  const name = make.name + ' ' + model.name;
  const st = stats(model.items, lang);
  const ps = priceSentence(st, name, lang);
  const wa = `https://wa.me/${WA}?text=${encodeURIComponent(tx(lang, 'wa', name))}`;
  const pre = KGURL.pre(lang);
  const dutyUrl = dutyLink(make.name, model.name, lang);
  const a1 = ps ? ps + ' ' + tx(lang, 'a1x') : tx(lang, 'a1none', name);
  const faqs = [[tx(lang, 'q1', name), a1], [tx(lang, 'q2', name), tx(lang, 'a2')], [tx(lang, 'q3'), tx(lang, 'a3')]];
  const others = Object.values(make.models).filter(m => m.slug !== model.slug);
  const bc = [[tx(lang, 'home'), '/'], [tx(lang, 'all'), pre + '/recond'], [make.name, KGURL.makeUrl(make.slug, lang)], [model.name, pathFor(lang)]];
  const ld = { '@context': 'https://schema.org', '@graph': [
    { '@type': 'CollectionPage', name: tx(lang, 'h_model', name), url: SITE + pathFor(lang), inLanguage: L(lang).html, about: { '@type': 'Thing', name }, provider: DEALER, mainEntity: itemList(model.items, lang) },
    crumbs(bc.map(b => [b[0], SITE + b[1]])),
    { '@type': 'FAQPage', mainEntity: faqs.map(f => ({ '@type': 'Question', name: f[0], acceptedAnswer: { '@type': 'Answer', text: f[1] } })) }
  ] };
  const statTiles = `<div class="stats">
    <div class="st"><b>${st.ready}</b><span>${esc(tx(lang, 'k_ready'))}</span></div>
    <div class="st"><b>${st.n ? 'RM ' + rm(st.min) : '–'}</b><span>${esc(tx(lang, 'k_from'))}</span></div>
    <div class="st"><b>${st.y1 ? (st.y1 === st.y2 ? st.y1 : st.y1 + '–' + st.y2) : '–'}</b><span>${esc(tx(lang, 'k_years'))}</span></div>
    <div class="st"><b>${st.auc}</b><span>${esc(tx(lang, 'k_auction'))}</span></div></div>`;
  const guide = `<section class="guide"><h2>${esc(tx(lang, 'g_title', name))}</h2><div class="gg">
    <div class="g"><h3>${esc(tx(lang, 'g1h'))}</h3><p>${esc(tx(lang, 'g1'))}</p><a href="/verify.html">${esc(tx(lang, 'g1l'))} →</a></div>
    <div class="g"><h3>${esc(tx(lang, 'g2h'))}</h3><p>${esc(tx(lang, 'g2'))}</p><a href="${esc(dutyUrl)}">${esc(tx(lang, 'g2l'))} →</a></div>
    <div class="g"><h3>${esc(tx(lang, 'g3h'))}</h3><p>${esc(tx(lang, 'g3'))}</p><a href="${esc(wa)}">${esc(tx(lang, 'g3l'))} →</a></div>
    <div class="g"><h3>${esc(tx(lang, 'g4h'))}</h3><p>${esc(tx(lang, 'g4'))}</p><a href="/auctions.html">${esc(tx(lang, 'g4l'))} →</a></div></div></section>`;
  const faq = `<section class="faq"><h2>${esc(tx(lang, 'faq'))}</h2>${faqs.map((f, i) => `<details${i === 0 ? ' open' : ''}><summary>${esc(f[0])}</summary><p>${esc(f[1])}</p></details>`).join('')}</section>`;
  const more = others.length ? `<section class="grp"><h2>${esc(make.name)} · ${esc(tx(lang, 'models'))}</h2><div class="chips">${others.map(m => `<a class="chip" href="${esc(KGURL.modelUrl(make.slug, m.slug, lang))}">${esc(m.name)}<small>${m.items.length}</small></a>`).join('')}</div></section>` : '';
  const cta = `<section class="cta"><div><h2>${esc(tx(lang, 'cta', name))}</h2><p>${esc(tx(lang, 'cta_sub'))}</p></div><a href="${esc(wa)}">${esc(tx(lang, 'cta_btn'))}</a></section>`;
  const lead = `<p class="lead">${esc(tx(lang, 'lead', name))}</p>${ps ? `<p class="lead">${esc(ps)}</p>` : ''}${statTiles}`;
  return page({ lang, pathFor, title: tx(lang, 't_model', name) + ' | ' + tx(lang, 't_site'), desc: clip(tx(lang, 'lead', name) + ' ' + ps, 300),
    h1: tx(lang, 'h_model', name), label: tx(lang, 'label'), bc, ld, body: { lead, main: sections(model.items, lang) + guide + faq + more + cta } });
}

function makePage(make, lang) {
  const pathFor = l => KGURL.makeUrl(make.slug, l);
  const st = stats(make.items, lang);
  const ps = priceSentence(st, make.name, lang);
  const pre = KGURL.pre(lang);
  const models = Object.values(make.models).sort((a, b) => b.items.length - a.items.length || a.name.localeCompare(b.name));
  const bc = [[tx(lang, 'home'), '/'], [tx(lang, 'all'), pre + '/recond'], [make.name, pathFor(lang)]];
  const ld = { '@context': 'https://schema.org', '@graph': [
    { '@type': 'CollectionPage', name: tx(lang, 'h_make', make.name), url: SITE + pathFor(lang), inLanguage: L(lang).html, provider: DEALER, mainEntity: itemList(make.items, lang) },
    crumbs(bc.map(b => [b[0], SITE + b[1]])) ] };
  const chips = `<div class="chips">${models.map(m => `<a class="chip" href="${esc(KGURL.modelUrl(make.slug, m.slug, lang))}">${esc(m.name)}<small>${m.items.length}</small></a>`).join('')}</div>`;
  const wa = `https://wa.me/${WA}?text=${encodeURIComponent(tx(lang, 'wa', make.name))}`;
  const cta = `<section class="cta"><div><h2>${esc(tx(lang, 'cta', make.name))}</h2><p>${esc(tx(lang, 'cta_sub'))}</p></div><a href="${esc(wa)}">${esc(tx(lang, 'cta_btn'))}</a></section>`;
  const lead = `<p class="lead">${esc(tx(lang, 'lead', make.name))}</p>${ps ? `<p class="lead">${esc(ps)}</p>` : ''}${chips}`;
  return page({ lang, pathFor, title: tx(lang, 't_make', make.name) + ' | ' + tx(lang, 't_site'), desc: clip(tx(lang, 'lead', make.name) + ' ' + ps, 300),
    h1: tx(lang, 'h_make', make.name), label: tx(lang, 'label'), bc, ld, body: { lead, main: sections(make.items, lang) + cta } });
}

function hubPage(makes, lang) {
  const pathFor = l => KGURL.pre(l) + '/recond';
  const list = Object.values(makes).sort((a, b) => b.items.length - a.items.length || a.name.localeCompare(b.name));
  const bc = [[tx(lang, 'home'), '/'], [tx(lang, 'all'), pathFor(lang)]];
  const ld = { '@context': 'https://schema.org', '@graph': [
    { '@type': 'CollectionPage', name: tx(lang, 'h_hub'), url: SITE + pathFor(lang), inLanguage: L(lang).html, provider: DEALER,
      hasPart: list.map(m => ({ '@type': 'CollectionPage', name: m.name, url: SITE + KGURL.makeUrl(m.slug, lang) })) },
    crumbs(bc.map(b => [b[0], SITE + b[1]])) ] };
  const main = `<div class="makes">${list.map(m => `<div class="mk"><h2><a href="${esc(KGURL.makeUrl(m.slug, lang))}">${esc(m.name)}</a> <small style="font:500 14px Inter,sans-serif;color:#6B7280">${esc(countText(lang, m.items.length))}</small></h2>
    <div class="chips">${Object.values(m.models).sort((a, b) => b.items.length - a.items.length).map(md => `<a class="chip" href="${esc(KGURL.modelUrl(m.slug, md.slug, lang))}">${esc(md.name)}<small>${md.items.length}</small></a>`).join('')}</div></div>`).join('')}</div>`;
  return page({ lang, pathFor, title: tx(lang, 't_hub') + ' | Kansai Group Malaysia', desc: tx(lang, 'lead_hub'), h1: tx(lang, 'h_hub'), label: tx(lang, 'label'), bc, ld,
    body: { lead: `<p class="lead">${esc(tx(lang, 'lead_hub'))}</p>`, main } });
}

module.exports = async function handler(req, res) {
  const u = new URL(req.url, SITE);
  const lang = langOf(u.searchParams.get('lang'));
  const makeSlug = String(u.searchParams.get('make') || '').toLowerCase();
  const modelSlug = String(u.searchParams.get('model') || '').toLowerCase();
  const cache = 'public, max-age=0, s-maxage=300, stale-while-revalidate=86400';
  try {
    const makes = group(await load());
    if (!makeSlug) return send(res, 200, hubPage(makes, lang), cache);
    const make = makes[makeSlug] || makes[KGURL.slug(makeSlug)];
    const notFound = () => send(res, 404, hubPage(makes, lang).replace('content="index, follow, max-image-preview:large"', 'content="noindex, follow"'), 'public, s-maxage=60');
    if (!make) return notFound();
    if (make.slug !== makeSlug) return redirect(res, KGURL.makeUrl(make.slug, lang) + (modelSlug ? '/' + modelSlug : '') + keptQuery(u));
    if (!modelSlug) return send(res, 200, makePage(make, lang), cache);
    const model = make.models[modelSlug];
    if (!model) return notFound();
    return send(res, 200, modelPage(make, model, lang), cache);
  } catch (err) {
    console.error('recond page failed', makeSlug, modelSlug, err);
    return busy(res);
  }
};
// For the sitemap: every make and model page.
module.exports.load = load;
module.exports.group = group;
