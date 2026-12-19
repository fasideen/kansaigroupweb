/* Duty calculator: groups the versions of a model so a long list is easy to scan.
   Only the display changes. Every version still appears once, with its own FOB and duty.

   KG_GROUPS.familyOf(row)  -> { key, name }   the model a version belongs to (e.g. "Range Rover Sport")
   KG_GROUPS.gradeOf(row)   -> label or null   the trim group inside that model (e.g. "HSE"); null = no group
   KG_GROUPS.isWelcab(row)  -> true for wheelchair / lift-up seat versions

   The groups for the larger models are written by hand below and were checked against every
   version in cars.json. A version that matches no rule goes to "Other versions", so a new version
   added to cars.json is never lost, it just isn't grouped until a rule is added for it.
   row = [no, brand, model, cc, currency]  (the Customs values stay on the server: duty_quote) */
(function () {
  var WEL = /WELCAB|WELLCAB|WELL CAB|LIFT[ -]*UP|TILT SEAT|WHEELCHAIR/;

  // Models whose name is more than one word, so "RANGE ROVER SPORT" is not cut to "RANGE".
  // Order matters: the first match wins.
  var MULTI = [
    [/^RANGE ROVER SPORT\b/, 'Range Rover Sport'], [/^RANGE ROVER EVOQUE\b/, 'Range Rover Evoque'],
    [/^RANGE ROVER VELAR\b/, 'Range Rover Velar'], [/^RANGE ROVER\b/, 'Range Rover'],
    [/^LAND CRUISER PRADO\b/, 'Land Cruiser Prado'], [/^LAND CRUISER 250\b/, 'Land Cruiser 250'],
    [/^LAND CRUISER 70\b/, 'Land Cruiser 70'], [/^LAND CRUISER\b/, 'Land Cruiser'],
    [/^JOHN COOPER WORKS\b/, 'John Cooper Works'], [/^FLYING SPUR\b/, 'Flying Spur'],
    [/^MARK X\b/, 'Mark X'], [/^GR COROLLA\b/, 'GR Corolla'], [/^GR YARIS\b/, 'GR Yaris'],
    [/^MODEL ([3SXY])\b/, 'Model $1'], [/^RS (\d|Q\d|E-TRON)/, 'RS $1'],
    [/^AMG (GT)\b/, 'AMG GT'], [/^AMG GLE ?(\d\d)/, 'AMG GLE$1'], [/^AMG ([A-Z]+\d\d)/, 'AMG $1'],
    [/^COOPER (?:S )?(?:D )?CLUBMAN\b|^COOPER S CLUBMAN\b/, 'Cooper Clubman'],
    [/^COOPER (?:S |SD |D )?CROSSOVER\b/, 'Cooper Crossover'],
    [/^COOPER S CONVERTIBLE\b/, 'Cooper Convertible'],
    [/^MUSTANG MACH-E\b/, 'Mustang Mach-E']
  ];

  // Trim groups for each model with many versions: [label, pattern]. First match wins.
  var G = {
    'Alphard': [['Executive / Royal Lounge', /LOUNGE/], ['Hybrid', /HYBRID/], ['2.5 S', /2\.5S\b/], ['2.5 G', /2\.5G\b|ALPHARD G\b/],
      ['2.5 X', /2\.5X\b/], ['3.5 SA / SC', /3\.5 ?S[AC]\b/], ['3.5 GF', /3\.5GF|350G/], ['Z (new model)', /ALPHARD Z\b/]],
    'Vellfire': [['Executive Lounge', /LOUNGE/], ['Hybrid', /HYBRID/], ['2.5 Z', /2\.[45] ?Z\b|2\.5Z/], ['Golden Eyes', /GOLDEN EYES/],
      ['2.5 V', /2\.5V\b/], ['2.5 X', /2\.5X\b/], ['3.5 Z', /3\.5 ?Z/], ['3.5 V / VL', /3\.5 ?V/], ['Z Premier (new model)', /Z PREMIER/]],
    'Noah': [['Hybrid', /HYBRID/], ['Si', /NOAH SI\b/], ['S-G / S-Z', /NOAH S-[GZ]/], ['G', /NOAH G\b/], ['X', /NOAH X\b/], ['Z', /NOAH Z\b/]],
    'Voxy': [['Hybrid', /HYBRID/], ['ZS Kirameki', /ZS KIRAMEKI/], ['ZS', /VOXY ZS\b/], ['S-G / S-Z', /VOXY S-[GZ]/], ['X', /VOXY X\b/], ['V', /VOXY V\b/]],
    'Harrier': [['Hybrid', /HYBRID/], ['Premium', /PREMIUM/], ['Progress', /PROGRESS/], ['Elegance', /ELEGANCE/], ['Z', /HARRIER Z\b/], ['G', /HARRIER G\b/], ['S', /HARRIER S\b/]],
    'Land Cruiser': [['ZX', /\bZX\b/], ['VX', /\bVX\b/], ['AX', /\bAX\b/], ['GR Sport', /GR SPORT/], ['Sahara', /SAHARA/], ['GX / GXL', /\bGXL?\b/]],
    'Land Cruiser Prado': [['TX L Package', /TX L PACKAGE/], ['TX', /\bTX\b/], ['TZ-G', /TZ-G/]],
    'Land Cruiser 250': [['ZX', /\bZX\b/], ['VX', /\bVX\b/]],
    'Range Rover': [['SV / SV Autobiography', /\bSV|SVA/], ['Autobiography', /AUTOBIOGRAPHY/], ['First Edition', /FIRST EDITION/], ['Vogue', /VOGUE/],
      ['HSE', /\bHSE\b/], ['SE', /\bSE\b/], ['Westminster', /WESTMINSTER/], ['Fifty', /FIFTY/]],
    'Range Rover Sport': [['SVR / SV', /\bSVR?\b/], ['Autobiography', /AUTOBIOGRAPHY/], ['HST', /\bHST\b/], ['Dynamic', /DYNAMIC/], ['HSE', /\bHSE\b/],
      ['SE / S', /\bS\b|\bSE\b/], ['First / Launch Edition', /FIRST EDITION|LAUNCH EDITION/]],
    'Range Rover Evoque': [['R-Dynamic', /R-DYNAMIC|R DYNAMIC/], ['S / SE', /\bSE?\b/], ['Editions', /EDITION/]],
    'Range Rover Velar': [['R-Dynamic', /R-DYNAMIC|R DYNAMIC/], ['SV Autobiography', /SVA/]],
    'Defender': [['Defender 90', /DEFENDER 90/], ['Defender 110', /DEFENDER 110/], ['Defender 130', /DEFENDER 130/]],
    'Cooper': [['Cooper S', /^COOPER S\b(?!D)/], ['Cooper SE / E (electric)', /^COOPER S?E\b/], ['Cooper SD / D (diesel)', /^COOPER S?D\b/], ['Cooper', /^COOPER\b/]],
    'Cooper Clubman': [['Cooper S Clubman', /COOPER S CLUBMAN/]],
    'Taycan': [['Turbo S', /TURBO S\b/], ['Turbo', /TURBO/], ['GTS', /GTS/], ['4S', /\b4S\b/], ['Cross / Sport Turismo', /TURISMO/], ['Taycan', /./]],
    '911': [['Carrera', /CARRERA/], ['Targa', /TARGA/], ['Turbo', /TURBO/], ['GT3', /GT3/]],
    'Cayenne': [['Turbo', /TURBO/], ['GTS', /GTS/], ['Coupe', /COUPE/], ['S', /\bS\b(?! TIPTRONIC| COUPE)|^CAYENNE( V6)? S\b|4\.[58] S\b/], ['Platinum Edition', /PLATINUM/], ['Cayenne', /./]],
    'Panamera': [['Turbo', /TURBO/], ['GTS', /GTS/], ['4S', /\b4S\b/], ['4 / 4 E-Hybrid', /PANAMERA 4\b|AWD 4\b/], ['Platinum Edition', /PLATINUM/], ['Panamera', /./]],
    'Macan': [['Turbo', /TURBO/], ['GTS', /GTS/], ['S', /MACAN( V6)? S\b/], ['Macan', /./]],
    '718': [['Boxster', /BOXSTER/], ['Cayman GT4', /GT4/], ['Cayman', /CAYMAN/], ['Spyder', /SPYDER/]],
    'Roadster': [['RF', /ROADSTER RF/], ['S Leather Package', /S LEATHER/], ['S / S Special Package', /ROADSTER S\b/], ['RS', /ROADSTER RS/],
      ['Brown / Navy Top', /BROWN TOP|NAVY TOP/]],
    '86': [['GT Limited', /GT LIMITED|GT .*LIMITED/], ['GT', /86 GTS?\b/], ['GR', /86 GR\b/], ['G', /86 G\b/]],
    'Golf': [['GTI', /GTI/], ['R', /GOLF (TSI )?R\b|R \d|R TSI/], ['eTSI', /ETSI/]],
    'Wrangler': [['Unlimited Rubicon', /UNLIMITED RUBICON|RUBICON UNLIMITED/], ['Unlimited Sahara', /UNLIMITED SAHARA/], ['Unlimited Overland', /OVERLAND/],
      ['Unlimited Sport', /UNLIMITED SPORT/], ['Rubicon', /RUBICON/], ['Unlimited', /UNLIMITED/]],
    'BRZ': [['STI Sport', /STI/], ['R', /BRZ R\b/], ['S', /BRZ S\b/], ['GT', /BRZ GT/], ['tS', /BRZ TS\b/]],
    'CHR': [['Hybrid', /HYBRID/], ['G-T', /G-T|CHR GT/], ['S-T', /S-T/], ['G', /CHR G\b/], ['S', /CHR S\b/]],
    'NBOX': [['Custom Turbo', /CUSTOM.*TURBO/], ['Custom', /CUSTOM/]],
    'Mustang': [['GT / V8', /\bGT\b|V8|MACH 1/], ['High Performance', /HIGH PERFORMANCE/], ['EcoBoost / 2.3', /ECOBOOST|2\.3|\bF[MN] 2D/]],
    'Mustang Mach-E': [],
    'Elgrand': [['250 Highway Star', /HIGHWAY|HWSTAR/], ['Rider / Autech', /RIDER|AUTECH/]],
    'Stepwagon': [['Spada', /SPADA/], ['Modulo X', /MODULO/]],
    'TT': [['TT RS', /TT RS/], ['Coupe', /COUPE/]],
    'Move': [['Canbus G', /CANBUS (\w+ )*G\b/], ['Canbus X', /CANBUS (\w+ )*X\b/]],
    'Civic': [['Type R', /TYPE R/]],
    'Crown': [['Crossover', /CROSSOVER/], ['Hybrid', /HYBRID/], ['Sport', /CROWN SPORT/], ['RS', /CROWN RS/]],
    'Estima': [['Hybrid', /HYBRID/], ['Aeras Premium', /AERAS PREMIUM/], ['Aeras', /AERAS/]],
    'WRX': [['S4', /WRX S4/], ['STI', /WRX STI/]],
    'Corolla': [['Sport', /COROLLA SPORT/], ['Touring', /TOURING/]],
    'Levante': [['Modena', /MODENA/], ['GranSport', /GRANSPORT/], ['S', /LEVANTE S\b/]],
    'GTR': [['Premium Edition', /PREMIUM/], ['Track Edition', /TRACK/], ['Pure Edition', /PURE/]],
    'GR Yaris': [['RZ High Performance', /RZ HIGH/], ['RZ', /\bRZ\b/], ['RC', /\bRC\b/]],
    'Supra': [['RZ', /SUPRA RZ/], ['SZ / SZ-R', /SUPRA SZ/]],
    'Odyssey': [['Absolute', /ABSOLUTE/], ['G Aero', /G AERO/]],
    'C200': [['Laureus Edition', /LAUREUS/], ['Avantgarde', /AVANTGARDE/], ['Coupe / Cabriolet', /COUPE|CABRIOLET/], ['Saloon / Estate', /SALOON|ESTATE|SEDAN|STATION/]],
    'E200': [['Avantgarde', /AVANTGARDE/], ['Sport', /SPORT/], ['AMG Line', /AMG LINE/]],
    'E300': [['Coupe / Cabriolet', /COUPE|CABRIOLET|CONVERTIBLE/], ['Sport', /SPORT/]],
    'A180': [['Style', /STYLE/], ['Sedan / Saloon', /SEDAN|SALOON|V177/], ['AMG Line', /AMG/], ['Edition 1', /EDITION 1/]],
    'A250': [['Sedan / Saloon', /SEDAN|SALOON/], ['Hatchback', /HATCHBACK/]],
    'CLA250': [['Shooting Brake', /SHOOTING/], ['Coupe', /./]],
    'CLA180': [['Shooting Brake', /SHOOTING/], ['Coupe', /./]],
    'GLC300': [['Coupe', /COUPE/], ['SUV', /./]],
    'Mark X': [['250G', /250G/], ['250S', /250S/]],
    'Roomy': [['Custom', /CUSTOM/], ['G', /ROOMY G/], ['X', /ROOMY X/]],
    'NX300': [],
    'A5': [['Sportback', /SPORTBACK/], ['Coupe', /COUPE/]],
    'Flying Spur': [['V8', /V8/]],
    'M3': [['Competition', /COMPETITION/]],
    'M4': [['Competition', /COMPETITION/]],
    'Z4': [['sDrive20i', /S ?DRIVE ?20I/], ['M40i', /M40I/]],
    'Huracan': [['Evo', /EVO/]],
    'John Cooper Works': [['GP', /\bGP\b/]],
    'Cooper Crossover': [], 'Cooper Convertible': [],
    'AMG G63': [], 'AMG A35': [], 'AMG A45': [['A45 S', /./]], 'AMG CLA45': [['CLA45 S', /CLA45 S\b/]], 'AMG GT': [['GT 4-Door Coupe', /4 DOOR|GT4\d|GT\d\d S? ?EDITION|GT63 S|GT43/], ['GT Coupe / Roadster', /./]],
    'AMG GLC63': [], 'AMG GLC43': [], 'AMG GLE53': [], 'AMG E53': []
  };

  function cap(w) { return w.length <= 3 && !/^\d/.test(w) ? w : w.charAt(0) + w.slice(1).toLowerCase(); }
  function clean(m) { return m.replace(/\([^)]*\)?/g, ' ').replace(/\s+/g, ' ').trim(); }

  function familyOf(c) {
    var m = clean(c[2]);
    for (var i = 0; i < MULTI.length; i++) {
      var x = m.match(MULTI[i][0]);
      if (x) { var n = MULTI[i][1].replace('$1', x[1] || ''); return { key: c[1] + '|' + n, name: n }; }
    }
    var w = m.split(' ')[0] || m;
    var name = /^[A-Z]{1,4}\d|^\d/.test(w) ? w : cap(w);
    return { key: c[1] + '|' + name, name: name };
  }

  // Trim group of a version, or null when it has none (it then shows in "Other versions").
  function gradeOf(c, fam) {
    var f = fam || familyOf(c), m = clean(c[2]);
    var rules = G[f.name];
    if (rules) {
      for (var i = 0; i < rules.length; i++) if (rules[i][1].test(m)) return rules[i][0];
      return null;
    }
    // Models without hand-written groups: the word after the model name, if it looks like a trim.
    var rest = m.slice(f.name.length).trim().split(' ');
    var g = rest[0] || '';
    if (g === 'HYBRID') return 'Hybrid';
    if (!g || /^\d|SEATER|^[A-Z]\d{2,}|^(AT|MT|AUTO|MANUAL|BASE|BASEGRADE|SW|COUPE|SALOON|SEDAN|HATCHBACK|ESTATE|AWD|4WD|2WD|4X4)$/.test(g)) return null;
    return cap(g);
  }

  window.KG_GROUPS = { familyOf: familyOf, gradeOf: gradeOf, isWelcab: function (c) { return WEL.test(c[2]); } };
})();
