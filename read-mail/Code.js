// ============================================================
// GMAIL -> TELEGRAM / SHEET PROCESSOR
//
// ROUTES (ngay bên dưới) là nơi duy nhất cần đọc/sửa khi thêm hoặc đổi loại mail:
//   từ khóa nhận diện (from + subject), nơi gửi (chat/thread/preview/send),
//   và `handle` = { fx: 'tên fx', ...tham số }.
//
//   fx: 'replace'  -> case phổ biến: vars (regex) + template {tên}, engine tự lo
//   fx: '<tên>'    -> case đặc thù: gọi hàm cùng tên trong FX, các key còn lại
//                     của handle được truyền vào hàm đó dưới dạng tham số `h`
//
// FX nhận (message, ss, send, h), trả về text/html để engine gửi,
// hoặc null (= không gửi thêm, hoặc fx đã tự gửi/ghi sheet).
// ============================================================

// ===== CONFIG =====
var token = '5027053665:AAHk2j6szYqWXIx2iX2XJKVeVMuBLOtkA2M'; // 
var telegramUrl = "https://api.telegram.org/bot" + token;
var iNoti_group = '-1002057319646';
var iPopup = '-5489569090';

const CHAT = { noti: iNoti_group, popup: iPopup };
const SPREADSHEET_ID = '13Bg8jKl4XP-uYEGOg7_sYisBL14mvlmJeIPIFiwkY6A';
const LABEL_NAME = 'AutoRead';


// ============================================================
// ROUTES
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
      require: ['link', 'game'], // thiếu thì không gửi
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

  // ---------- Phí quản lý căn hộ (trước đây chạy riêng ngày 1-5, nay quét cùng luồng chính) ----------
  bqlFee: {
    from: 'floramizuki-mp9-x-bql@vn.anabuki-g.com', subject: 'THÔNG BÁO PHÍ THÁNG',
    chat: 'popup', thread: '1', preview: true,
    handle: {
      fx: 'bqlFee',
      sheet: 'Apartment management fee',
      qrBase: 'https://img.vietqr.io/image/TCB-19025450906046-compact2.jpg',
      qrInfo: 'MPX 005 01 Payment fee in {mm} {yyyy}',
    },
  },

  // ---------- Optional (OTP đã tắt, để cuối; không có mail mới thì không chạy gì) ----------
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


// ============================================================
// TELEGRAM (giữ nguyên)
// ============================================================
function sendText(chatId, text, messageThreadId = null, is_preview = true) {
  var url = telegramUrl + "/sendMessage?chat_id=" + chatId +
            "&text=" + encodeURIComponent(text) +
            "&parse_mode=HTML";

  if (messageThreadId) {
    url += "&message_thread_id=" + messageThreadId;
  }

  // Nếu is_preview là false, thêm option để tắt preview link
  if (is_preview === false) {
    var linkPreviewOptions = { "is_disabled": true };
    url += "&link_preview_options=" + encodeURIComponent(JSON.stringify(linkPreviewOptions));
  }

  var response = UrlFetchApp.fetch(url, { "muteHttpExceptions": true });
  if (response.getResponseCode() == 200) {
    var data = JSON.parse(response.getContentText());
    return data.result.message_id;
  }

  console.log("Error: " + response.getContentText());
  return -1;
}

function sendRichTable(destination, htmlTable) {
  var url = "https://api.telegram.org/bot" + token + "/sendRichMessage";
  var payload = {
    "chat_id": destination,
    "rich_message": { "html": htmlTable }
  };
  UrlFetchApp.fetch(url, {
    method: "post",
    contentType: "application/json",
    payload: JSON.stringify(payload)
  });
}

function formatDate(date) {
  var yyyy = date.getFullYear();
  var mm = ('0' + (date.getMonth() + 1)).slice(-2);
  var dd = ('0' + date.getDate()).slice(-2);
  return yyyy + '-' + mm + '-' + dd;
}


