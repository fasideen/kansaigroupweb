// Live sitemap: every stock car, open auction car, make and model page, in English, BM and Chinese,
// plus the main pages. vercel.json serves it at /sitemap.xml, so a car shows up here as soon as
// staff add it. Each page lists its other-language versions (hreflang), as Google recommends.
const { KGURL, SITE, LANGS } = require('./_lib.js');
const { load, group } = require('./recond.js');

const PAGES = [['/', 'daily', '1.0'], ['/auctions.html', 'daily', '0.9'], ['/find.html', 'daily', '0.8'],
  ['/duty-calculator.html', 'monthly', '0.6'], ['/verify.html', 'monthly', '0.5']];

const day = d => { const t = d ? new Date(d) : null; return t && !isNaN(t) ? t.toISOString().slice(0, 10) : null; };
const xml = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
function entry(loc, lastmod, freq, prio, alts) {
  const links = alts ? alts.map(a => `<xhtml:link rel="alternate" hreflang="${a[0]}" href="${xml(SITE + a[1])}"/>`).join('') : '';
  return `  <url><loc>${xml(SITE + loc)}</loc>${links}${lastmod ? `<lastmod>${lastmod}</lastmod>` : ''}<changefreq>${freq}</changefreq><priority>${prio}</priority></url>`;
}
// One <url> per language, each listing all the languages.
function all(pathFor, lastmod, freq, prio) {
  const alts = LANGS.map(l => [l.hreflang, pathFor(l.code)]).concat([['x-default', pathFor('en')]]);
  return LANGS.map(l => entry(pathFor(l.code), lastmod, freq, prio, alts));
}

module.exports = async function handler(req, res) {
  const today = new Date().toISOString().slice(0, 10);
  let urls = PAGES.map(p => entry(p[0], today, p[1], p[2]));
  try {
    const items = await load();
    urls = urls.concat(all(l => KGURL.pre(l) + '/recond', today, 'daily', '0.8'));
    Object.values(group(items)).forEach(m => {
      urls = urls.concat(all(l => KGURL.makeUrl(m.slug, l), today, 'daily', '0.7'));
      Object.values(m.models).forEach(md => { urls = urls.concat(all(l => KGURL.modelUrl(m.slug, md.slug, l), today, 'daily', '0.8')); });
    });
    items.forEach(i => {
      const sold = i.kind === 'car' && i.x.status === 'Sold';
      const pathFor = i.kind === 'car' ? l => KGURL.car(i.x, l) : l => KGURL.auction(i.x, l);
      urls = urls.concat(all(pathFor, day(i.x.created_at), sold ? 'monthly' : i.kind === 'car' ? 'weekly' : 'daily', sold ? '0.4' : '0.8'));
    });
  } catch (err) {
    console.error('sitemap: database read failed', err); // still serve the main pages
  }
  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=600, stale-while-revalidate=86400');
  res.end(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${urls.join('\n')}\n</urlset>\n`);
};
