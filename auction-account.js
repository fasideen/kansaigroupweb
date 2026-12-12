// Bidder account: register once (name, WhatsApp number, 4-digit PIN), sign in with number + PIN on
// any phone or browser, stay signed in for 30 days. Used by auctions.html and auction-car.html.
//
//   KGAccount.init(sb)            start; reads the saved sign-in and checks it with the server
//   KGAccount.me()                {name, phone, blocked, entries:{auction_id: status}} or null
//   KGAccount.token()             the sign-in token for the bidding functions
//   KGAccount.refresh()           re-read the account (entries change when staff confirm a deposit)
//   KGAccount.open({reason, car, onDone})   sign in / register screen; onDone(me) after success
//   KGAccount.signOut()
//   KGAccount.onChange(fn)        fn(me) whenever the account changes
//   KGAccount.render()            redraw the nav chip and an open screen (after a language change)
(function () {
  var TOKEN_KEY = 'kansaiSession', ME_KEY = 'kansaiAccount', PHONE_KEY = 'kansaiLastPhone';
  var TERMS_VERSION = '2026-12-12-auction-2';
  var WA_NUMBER = '601151177026';
  var sb = null, me = null, tok = null, ctxAuction = null, listeners = [], opts = {}, screen = null, busy = false, draft = {};

  try { tok = localStorage.getItem(TOKEN_KEY); me = tok ? JSON.parse(localStorage.getItem(ME_KEY) || 'null') : null; } catch (e) {}
  // Clean up the old per-device bidder code.
  try { ['kansaiBidderCode', 'kansaiBidderStatus', 'kansaiMyBids'].forEach(function (k) { localStorage.removeItem(k); }); } catch (e) {}

  function t() { return window.tr.apply(null, arguments); }
  function esc(s) { return s == null ? '' : String(s).replace(/[&<>"']/g, function (m) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]; }); }
  function $(id) { return document.getElementById(id); }

  // "+60 12-345 6789" / "012 345 6789" / "0060..." → "60123456789"; null when the country is unclear.
  function normPhone(v) {
    var p = String(v || '').normalize('NFKC').replace(/\(0\)/g, '');
    var plus = p.trim().charAt(0) === '+';
    var d = p.replace(/\D/g, ''), out;
    if (!d) return null;
    if (plus) out = d;
    else if (d.indexOf('00') === 0) out = d.slice(2);
    else if (d.indexOf('60') === 0) out = d;
    else if (d.charAt(0) === '0') out = '60' + d.slice(1);
    else if (d.charAt(0) === '1' && d.length >= 9 && d.length <= 10) out = '60' + d;
    else return null;
    return (out.length >= 10 && out.length <= 14) ? out : null;
  }
  function showPhone(d) {
    if (/^60\d{8,10}$/.test(d)) { var r = d.slice(2); return '+60 ' + r.slice(0, 2) + '-' + r.slice(2, r.length - 4) + ' ' + r.slice(-4); }
    return d ? '+' + d : '';
  }
  function lastPhone() { try { return localStorage.getItem(PHONE_KEY) || ''; } catch (e) { return ''; } }

  function save(nextMe, nextTok) {
    if (nextTok !== undefined) tok = nextTok;
    me = nextMe;
    try {
      if (tok) localStorage.setItem(TOKEN_KEY, tok); else localStorage.removeItem(TOKEN_KEY);
      if (me) localStorage.setItem(ME_KEY, JSON.stringify(me)); else localStorage.removeItem(ME_KEY);
      if (me && me.phone) localStorage.setItem(PHONE_KEY, me.phone);
    } catch (e) {}
    renderNav();
    listeners.forEach(function (fn) { try { fn(me); } catch (e) { console.error(e); } });
  }
  function fromServer(d) {
    var o = { name: d.name, phone: d.phone, blocked: !!d.blocked, entries: d.entries || {} };
    if (d.mine_auction) { o.mine_auction = d.mine_auction; o.mine = d.mine || []; }
    return o;
  }

  async function refresh() {
    if (!tok || !sb) return me;
    try {
      var r = await sb.rpc('account_me', ctxAuction ? { p_token: tok, p_auction: ctxAuction } : { p_token: tok });
      if (r.error) return me;                   // offline: keep the saved state
      if (!r.data || r.data.ok !== true) { save(null, null); return null; }
      var next = fromServer(r.data);
      if (JSON.stringify(next) !== JSON.stringify(me)) save(next);
      return me;
    } catch (e) { return me; }
  }

  async function signOut() {
    var old = tok;
    save(null, null);
    if (old && sb) { try { await sb.rpc('account_signout', { p_token: old }); } catch (e) {} }
  }
  function confirmSignOut() { if (confirm(t('ac_signout_confirm'))) signOut(); }

  // ── Nav chip ──
  function renderNav() {
    var el = $('acctNav'); if (!el) return;
    el.classList.toggle('in', !!me);
    el.innerHTML = me
      ? '<span class="acct-who"><span class="acct-lbl">' + esc(t('ac_signed_as')) + '</span> <strong>' + esc(me.name) + '</strong></span><button type="button" class="acct-out" onclick="KGAccount.confirmSignOut()">' + esc(t('ac_signout')) + '</button>'
      : '<button type="button" class="acct-in" onclick="KGAccount.open({reason:\'nav\'})">' + esc(t('ac_signin')) + '</button>';
  }

  // ── Screens ──
  function ensureModal() {
    if ($('acctModal')) return;
    var o = document.createElement('div');
    o.className = 'acct-overlay'; o.id = 'acctModal';
    o.innerHTML = '<div class="acct-modal" id="acctInner" role="dialog" aria-modal="true" aria-labelledby="acctTitle"></div>';
    o.addEventListener('click', function (e) { if (e.target === o) close(); });
    document.body.appendChild(o);
  }
  function close() { var o = $('acctModal'); if (o) o.classList.remove('open'); document.body.classList.remove('acct-open'); screen = null; }
  function head(title) { return '<div class="acct-head"><h2 class="acct-title" id="acctTitle">' + esc(title) + '</h2><button type="button" class="acct-x" aria-label="Close" onclick="KGAccount.close()">×</button></div>'; }
  function reasonLine() {
    if (opts.reason === 'join' && opts.car) return '<p class="acct-sub">' + t('ac_join_sub', esc(opts.car)) + '</p>';
    return '<p class="acct-sub">' + t('ac_nav_sub') + '</p>';
  }
  function field(id, label, attrs, value, hint) {
    return '<div class="acct-field"><label for="' + id + '">' + esc(label) + '</label><input id="' + id + '" ' + attrs + ' value="' + esc(value || '') + '" oninput="KGAccount._ok(\'' + id + '\')">' +
      (hint ? '<div class="acct-hint">' + esc(hint) + '</div>' : '') + '<div class="acct-ferr" id="' + id + 'Err"></div></div>';
  }
  var PIN_ATTRS = 'inputmode="numeric" pattern="[0-9]*" maxlength="4" autocomplete="off" class="pin"';
  function registerHTML() {
    return head(t('ac_reg_title')) + reasonLine() +
      field('acName', t('m_name'), 'type="text" autocomplete="name" maxlength="80" placeholder="' + esc(t('m_name_ph')) + '"', draft.name) +
      field('acPhone', t('m_phone'), 'type="tel" autocomplete="tel" inputmode="tel" maxlength="24" placeholder="012-345 6789"', draft.phone) +
      field('acPin', t('ac_pin_choose'), 'type="tel" ' + PIN_ATTRS, '', t('ac_pin_hint')) +
      '<label class="acct-chk"><input type="checkbox" id="acAgree" onchange="KGAccount._clr()"><span>' + t('r_agree', '<a href="auction-terms.html" target="_blank" rel="noopener">' + esc(t('terms')) + '</a>', '<a href="auction-privacy.html" target="_blank" rel="noopener">' + esc(t('privacy_notice')) + '</a>') + '</span></label>' +
      '<div class="acct-err" id="acErr" role="alert"></div>' +
      '<button type="button" class="acct-go" id="acGo" onclick="KGAccount._register()">' + esc(t('ac_reg_btn')) + '</button>' +
      '<div class="acct-alt">' + esc(t('ac_have')) + ' <button type="button" class="acct-link" onclick="KGAccount._show(\'signin\')">' + esc(t('ac_signin')) + '</button></div>';
  }
  function signinHTML() {
    return head(t('ac_in_title')) + reasonLine() +
      field('acPhone', t('m_phone'), 'type="tel" autocomplete="tel" inputmode="tel" maxlength="24" placeholder="012-345 6789"', draft.phone) +
      field('acPin', t('ac_pin'), 'type="password" ' + PIN_ATTRS + ' onkeydown="if(event.key===\'Enter\')KGAccount._signin()"', '') +
      '<div class="acct-err" id="acErr" role="alert"></div>' +
      '<button type="button" class="acct-go" id="acGo" onclick="KGAccount._signin()">' + esc(t('ac_signin')) + '</button>' +
      '<div class="acct-alt"><button type="button" class="acct-link" onclick="KGAccount._show(\'forgot\')">' + esc(t('ac_forgot')) + '</button></div>' +
      '<div class="acct-alt">' + esc(t('ac_new')) + ' <button type="button" class="acct-link" onclick="KGAccount._show(\'register\')">' + esc(t('ac_create')) + '</button></div>';
  }
  function forgotHTML() {
    var p = normPhone(draft.phone);
    var msg = 'Hi Kansai Group, I forgot my auction PIN. Please send me a reset code.' + (p ? '\nMy number: ' + showPhone(p) : '');
    return head(t('ac_fg_title')) +
      '<p class="acct-sub">' + esc(t('ac_fg_sub')) + '</p>' +
      '<a class="acct-wa" target="_blank" rel="noopener" href="https://wa.me/' + WA_NUMBER + '?text=' + encodeURIComponent(msg) + '">' + esc(t('ac_fg_wa')) + '</a>' +
      field('acPhone', t('m_phone'), 'type="tel" autocomplete="tel" inputmode="tel" maxlength="24" placeholder="012-345 6789"', draft.phone) +
      field('acCode', t('ac_fg_code'), 'type="tel" inputmode="numeric" pattern="[0-9]*" maxlength="6" autocomplete="one-time-code" class="pin"', '') +
      field('acPin', t('ac_pin_new'), 'type="tel" ' + PIN_ATTRS, '', t('ac_pin_hint')) +
      '<div class="acct-err" id="acErr" role="alert"></div>' +
      '<button type="button" class="acct-go" id="acGo" onclick="KGAccount._reset()">' + esc(t('ac_fg_btn')) + '</button>' +
      '<div class="acct-alt"><button type="button" class="acct-link" onclick="KGAccount._show(\'signin\')">' + esc(t('ac_back_signin')) + '</button></div>';
  }
  function keepDraft() {
    var n = $('acName'), p = $('acPhone');
    if (n) draft.name = n.value; if (p) draft.phone = p.value;
  }
  function show(which) {
    keepDraft();
    ensureModal();
    screen = which;
    $('acctInner').innerHTML = which === 'register' ? registerHTML() : which === 'forgot' ? forgotHTML() : signinHTML();
    $('acctModal').classList.add('open'); document.body.classList.add('acct-open');
    var first = $('acctInner').querySelector('input:not([type=checkbox])');
    if (which === 'signin' && draft.phone) first = $('acPin');
    if (first && window.matchMedia('(hover:hover)').matches) first.focus();
  }
  function open(o) {
    opts = o || {};
    draft = { phone: lastPhone() ? showPhone(lastPhone()) : '' };
    show(lastPhone() ? 'signin' : 'register');
  }

  function err(msg, html) { var e = $('acErr'); if (!e) return; if (html) e.innerHTML = msg; else e.textContent = msg; e.style.display = 'block'; }
  function clr() { var e = $('acErr'); if (e) { e.textContent = ''; e.style.display = 'none'; } }
  function ok(id) { var e = $(id + 'Err'); if (e) { e.textContent = ''; e.classList.remove('show'); } var i = $(id); if (i) i.removeAttribute('aria-invalid'); clr(); }
  function bad(id, msg) { var e = $(id + 'Err'); if (e) { e.textContent = msg; e.classList.add('show'); } var i = $(id); if (i) i.setAttribute('aria-invalid', 'true'); }
  function firstBad() { var f = document.querySelector('#acctInner [aria-invalid="true"]'); if (f) f.focus(); }
  function pinVal(id) { return ($(id).value || '').replace(/\D/g, ''); }
  function weakPin(p) { return /^(\d)\1{3}$/.test(p) || '0123456789'.indexOf(p) >= 0 || '9876543210'.indexOf(p) >= 0; }

  async function run(btnLabel, fn) {
    if (busy) return;
    var btn = $('acGo'); busy = true; if (btn) { btn.disabled = true; btn.textContent = t('m_sending'); }
    try { await fn(); }
    catch (e) { console.error(e); err(e && e.code === 'P0001' ? e.message : t('ac_e_conn')); }
    finally { busy = false; if (btn && btn.isConnected) { btn.disabled = false; btn.textContent = btnLabel; } }
  }
  function done(d) {
    save(fromServer(d), d.token);
    close();
    var cb = opts.onDone; opts = {};
    if (typeof cb === 'function') cb(me);
    refresh();   // picks up this account's own bids on the car being viewed
  }

  function register() {
    clr();
    var name = $('acName').value.trim().replace(/\s+/g, ' '), phone = normPhone($('acPhone').value), pin = pinVal('acPin'), b = false;
    if (name.length < 2) { bad('acName', t('e_name')); b = true; }
    if (!$('acPhone').value.trim()) { bad('acPhone', t('e_phone_empty')); b = true; }
    else if (!phone) { bad('acPhone', t('e_phone_bad')); b = true; }
    if (pin.length !== 4) { bad('acPin', t('ac_e_pin4')); b = true; }
    else if (weakPin(pin)) { bad('acPin', t('ac_e_weak')); b = true; }
    if (!b && !$('acAgree').checked) { err(t('e_agree')); b = true; }
    if (b) { firstBad(); return; }
    return run(t('ac_reg_btn'), async function () {
      var r = await sb.rpc('account_register', { p_name: name, p_phone: phone, p_pin: pin, p_terms: TERMS_VERSION });
      if (r.error) throw r.error;
      var d = r.data || {};
      if (d.ok === true) { if (window.kgTrack) try { window.kgTrack('account_register', null); } catch (e) {} done(d); return; }
      if (d.reason === 'exists') { draft.phone = showPhone(phone); show('signin'); err(t('ac_e_exists')); return; }
      if (d.reason === 'weak_pin') { bad('acPin', t('ac_e_weak')); return; }
      if (d.reason === 'pin_format') { bad('acPin', t('ac_e_pin4')); return; }
      err(t('ac_e_conn'));
    });
  }
  function signin() {
    clr();
    var phone = normPhone($('acPhone').value), pin = pinVal('acPin'), b = false;
    if (!$('acPhone').value.trim()) { bad('acPhone', t('e_phone_empty')); b = true; }
    else if (!phone) { bad('acPhone', t('e_phone_bad')); b = true; }
    if (pin.length !== 4) { bad('acPin', t('ac_e_pin4')); b = true; }
    if (b) { firstBad(); return; }
    return run(t('ac_signin'), async function () {
      var r = await sb.rpc('account_signin', { p_phone: phone, p_pin: pin });
      if (r.error) throw r.error;
      var d = r.data || {};
      if (d.ok === true) { done(d); return; }
      $('acPin').value = '';
      if (d.reason === 'no_account') { err(esc(t('ac_e_noacct')) + ' <button type="button" class="acct-link" onclick="KGAccount._show(\'register\')">' + esc(t('ac_create')) + '</button>', true); return; }
      if (d.reason === 'no_pin') { show('register'); err(t('ac_e_nopin')); return; }
      if (d.reason === 'locked') { err(t('ac_e_locked', d.minutes >= 60 ? Math.ceil(d.minutes / 60) + ' h' : d.minutes + ' min')); return; }
      if (d.reason === 'wrong') { bad('acPin', t('ac_e_wrong', d.left)); $('acPin').focus(); return; }
      err(t('ac_e_conn'));
    });
  }
  function reset() {
    clr();
    var phone = normPhone($('acPhone').value), code = ($('acCode').value || '').replace(/\D/g, ''), pin = pinVal('acPin'), b = false;
    if (!phone) { bad('acPhone', $('acPhone').value.trim() ? t('e_phone_bad') : t('e_phone_empty')); b = true; }
    if (code.length !== 6) { bad('acCode', t('ac_e_code6')); b = true; }
    if (pin.length !== 4) { bad('acPin', t('ac_e_pin4')); b = true; }
    else if (weakPin(pin)) { bad('acPin', t('ac_e_weak')); b = true; }
    if (b) { firstBad(); return; }
    return run(t('ac_fg_btn'), async function () {
      var r = await sb.rpc('account_reset_pin', { p_phone: phone, p_code: code, p_pin: pin });
      if (r.error) throw r.error;
      var d = r.data || {};
      if (d.ok === true) { done(d); return; }
      if (d.reason === 'wrong') { bad('acCode', t('ac_e_code_wrong')); return; }
      if (d.reason === 'expired') { err(t('ac_e_code_expired')); return; }
      if (d.reason === 'weak_pin' || d.reason === 'pin_format') { bad('acPin', t('ac_e_weak')); return; }
      err(t('ac_e_conn'));
    });
  }

  function render() {
    renderNav();
    if (screen && $('acctModal') && $('acctModal').classList.contains('open')) show(screen);
  }

  var css = document.createElement('style');
  css.textContent =
    '#acctNav{display:flex;align-items:center;gap:8px;font:500 12.5px Inter,sans-serif;color:#6B7280;min-width:0}' +
    '#acctNav .acct-who{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:180px}#acctNav .acct-who strong{color:#111827}' +
    '#acctNav button{border:1px solid #E5E7EB;background:#fff;border-radius:8px;min-height:34px;padding:6px 12px;font:600 12.5px Inter,sans-serif;cursor:pointer;white-space:nowrap;color:#111827}' +
    '#acctNav .acct-in{background:#E60012;border-color:#E60012;color:#fff}' +
    '#acctNav .acct-out{color:#6B7280}' +
    '@media (max-width:600px){#acctNav.in{flex-direction:column;align-items:flex-end;gap:0;line-height:1.25}#acctNav .acct-lbl{display:none}#acctNav .acct-who{max-width:84px;font-size:12px}' +
    '#acctNav .acct-out{border:0;background:none;min-height:0;padding:2px 0;font-size:11.5px;color:#E60012;text-decoration:underline}}' +
    '@media (max-width:400px){#acctNav .acct-who{max-width:62px}#acctNav .acct-in{padding:6px 9px}}' +
    '.acct-overlay{position:fixed;inset:0;background:rgba(17,24,39,.6);backdrop-filter:blur(3px);display:none;align-items:center;justify-content:center;z-index:120;padding:20px}' +
    '.acct-overlay.open{display:flex}body.acct-open{overflow:hidden}' +
    '.acct-modal{background:#fff;border-radius:16px;max-width:420px;width:100%;max-height:92vh;overflow-y:auto;padding:26px;box-shadow:0 20px 60px rgba(0,0,0,.3);font-family:Inter,sans-serif;color:#111827}' +
    '.acct-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px}' +
    '.acct-title{font-family:"Bebas Neue",sans-serif;font-size:26px;letter-spacing:1px;font-weight:400;line-height:1.1}' +
    '.acct-x{border:0;background:none;font-size:26px;line-height:1;color:#6B7280;cursor:pointer;min-width:40px;min-height:40px;margin:-8px -10px 0 0}' +
    '.acct-sub{font-size:13px;color:#6B7280;margin:6px 0 18px;line-height:1.55}.acct-sub strong{color:#111827}' +
    '.acct-field{margin-bottom:13px}.acct-field label{font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.5px;display:block;margin-bottom:6px}' +
    '.acct-field input{width:100%;padding:12px 14px;border:1.5px solid #E5E7EB;border-radius:9px;font-size:16px;font-family:Inter,sans-serif;background:#F9FAFB;outline:none}' +
    '.acct-field input:focus{border-color:#E60012;background:#fff}.acct-field input[aria-invalid=true]{border-color:#E60012}' +
    '.acct-field input.pin{font-family:"JetBrains Mono",monospace;letter-spacing:8px;font-size:20px;text-align:center}' +
    '.acct-hint{font-size:11px;color:#6B7280;margin-top:5px}' +
    '.acct-ferr{display:none;font-size:12px;color:#E60012;margin-top:5px}.acct-ferr.show{display:block}' +
    '.acct-chk{display:flex;gap:10px;align-items:flex-start;font-size:12.5px;color:#374151;line-height:1.5;margin:4px 0 6px;cursor:pointer}.acct-chk input{width:18px;height:18px;margin-top:1px;flex:none;accent-color:#E60012}.acct-chk a{color:#E60012;text-decoration:underline}' +
    '.acct-err{display:none;background:rgba(230,0,18,.06);border:1px solid rgba(230,0,18,.2);color:#E60012;font-size:12.5px;padding:10px 12px;border-radius:8px;margin-top:10px;line-height:1.5}' +
    '.acct-go{width:100%;min-height:50px;margin-top:14px;border:0;border-radius:10px;background:#E60012;color:#fff;font-family:Rajdhani,sans-serif;font-size:16px;font-weight:700;letter-spacing:1px;text-transform:uppercase;cursor:pointer}' +
    '.acct-go:disabled{background:#6B7280;cursor:wait}' +
    '.acct-alt{text-align:center;font-size:13px;color:#6B7280;margin-top:12px}' +
    '.acct-link{border:0;background:none;color:#E60012;font:600 13px Inter,sans-serif;text-decoration:underline;cursor:pointer;padding:6px 2px}' +
    '.acct-wa{display:flex;align-items:center;justify-content:center;min-height:46px;border-radius:10px;background:#25D366;color:#fff;font-weight:700;font-size:14px;margin-bottom:16px;text-decoration:none}';
  document.head.appendChild(css);

  window.KGAccount = {
    init: function (client) { sb = client; renderNav(); return refresh(); },
    me: function () { return me; },
    setAuction: function (id) { ctxAuction = id || null; },
    token: function () { return tok; },
    refresh: refresh,
    open: open,
    close: close,
    signOut: signOut,
    confirmSignOut: confirmSignOut,
    // A sign-in the server no longer knows (expired or signed out elsewhere).
    expired: function () { save(null, null); },
    setEntry: function (auctionId, status) { if (!me) return; var e = Object.assign({}, me.entries); e[auctionId] = status; save(Object.assign({}, me, { entries: e })); },
    onChange: function (fn) { listeners.push(fn); },
    render: render,
    showPhone: showPhone,
    _show: show, _register: register, _signin: signin, _reset: reset, _ok: ok, _clr: clr
  };
  document.addEventListener('DOMContentLoaded', renderNav);
})();
