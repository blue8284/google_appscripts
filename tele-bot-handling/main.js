// ============================================================
// MAIN — entry point webapp (doPost / doGet) + dispatch action
// ============================================================

function doGet(e) {
  return HtmlService.createHtmlOutput("Hi there");
}

const ACTION_REGISTRY = {
  send_mess:   execSendText,
  rich_mess:   execSendHtml,
  html:        execSendHtml,
  send_media:  execSendMedia,
  edit_html:   execEditHtml,
  delete_mess: execDelete
};

function execSendText(act, chat_id, reply, thread_id) {
  sendText(chat_id, act.message, reply, thread_id);
  return '';
}

function execSendHtml(act, chat_id, reply, thread_id) {
  sendRichMess(chat_id, richText(act.node), reply, thread_id);
  return '';
}

function execEditHtml(act, chat_id) {
  if (!act.message_id) return 'missing message_id';
  var res = editMessageText(chat_id, act.message_id, richText(act.node), act.reply_markup);
  if (res && res.ok) return '';
  return ((res && (res.description || res.error)) || 'unknown');
}

function execDelete(act, chat_id) {
  if (!act.message_id) return 'missing message_id';
  var res = deleteMessage(chat_id, act.message_id);
  if (res && res.ok) return '';
  return ((res && (res.description || res.error)) || 'unknown');
}

function execSendMedia(act, chat_id, reply, thread_id) {
  if (!act.drive_file_id) return 'missing drive_file_id';
  var blob = DriveApp.getFileById(act.drive_file_id).getBlob();
  var res = sendMedia(chat_id, act.type || 'document', blob, richText(act.caption) || '', {
    reply_to_message_id: reply,
    message_thread_id: thread_id
  });
  if (res && res.ok) return '';
  return ((res && (res.description || res.error)) || 'unknown');
}

// function test(){sendText('1321470100', "Chức năng đang trong giai đoạn planning.")}

function isTaskWebhook_(e) {
  var secret = String(getSecret('TASKS_WEBHOOK_SECRET', ''));
  return Boolean(secret && e.pathInfo === 'tasks/' + secret);
}

