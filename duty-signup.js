// Duty calculator: 2 free checks per browser, then a free sign-up (name, WhatsApp number with
// country code, 4-digit PIN) to keep checking. Uses the same account as the auctions
// (auction-account.js), so the PIN sign-in works on both.
//
//   KGDuty.allow(no, car)   true if this car can be shown; otherwise opens the sign-up prompt
//   KGDuty.record(v)        save a check: {no, car, cc, cur, duty}
//   KGDuty.paint()          fill #dutyAcct (free checks left, or who is signed in)
//   KGDuty.lang()           redraw after a language change
(function () {
  var FREE = 2, KEY = 'kansaiDutyFree';
  var SB_URL = 'https://ieqflqzcurwfyxobprro.supabase.co', SB_KEY = 'sb_publishable_G0uQ0UdiYw78SaDOcoKRbQ_CPm6r-t_';
  var S = {
    en: {
      free: function (n) { return n >= FREE ? 'Your 2 free checks are used on this device.' : 'Free check ' + n + ' of ' + FREE + ' on this device.'; },
      free_cta: 'Sign up free for unlimited checks', signup: 'Sign up free', signin: 'Sign in', have: 'Already signed up?',
      me: 'Signed in as {0}', unl: 'Unlimited checks', out: 'Sign out',
      gate_t: 'Check more cars, free', gate_s: 'You’ve used your 2 free duty checks on this device. Sign up in 30 seconds to keep checking. It’s completely free.',
      b1: 'Unlimited duty checks', b2: 'Sign in with your WhatsApp number and PIN on any phone or computer', b3: 'Just your name and WhatsApp number. No email, no password.',
      close: 'Close'
    },
    bm: {
      free: function (n) { return n >= FREE ? '2 semakan percuma anda telah digunakan pada peranti ini.' : 'Semakan percuma ' + n + ' daripada ' + FREE + ' pada peranti ini.'; },
      free_cta: 'Daftar percuma untuk semakan tanpa had', signup: 'Daftar percuma', signin: 'Log masuk', have: 'Sudah mendaftar?',
      me: 'Log masuk sebagai {0}', unl: 'Semakan tanpa had', out: 'Log keluar',
      gate_t: 'Semak lebih banyak kereta, percuma', gate_s: 'Anda telah menggunakan 2 semakan duti percuma pada peranti ini. Daftar dalam 30 saat untuk terus menyemak. Percuma sepenuhnya.',
      b1: 'Semakan duti tanpa had', b2: 'Log masuk dengan nombor WhatsApp dan PIN pada mana-mana telefon atau komputer', b3: 'Hanya nama dan nombor WhatsApp. Tiada e-mel, tiada kata laluan.',
      close: 'Tutup'
    },
    zh: {
      free: function (n) { return n >= FREE ? '您在此设备上的 2 次免费查询已用完。' : '此设备免费查询第 ' + n + ' 次，共 ' + FREE + ' 次。'; },
      free_cta: '免费注册即可无限次查询', signup: '免费注册', signin: '登录', have: '已经注册？',
      me: '已登录：{0}', unl: '无限次查询', out: '退出',
      gate_t: '免费查询更多车辆', gate_s: '您已在此设备上用完 2 次免费关税查询。30 秒完成注册即可继续查询，完全免费。',
      b1: '无限次关税查询', b2: '在任何手机或电脑上用 WhatsApp 号码和 PIN 登录', b3: '只需姓名和 WhatsApp 号码，无需邮箱或密码。',
      close: '关闭'
    }
  };
  var sb = null, pending = null;

  function lang() { var l = typeof window.KGAccountLang === 'function' ? window.KGAccountLang() : 'en'; return S[l] ? l : 'en'; }
  function t(k, a) { var v = S[lang()][k]; return typeof v === 'function' ? v(a) : String(v).replace('{0}', a == null ? '' : a); }
  function esc(s) { return s == null ? '' : String(s).replace(/[&<>"']/g, function (m) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]; }); }
  function $(id) { return document.getElementById(id); }
  function me() { return window.KGAccount ? KGAccount.me() : null; }

  // The cars checked for free on this browser: [{no, car, cc, cur, duty, sent}]
  function used() { try { var a = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
  function keep(a) { try { localStorage.setItem(KEY, JSON.stringify(a.slice(-10))); } catch (e) {} }
  function seen(no) { return used().some(function (c) { return c.no === no; }); }

  function allow(no, car) {
    if (me() || seen(no) || used().length < FREE) return true;
    gate(no, car);
    return false;
  }
  function record(v) {
    if (!v || v.no == null) return;
    if (me()) { send(v); return; }
    var a = used();
    if (!a.some(function (c) { return c.no === v.no; })) {
      a.push({ no: v.no, car: v.car, cc: v.cc, cur: v.cur, duty: v.duty });
      keep(a);
      if (window.gtag) try { gtag('event', 'duty_free_check', { n: a.length }); } catch (e) {}
    }
    paint();
  }
  function send(v) {
    if (!sb || !KGAccount.token()) return;
    sb.rpc('duty_log_check', { p_token: KGAccount.token(), p_car_no: v.no, p_car: v.car, p_cc: v.cc, p_cur: v.cur, p_duty: v.duty == null ? null : Math.round(v.duty * 100) / 100 })
      .then(function (r) { if (r.data && r.data.reason === 'signed_out') KGAccount.expired(); }, function () {});
  }
  // After sign-up or sign-in: save the free checks made before it to the account.
  function flush() {
    var a = used(), changed = false;
    a.forEach(function (c) { if (!c.sent) { send(c); c.sent = true; changed = true; } });
    if (changed) keep(a);
  }

  function paint() {
    var el = $('dutyAcct'); if (!el) return;
    var m = me();
    if (m) {
      el.className = 'duty-acct in';
      el.innerHTML = '<span class="duty-acct-ic" aria-hidden="true">✓</span><span class="duty-acct-t"><b>' + esc(t('me', m.name)) + '</b> · ' + esc(t('unl')) + '</span>' +
        '<button type="button" class="duty-acct-link" onclick="KGAccount.confirmSignOut()">' + esc(t('out')) + '</button>';
      return;
    }
    var n = used().length;
    if (!n) { el.className = 'duty-acct'; el.innerHTML = ''; return; }
    el.className = 'duty-acct free';
    el.innerHTML = '<span class="duty-acct-t"><b class="duty-acct-tag">' + Math.min(n, FREE) + '/' + FREE + '</b> ' + esc(t('free', n)) + ' ' +
      '<button type="button" class="duty-acct-link" onclick="KGDuty.signup()">' + esc(t('free_cta')) + '</button></span>';
  }

  function finish() {
    flush(); paint();
    var no = pending; pending = null;
    if (no != null && typeof window.clickRow === 'function') window.clickRow(no);
  }
  function signup() { closeGate(); KGAccount.open({ reason: 'duty', screen: 'register', onDone: finish }); }
  function signin() { closeGate(); KGAccount.open({ reason: 'duty', screen: 'signin', onDone: finish }); }

  var gateCar = '';
  function gate(no, car) {
    pending = no; gateCar = car || '';
    var o = $('dutyGate');
    if (!o) {
      o = document.createElement('div'); o.id = 'dutyGate'; o.className = 'acct-overlay acct-sheet';
      o.addEventListener('click', function (e) { if (e.target === o) closeGate(); });
      document.body.appendChild(o);
    }
    o.innerHTML = '<div class="acct-modal" role="dialog" aria-modal="true" aria-labelledby="dutyGateT">' +
      '<div class="acct-head"><h2 class="acct-title" id="dutyGateT">' + esc(t('gate_t')) + '</h2><button type="button" class="acct-x" aria-label="' + esc(t('close')) + '" onclick="KGDuty.closeGate()">×</button></div>' +
      '<p class="acct-sub">' + esc(t('gate_s')) + '</p>' +
      (gateCar ? '<div class="duty-gate-car"><span class="duty-gate-lock" aria-hidden="true"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.2"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg></span><span class="duty-gate-name">' + esc(gateCar) + '</span></div>' : '') +
      '<ul class="duty-gate-list"><li>' + esc(t('b1')) + '</li><li>' + esc(t('b2')) + '</li><li>' + esc(t('b3')) + '</li></ul>' +
      '<button type="button" class="acct-go" onclick="KGDuty.signup()">' + esc(t('signup')) + '</button>' +
      '<div class="acct-alt">' + esc(t('have')) + ' <button type="button" class="acct-link" onclick="KGDuty.signin()">' + esc(t('signin')) + '</button></div></div>';
    o.classList.add('open'); document.body.classList.add('acct-open');
    if (window.gtag) try { gtag('event', 'duty_signup_prompt'); } catch (e) {}
  }
  function closeGate() { var o = $('dutyGate'); if (o) o.classList.remove('open'); document.body.classList.remove('acct-open'); }

  var css = document.createElement('style');
  css.textContent =
    '.duty-acct{display:none}.duty-acct.free,.duty-acct.in{display:flex;align-items:center;gap:10px;flex-wrap:wrap;border-radius:10px;padding:10px 12px;margin:0 0 14px;font:500 12.5px/1.5 Inter,sans-serif}' +
    '.duty-acct.free{background:#FFF7E6;border:1px solid #F5D9A6;color:#6B4A0E}.duty-acct.in{background:#ECFDF3;border:1px solid #BBF0CF;color:#166534}' +
    '.duty-acct-t{flex:1;min-width:0}.duty-acct-tag{display:inline-block;background:#14182A;color:#fff;border-radius:6px;padding:1px 7px;margin-right:2px;font:700 11px Inter,sans-serif}' +
    '.duty-acct-ic{font-weight:700}.duty-acct-link{border:0;background:none;padding:2px 0;font:600 12.5px Inter,sans-serif;color:#DC2626;text-decoration:underline;cursor:pointer;text-align:left}' +
    '.duty-acct.in .duty-acct-link{color:#166534}' +
    '.duty-gate-car{display:flex;align-items:center;gap:10px;border:1px solid #E6E8F0;border-radius:10px;padding:10px 12px;margin:0 0 12px;background:#F4F5F8}' +
    '.duty-gate-lock{width:32px;height:32px;border-radius:8px;background:#14182A;display:flex;align-items:center;justify-content:center;flex:none}' +
    '.duty-gate-name{font:600 13.5px Inter,sans-serif;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
    '.duty-gate-list{list-style:none;margin:0 0 6px;padding:0}.duty-gate-list li{display:flex;gap:10px;font:400 13.5px/1.45 Inter,sans-serif;padding:5px 0;color:#14182A}' +
    '.duty-gate-list li:before{content:"✓";flex:none;width:20px;height:20px;border-radius:50%;background:#FDECEC;color:#DC2626;font:700 12px/20px Inter,sans-serif;text-align:center}' +
    // The duty page's colours and heading font for the shared account screens
    '.acct-modal{color:#14182A}.acct-title{font-family:Oswald,sans-serif!important;font-weight:600!important;font-size:23px!important;letter-spacing:.3px!important;text-transform:uppercase}' +
    'html[lang=zh] .acct-title,html[lang=zh-Hans] .acct-title{text-transform:none}' +
    '.acct-go{background:#DC2626!important;font-family:Oswald,sans-serif!important;font-weight:600!important}.acct-link,.acct-chk a{color:#DC2626!important}' +
    '.acct-field input:focus,.acct-csearch input:focus{border-color:#DC2626!important}.acct-chk input{accent-color:#DC2626!important}';
  document.head.appendChild(css);

  function init() {
    if (!window.supabase || !window.KGAccount || !window.KGCountries) return;   // offline or blocked: the calculator still works
    sb = window.supabase.createClient(SB_URL, SB_KEY);
    KGAccount.init(sb, { app: 'duty' });
    KGAccount.onChange(function (m) { if (m) flush(); paint(); });
    (window.__dutyQ || []).forEach(record); window.__dutyQ = [];
    paint();
  }
  window.KGDuty = {
    allow: function (no, car) { return sb ? allow(no, car) : true; },
    record: function (v) { if (sb) record(v); },
    paint: paint, signup: signup, signin: signin, closeGate: closeGate,
    lang: function () { paint(); if (window.KGAccount) KGAccount.render(); var o = $('dutyGate'); if (o && o.classList.contains('open')) gate(pending, gateCar); }
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
