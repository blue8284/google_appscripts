data = {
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

function test() {
fx_update_cate(data)
}

/////////////////////////////////////////// main function
function fx_update_cate(update_data) {
  var ss = SpreadsheetApp.openById("13Bg8jKl4XP-uYEGOg7_sYisBL14mvlmJeIPIFiwkY6A");
  var cre = ss.getSheetByName('Credit');
  var deb = ss.getSheetByName('Debit');

  var id_mess = update_data.parent_mess.id;
  var mess_text = update_data.message.content;

  var lastRow1 = cre.getLastRow();
  var creditCol = cre.getRange(2, 11, lastRow1 - 1, 1).getValues(); // K
  var lastRow2 = deb.getLastRow();
  var debitCol = deb.getRange(2, 12, lastRow2 - 1, 1).getValues();  // L

  // build lookup map
  var creditMap = {};
  for (var i = 0; i < creditCol.length; i++) {
    if (String(creditCol[i][0]) === String(id_mess)) {
   cre.getRange(i+2, 12).setValue(mess_text);  // <------ col 13, L
};
  }
  var debitMap = {};
  for (var i = 0; i < debitCol.length; i++) {
    if (String(debitCol[i][0]) === String(id_mess)) {
   deb.getRange(i+2, 13).setValue(mess_text); // <------ col 14, M
};
  }
}