// ============================================================
// MAPPING HELPERS (giữ nguyên)
// ============================================================
function getMappedONP(payTo, ss) {
  var mapSheet = ss.getSheetByName('Mapping');

  // Cột O: REGEXMATCH(lower(payTo), lower(Mapping!A)) -> INDEX Mapping!B (khớp đầu tiên)
  var lastRowA = mapSheet.getRange('A2:A').getValues().filter(function (r) { return r[0] !== ''; }).length;
  var rangeAB = mapSheet.getRange(2, 1, lastRowA, 2).getValues(); // A:B
  var colO = '';
  var lowerPayTo = (payTo || '').toLowerCase();
  for (var i = 0; i < rangeAB.length; i++) {
    var pattern = rangeAB[i][0];
    if (pattern && new RegExp(String(pattern).toLowerCase()).test(lowerPayTo)) {
      colO = rangeAB[i][1];
      break;
    }
  }

  // Cột P: VLOOKUP(colO, Mapping!E:F, 2, 0) -> "Unknown" nếu không khớp
  var lastRowE = mapSheet.getRange('E2:E').getValues().filter(function (r) { return r[0] !== ''; }).length;
  var rangeEF = mapSheet.getRange(2, 5, lastRowE, 2).getValues(); // E:F
  var colP = 'Unknown';
  var lowerColO = String(colO).toLowerCase().trim();
  for (var j = 0; j < rangeEF.length; j++) {
    if (String(rangeEF[j][0]).toLowerCase().trim() === lowerColO) {
      colP = rangeEF[j][1];
      break;
    }
  }

  return { colO: colO, colP: colP };
}

// Dịch từ: vlookup(val, Statistic!A:C, 3, 0)
function getStatisticMap(payTo, ss) {
  var statSheet = ss.getSheetByName('Statistic');
  var lastRowA = statSheet.getRange('A2:A').getValues().filter(function (r) { return r[0] !== ''; }).length;
  var rangeAC = statSheet.getRange(2, 1, lastRowA, 3).getValues(); // A:C

  var lowerPayTo = String(payTo).toLowerCase().trim();
  for (var i = 0; i < rangeAC.length; i++) {
    if (String(rangeAC[i][0]).toLowerCase().trim() === lowerPayTo) {
      return rangeAC[i][2];
    }
  }
  return 'Unknown';
}


// ============================================================
// ENGINE
// ============================================================

// {key} -> c[key]; thiếu thì 'Not found'
const render = (tpl, c) => tpl.replace(/\{(\w+)\}/g, (_, k) => c[k] ?? 'Not found');

// vars: { tên: /regex/ } hoặc { tên: { re: /regex/, src: 'subject' } }
// Lấy group 1, gộp khoảng trắng, trim. Không khớp -> null.
function extract(vars, message) {
  const src = { body: message.getPlainBody(), subject: message.getSubject() };
  const c = {};
  for (const [k, def] of Object.entries(vars)) {
    const d = def instanceof RegExp ? { re: def } : def;
    const m = src[d.src || 'body'].match(d.re);
    c[k] = m ? m[1].replace(/\s+/g, ' ').trim() : null;
  }
  return c;
}

function runRoute(r, message, ss) {
  const send = t => sendText(CHAT[r.chat], t, r.thread || null, r.preview !== false);
  const h = r.handle;
  if (!FX[h.fx]) throw new Error('Unknown fx: ' + h.fx + ' (route ' + r.name + ')');

  const out = FX[h.fx](message, ss, send, h);
  if (out == null) return;

  if (r.send === 'rich') sendRichTable(CHAT[r.chat], out);
  else send(out);
}

function findRoute(message) {
  const from = message.getFrom();
  const subject = message.getSubject();
  const hit = Object.entries(ROUTES).find(([, r]) => from.includes(r.from) && subject.includes(r.subject));
  return hit ? { name: hit[0], ...hit[1] } : null;
}


