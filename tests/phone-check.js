// Phone check: run before every publish.
//   node tests/phone-check.js https://<preview-or-live-site>
// Opens every page on common iPhone, Samsung and Pixel screens in EN, BM and Chinese,
// and fails if anything is wider than the screen (the cause of "zoomed in" pages on Android).
// Screenshots go to tests/phone-shots/.
const { chromium, devices } = require('playwright');
const BASE = (process.argv[2] || 'https://www.kansaigroup.my').replace(/\/$/, '');
const PHONES = ['iPhone SE', 'iPhone X', 'iPhone 14', 'iPhone 14 Pro Max', 'Galaxy S8', 'Galaxy S9+', 'Galaxy S24', 'Galaxy A55', 'Pixel 7'];
const PAGES = process.argv.slice(3).length ? process.argv.slice(3) : ['/', '/auctions.html', '/recond', '/find.html', '/verify.html', '/duty-calculator.html'];
const LANGS = ['en', 'bm', 'zh'];
(async () => {
  const browser = await chromium.launch();
  const fs = require('fs'); fs.mkdirSync(__dirname + '/phone-shots', { recursive: true });
  let bad = 0;
  for (const name of PHONES) {
    const d = devices[name];
    const ctx = await browser.newContext({ ...d });
    const page = await ctx.newPage();
    for (const path of PAGES) for (const lang of LANGS) {
      const url = BASE + path + (path.includes('?') ? '&' : '?') + 'lang=' + lang;
      try { await page.goto(url, { waitUntil: 'networkidle', timeout: 30000 }); } catch (e) { console.log('LOAD FAIL', name, url); bad++; continue; }
      const r = await page.evaluate(() => {
        const w = document.documentElement.clientWidth;
        const wide = [...document.querySelectorAll('body *')].filter(e => { const b = e.getBoundingClientRect(); return b.width > 0 && b.right > w + 1 && getComputedStyle(e).position !== 'fixed' && !e.closest('[style*="overflow"],.table-wrap,.thumb-strip,.japan-scroll,.filter-row,.filters,.mobile-menu'); }).slice(0, 3).map(e => e.tagName.toLowerCase() + (e.className && typeof e.className === 'string' ? '.' + e.className.split(' ')[0] : ''));
        return { w, sw: document.documentElement.scrollWidth, wide };
      });
      const ok = r.sw <= r.w + 1;
      if (!ok) bad++;
      console.log((ok ? 'ok  ' : 'FAIL') + ' ' + name.padEnd(18) + lang + ' ' + path + (ok ? '' : '  page ' + r.sw + 'px on a ' + r.w + 'px screen ' + r.wide.join(', ')));
      if (lang === 'en') await page.screenshot({ path: __dirname + '/phone-shots/' + name.replace(/\W+/g, '-') + path.replace(/\W+/g, '_') + '.png' });
    }
    await ctx.close();
  }
  await browser.close();
  console.log(bad ? bad + ' problem(s) found' : 'All pages fit every phone');
  process.exit(bad ? 1 : 0);
})();
