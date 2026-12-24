function test_fx_update_cate() {
  var data = {
    "updated_id": 809024858,
    "updated_at": "2025-08-18 19:08:34",
    "update_type": "normal_mess",
    "message": {
      "id": 6758,
      "content": "test"
    },
    "from_user": {
      "id": 1321470100,
      "first_name": "Xuân Đài",
      "last_name": "1994",
      "username": "Xuan_Dai",
      "language_code": "en",
      "full_name": "Xuân Đài 1994"
    },
    "chat_box": {
      "id": -1001843152685,
      "type": "public",
      "tele_type": "supergroup",
      "chat_name": "bot_notifications"
    },
    "impacted_users": "None",
    "parent_mess": {
      "id": 6757,
      "content": "💰 Debit: -470,000 VND\nPay at: 1510115552009\nBeneficiary: LUONG THI THUY DUNG\nPay for: NGUYEN PHAM XUAN DAI chuyen tien warning zone"
    }
  };
  fx_update_cate(data);
}

/////////////////////////////////////////// main function
function fx_update_cate(update_data) {
  const allowed = PropertiesService.getScriptProperties().getProperty('FINANCE_USERS');
  if (allowed === null) return legacyFinanceReply_(update_data);
  if (!update_data.financeVerified) return;
  const actor = String(update_data.from_user.id);
  if (!allowed.split(',').map(x => x.trim()).includes(actor)) return;
  const text = String(update_data.message.content || '').trim();
  if (!text || text.length > 1000) return;
  const target = 'tg:' + update_data.chat_box.id + ':' + update_data.parent_mess.id;
  SpreadsheetApp.openById(MAIL_SS_ID).getSheetByName('Finance Events').appendRow([
    'tg:' + update_data.updated_id, target, JSON.stringify({text}), 'tg:' + actor, new Date()
  ]);
}

function legacyFinanceReply_(update_data) {
  var ss = SpreadsheetApp.openById(MAIL_SS_ID);
  var cre = ss.getSheetByName('Credit');
  var deb = ss.getSheetByName('Debit');

  var id_mess = update_data.parent_mess.id;
  var mess_text = update_data.message.content;

  var lastRow1 = cre.getLastRow();
  var creditCol = cre.getRange(2, 11, lastRow1 - 1, 1).getValues(); // K
  var lastRow2 = deb.getLastRow();
  var debitCol = deb.getRange(2, 12, lastRow2 - 1, 1).getValues();  // L

  for (var i = 0; i < creditCol.length; i++) {
    if (String(creditCol[i][0]) === String(id_mess)) {
      cre.getRange(i + 2, 12).setValue(mess_text);  // <------ col 12, L
    }
  }
  for (var j = 0; j < debitCol.length; j++) {
    if (String(debitCol[j][0]) === String(id_mess)) {
      deb.getRange(j + 2, 13).setValue(mess_text); // <------ col 13, M
    }
  }
}

function financeCallback_(data) {
  const cb = data.message.callback_query;
  const match = /^fin:(ok|pin|flag):(\d+)$/.exec(cb.data);
  const users = (PropertiesService.getScriptProperties().getProperty('FINANCE_USERS') || '').split(',');
  const actor = String(data.from_user.id);
  if (!match || !users.map(x => x.trim()).includes(actor)) {
    answerCallbackQuery(cb.id, { text: 'Không có quyền sửa' });
    return {actions: []};
  }
  const target = 'tg:' + data.chat_box.id + ':' + data.message.id;
  const text = {ok: 'ok', pin: 'ghi nhớ', flag: 'không phải tôi'}[match[1]];
  SpreadsheetApp.openById(MAIL_SS_ID).getSheetByName('Finance Events').appendRow([
    'tg:' + data.updated_id, target, JSON.stringify({text, version: Number(match[2])}), 'tg:' + actor, new Date()
  ]);
  answerCallbackQuery(cb.id, {text: match[1] === 'flag'
    ? 'Hãy khóa thẻ hoặc liên hệ ngân hàng ngay. Bot chỉ đánh dấu giao dịch.'
    : 'Đã xếp hàng xử lý', show_alert: match[1] === 'flag'});
  return {actions: []};
}
