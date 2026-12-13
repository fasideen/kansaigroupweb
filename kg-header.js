/* Kansai Group: one header for every page. Works with the <nav class="kgh"> block in each page
   and kg-header.css. Adds the menu, and the language button on pages that have translations:
   - auction pages: auction-i18n.js draws the language button itself;
   - stock car and make pages: the server puts the language links in #langLinks;
   - duty calculator: data-langs="duty" uses the page's own setLang(). */
(function () {
  var W = {
    en: { home: 'Home', stock: 'Stock', live: 'Live Auctions', find: 'Find My Car', verify: 'Verify Auction Sheet', duty: 'Duty Calculator', models: 'Makes & Models', incoming: 'Incoming', contact: 'Contact', wa: 'WhatsApp us', menu: 'Menu', lang: 'Language', verify_s: 'Verify', duty_s: 'Duty Calc' },
    bm: { home: 'Utama', stock: 'Stok', live: 'Lelongan Langsung', find: 'Cari Kereta Saya', verify: 'Semak Helaian Lelongan', duty: 'Kalkulator Duti', models: 'Jenama & Model', incoming: 'Akan Tiba', contact: 'Hubungi', wa: 'WhatsApp kami', menu: 'Menu', lang: 'Bahasa', verify_s: 'Semak Helaian', duty_s: 'Kalkulator Duti' },
    zh: { home: '首页', stock: '现货', live: '实时拍卖', find: '帮我找车', verify: '验证拍卖单', duty: '关税计算器', models: '品牌与车型', incoming: '即将到港', contact: '联系我们', wa: 'WhatsApp 联系我们', menu: '菜单', lang: '语言', verify_s: '验证拍卖单', duty_s: '关税计算' }
  };
  var NAMES = { en: 'English', bm: 'Bahasa Melayu', zh: '中文' };
  function cur() { var l = (document.documentElement.lang || 'en').toLowerCase(); return l.indexOf('zh') === 0 ? 'zh' : (l === 'ms' || l === 'bm') ? 'bm' : 'en'; }
  function words() { return W[cur()] || W.en; }

  var globe = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15 15 0 0 1 0 20M12 2a15 15 0 0 0 0 20"/></svg>';
  var caret = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';

  function init() {
    var nav = document.querySelector('nav.kgh'); if (!nav) return;
    var w = words();
    // Translate the visible links and the menu
    function paint() {
      w = words();
      [].forEach.call(document.querySelectorAll('[data-kgh]'), function (a) { var k = a.getAttribute('data-kgh'); if (w[k]) a.textContent = w[k]; });
      var mb = nav.querySelector('.kgh-menu'); if (mb) mb.setAttribute('aria-label', w.menu);
      var dd = nav.querySelector('.kgh-langdd .lang-dd-btn'); if (dd) dd.setAttribute('aria-label', w.lang);
    }

    // Menu
    var drawer = document.getElementById('kghDrawer');
    var btn = nav.querySelector('.kgh-menu');
    function setOpen(open) {
      if (!drawer) return;
      drawer.classList.toggle('open', open);
      document.body.classList.toggle('kgh-locked', open);
      if (btn) btn.setAttribute('aria-expanded', open);
    }
    if (btn) btn.addEventListener('click', function (e) { e.stopPropagation(); setOpen(!drawer.classList.contains('open')); });
    if (drawer) drawer.addEventListener('click', function (e) { if (e.target === drawer || e.target.closest('a')) setOpen(false); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') { setOpen(false); closeLang(); } });

    // Language button for pages that don't use auction-i18n.js
    var mode = nav.getAttribute('data-langs');
    var slot = nav.querySelector('.kgh-langslot');
    function closeLang() { var d = nav.querySelector('.kgh-langdd.open'); if (d) d.classList.remove('open'); }
    function drawLang(opts) {
      if (!slot || !opts.length) return;
      var c = opts.filter(function (o) { return o.on; })[0] || opts[0];
      slot.className = 'kgh-langslot kgh-langdd lang-dd';
      slot.innerHTML = '<button type="button" class="lang-dd-btn" aria-haspopup="true" aria-expanded="false" aria-label="' + w.lang + '">' + globe + '<span>' + c.short + '</span>' + caret + '</button>' +
        '<div class="lang-dd-menu" role="menu">' + opts.map(function (o, i) {
          return (o.href ? '<a role="menuitem" href="' + o.href + '" lang="' + (o.lang || '') + '"' : '<button type="button" role="menuitem" data-i="' + i + '"') +
            ' class="' + (o.on ? 'on' : '') + '"><b>' + o.short + '</b>' + (NAMES[o.code] || '') + (o.href ? '</a>' : '</button>');
        }).join('') + '</div>';
      var b = slot.querySelector('.lang-dd-btn');
      b.addEventListener('click', function (e) { e.stopPropagation(); var open = !slot.classList.contains('open'); slot.classList.toggle('open', open); b.setAttribute('aria-expanded', open); });
      [].forEach.call(slot.querySelectorAll('button[data-i]'), function (x) { x.addEventListener('click', function () { var o = opts[+x.getAttribute('data-i')]; if (o.fn) o.fn(); closeLang(); }); });
    }
    document.addEventListener('click', closeLang);
    if (mode === 'links') {
      var ll = document.getElementById('langLinks');
      var opts = ll ? [].map.call(ll.querySelectorAll('a'), function (a) {
        var t = a.textContent.trim(); var code = /中/.test(t) ? 'zh' : /^BM$/i.test(t) || /^ms/i.test(a.getAttribute('lang') || '') ? 'bm' : 'en';
        return { code: code, short: t, href: a.getAttribute('href'), lang: a.getAttribute('lang'), on: a.classList.contains('on') };
      }) : [];
      drawLang(opts);
    } else if (mode === 'duty' && typeof window.setLang === 'function') {
      var drawDuty = function () {
        var bmOn = document.getElementById('langBM'); var l = bmOn && bmOn.classList.contains('active') ? 'bm' : 'en';
        document.documentElement.lang = l === 'bm' ? 'ms' : 'en';
        drawLang([{ code: 'en', short: 'EN', on: l === 'en', fn: function () { window.setLang('en'); setTimeout(drawDuty, 0); } },
                  { code: 'bm', short: 'BM', on: l === 'bm', fn: function () { window.setLang('bm'); setTimeout(drawDuty, 0); } }]);
      };
      drawDuty(); window.addEventListener('load', drawDuty);
    }

    paint();
    // Auction pages change language without reloading: follow <html lang>
    new MutationObserver(paint).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