function doPost(e) {
  try{
  var rawUpdate = JSON.parse(e.postData.contents);
  // Bỏ qua poll_answer (người bấm bình chọn) — bot đã trả kết quả qua /stoppoll.
  // Nếu không chặn, teleUpdateToJson crash (mess null) khi có ai vote trong poll.
  if (rawUpdate.poll_answer) return ContentService.createTextOutput("ok");
  if (rawUpdate.callback_query) {
    if (/^(?:task|plan|fin):/.test(rawUpdate.callback_query.data || '') && !isTaskWebhook_(e)) {
      return ContentService.createTextOutput("ok");
    }
    // Idempotent: Telegram có thể gửi LẠI cùng update (retry khi web app trả lỗi/latency).
    // Xử lý 2 lần cùng 1 callback id → toggle lật pick + double-answer → Telegram báo
    // "query is too old" → lỗi leo lên catch. Đánh dấu đã xử lý rồi thì bỏ qua lần sau.
    var cbKey = "cbseen:" + rawUpdate.callback_query.id;
    var cbCache = CacheService.getScriptCache();
    if (cbCache.get(cbKey)) return ContentService.createTextOutput("ok"); // double-delivery → bỏ qua
    cbCache.put(cbKey, "1", 120); // nhớ trong 2 phút
    var parsedCb = teleUpdateToJson(rawUpdate);
    var cbData = parsedCb.jsonObject;
    try {
      handleInput(cbData);
    } catch (cbErr) {
      Logger.log("callback error: " + cbErr.stack);
      try {
        if (cbData.message && cbData.message.callback_query && cbData.message.callback_query.id) {
          answerCallbackQuery(cbData.message.callback_query.id, { text: "Lỗi: " + cbErr.message });
        }
      } catch (answerErr) {
        Logger.log("callback answer error: " + answerErr.stack);
      }
    }
    return ContentService.createTextOutput("ok");
  }
  // sendText('1321470100', e.postData.contents)
  var parsed = teleUpdateToJson(rawUpdate);
  var data = parsed.jsonObject;
  data.financeVerified = isTaskWebhook_(e);
  // Dùng nội dung đã chuẩn hóa giống router để kiểm tra cả lệnh lẫn reply của /plan.
  if (data.update_type === 'normal_mess' &&
      (isPlanCommand_(data.message.content) || isPlanReply_(data.parent_mess && data.parent_mess.content)) && !isTaskWebhook_(e)) {
    return ContentService.createTextOutput("ok");
  }
  var jsonText = parsed.jsonString;

  var issue_time = data.updated_at;
  var user_id = data.from_user.id;
  var user_name = data.from_user.full_name || "";
  var mess_string = data.message.content;
  var chat_id = String(data.chat_box.id);
  var message_id = data.message.id;
  var thread_id = data.message.message_thread_id || null;
  }
  catch (err) {
    sendText('1321470100', e.postData.contents);
    sendText('1321470100', 'Error caught: ' + err.stack);
    return ContentService.createTextOutput("ok");
  }
  ;
  var handle_result = { actions: [] };
  var response_error = '';
  try {
    handle_result = handleInput(data) || { actions: [] }; // <=========================================================================== Call handleInput
  } catch (hiErr) {
    response_error = 'handleInput error: ' + (hiErr && hiErr.stack ? hiErr.stack : hiErr);
    Logger.log(response_error);
    try { sendText('1321470100', response_error); } catch (eSend) { /* ignore */ }
  }

  var response_mess = '';
  var response_time = Utilities.formatDate(new Date(), "GMT+7", "yyyy-MM-dd HH:mm:ss");
  
  // SpreadsheetApp.openById(ssId).getSheetByName('testing').appendRow(['response_time']);
  var raw_response = JSON.stringify(handle_result);
  
  // SpreadsheetApp.openById(ssId).getSheetByName('testing').appendRow(['handle_result']);
  // trước loop
  var response_mess = '';

  // nếu không có action nào
  if (handle_result.actions.length === 0) {
    response_mess = 'listening only';
  } else {
    // có ít nhất 1 action
    for (var i = 0; i < handle_result.actions.length; i++) {
      var act = handle_result.actions[i];
      var reply = message_id;

      var executor = ACTION_REGISTRY[act.action];
      if (executor) {
        try {
          response_error = executor(act, chat_id, reply, thread_id) || '';
        } catch (err) {
          response_error = 'Error while executing ' + act.action + ': ' + err.stack;
          try {
            sendText(chat_id, 'un-expected error', reply, thread_id);
          } catch (err2) {
            response_error = 'Error while handling error: ' + err2.stack;
            sendText('1321470100', response_error);
          }
        }
        response_mess += (act.message || act.node || act.action) + '\n';
      } else {
        response_mess += 'action "' + act.action + '" chưa được định nghĩa\n';
      }
    }
    response_mess = response_mess.trim();
  }

  // chuẩn bị các giá trị
  var sheet = SpreadsheetApp.openById(ssId).getSheetByName('Chat log');
  var nowCol    = Utilities.formatDate(new Date(), "GMT+7", "yyyy-MM-dd HH:mm:ss");
  Logger.log(data.chat_box.id, "-", chat_id);
  var fullRow   = [
    nowCol,
    issue_time,
    data.chat_box.id,
    user_id,
    user_name,
    mess_string,
    response_mess.trim(),
    response_time,
    response_error,
    jsonText,
    raw_response
  ];
  // tạo row fallback 4 cột và 1 cột
  var row4 = fullRow.slice(0, 4);  // [datetime, issue_time, user_id, user_name]
  var row1 = [ fullRow[0] ];       // [datetime]

  try {
    sheet.appendRow(fullRow);
  } catch (e1) {
    try {
      sheet.appendRow(row4);
    } catch (e2) {
      sheet.appendRow(row1);
    }
  }
  ;
}
