/* Readable page addresses for cars and auctions, shared by the pages and the server (api/page.js).
   /cars/2024-toyota-gr-yaris-high-performance-900bbc9e
   /auction/2023-toyota-vellfire-z-premier-0bf1b8f7        (Make an Offer)
   /live-auction/2025-honda-civic-type-r-fl5-0ba48dbe      (Live Auction)
   The last 8 characters are the start of the record's id: they find the record, so the words
   before them can change (a typo fixed in the dashboard) without breaking old links. */
(function (root) {
  function slug(s) {
    return String(s == null ? '' : s)
      .normalize('NFKC').normalize('NFD').replace(/[̀-ͯ]/g, '')
      .toLowerCase().replace(/&/g, ' and ').replace(/\+/g, ' plus ')
      .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  }
  function build(parts, id) {
    var words = [], seen = {};
    // "2024 Toyota Toyota GR Yaris" → "2024-toyota-gr-yaris": drop a word repeated straight after itself.
    slug(parts.filter(function (p) { return p != null && p !== ''; }).join(' ')).split('-').forEach(function (w) {
      if (w && w !== words[words.length - 1]) words.push(w);
    });
    var s = words.join('-');
    if (s.length > 70) s = s.slice(0, 70).replace(/-[^-]*$/, '');
    var key = String(id || '').slice(0, 8).toLowerCase();
    return s ? s + '-' + key : key;
  }
  // Makes as staff type them (any case) → how they read on the site.
  var MAKES = ['Toyota', 'Lexus', 'Honda', 'Nissan', 'Mazda', 'Mitsubishi', 'Subaru', 'Suzuki', 'Daihatsu', 'Isuzu', 'Infiniti',
    'Land Rover', 'Mercedes-Benz', 'BMW', 'Porsche', 'Audi', 'Volkswagen', 'Volvo', 'MINI', 'Abarth', 'Alfa Romeo', 'Fiat',
    'Ferrari', 'Lamborghini', 'Bentley', 'Rolls-Royce', 'Maserati', 'McLaren', 'Aston Martin', 'Jaguar', 'Peugeot',
    'Hyundai', 'Kia', 'Ford', 'Jeep', 'Tesla', 'Lotus', 'Genesis'];
  var MAKE_ALIASES = { 'MERCEDES': 'Mercedes-Benz', 'MERCEDES BENZ': 'Mercedes-Benz', 'BENZ': 'Mercedes-Benz', 'RANGE ROVER': 'Land Rover', 'VW': 'Volkswagen', 'ROLLS ROYCE': 'Rolls-Royce' };
  function upper(s) { return String(s == null ? '' : s).normalize('NFKC').toUpperCase().replace(/\s+/g, ' ').trim(); }
  // "GR YARIS HIGH PERFORMANCE" → "GR Yaris High Performance": long all-capital words read as shouting.
  function tidy(s) { return String(s || '').normalize('NFKC').replace(/\b[A-Z]{4,}\b/g, function (w) { return w[0] + w.slice(1).toLowerCase(); }); }
  function makeName(s) {
    var u = upper(s).replace(/-/g, ' ');
    for (var i = 0; i < MAKES.length; i++) if (upper(MAKES[i]).replace(/-/g, ' ') === u) return MAKES[i];
    if (MAKE_ALIASES[u]) return MAKE_ALIASES[u];
    return tidy(String(s || '').trim());
  }
  // Split "TOYOTA GR YARIS RZ" (an auction's car name) into make and the rest.
  function splitName(name) {
    var u = upper(name).replace(/-/g, ' ');
    var keys = MAKES.map(function (m) { return [upper(m).replace(/-/g, ' '), m]; })
      .concat(Object.keys(MAKE_ALIASES).map(function (k) { return [k, MAKE_ALIASES[k]]; }))
      .sort(function (a, b) { return b[0].length - a[0].length; });
    for (var i = 0; i < keys.length; i++) {
      if (u === keys[i][0] || u.indexOf(keys[i][0] + ' ') === 0) {
        var rest = String(name).normalize('NFKC').trim().slice(keys[i][0].length).trim();
        return { make: keys[i][1], model: keys[i][0] === 'RANGE ROVER' ? 'Range Rover ' + rest : rest };
      }
    }
    return null;
  }
  // The model family a buyer searches for: "ALPHARD Z (AGH40W)" → Alphard, "RX350 F SPORT" → RX,
  // "G63 AMG" → G-Class, "LAND CRUISER 250 VX" → Land Cruiser.
  var FAMILIES = [
    [/^LAND CRUISER PRADO\b/, 'Land Cruiser Prado'], [/^LAND CRUISER\b/, 'Land Cruiser'],
    [/^GR ?YARIS\b/, 'GR Yaris'], [/^GR ?86\b/, 'GR86'], [/^GR ?COROLLA\b/, 'GR Corolla'], [/^(GR )?SUPRA\b/, 'Supra'],
    [/^CIVIC TYPE ?R\b/, 'Civic Type R'], [/^(NISSAN )?GT-?R\b/, 'GT-R'],
    [/^RANGE ROVER (SPORT|EVOQUE|VELAR)\b/, null], [/^RANGE ROVER\b/, 'Range Rover'],
    [/^G ?\d{2,3}\b|^G[- ]?CLASS\b/, 'G-Class'], [/^911\b/, '911']
  ];
  function family(make, model) {
    var u = upper(model).replace(/[()]/g, ' ').replace(/\s+/g, ' ').trim();
    for (var i = 0; i < FAMILIES.length; i++) {
      var m = u.match(FAMILIES[i][0]);
      if (m) return FAMILIES[i][1] || tidy(m[0].toUpperCase());
    }
    if (make === 'Lexus' || make === 'Mercedes-Benz') {
      var l = u.match(/^([A-Z]{1,3})[ -]?\d{2,3}[A-Z]?\b/);           // RX350, LM 500H, GLE 450, C200
      if (l) return l[1].length === 1 ? l[1] + '-Class' : l[1];
    }
    var w = u.split(' ')[0] || '';
    return w ? (/^[A-Z]{4,}$/.test(w) ? tidy(w) : w) : '';
  }
  var LANG_PATH = { bm: '/ms', ms: '/ms', zh: '/zh' };
  function pre(lang) { return LANG_PATH[lang] || ''; }

  var KGURL = {
    slug: slug,
    build: build,
    tidy: tidy,
    makeName: makeName,
    pre: pre,
    car: function (c, lang) { return pre(lang) + '/cars/' + build([c.year, c.brand, c.model], c.id); },
    auction: function (a, lang) { return pre(lang) + (a.mode === 'offer' ? '/auction/' : '/live-auction/') + build([a.year, a.car_name], a.id); },
    // Make and model family of a stock car or an auction car.
    of: function (x) {
      var make, model;
      if (x && x.brand != null) { make = makeName(x.brand); model = x.model; }
      else {
        var f = (x && x.listing && x.listing.facts) || {};
        var sp = splitName((x && x.car_name) || '');
        make = f.make ? makeName(f.make) : sp ? sp.make : '';
        model = f.model || (sp ? sp.model : (x && x.car_name) || '');
      }
      var fam = make ? family(make, model) : '';
      return { make: make, makeSlug: slug(make), model: fam, modelSlug: slug(fam) };
    },
    makeUrl: function (makeSlug, lang) { return pre(lang) + '/recond/' + makeSlug; },
    modelUrl: function (makeSlug, modelSlug, lang) { return pre(lang) + '/recond/' + makeSlug + '/' + modelSlug; },
    // The id prefix at the end of a readable address, or a whole id (old links forward here as /cars/<id>).
    key: function (s) {
      s = String(s || '').toLowerCase();
      var full = s.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
      if (full) return full[0];
      var m = s.match(/(?:^|-)([0-9a-f]{8})$/);
      return m ? m[1] : null;
    }
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = KGURL;
  else root.KGURL = KGURL;
})(typeof window !== 'undefined' ? window : this);
