// Shared by the server pages (page.js, recond.js, sitemap.js). The leading _ keeps Vercel from
// serving this file as a function of its own.
const KGURL = require('../kg-url.js');

const SUPABASE_URL = 'https://ieqflqzcurwfyxobprro.supabase.co';
// Public (publishable) key, the same one every page already ships; reads follow row-level security.
const SUPABASE_KEY = 'sb_publishable_G0uQ0UdiYw78SaDOcoKRbQ_CPm6r-t_';
const SITE = 'https://www.kansaigroup.my';
const WA = '601151177026';
const DEALER = {
  '@type': 'AutoDealer', '@id': SITE + '/#dealer', name: 'Kansai Group Malaysia', url: SITE + '/',
  telephone: '+60 11-5117 7026',
  address: { '@type': 'PostalAddress', streetAddress: 'Unit T3-15-20, 15/F, Tower 3, 3 Towers, Jalan Ampang',
    addressLocality: 'Kuala Lumpur', postalCode: '50450', addressCountry: 'MY' }
};
// Site languages: code used in the words files → address prefix, html lang, hreflang.
const LANGS = [
  { code: 'en', path: '', html: 'en', hreflang: 'en-MY', label: 'EN' },
  { code: 'bm', path: '/ms', html: 'ms', hreflang: 'ms-MY', label: 'BM' },
  { code: 'zh', path: '/zh', html: 'zh-Hans', hreflang: 'zh-Hans-MY', label: '中文' }
];
const langOf = p => p === 'ms' || p === 'bm' ? 'bm' : p === 'zh' ? 'zh' : 'en';
const L = code => LANGS.find(l => l.code === code) || LANGS[0];

const esc = s => s == null ? '' : String(s).replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
const json = o => JSON.stringify(o).replace(/</g, '\\u003c');
const rm = n => Number(n || 0).toLocaleString('en-MY', { maximumFractionDigits: 0 });
const clip = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1).replace(/\s+\S*$/, '') + '…' : s; };
// Page title: drop the least important trailing parts until it fits Google's ~70 characters.
const fitTitle = parts => { parts = parts.filter(Boolean); while (parts.length > 1 && parts.join(' | ').length > 70) parts.pop(); return clip(parts.join(' | '), 90); };
const LOCALE = { en: 'en-MY', bm: 'ms-MY', zh: 'zh-CN' };
const when = (d, lang) => new Date(d).toLocaleString(LOCALE[lang] || 'en-MY', { timeZone: 'Asia/Kuala_Lumpur', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });

async function sb(query) {
  const r = await fetch(SUPABASE_URL + '/rest/v1/' + query, { headers: { apikey: SUPABASE_KEY, Accept: 'application/json' } });
  if (!r.ok) throw new Error('Supabase ' + r.status + ' ' + (await r.text()).slice(0, 200));
  return r.json();
}
function crumbs(items) {
  return { '@type': 'BreadcrumbList', itemListElement: items.map((it, i) => ({ '@type': 'ListItem', position: i + 1, name: it[0], item: it[1] })) };
}
// <link rel="alternate" hreflang> for each language, given a function from language code to path.
function alternates(pathFor) {
  return LANGS.map(l => `<link rel="alternate" hreflang="${l.hreflang}" href="${SITE}${pathFor(l.code)}">`).join('\n')
    + `\n<link rel="alternate" hreflang="x-default" href="${SITE}${pathFor('en')}">`;
}
// EN · BM · 中文 links to the same page in each language.
function langLinks(pathFor, current) {
  return LANGS.map(l => `<a href="${esc(pathFor(l.code))}" hreflang="${l.hreflang}" lang="${l.html}"${l.code === current ? ' class="on" aria-current="true"' : ''}>${l.label}</a>`).join('');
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
function busy(res) {
  res.setHeader('Retry-After', '60');
  send(res, 503, '<!DOCTYPE html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Kansai Group</title><p style="font-family:sans-serif;padding:40px;text-align:center">This page is busy. Please <a href="">reload</a> in a moment, or <a href="https://wa.me/' + WA + '">WhatsApp Kansai Group</a>.</p>', 'no-store');
}
// The query string to carry over on a redirect, without the routing parameters.
function keptQuery(u) {
  const keep = new URLSearchParams(u.search);
  ['section', 'slug', 'id', 'lang', 'make', 'model'].forEach(k => keep.delete(k));
  return keep.toString() ? '?' + keep.toString() : '';
}

module.exports = { KGURL, SITE, WA, DEALER, LANGS, L, langOf, esc, json, rm, clip, fitTitle, when, sb, crumbs, alternates, langLinks, send, redirect, busy, keptQuery };
