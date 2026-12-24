// Kansai Group account: register once (name, WhatsApp number with its country code, 4-digit PIN),
// sign in with number + PIN on any phone or browser, stay signed in for 30 days.
// Used by the auction pages and the duty calculator. Needs kg-countries.js and kg-account-i18n.js.
//
//   KGAccount.init(sb, {app})     start; app 'duty' on the duty calculator (its own consent line, no
//                                 auction terms). Reads the saved sign-in and checks it with the server
//   KGAccount.me()                {name, phone, blocked, entries:{auction_id: status}} or null
//   KGAccount.token()             the sign-in token for the bidding functions
//   KGAccount.refresh()           re-read the account (entries change when staff confirm a deposit)
//   KGAccount.open({reason, car, onDone, text})   sign in / register screen; onDone(me) after success;
//                                           reason (join, offer, comment, watch, request, nav) is saved with a new account
//                                           text(key) rewords the register screen (see ov below)
//   KGAccount.signOut()
//   KGAccount.onChange(fn)        fn(me) whenever the account changes
//   KGAccount.render()            redraw the nav chip and an open screen (after a language change)
(function () {
  var TOKEN_KEY = 'kansaiSession', ME_KEY = 'kansaiAccount', PHONE_KEY = 'kansaiLastPhone';
  var TERMS_VERSION = '2026-12-12-auction-2';
  var DUTY_TERMS = 'duty-2026-12-16';
  var app = 'auction', termsAsked = false;
  var WA_NUMBER = '601151177026';
  var sb = null, me = null, tok = null, ctxAuction = null, listeners = [], opts = {}, screen = null, busy = false, draft = {};

  try { tok = localStorage.getItem(TOKEN_KEY); me = tok ? JSON.parse(localStorage.getItem(ME_KEY) || 'null') : null; } catch (e) {}
  // Clean up the old per-device bidder code.
  try { ['kansaiBidderCode', 'kansaiBidderStatus', 'kansaiMyBids'].forEach(function (k) { localStorage.removeItem(k); }); } catch (e) {}

  // Account strings live in kg-account-i18n.js; anything else falls back to the page's own tr().
  function lang() {
    if (typeof window.KGAccountLang === 'function') return window.KGAccountLang();
    return window.KGI18N ? window.KGI18N.lang() : 'en';
  }
  function t(k) {
    var L = window.KG_ACCOUNT_I18N || {}, v = (L[lang()] || {})[k];
    if (v === undefined) v = (L.en || {})[k];
    if (v === undefined) return window.tr ? window.tr.apply(null, arguments) : k;
    var a = [].slice.call(arguments, 1);
    if (typeof v === 'function') return v.apply(null, a);
    return String(v).replace(/\{(\d)\}/g, function (m, i) { return a[i] == null ? '' : a[i]; });
  }
  function esc(s) { return s == null ? '' : String(s).replace(/[&<>"']/g, function (m) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]; }); }
  function $(id) { return document.getElementById(id); }

  // The number is typed after a country button (+60 unless changed). Stored as digits with the
  // country code first: "60123456789". The server takes 10 to 14 digits.
  function phoneVal() {
    var p = $('acPhone'); if (!p) return null;
    var d = KGCountries.join(draft.iso, p.value);
    return d && d.length >= 10 && d.length <= 14 ? d : null;
  }
  function showPhone(d) { return KGCountries.format(d); }
  // A stored number → the country button and what goes in the box ("12-345 6789").
  function draftFrom(d) {
    var s = d && KGCountries.split(d);
    if (!s) return { iso: 'MY', num: '' };
    return { iso: s.iso, num: KGCountries.format(d).replace(/^\+\d+\s*/, '') };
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
    if (d.auction_terms === false) o.auction_terms = false;   // made on the duty calculator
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
      askTerms();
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
  // opts.onClose: the visitor closed the screen without signing in (not called after a sign-in).
  function close() { var o = $('acctModal'), was = o && o.classList.contains('open'), oc = opts.onClose; if (o) o.classList.remove('open'); document.body.classList.remove('acct-open'); screen = null; if (was && typeof oc === 'function') { opts = {}; oc(); } }
  function head(title) { return '<div class="acct-head"><h2 class="acct-title" id="acctTitle">' + esc(title) + '</h2><button type="button" class="acct-x" aria-label="Close" onclick="KGAccount.close()">×</button></div>'; }
  // A page can reword the register screen for its own moment: opts.text(key) returns the words, or null to keep ours.
  // Keys: reg_title, reg_sub, reg_btn, lead (HTML shown above the form).
  function ov(k, def) { var v = typeof opts.text === 'function' ? opts.text(k) : null; return v == null ? def : v; }
  function reasonLine() {
    if (screen === 'register' && ov('reg_sub', null) != null) return '<p class="acct-sub">' + esc(ov('reg_sub')) + '</p>';
    if (opts.reason === 'join' && opts.car) return '<p class="acct-sub">' + t('ac_join_sub', esc(opts.car)) + '</p>';
    if (app === 'duty') return '<p class="acct-sub">' + esc(t(screen === 'register' ? 'ac_duty_sub' : 'ac_duty_in_sub')) + '</p>';
    return '<p class="acct-sub">' + t('ac_nav_sub') + '</p>';
  }
  function field(id, label, attrs, value, hint) {
    return '<div class="acct-field"><label for="' + id + '">' + esc(label) + '</label><input id="' + id + '" ' + attrs + ' value="' + esc(value || '') + '" oninput="KGAccount._ok(\'' + id + '\')">' +
      (hint ? '<div class="acct-hint">' + esc(hint) + '</div>' : '') + '<div class="acct-ferr" id="' + id + 'Err"></div></div>';
  }
  var PIN_ATTRS = 'inputmode="numeric" pattern="[0-9]*" maxlength="4" autocomplete="off" class="pin"';
  // WhatsApp number: country button + the number, and a line that shows how it will be saved.
  function phoneField() {
    var c = KGCountries.get(draft.iso) || KGCountries.get('MY');
    return '<div class="acct-field"><label for="acPhone">' + esc(t('ac_phone')) + '</label><div class="acct-ph">' +
      '<button type="button" class="acct-cc" id="acCC" onclick="KGAccount._show(\'country\')" aria-label="' + esc(t('ac_cc_label', KGCountries.name(c.iso, lang()), '+' + c.dial)) + '">' +
      '<span class="acct-flag" aria-hidden="true">' + KGCountries.flag(c.iso) + '</span>+' + c.dial + '<span class="acct-caret" aria-hidden="true">▾</span></button>' +
      '<input id="acPhone" type="tel" autocomplete="tel-national" inputmode="tel" maxlength="24" placeholder="' + (c.iso === 'MY' ? '12-345 6789' : '') + '" value="' + esc(draft.num || '') + '" oninput="KGAccount._phone()"></div>' +
      '<div class="acct-hint" id="acSaved">' + savedLine() + '</div><div class="acct-ferr" id="acPhoneErr"></div></div>';
  }
  function savedLine() {
    var p = $('acPhone'), d = KGCountries.join(draft.iso, p ? p.value : draft.num);
    return d && d.length >= 10 && d.length <= 14 ? esc(t('ac_saved_as')) + ' <b>' + esc(showPhone(d)) + '</b>' : '';
  }
  // Typing "+65 …" or "0065 …" moves the country button to that country.
  function onPhone() {
    ok('acPhone');
    var v = $('acPhone').value.trim();
    if (/^(\+|00)/.test(v)) {
      var s = KGCountries.split(v.replace(/^00/, '').replace(/\D/g, ''));
      if (s && s.iso !== draft.iso && KGCountries.get(draft.iso).dial !== s.dial) {
        draft.iso = s.iso;
        var c = KGCountries.get(s.iso), b = $('acCC');
        if (b) { b.innerHTML = '<span class="acct-flag" aria-hidden="true">' + KGCountries.flag(c.iso) + '</span>+' + c.dial + '<span class="acct-caret" aria-hidden="true">▾</span>'; b.setAttribute('aria-label', t('ac_cc_label', KGCountries.name(c.iso, lang()), '+' + c.dial)); }
      }
    }
    var el = $('acSaved'); if (el) el.innerHTML = savedLine();
  }
  function countryHTML() {
    var list = KGCountries.all(lang()), cur = draft.iso;
    function row(c) {
      return '<button type="button" class="acct-crow' + (c.iso === cur ? ' on' : '') + '" data-q="' + esc((c.name + ' ' + c.iso + ' +' + c.dial + ' ' + c.dial).toLowerCase()) + '" onclick="KGAccount._pickCountry(\'' + c.iso + '\')">' +
        '<span class="acct-flag" aria-hidden="true">' + c.flag + '</span><span class="acct-cname">' + esc(c.name) + '</span><span class="acct-cdial">+' + c.dial + '</span></button>';
    }
    var common = KGCountries.common.map(function (iso) { return list.filter(function (c) { return c.iso === iso; })[0]; }).filter(Boolean);
    return '<div class="acct-head"><h2 class="acct-title" id="acctTitle">' + esc(t('ac_cc_title')) + '</h2><button type="button" class="acct-x" aria-label="' + esc(t('ac_back')) + '" onclick="KGAccount._show(KGAccount._back())">×</button></div>' +
      '<div class="acct-csearch"><input id="acCSearch" type="search" autocomplete="off" placeholder="' + esc(t('ac_cc_search')) + '" oninput="KGAccount._filterCountry()" aria-label="' + esc(t('ac_cc_search')) + '"></div>' +
      '<div id="acCList"><div class="acct-cgroup">' + esc(t('ac_cc_common')) + '</div>' + common.map(row).join('') +
      '<div class="acct-cgroup">' + esc(t('ac_cc_all')) + '</div>' + list.map(row).join('') + '</div>' +
      '<div class="acct-alt" id="acCNone" style="display:none">' + esc(t('ac_cc_none')) + '</div>';
  }
  function filterCountry() {
    var q = ($('acCSearch').value || '').trim().toLowerCase().replace(/^\+/, ''), any = false, seen = {};
    var box = $('acCList');
    box.querySelectorAll('.acct-cgroup').forEach(function (g) { g.style.display = q ? 'none' : ''; });
    box.querySelectorAll('.acct-crow').forEach(function (r) {
      var iso = r.getAttribute('onclick');
      var hit = !q || r.getAttribute('data-q').indexOf(q) >= 0 || r.getAttribute('data-q').split(' ').some(function (w) { return w.indexOf(q) === 0; });
      if (q && hit) { if (seen[iso]) hit = false; else seen[iso] = 1; }   // a pinned country shows once
      r.style.display = hit ? '' : 'none'; if (hit) any = true;
    });
    $('acCNone').style.display = any ? 'none' : '';
  }
  function pickCountry(iso) { draft.iso = iso; show(back || 'register'); var p = $('acPhone'); if (p && window.matchMedia('(hover:hover)').matches) p.focus(); }
  function agreeLine() {
    var privacy = '<a href="auction-privacy.html" target="_blank" rel="noopener">' + esc(t('ac_privacy')) + '</a>';
    if (app === 'duty') return t('ac_duty_agree', privacy);
    return t('ac_agree', '<a href="auction-terms.html" target="_blank" rel="noopener">' + esc(t('ac_terms')) + '</a>', privacy);
  }
  function registerHTML() {
    return head(ov('reg_title', t(app === 'duty' ? 'ac_duty_reg_title' : 'ac_reg_title'))) + ov('lead', '') + reasonLine() +
      field('acName', t('ac_name'), 'type="text" autocomplete="name" maxlength="80" placeholder="' + esc(t('ac_name_ph')) + '"', draft.name) +
      phoneField() +
      field('acPin', t('ac_pin_choose'), 'type="tel" ' + PIN_ATTRS, '', t('ac_pin_hint')) +
      '<label class="acct-chk"><input type="checkbox" id="acAgree" onchange="KGAccount._clr()"' + (draft.agree ? ' checked' : '') + '><span>' + agreeLine() + '</span></label>' +
      '<div class="acct-err" id="acErr" role="alert"></div>' +
      '<button type="button" class="acct-go" id="acGo" onclick="KGAccount._register()">' + esc(ov('reg_btn', t(app === 'duty' ? 'ac_duty_reg_btn' : 'ac_reg_btn'))) + '</button>' +
      '<div class="acct-alt">' + esc(t('ac_have')) + ' <button type="button" class="acct-link" onclick="KGAccount._show(\'signin\')">' + esc(t('ac_signin')) + '</button></div>';
  }
  function signinHTML() {
    return head(t('ac_in_title')) + reasonLine() +
      phoneField() +
      field('acPin', t('ac_pin'), 'type="password" ' + PIN_ATTRS + ' onkeydown="if(event.key===\'Enter\')KGAccount._signin()"', '') +
      '<div class="acct-err" id="acErr" role="alert"></div>' +
      '<button type="button" class="acct-go" id="acGo" onclick="KGAccount._signin()">' + esc(t('ac_signin')) + '</button>' +
      '<div class="acct-alt"><button type="button" class="acct-link" onclick="KGAccount._show(\'forgot\')">' + esc(t('ac_forgot')) + '</button></div>' +
      '<div class="acct-alt">' + esc(t('ac_new')) + ' <button type="button" class="acct-link" onclick="KGAccount._show(\'register\')">' + esc(t(app === 'duty' ? 'ac_duty_reg_title' : 'ac_create')) + '</button></div>';
  }
  function forgotHTML() {
    var p = KGCountries.join(draft.iso, draft.num);
    var msg = 'Hi Kansai Group, I forgot my account PIN. Please send me a reset code.' + (p ? '\nMy number: ' + showPhone(p) : '');
    return head(t('ac_fg_title')) +
      '<p class="acct-sub">' + esc(t('ac_fg_sub')) + '</p>' +
      '<a class="acct-wa" target="_blank" rel="noopener" href="https://wa.me/' + WA_NUMBER + '?text=' + encodeURIComponent(msg) + '">' + esc(t('ac_fg_wa')) + '</a>' +
      phoneField() +
      field('acCode', t('ac_fg_code'), 'type="tel" inputmode="numeric" pattern="[0-9]*" maxlength="6" autocomplete="one-time-code" class="pin"', '') +
      field('acPin', t('ac_pin_new'), 'type="tel" ' + PIN_ATTRS, '', t('ac_pin_hint')) +
      '<div class="acct-err" id="acErr" role="alert"></div>' +
      '<button type="button" class="acct-go" id="acGo" onclick="KGAccount._reset()">' + esc(t('ac_fg_btn')) + '</button>' +
      '<div class="acct-alt"><button type="button" class="acct-link" onclick="KGAccount._show(\'signin\')">' + esc(t('ac_back_signin')) + '</button></div>';
  }
  // An account made on the duty calculator accepts the Auction Terms before joining or bidding.
  function termsHTML() {
    return head(t('ac_terms_title')) + '<p class="acct-sub">' + esc(t('ac_terms_sub')) + '</p>' +
      '<label class="acct-chk"><input type="checkbox" id="acAgree" onchange="KGAccount._clr()"><span>' + agreeLine() + '</span></label>' +
      '<div class="acct-err" id="acErr" role="alert"></div>' +
      '<button type="button" class="acct-go" id="acGo" onclick="KGAccount._acceptTerms()">' + esc(t('ac_terms_btn')) + '</button>';
  }
  function askTerms() {
    if (app === 'duty' || termsAsked || !me || me.auction_terms !== false) return;
    if ($('acctModal') && $('acctModal').classList.contains('open')) return;
    termsAsked = true; show('terms');
  }
  function acceptTerms() {
    clr();
    if (!$('acAgree').checked) { err(t('ac_e_agree')); return; }
    return run(t('ac_terms_btn'), async function () {
      var r = await sb.rpc('account_accept_terms', { p_token: tok, p_terms: TERMS_VERSION });
      if (r.error) throw r.error;
      var d = r.data || {};
      if (d.ok === true) { d.token = tok; done(d); return; }
      if (d.reason === 'signed_out') { save(null, null); show('signin'); return; }
      err(t('ac_e_conn'));
    });
  }
  var back = null;
  function keepDraft() {
    var n = $('acName'), p = $('acPhone'), a = $('acAgree');
    if (n) draft.name = n.value; if (p) draft.num = p.value; if (a) draft.agree = a.checked;
  }
  function show(which) {
    keepDraft();
    ensureModal();
    if (which === 'country') back = (screen === 'country' ? back : screen);
    screen = which;
    $('acctModal').classList.toggle('acct-sheet', app === 'duty');
    $('acctInner').innerHTML = which === 'register' ? registerHTML() : which === 'forgot' ? forgotHTML() : which === 'country' ? countryHTML() : which === 'terms' ? termsHTML() : signinHTML();
    $('acctModal').classList.add('open'); document.body.classList.add('acct-open');
    $('acctInner').scrollTop = 0;
    var first = $('acctInner').querySelector('input:not([type=checkbox])');
    if (which === 'signin' && draft.num) first = $('acPin');
    if (which === 'country') first = $('acCSearch');
    if (first && window.matchMedia('(hover:hover)').matches) first.focus();
  }
  function open(o) {
    opts = o || {};
    draft = draftFrom(lastPhone());
    show(opts.screen || (lastPhone() ? 'signin' : 'register'));
  }

  function err(msg, html) { var e = $('acErr'); if (!e) return; if (html) e.innerHTML = msg; else e.textContent = msg; e.style.display = 'block'; }
  function clr() { var e = $('acErr'); if (e) { e.textContent = ''; e.style.display = 'none'; } }
  function ok(id) { var e = $(id + 'Err'); if (e) { e.textContent = ''; e.classList.remove('show'); } var i = $(id); if (i) i.removeAttribute('aria-invalid'); clr(); }
  function bad(id, msg) { var e = $(id + 'Err'); if (e) { e.textContent = msg; e.classList.add('show'); } var i = $(id); if (i) i.setAttribute('aria-invalid', 'true'); }
  function firstBad() { var f = document.querySelector('#acctInner [aria-invalid="true"]'); if (f) f.focus(); }
  function pinVal(id) { return ($(id).value || '').replace(/\D/g, ''); }

  async function run(btnLabel, fn) {
    if (busy) return;
    var btn = $('acGo'); busy = true; if (btn) { btn.disabled = true; btn.textContent = t('ac_sending'); }
    try { await fn(); }
    catch (e) { console.error(e); err(e && e.code === 'P0001' ? e.message : t('ac_e_conn')); }
    finally { busy = false; if (btn && btn.isConnected) { btn.disabled = false; btn.textContent = btnLabel; } }
  }
  function done(d) {
    save(fromServer(d), d.token);
    if (app !== 'duty' && me && me.auction_terms === false) { termsAsked = true; show('terms'); return; }
    var cb = opts.onDone; opts = {};
    close();
    if (typeof cb === 'function') cb(me);
    refresh();   // picks up this account's own bids on the car being viewed
  }

  function register() {
    clr();
    var name = $('acName').value.trim().replace(/\s+/g, ' '), phone = phoneVal(), pin = pinVal('acPin'), b = false;
    if (name.length < 2) { bad('acName', t('ac_e_name')); b = true; }
    if (!$('acPhone').value.trim()) { bad('acPhone', t('ac_e_phone_empty')); b = true; }
    else if (!phone) { bad('acPhone', t('ac_e_phone_bad')); b = true; }
    if (pin.length !== 4) { bad('acPin', t('ac_e_pin4')); b = true; }
    if (!b && !$('acAgree').checked) { err(t(app === 'duty' ? 'ac_e_agree_duty' : 'ac_e_agree')); b = true; }
    if (b) { firstBad(); return; }
    return run(ov('reg_btn', t(app === 'duty' ? 'ac_duty_reg_btn' : 'ac_reg_btn')), async function () {
      var args = { p_name: name, p_phone: phone, p_pin: pin, p_terms: app === 'duty' ? DUTY_TERMS : TERMS_VERSION };
      if (app === 'duty') args.p_source = 'duty';
      // Where the account is made (the car page and what they were doing), for the Auction Manager.
      var where = { p_auction: opts.auction || ctxAuction || null, p_reason: opts.reason || (app === 'duty' ? 'duty' : 'nav'), p_page: location.pathname };
      var r = await sb.rpc('account_register', Object.assign({}, args, where));
      // Until the database knows the 3 extra arguments, register without them.
      if (r.error && /PGRST202|could not find the function/i.test((r.error.code || '') + ' ' + (r.error.message || ''))) r = await sb.rpc('account_register', args);
      if (r.error) throw r.error;
      var d = r.data || {};
      if (d.ok === true) { if (window.kgTrack) try { window.kgTrack('account_register', null); } catch (e) {} done(d); return; }
      if (d.reason === 'exists') { show('signin'); err(t('ac_e_exists')); return; }
      if (d.reason === 'weak_pin') { bad('acPin', t('ac_e_pin4')); return; }
      if (d.reason === 'pin_format') { bad('acPin', t('ac_e_pin4')); return; }
      err(t('ac_e_conn'));
    });
  }
  function signin() {
    clr();
    var phone = phoneVal(), pin = pinVal('acPin'), b = false;
    if (!$('acPhone').value.trim()) { bad('acPhone', t('ac_e_phone_empty')); b = true; }
    else if (!phone) { bad('acPhone', t('ac_e_phone_bad')); b = true; }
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
    var phone = phoneVal(), code = ($('acCode').value || '').replace(/\D/g, ''), pin = pinVal('acPin'), b = false;
    if (!phone) { bad('acPhone', $('acPhone').value.trim() ? t('ac_e_phone_bad') : t('ac_e_phone_empty')); b = true; }
    if (code.length !== 6) { bad('acCode', t('ac_e_code6')); b = true; }
    if (pin.length !== 4) { bad('acPin', t('ac_e_pin4')); b = true; }
    if (b) { firstBad(); return; }
    return run(t('ac_fg_btn'), async function () {
      var r = await sb.rpc('account_reset_pin', { p_phone: phone, p_code: code, p_pin: pin });
      if (r.error) throw r.error;
      var d = r.data || {};
      if (d.ok === true) { done(d); return; }
      if (d.reason === 'wrong') { bad('acCode', t('ac_e_code_wrong')); return; }
      if (d.reason === 'expired') { err(t('ac_e_code_expired')); return; }
      if (d.reason === 'weak_pin' || d.reason === 'pin_format') { bad('acPin', t('ac_e_pin4')); return; }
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
    '@media (max-width:400px){#acctNav .acct-who{max-width:62px}#acctNav button.acct-in{padding:6px 9px;font-size:12px}}' +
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
    '.acct-ph{display:flex;gap:8px}.acct-ph input{flex:1;min-width:0}' +
    '.acct-cc{flex:none;display:flex;align-items:center;gap:6px;min-height:48px;padding:0 10px;border:1.5px solid #E5E7EB;border-radius:9px;background:#fff;font:600 15px Inter,sans-serif;color:#111827;cursor:pointer}' +
    '.acct-cc:focus-visible{outline:2px solid #E60012;outline-offset:1px}.acct-flag{font-size:20px;line-height:1}.acct-caret{font-size:10px;color:#9CA3AF}' +
    '.acct-hint b{font-family:"JetBrains Mono",monospace;color:#111827;font-weight:600}' +
    '.acct-csearch{position:sticky;top:-26px;background:#fff;padding:10px 0;margin:-4px 0 4px;z-index:1}' +
    '.acct-csearch input{width:100%;padding:12px 14px;border:1.5px solid #E5E7EB;border-radius:9px;font-size:16px;font-family:Inter,sans-serif;background:#F9FAFB;outline:none;-webkit-appearance:none;appearance:none}.acct-csearch input:focus{border-color:#E60012;background:#fff}' +
    '.acct-cgroup{font:700 10.5px Inter,sans-serif;text-transform:uppercase;letter-spacing:.6px;color:#9CA3AF;margin:10px 2px 4px}' +
    '.acct-crow{display:flex;align-items:center;gap:12px;width:100%;min-height:46px;padding:0 10px;border:0;border-radius:9px;background:none;font:400 15px Inter,sans-serif;color:#111827;text-align:left;cursor:pointer}' +
    '.acct-crow:hover{background:#F9FAFB}.acct-crow.on{background:#FEF2F2;font-weight:600}.acct-crow .acct-flag{font-size:22px}' +
    '.acct-cname{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.acct-cdial{font:600 13.5px "JetBrains Mono",monospace;color:#6B7280}' +
    '@media (max-width:600px){.acct-sheet.acct-overlay{align-items:flex-end;padding:0}.acct-sheet .acct-modal{border-radius:18px 18px 0 0;max-height:94vh;max-height:94dvh;padding:22px 20px calc(22px + env(safe-area-inset-bottom))}.acct-sheet .acct-csearch{top:-22px}}' +
    '.acct-wa{display:flex;align-items:center;justify-content:center;min-height:46px;border-radius:10px;background:#25D366;color:#fff;font-weight:700;font-size:14px;margin-bottom:16px;text-decoration:none}';
  document.head.appendChild(css);

  window.KGAccount = {
    init: function (client, o) { sb = client; if (o && o.app) app = o.app; renderNav(); return refresh(); },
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
    _show: show, _register: register, _signin: signin, _reset: reset, _ok: ok, _clr: clr,
    _phone: onPhone, _filterCountry: filterCountry, _pickCountry: pickCountry, _acceptTerms: acceptTerms, _back: function () { return back || 'register'; }
  };
  document.addEventListener('DOMContentLoaded', renderNav);
})();
