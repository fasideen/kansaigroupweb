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
  var KGURL = {
    slug: slug,
    build: build,
    car: function (c) { return '/cars/' + build([c.year, c.brand, c.model], c.id); },
    auction: function (a) { return (a.mode === 'offer' ? '/auction/' : '/live-auction/') + build([a.year, a.car_name], a.id); },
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