// ============================================================
// FX: tên trong handle.fx -> hàm xử lý
// ============================================================
const FX = {

  // ---- Generic: regex vars + template ----
  replace(message, ss, send, h) {
    const c = extract(h.vars, message);
    if ((h.require || []).some(k => c[k] == null)) return null; // thiếu field bắt buộc thì bỏ qua
    return render(h.template, c);
  },

  // ---- VCB Debit: gửi Telegram + ghi sheet ----
  vcbDebit(message, ss, send, h) {
    var body = message.getPlainBody();

    var cardMatch = body.match(/Debit Account\W\s(\d*)/);
    var cardLast4 = cardMatch ? cardMatch[1].slice(-4) : 'Not found';
    var amountMatch = body.match(/\*Amount\*\s*([\d,]+)/);
    var amount = amountMatch ? -parseFloat(amountMatch[1].replace(/,/g, '')) : 0;

    var dateMatch = body.match(/Trans\W\sDate\W\sTime\* ([0-9:]+).*?([0-9]{2}\/[0-9]{2}\/[0-9]{4})/);
    var transDate = 'Not found';
    if (dateMatch) {
      var [day, month, year] = dateMatch[2].split("/");
      transDate = `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")} ${dateMatch[1]}:00`;
    }

    var payToMatch = body.match(/Credit Account\W\s*(.*)/);
    var payTo = payToMatch ? payToMatch[1].trim() : 'Not found';
    var payeeMatch = body.match(/Beneficiary Name\W\s*(.*)/);
    var payee = payeeMatch ? payeeMatch[1].trim() : 'Not found';
    var deScribeMatch = body.match(/Details of Payment\W\s*(.*)/);
    var deScribe = deScribeMatch ? deScribeMatch[1].trim() : 'Not found';

    var colN = getStatisticMap(payTo, ss);
    var text = `Đài ck: ${amount.toLocaleString('en-US')} VND\nPay at: ${payTo}\nBeneficiary: ${payee}\nPay for: ${deScribe}\nCategory: ${colN}`;
    var tgMsgId = send(text);

    ss.getSheetByName(h.sheet).appendRow(
      [message.getDate(), 'Debit', cardLast4, amount, transDate, 'Success', message.getId(), payTo, payee, deScribe, message.isUnread(), tgMsgId]
    );
    return null; // đã gửi + ghi sheet
  },

  // ---- VCB Credit: gửi Telegram + ghi sheet ----
  vcbCredit(message, ss, send, h) {
    var body = message.getPlainBody();

    var cardMatch = body.match(/Card\W\s(Visa|JCB)\s\d*...(\d{4})/);
    var cardType = cardMatch ? cardMatch[1] : 'Unknown';
    var cardLast4 = cardMatch ? cardMatch[2] : 'Not found';
    var amountMatch = body.match(/Transaction Amount\W\s*([\d,]+)\s*VND/);
    var amount_markMatch = body.match(/Status of Transaction\W\s*([\W\w]+)/);
    var amount_mark = amount_markMatch[1] == "Hủy" ? 1 : -1;
    var amount = amount_mark * (amountMatch ? parseFloat(amountMatch[1].replace(/,/g, '')) : 0);
    var dateMatch = body.match(/Trans\W\sDate\W\sTime\W\s*([\d\-]+\s*[\d:]+)/);
    var payToMatch = body.match(/At\W\s*(.*)/);
    var payTo = payToMatch ? payToMatch[1].trim() : '';

    var mapped = getMappedONP(payTo, ss);
    var icon = h.icons[cardLast4] || h.iconDefault;
    var text = `Sig Đài: ${amount.toLocaleString('en-US')} VND\nPay at: ${payTo}\nCategory: ${mapped.colO} - ${mapped.colP}`;
    var tgMsgId = send(text);

    ss.getSheetByName(h.sheet).appendRow(
      [message.getDate(), cardType, cardLast4, amount, dateMatch ? dateMatch[1] : '', 'Thành công', message.getId(), payTo, '', message.isUnread(), tgMsgId]
    );
    return null;
  },

  // ---- VPBank Credit: gửi Telegram + ghi sheet ----
  vpbCredit(message, ss, send, h) {
    var body = message.getPlainBody();

    var cardMatch = body.match(/(VISA|JCB)\s*\*(\d{4})/);

    var amountMatch = body.match(/\*\s*([\-\+])\s*([\d,]+)\s*VND\*/);
    var amount = 0;
    if (amountMatch) {
      var sign = amountMatch[1];
      var value = parseFloat(amountMatch[2].replace(/,/g, ''));
      amount = (sign === '-') ? -value : value;
    }

    var dateMatch = body.match(/Transaction Content\*\s*\*([\d\/\s:]+)\*/);
    var payToMatch = body.match(/\*Changed Amount\*\s*\n\*([^\n]+)\*/);
    var payTo = payToMatch ? payToMatch[1].trim() : '';
    var last4 = cardMatch ? cardMatch[2] : '';

    var icon = amount < 0 ? '💸' : '💰';
    var mapped = getMappedONP(payTo, ss);
    var text = `VP Shopee: ${amount.toLocaleString('en-US')} VND\nPay at: ${payTo}\nCategory: ${mapped.colO} - ${mapped.colP}`;
    var tgMsgId = send(text);

    ss.getSheetByName(h.sheet).appendRow(
      [message.getDate(), cardMatch ? cardMatch[1] : 'Unknown', last4, amount, dateMatch ? dateMatch[1] : '', 'Thành công', message.getId(), payTo, '', message.isUnread(), tgMsgId]
    );
    return null;
  },

  // ---- BGA kết thúc ván: trả về HTML bảng (route khai báo send: 'rich') ----
  bgaEnd(message, ss, send, h) {
    var subject = message.getSubject();
    var body = message.getPlainBody();

    // Subject: [Board Game Arena] Harmonies #916388997: End of game. blue8284 wins!
    var subjMatch = subject.match(/\[Board Game Arena\]\s*(.+?)\s*#\d+:\s*End of game\.\s*(.+?)\s*wins!/);
    if (!subjMatch) return null;

    var gameName = subjMatch[1].trim();
    var winner = subjMatch[2].trim();

    // Parse results: "#1 - blue8284 - 112"
    var rows = '';
    var resultRegex = /^#(\d+)\s*-\s*(.+?)\s*-\s*(\d+)/gm;
    var m;
    while ((m = resultRegex.exec(body)) !== null) {
      var medal = m[1] === '1' ? '🥇' : m[1] === '2' ? '🥈' : m[1] === '3' ? '🥉' : '#' + m[1];
      rows += `<tr><td>${medal}</td><td>${m[2].trim()}</td><td>${m[3]}</td></tr>`;
    }
    if (!rows) return null;

    var status = winner === 'blue8284' ? '🏆 VICTORY' : '💀 DEFEAT';

return `${status} | ${gameName}
<br><br>
Winner: ${winner}
<br>
<table bordered striped>
<tr><th>#</th><th>Player</th><th>Score</th></tr>${rows}</table>`;
  },

  // ---- BQL: phí quản lý tháng -> ghi sheet + gửi link QR thanh toán ----
  bqlFee(message, ss, send, h) {
    var subject = message.getSubject();
    var body = message.getPlainBody();
    var sheet = ss.getSheetByName(h.sheet);

    // Kỳ hiện tại (yyyy-mm-01)
    var today = new Date();
    var yyyy = today.getFullYear();
    var mm = ('0' + (today.getMonth() + 1)).slice(-2);
    var currentPeriod = yyyy + '-' + mm + '-01';

    // Kỳ của mail (từ subject); chỉ xử lý mail của tháng hiện tại
    var match = subject.match(/THÔNG BÁO PHÍ THÁNG\s+(\d{1,2})[\/,\.](\d{4})/);
    if (!match) return null;
    var period = match[2] + '-' + ('0' + match[1]).slice(-2) + '-01';
    if (period !== currentPeriod) return null;

    // Tháng này đã có trong sheet -> bỏ qua
    var exists = sheet.getDataRange().getValues().some(function (row) {
      return formatDate(new Date(row[0])) === currentPeriod;
    });
    if (exists) return null;

    var amountMatch = body.match(/III\. TỔNG CỘNG\/ TOTAL \(I \+ II\)[\s\S]{0,100}?(\d[\d.,]*)/);
    var amount = amountMatch ? amountMatch[1].replace(/,/g, '') : '';
    if (!amount) return null;

    sheet.appendRow([period, amount]);

    var qrText = h.qrInfo.replace('{mm}', mm).replace('{yyyy}', yyyy);
    var qrUrl = h.qrBase + "?amount=" + amount + "&addInfo=" + encodeURIComponent(qrText);
    return '<a href="' + qrUrl + '"> pay for ' + mm + " " + yyyy + '</a>';
  },
};


// ============================================================
// HÀM CHÍNH: tạo 1 Trigger chạy hàm này mỗi 1-5 phút
// ============================================================
function mainGmailProcessor() {
  const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  const processedLabel = GmailApp.getUserLabelByName(LABEL_NAME) || GmailApp.createLabel(LABEL_NAME);

  // Query tự sinh từ ROUTES
  const senders = [...new Set(Object.values(ROUTES).map(r => r.from))];
  const query = `(${senders.map(f => 'from:' + f).join(' OR ')}) is:unread -label:${LABEL_NAME}`;

  const threads = GmailApp.search(query, 0, 10);
  if (threads.length === 0) return;

  threads.forEach(thread => {
    const message = thread.getMessages().pop(); // chỉ lấy mail mới nhất
    const route = findRoute(message);
    if (route) runRoute(route, message, ss);

    // Đánh dấu đã xử lý (giữ như code cũ: kể cả mail khớp from nhưng không khớp subject)
    thread.markRead();
    thread.addLabel(processedLabel);
  });
}


// ============================================================
// TEST ZONE
// ============================================================
function find_Mail_Id() {
  var threads = GmailApp.search('subject:"THÔNG BÁO HOÀN TIỀN THẺ VIETCOMBANK VISA"', 0, 1);
  if (threads.length === 0) { Logger.log('No email found'); return; }
  var msg = threads[0].getMessages().pop();
  Logger.log(msg.getId());
}

function testByMsgId() {
  var messId = '1a0a9d1b682f47d7'; // dán messageId vào đây
  var message = GmailApp.getMessageById(messId);
  var route = findRoute(message);
  if (!route) { Logger.log('No route matched: ' + message.getFrom() + ' | ' + message.getSubject()); return; }
  Logger.log('Route: ' + route.name);
  runRoute(route, message, SpreadsheetApp.openById(SPREADSHEET_ID));
}