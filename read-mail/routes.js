// ============================================================
// ROUTES — nơi duy nhất cần đọc/sửa khi thêm hoặc đổi loại mail
//   từ khóa nhận diện (from + subject), nơi gửi (chat/thread/preview/send),
//   và `handle` = { fx: 'tên fx', ...tham số }.
//
//   fx: 'replace'  -> case phổ biến: vars (regex) + template {tên}, engine tự lo
//   fx: '<tên>'    -> case đặc thù: gọi hàm cùng tên trong FX, các key còn lại
//                     của handle được truyền vào hàm đó dưới dạng tham số `h`
// ============================================================
const ROUTES = {

  // ---------- Ngân hàng (ghi sheet + Telegram) ----------
  vcbDebit: {
    from: 'VCBDigibank@info.vietcombank.com.vn', subject: 'Biên lai chuyển tiền',
    chat: 'noti', thread: '99',
    handle: { fx: 'vcbDebit', sheet: 'Debit' },
  },

  vcbCredit: {
    from: 'info@info.vietcombank.com.vn', subject: 'Thông báo giao dịch thẻ',
    chat: 'noti', thread: '99',
    handle: { fx: 'vcbCredit', sheet: 'Credit', icons: { '8003': '💳' }, iconDefault: '💵' },
  },

  vpbCredit: {
    from: 'customercare@care.vpb.com.vn', subject: 'VPBank xin thong bao bien dong so du The tin dung',
    chat: 'noti', thread: '99',
    handle: { fx: 'vpbCredit', sheet: 'Credit' },
  },

  // ---------- Hoàn tiền ----------
  vpbCashback: {
    from: 'i2bservices@vpb.com.vn', subject: 'Sao kê hoàn tiền thẻ',
    chat: 'noti', thread: '99', preview: false,
    handle: {
      fx: 'replace',
      vars: {
        amount: /congratulate you on\s*([\d,]+)\s*VND\s*cashback/i,
        start:  /from\s*(\d{2}\/\d{2}\/\d{4})\s*to/i,
        end:    /from\s*\d{2}\/\d{2}\/\d{4}\s*to\s*(\d{2}\/\d{2}\/\d{4})/i,
      },
      template: '💳 refund: {amount} VND\non ({start} - {end})\nfrom VP Shopee Card',
    },
  },

  vcbCashback: {
    from: 'Loyalty@info.vietcombank.com.vn', subject: 'THÔNG BÁO HOÀN TIỀN THẺ',
    chat: 'noti', thread: '99', preview: false,
    handle: {
      fx: 'replace',
      vars: {
        amount: /cashback of\s*\*\*?([\d,]+)\s*VND/i,
        start:  /feature\s*from\s*(\d{2}\/\d{2}\/\d{4})/i,
        end:    /feature\s*from\s*\d{2}\/\d{2}\/\d{4}\s*to\s*(\d{2}\/\d{2}\/\d{4})/i,
      },
      template: '💳 refund: {amount} VND\non ({start} - {end})\nfrom VCB Sig Card',
    },
  },

  caffi: {
    from: 'no-reply@noti.caffiliate.vn', subject: 'đã được ghi nhận trên Caffi',
    chat: 'noti', thread: '65', preview: false,
    handle: {
      fx: 'replace',
      vars: { content: /\*Nội dung ghi nhận:\*\s*([\s\S]*?)(?=\s*\*Trạng thái hiện tại:\*)/ },
      template: '🛒 CAFFI: {content}',
    },
  },

  // ---------- Board Game Arena ----------
  bgaYourTurn: {
    from: 'noreply@boardgamearena.com', subject: "it's your turn",
    chat: 'popup', preview: false,
    handle: {
      fx: 'replace',
      require: ['link', 'game'],
      vars: {
        link:    /(boardgamearena\.com\/play\?table=\d+)/,
        game:    { src: 'subject', re: /\[Board Game Arena\]\s*(.+?)\s*\(against/ },
        against: { src: 'subject', re: /\(against (.+?)\)/ },
      },
      template: '⚔️ <a href="https://{link}">{game}</a> — vs {against}',
    },
  },

  bgaEnd: {
    from: 'noreply@boardgamearena.com', subject: 'End of game',
    chat: 'popup', send: 'rich',
    handle: { fx: 'bgaEnd' },
  },

  // ---------- Phí quản lý căn hộ ----------
  bqlFee: {
    from: 'floramizuki-mp9-x-bql@vn.anabuki-g.com', subject: 'THÔNG BÁO PHÍ THÁNG',
    chat: 'popup', thread: '1', send: 'photo',
    handle: {
      fx: 'bqlFee',
      sheet: 'Apartment management fee',
      bankBin: '970407',
      accountNo: '19025450906046',
      qrBase: 'https://img.vietqr.io/image/TCB-19025450906046-compact2.jpg',
      qrInfo: 'MPX 005 01 Payment fee in {mm} {yyyy}',
    },
  },

  // ---------- Optional ----------
  cloudflareOtp: {
    from: 'noreply@notify.cloudflare.com', subject: 'Cloudflare Access login code',
    chat: 'popup', preview: false,
    handle: {
      fx: 'replace',
      vars: { code: /^(\d{6})$/m },
      template: '🔐 OTP CF: <code>{code}</code>',
    },
  },
};
