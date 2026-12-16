// Country calling codes for WhatsApp numbers: the picker on the sign-up form and the country
// column in the Auction Manager. Numbers are kept as digits with the country code first
// ("60123456789"), so the country is read back from the start of the number.
//
//   KGCountries.all(lang)        [{iso, dial, name, flag}] sorted by name in that language
//   KGCountries.common           ISO codes shown first in the picker
//   KGCountries.get(iso)         {iso, dial} or null
//   KGCountries.split(digits)    {iso, dial, rest} for a stored number, or null
//   KGCountries.join(iso, input) stored digits for what was typed after the country button, or null
//   KGCountries.format(digits)   "+60 12-345 6789", "+65 9123 4567", "+81 90 1234 5678"
//   KGCountries.flag(iso), KGCountries.name(iso, lang)
(function () {
  // ISO:dial. Where several countries share a code, the first one listed is used when reading a number.
  var RAW = 'MY:60 SG:65 BN:673 ID:62 TH:66 JP:81 CN:86 HK:852 TW:886 MO:853 KR:82 PH:63 VN:84 KH:855 LA:856 MM:95 TL:670 ' +
    'IN:91 PK:92 BD:880 LK:94 NP:977 MV:960 BT:975 AF:93 ' +
    'AU:61 NZ:64 PG:675 FJ:679 ' +
    'GB:44 IE:353 US:1 CA:1 ' +
    'AE:971 SA:966 QA:974 KW:965 BH:973 OM:968 YE:967 IQ:964 IR:98 JO:962 LB:961 SY:963 IL:972 PS:970 TR:90 ' +
    'EG:20 MA:212 DZ:213 TN:216 LY:218 SD:249 NG:234 GH:233 KE:254 TZ:255 UG:256 ET:251 ZA:27 MU:230 SC:248 ' +
    'DE:49 FR:33 NL:31 BE:32 LU:352 CH:41 AT:43 IT:39 ES:34 PT:351 SE:46 NO:47 DK:45 FI:358 IS:354 PL:48 CZ:420 SK:421 ' +
    'HU:36 RO:40 BG:359 GR:30 CY:357 MT:356 HR:385 SI:386 RS:381 UA:380 BY:375 LT:370 LV:371 EE:372 RU:7 KZ:7 ' +
    'UZ:998 KG:996 TJ:992 TM:993 AZ:994 GE:995 AM:374 MN:976 ' +
    'MX:52 BR:55 AR:54 CL:56 CO:57 PE:51 VE:58 EC:593';
  var LIST = RAW.split(' ').map(function (p) { var a = p.split(':'); return { iso: a[0], dial: a[1] }; });
  var BY_ISO = {}; LIST.forEach(function (c) { if (!BY_ISO[c.iso]) BY_ISO[c.iso] = c; });
  // For reading a number: longest code first, first-listed country wins a shared code.
  var BY_DIAL = LIST.filter(function (c, i) { return LIST.findIndex(function (d) { return d.dial === c.dial; }) === i; })
    .sort(function (a, b) { return b.dial.length - a.dial.length; });
  var COMMON = ['MY', 'SG', 'BN', 'JP', 'ID', 'TH'];
  var EN = { MY: 'Malaysia', SG: 'Singapore', BN: 'Brunei', JP: 'Japan', ID: 'Indonesia', TH: 'Thailand', GB: 'United Kingdom', US: 'United States', AU: 'Australia', CN: 'China', HK: 'Hong Kong' };

  function locale(lang) { return lang === 'bm' ? 'ms' : lang === 'zh' ? 'zh-Hans' : 'en'; }
  var dn = {};
  function name(iso, lang) {
    var l = locale(lang);
    try {
      if (!(l in dn)) dn[l] = (window.Intl && Intl.DisplayNames) ? new Intl.DisplayNames([l], { type: 'region' }) : null;
      var n = dn[l] && dn[l].of(iso);
      if (n && n !== iso) return n;
    } catch (e) {}
    return EN[iso] || iso;
  }
  function flag(iso) {
    return String.fromCodePoint(0x1F1E6 + iso.charCodeAt(0) - 65, 0x1F1E6 + iso.charCodeAt(1) - 65);
  }
  function split(d) {
    d = String(d || '').replace(/\D/g, '');
    for (var i = 0; i < BY_DIAL.length; i++) if (d.indexOf(BY_DIAL[i].dial) === 0) return { iso: BY_DIAL[i].iso, dial: BY_DIAL[i].dial, rest: d.slice(BY_DIAL[i].dial.length) };
    return null;
  }
  // What was typed in the number box, with the country chosen on the button. A number typed with
  // "+" or "00" in front keeps its own country code. Returns digits, or null when it can't be right.
  function join(iso, input) {
    var s = String(input || '').normalize('NFKC').replace(/\(0\)/g, '').trim();
    var d = s.replace(/\D/g, '');
    if (!d) return null;
    var out;
    if (s.charAt(0) === '+') out = d;
    else if (d.indexOf('00') === 0) out = d.slice(2);
    else {
      var c = BY_ISO[iso] || BY_ISO.MY;
      // Typed the country code again without "+" (e.g. "60 12-345 6789" with Malaysia chosen).
      if (c.dial === '60' && /^60\d{8,10}$/.test(d)) out = d;
      else out = c.dial + d.replace(/^0+/, '');
    }
    if (out.length < 8 || out.length > 15) return null;
    if (out.indexOf('60') === 0 && !/^60\d{8,10}$/.test(out)) return null;   // Malaysia: 8 to 10 digits after +60
    if (!split(out)) return null;
    return out;
  }
  function format(d) {
    d = String(d || '').replace(/\D/g, '');
    if (!d) return '';
    if (/^60\d{8,10}$/.test(d)) { var r = d.slice(2); return '+60 ' + r.slice(0, 2) + '-' + r.slice(2, r.length - 4) + ' ' + r.slice(-4); }
    var s = split(d);
    if (!s) return '+' + d;
    var rest = s.rest;
    var g = rest.length <= 4 ? rest : rest.length <= 8 ? rest.slice(0, rest.length - 4) + ' ' + rest.slice(-4)
      : rest.slice(0, rest.length - 8) + ' ' + rest.slice(-8, -4) + ' ' + rest.slice(-4);
    return '+' + s.dial + ' ' + g;
  }
  function all(lang) {
    var seen = {};
    return LIST.filter(function (c) { if (seen[c.iso]) return false; seen[c.iso] = 1; return true; })
      .map(function (c) { return { iso: c.iso, dial: c.dial, name: name(c.iso, lang), flag: flag(c.iso) }; })
      .sort(function (a, b) { return a.name.localeCompare(b.name, locale(lang)); });
  }
  window.KGCountries = { all: all, common: COMMON, get: function (iso) { return BY_ISO[iso] || null; }, split: split, join: join, format: format, flag: flag, name: name };
})();
