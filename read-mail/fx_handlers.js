// ============================================================
// ENGINE & FX HANDLERS
// ============================================================

// {key} -> c[key]; thiếu thì 'Not found'
const render = (tpl, c) => tpl.replace(/\{(\w+)\}/g, (_, k) => c[k] ?? 'Not found');

// vars: { tên: /regex/ } hoặc { tên: { re: /regex/, src: 'subject' } }
// Lấy group 1, gộp khoảng trắng, trim. Không khớp -> null.
function extract(vars, message) {
  const src = { body: message.getPlainBody(), subject: message.getSubject() };
  const c = {};
  for (const [k, def] of Object.entries(vars)) {
    const isRegex = def instanceof RegExp || Object.prototype.toString.call(def) === '[object RegExp]';
    const d = isRegex ? { re: def } : def;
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
  else if (r.send === 'photo') sendPhoto(CHAT[r.chat], out.photo, out.caption || '', r.thread || null, out.fallbackText || '');
  else send(typeof out === 'string' ? out : (out.fallbackText || out.caption));
}

function findRoute(message) {
  const from = message.getFrom();
  const subject = message.getSubject();
  const hit = Object.entries(ROUTES).find(([, r]) => from.includes(r.from) && subject.includes(r.subject));
  return hit ? { name: hit[0], ...hit[1] } : null;
}

function formatTlv(tag, value) {
  var str = String(value);
  return tag + ('0' + str.length).slice(-2) + str;
}

function crc16Ccitt(text) {
  var crc = 0xFFFF;
  for (var i = 0; i < text.length; i++) {
    crc ^= (text.charCodeAt(i) & 0xFF) << 8;
    for (var j = 0; j < 8; j++) {
      crc = (crc & 0x8000) !== 0 ? ((crc << 1) ^ 0x1021) & 0xFFFF : (crc << 1) & 0xFFFF;
    }
  }
  return ('000' + crc.toString(16).toUpperCase()).slice(-4);
}

/**
 * Tạo chuỗi payload chuẩn EMVCo / VietQR (NAPAS 247) để render QR PNG trực tiếp.
 * @param {string} bankBin
 * @param {string} accountNo
 * @param {string|number} [amount]
 * @param {string} [addInfo]
 * @returns {string}
 */
function buildVietQrPayload(bankBin, accountNo, amount, addInfo) {
  var guid = formatTlv('00', 'A000000727');
  var beneficiary = formatTlv('01', formatTlv('00', bankBin) + formatTlv('01', accountNo));
  var service = formatTlv('02', 'QRIBFTTA');
  var merchantInfo = formatTlv('38', guid + beneficiary + service);
  var amtStr = amount ? String(amount).trim() : '';

  var parts = [
    formatTlv('00', '01'),
    formatTlv('01', amtStr ? '12' : '11'),
    merchantInfo,
    formatTlv('53', '704')
  ];
  if (amtStr) parts.push(formatTlv('54', amtStr));
  parts.push(formatTlv('58', 'VN'));
  if (addInfo) parts.push(formatTlv('62', formatTlv('08', addInfo)));

  var body = parts.join('') + '6304';
  return body + crc16Ccitt(body);
}

// ============================================================
// FX: tên trong handle.fx -> hàm xử lý
// ============================================================
const FX = {

  // ---- Generic: regex vars + template ----
  replace(message, ss, send, h) {
    const c = extract(h.vars, message);
    if ((h.require || []).some(k => c[k] == null)) return null;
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
      var [day, month, year] = dateMatch[2].split('/');
      transDate = `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')} ${dateMatch[1]}:00`;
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
    return null;
  },

  // ---- VCB Credit: gửi Telegram + ghi sheet ----
  vcbCredit(message, ss, send, h) {
    var body = message.getPlainBody();

    var cardMatch = body.match(/Card\W\s(Visa|JCB)\s\d*...(\d{4})/);
    var cardType = cardMatch ? cardMatch[1] : 'Unknown';
    var cardLast4 = cardMatch ? cardMatch[2] : 'Not found';
    var amountMatch = body.match(/Transaction Amount\W\s*([\d,]+)\s*VND/);
    var amount_markMatch = body.match(/Status of Transaction\W\s*([\W\w]+)/);
    var amount_mark = (amount_markMatch && amount_markMatch[1] == 'Hủy') ? 1 : -1;
    var amount = amount_mark * (amountMatch ? parseFloat(amountMatch[1].replace(/,/g, '')) : 0);
    var dateMatch = body.match(/Trans\W\sDate\W\sTime\W\s*([\d\-]+\s*[\d:]+)/);
    var payToMatch = body.match(/At\W\s*(.*)/);
    var payTo = payToMatch ? payToMatch[1].trim() : '';

    var mapped = getMappedONP(payTo, ss);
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

    var subjMatch = subject.match(/\[Board Game Arena\]\s*(.+?)\s*#\d+:\s*End of game\.\s*(.+?)\s*wins!/);
    if (!subjMatch) return null;

    var gameName = subjMatch[1].trim();
    var winner = subjMatch[2].trim();

    var rows = '';
    var resultRegex = /^#(\d+)\s*-\s*(.+?)\s*-\s*(\d+)/gm;
    var m;
    while ((m = resultRegex.exec(body)) !== null) {
      var medal = m[1] === '1' ? '🥇' : m[1] === '2' ? '🥈' : m[1] === '3' ? '🥉' : '#' + m[1];
      rows += `<tr><td>${medal}</td><td>${m[2].trim()}</td><td>${m[3]}</td></tr>`;
    }
    if (!rows) return null;

    var status = winner === 'blue8284' ? '🏆 VICTORY' : '💀 DEFEAT';

    return `${status} | ${gameName}\n<br><br>\nWinner: ${winner}\n<br>\n<table bordered striped>\n<tr><th>#</th><th>Player</th><th>Score</th></tr>${rows}</table>`;
  },

  // ---- BQL: phí quản lý tháng -> ghi sheet + gửi ảnh QR thanh toán ----
  bqlFee(message, ss, send, h) {
    var subject = message.getSubject();
    var body = message.getPlainBody();
    var sheet = ss.getSheetByName(h.sheet);

    var today = new Date();
    var yyyy = today.getFullYear();
    var mm = ('0' + (today.getMonth() + 1)).slice(-2);
    var currentPeriod = yyyy + '-' + mm + '-01';

    var match = subject.match(/THÔNG BÁO PHÍ THÁNG\s+(\d{1,2})[\/,\.](\d{4})/);
    if (!match) return null;
    var period = match[2] + '-' + ('0' + match[1]).slice(-2) + '-01';
    if (period !== currentPeriod) return null;

    var exists = sheet.getDataRange().getValues().some(function (row) {
      return formatDate(new Date(row[0])) === currentPeriod;
    });
    if (exists) return null;

    var amountMatch = body.match(/III\. TỔNG CỘNG\/ TOTAL \(I \+ II\)[\s\S]{0,100}?(\d[\d.,]*)/);
    var amount = amountMatch
      ? amountMatch[1].replace(/,/g, '').replace(/\.(?=\d{3}(?:\D|$))/g, '')
      : '';
    if (!amount) return null;

    sheet.appendRow([period, amount]);

    var qrText = h.qrInfo.replace('{mm}', mm).replace('{yyyy}', yyyy);
    var vietQrUrl = h.qrBase + '?amount=' + amount + '&addInfo=' + encodeURIComponent(qrText);
    var qrPayload = buildVietQrPayload(h.bankBin, h.accountNo, amount, qrText);
    var qrImageUrl = 'https://quickchart.io/qr?format=png&size=500&margin=2&text=' + encodeURIComponent(qrPayload);
    var formattedAmount = Number(amount).toLocaleString('en-US');

    return {
      photo: qrImageUrl,
      caption: '🏢 Phí quản lý ' + mm + '/' + yyyy + ': <b>' + formattedAmount + ' VND</b>\n' +
               '📝 <code>' + qrText + '</code>\n' +
               '<a href="' + vietQrUrl + '">🔗 Link VietQR</a>',
      fallbackText: '<a href="' + vietQrUrl + '">pay for ' + mm + ' ' + yyyy + '</a> (' + formattedAmount + ' VND)',
    };
  },
};
