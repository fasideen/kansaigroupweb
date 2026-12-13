/* Words for the stock car page (car.html) and the make and model pages (api/recond.js), in
   English, Bahasa Malaysia and Simplified Chinese. The server writes the page in the visitor's
   language (/ms/… and /zh/… addresses); car.html uses the same words for the parts its script fills.
   Auction pages keep their own strings in auction-i18n.js and offer-i18n.js. */
(function (root) {
  var W = {
    en: {
      nav_stock: 'Stock', nav_incoming: 'Incoming', nav_auction: 'Auction', nav_why: 'Why Us', nav_duty: 'Duty Calc', nav_models: 'Makes & Models',
      loading: 'Loading vehicle…', nf_title: 'VEHICLE NOT FOUND', nf_body: 'This listing may have been sold or removed.', nf_back: '← Back to all stock',
      featured: 'Featured', price: 'Price', price_note: 'Price inclusive of import duty & shipping. Registration fees are calculated separately.',
      wa_us: 'WhatsApp Us', duty_btn: 'Estimate Import Duty', grade: 'Grade', km: 'KM', year: 'Year',
      full_details: 'Full Details', specs: 'SPECIFICATIONS', also_like: 'You May Also Like', similar: 'SIMILAR VEHICLES',
      st_available: 'Available Now', st_reserved: 'Reserved', st_sold: 'Sold', st_incoming: 'Incoming · ETA {0}', st_japan: 'In Japan · order now',
      sp_engine: 'Engine', sp_trans: 'Transmission', sp_fuel: 'Fuel', sp_seating: 'Seating', sp_seats: '{0} Seats', sp_drive: 'Drive',
      sp_body: 'Body Type', sp_cond: 'Condition', grade_n: 'Grade {0}', photos: '{0} photos', view: 'View →',
      wa_msg: "Hi Kansai Group, I'm interested in the {0} ({1}) listed at RM {2}. Could you share more details?",
      price_request: 'Price on request',
      // SEO text for car pages
      t_recond: 'Recond', t_sold: 'Sold', t_city: 'Kansai Group KL',
      d_recond: 'Japanese recond', d_grade: 'auction grade {0}',
      w_ready: 'Ready stock in Kuala Lumpur', w_japan: 'In Japan, ships to Malaysia in about 4–8 weeks', w_incoming: 'Arriving in Kuala Lumpur', w_eta: ' (ETA {0})',
      d_tail: 'Original Japanese auction sheet, imported directly by Kansai Group.'
    },
    bm: {
      nav_stock: 'Stok', nav_incoming: 'Akan Tiba', nav_auction: 'Lelongan', nav_why: 'Kenapa Kami', nav_duty: 'Kira Duti', nav_models: 'Jenama & Model',
      loading: 'Memuatkan kenderaan…', nf_title: 'KENDERAAN TIDAK DIJUMPAI', nf_body: 'Iklan ini mungkin telah dijual atau dikeluarkan.', nf_back: '← Kembali ke semua stok',
      featured: 'Pilihan', price: 'Harga', price_note: 'Harga termasuk duti import & penghantaran. Yuran pendaftaran dikira berasingan.',
      wa_us: 'WhatsApp Kami', duty_btn: 'Anggar Duti Import', grade: 'Gred', km: 'KM', year: 'Tahun',
      full_details: 'Butiran Penuh', specs: 'SPESIFIKASI', also_like: 'Anda Mungkin Juga Suka', similar: 'KENDERAAN SERUPA',
      st_available: 'Sedia Ada', st_reserved: 'Telah Ditempah', st_sold: 'Telah Dijual', st_incoming: 'Akan Tiba · ETA {0}', st_japan: 'Di Jepun · tempah sekarang',
      sp_engine: 'Enjin', sp_trans: 'Transmisi', sp_fuel: 'Bahan Api', sp_seating: 'Tempat Duduk', sp_seats: '{0} Tempat Duduk', sp_drive: 'Pacuan',
      sp_body: 'Jenis Badan', sp_cond: 'Keadaan', grade_n: 'Gred {0}', photos: '{0} gambar', view: 'Lihat →',
      wa_msg: 'Hai Kansai Group, saya berminat dengan {0} ({1}) pada harga RM {2}. Boleh kongsi maklumat lanjut?',
      price_request: 'Harga atas permintaan',
      t_recond: 'Recond Untuk Dijual', t_sold: 'Telah Dijual', t_city: 'Kansai Group KL',
      d_recond: 'kereta recond Jepun', d_grade: 'gred lelongan {0}',
      w_ready: 'Stok sedia di Kuala Lumpur', w_japan: 'Di Jepun, dihantar ke Malaysia dalam kira-kira 4–8 minggu', w_incoming: 'Akan tiba di Kuala Lumpur', w_eta: ' (ETA {0})',
      d_tail: 'Helaian lelongan Jepun asal, diimport terus oleh Kansai Group.'
    },
    zh: {
      nav_stock: '现货', nav_incoming: '即将到货', nav_auction: '拍卖', nav_why: '为何选择我们', nav_duty: '关税计算', nav_models: '品牌与车型',
      loading: '正在加载车辆…', nf_title: '找不到此车辆', nf_body: '此车辆可能已售出或下架。', nf_back: '← 返回全部现货',
      featured: '精选', price: '价格', price_note: '价格已包含进口税和运费，注册费用另计。',
      wa_us: 'WhatsApp 联系我们', duty_btn: '估算进口税', grade: '评级', km: '公里', year: '年份',
      full_details: '详细信息', specs: '规格', also_like: '您可能也喜欢', similar: '类似车辆',
      st_available: '现货供应', st_reserved: '已预订', st_sold: '已售出', st_incoming: '即将到货 · 预计 {0}', st_japan: '车在日本 · 可预订',
      sp_engine: '引擎', sp_trans: '变速箱', sp_fuel: '燃料', sp_seating: '座位', sp_seats: '{0} 座', sp_drive: '驱动',
      sp_body: '车身类型', sp_cond: '车况', grade_n: '评级 {0}', photos: '{0} 张照片', view: '查看 →',
      wa_msg: '您好 Kansai Group，我对标价 RM {2} 的 {0}（{1}）感兴趣，可以提供更多详情吗？',
      price_request: '价格面议',
      t_recond: '日本进口 Recon 车出售', t_sold: '已售出', t_city: 'Kansai Group 吉隆坡',
      d_recond: '日本进口 recon 车', d_grade: '拍卖评级 {0}',
      w_ready: '吉隆坡现货', w_japan: '车在日本，约 4–8 周运抵马来西亚', w_incoming: '即将抵达吉隆坡', w_eta: '（预计 {0}）',
      d_tail: '附日本原版拍卖评级表，由 Kansai Group 直接进口。'
    }
  };
  function t(lang, key) {
    var v = (W[lang] && W[lang][key] != null) ? W[lang][key] : W.en[key];
    if (v == null) return key;
    var args = Array.prototype.slice.call(arguments, 2);
    return String(v).replace(/\{(\d+)\}/g, function (m, i) { return args[i] != null ? args[i] : ''; });
  }
  var KGW = { words: W, t: t };
  if (typeof module !== 'undefined' && module.exports) module.exports = KGW;
  else root.KGW = KGW;
})(typeof window !== 'undefined' ? window : this);
