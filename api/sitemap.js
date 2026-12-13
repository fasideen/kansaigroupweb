// Live sitemap: every stock car and auction car at its readable address, plus the main pages.
// vercel.json serves it at /sitemap.xml, so a car shows up here as soon as staff add it.
const KGURL = require('../kg-url.js');

const SUPABASE_URL = 'https://ieqflqzcurwfyxobprro.supabase.co';
const SUPABASE_KEY = 'sb_publishable_G0uQ0UdiYw78SaDOcoKRbQ_CPm6r-t_';
const SITE = 'https://www.kansaigroup.my';
const PAGES = [['/', 'daily', '1.0'], ['/auctions.html', 'daily', '0.9'], ['/find.html', 'daily', '0.8'],
  ['/duty-calculator.html', 'monthly', '0.6'], ['/verify.html', 'monthly', '0.5']];

async function sb(query) {
  const r = await fetch(SUPABASE_URL + '/rest/v1/' + query, { headers: { apikey: SUPABASE_KEY, Accept: 'application/json' } });
  if (!r.ok) throw new Error('Supabase ' + r.status);
  return r.json();
}
const day = d => { const t = d ? new Date(d) : null; return t && !isNaN(t) ? t.toISOString().slice(0, 10) : null; };
const xml = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
const entry = (loc, lastmod, freq, prio) =>
  `  <url><loc>${xml(SITE + loc)}</loc>${lastmod ? `<lastmod>${lastmod}</lastmod>` : ''}<changefreq>${freq}</changefreq><priority>${prio}</priority></url>`;

module.exports = async function handler(req, res) {
  const today = new Date().toISOString().slice(0, 10);
  const urls = PAGES.map(p => entry(p[0], today, p[1], p[2]));
  try {
    const [cars, auctions] = await Promise.all([
      sb('cars?select=id,brand,model,year,status,created_at&order=created_at.desc'),
      sb('auctions?select=id,car_name,year,mode,status,deadline,created_at&order=created_at.desc')
    ]);
    cars.forEach(c => urls.push(entry(KGURL.car(c), day(c.created_at), c.status === 'Sold' ? 'monthly' : 'weekly', c.status === 'Sold' ? '0.4' : '0.8')));
    const now = Date.now();
    auctions.forEach(a => {
      const closed = a.status === 'closed' || (a.deadline && new Date(a.deadline).getTime() <= now);
      if (closed && a.mode !== 'offer') return; // ended live auctions are noindex
      urls.push(entry(KGURL.auction(a), day(a.created_at), closed ? 'monthly' : 'daily', closed ? '0.4' : '0.8'));
    });
  } catch (err) {
    console.error('sitemap: database read failed', err); // still serve the main pages
  }
  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=600, stale-while-revalidate=86400');
  res.end(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`);
};
