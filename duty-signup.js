// Duty calculator sign-up: the duty is shown only to visitors with a free account (name, WhatsApp
// number with country code, 4-digit PIN). Uses the same account as the auctions
// (auction-account.js), so the PIN sign-in works on both.
//
// The lock itself lives in duty-calculator.html (dutyUnlocked), so it holds from the first
// second, before this file and the Supabase library have loaded.
//
//   KGDuty.ready()          true once the sign-up screens can open
//   KGDuty.ask(car)         open the sign-up ("Your duty is ready") for this car name
//   KGDuty.quote(no, age)   the car's Customs value from the server: Promise {ok, fob} or {ok:false, reason}
//   KGDuty.record(v)        log a check to the account: {no, car, cc, cur, duty}
//   KGDuty.paint()          fill #dutyAcct (who is signed in)
//   KGDuty.lang()           redraw after a language change
(function () {
  var SB_URL = 'https://ieqflqzcurwfyxobprro.supabase.co', SB_KEY = 'sb_publishable_G0uQ0UdiYw78SaDOcoKRbQ_CPm6r-t_';
  var S = {
    en: {
      me: 'Signed in as {0}', unl: 'Unlimited checks', out: 'Sign out',
      reg_title: 'Your duty is ready', reg_sub: 'Add your details to see it. This also makes your free account, for unlimited duty checks on any phone or computer.',
      reg_btn: 'Show my duty'
    },
    bm: {
      me: 'Log masuk sebagai {0}', unl: 'Semakan tanpa had', out: 'Log keluar',
      reg_title: 'Duti anda sudah siap', reg_sub: 'Masukkan butiran anda untuk melihatnya. Ini juga membuat akaun percuma anda, untuk semakan duti tanpa had pada mana-mana telefon atau komputer.',
      reg_btn: 'Tunjukkan duti saya'
    },
    zh: {
      me: '已登录：{0}', unl: '无限次查询', out: '退出',
      reg_title: '您的关税已算好', reg_sub: '填写资料即可查看。同时为您创建免费账户，可在任何手机或电脑上无限次查询关税。',
      reg_btn: '显示我的关税'
    }
  };
  var sb = null, carName = '';

  function lang() { var l = typeof window.KGAccountLang === 'function' ? window.KGAccountLang() : 'en'; return S[l] ? l : 'en'; }
  function t(k, a) { return String(S[lang()][k]).replace('{0}', a == null ? '' : a); }
  function esc(s) { return s == null ? '' : String(s).replace(/[&<>"']/g, function (m) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]; }); }
  function $(id) { return document.getElementById(id); }
  function me() { return window.KGAccount ? KGAccount.me() : null; }
  function ga(e) { if (window.gtag) try { gtag('event', e); } catch (x) {} }

  // Only signed-in checks are logged; the page logs the car again right after sign-up.
  function record(v) { if (v && v.no != null && me()) send(v); }
  function send(v) {
    if (!sb || !KGAccount.token()) return;
    sb.rpc('duty_log_check', { p_token: KGAccount.token(), p_car_no: v.no, p_car: v.car, p_cc: v.cc, p_cur: v.cur, p_duty: v.duty == null ? null : Math.round(v.duty * 100) / 100 })
      .then(function (r) { if (r.data && r.data.reason === 'signed_out') KGAccount.expired(); }, function () {});
  }

  function paint() {
    var el = $('dutyAcct'); if (!el) return;
    var m = me();
    if (!m) { el.className = 'duty-acct'; el.innerHTML = ''; return; }
    el.className = 'duty-acct on';
    el.innerHTML = '<span class="duty-acct-ic" aria-hidden="true">✓</span><span class="duty-acct-t"><b>' + esc(t('me', m.name)) + '</b> · ' + esc(t('unl')) + '</span>' +
      '<button type="button" class="duty-acct-link" onclick="KGAccount.confirmSignOut()">' + esc(t('out')) + '</button>';
  }

  function text(k) {
    if (k === 'lead') return carName ? '<div class="duty-gate-car"><span class="duty-gate-ok" aria-hidden="true">✓</span><span class="duty-gate-name">' + esc(carName) + '</span></div>' : '';
    return S[lang()][k] == null ? null : t(k);
  }
  function done(m) {
    ga('duty_signup_done');
    if (typeof window.dutyUnlockedNow === 'function') window.dutyUnlockedNow(m);
  }
  function ask(car) {
    if (!sb) return false;
    carName = car || '';
    KGAccount.open({ reason: 'duty', screen: 'register', text: text, onDone: done, onClose: function () { if (typeof window.dutyAskClosed === 'function') window.dutyAskClosed(); } });
    ga('duty_signup_prompt');
    return true;
  }

  var css = document.createElement('style');
  css.textContent =
    '.duty-acct{display:none}.duty-acct.on{display:flex;align-items:center;gap:10px;flex-wrap:wrap;border-radius:10px;padding:10px 12px;margin:0 0 14px;font:500 12.5px/1.5 Inter,sans-serif;background:#ECFDF3;border:1px solid #BBF0CF;color:#166534}' +
    '.duty-acct-t{flex:1 1 160px;min-width:0}.duty-acct-ic{font-weight:700}' +
    '.duty-acct-link{border:0;background:none;padding:2px 0;font:600 12.5px Inter,sans-serif;color:#166534;text-decoration:underline;cursor:pointer;text-align:left}' +
    '.duty-gate-car{display:flex;align-items:center;gap:10px;border:1px solid #BBF0CF;border-radius:10px;padding:10px 12px;margin:0 0 10px;background:#ECFDF3}' +
    '.duty-gate-ok{width:26px;height:26px;border-radius:50%;background:#16A34A;color:#fff;display:flex;align-items:center;justify-content:center;flex:none;font:800 14px Inter,sans-serif}' +
    '.duty-gate-name{font:600 13.5px Inter,sans-serif;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#14182A}' +
    // The duty page's colours and heading font for the shared account screens
    '.acct-modal{color:#14182A}.acct-title{font-family:Oswald,sans-serif!important;font-weight:600!important;font-size:23px!important;letter-spacing:.3px!important;text-transform:uppercase}' +
    'html[lang=zh] .acct-title,html[lang=zh-Hans] .acct-title{text-transform:none}' +
    '.acct-go{background:#DC2626!important;font-family:Oswald,sans-serif!important;font-weight:600!important}.acct-link,.acct-chk a{color:#DC2626!important}' +
    '.acct-field input:focus,.acct-csearch input:focus{border-color:#DC2626!important}.acct-chk input{accent-color:#DC2626!important}' +
    // Pops up quickly from the bottom on phones
    '@keyframes dutyUp{from{transform:translateY(40px);opacity:0}to{transform:none;opacity:1}}.acct-overlay.open .acct-modal{animation:dutyUp .22s ease-out}' +
    '@media (prefers-reduced-motion:reduce){.acct-overlay.open .acct-modal{animation:none}}';
  document.head.appendChild(css);

  function init() {
    if (!window.supabase || !window.KGAccount || !window.KGCountries) { if (typeof window.dutyAccountFailed === 'function') window.dutyAccountFailed(); return; }
    sb = window.supabase.createClient(SB_URL, SB_KEY);
    KGAccount.init(sb, { app: 'duty' });
    KGAccount.onChange(function () { paint(); if (typeof window.dutyAccountChanged === 'function') window.dutyAccountChanged(); });
    (window.__dutyQ || []).forEach(record); window.__dutyQ = [];
    paint();
    if (typeof window.dutyAccountReady === 'function') window.dutyAccountReady();
  }
  // The Customs value (FOB) of one car at one age, from the server, for the signed-in account.
  // Resolves {ok, fob} or {ok:false, reason: 'signed_out' | 'limit' | 'no_car' | 'error'}.
  function quote(no, age) {
    if (!sb || !KGAccount.token()) return Promise.resolve({ ok: false, reason: 'signed_out' });
    return sb.rpc('duty_quote', { p_token: KGAccount.token(), p_car_no: no, p_age: age }).then(function (r) {
      if (r.error || !r.data) return { ok: false, reason: 'error' };
      if (r.data.reason === 'signed_out') KGAccount.expired();
      return r.data;
    }, function () { return { ok: false, reason: 'error' }; });
  }
  window.KGDuty = {
    ready: function () { return !!sb; },
    quote: quote,
    ask: ask,
    record: function (v) { if (sb) record(v); else (window.__dutyQ = window.__dutyQ || []).push(v); },
    paint: paint,
    lang: function () { paint(); if (window.KGAccount) KGAccount.render(); }
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
