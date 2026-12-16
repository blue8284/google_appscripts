// ============================================================
// TELEBOT OUT — Telegram Bot API helpers (gửi / sửa / trả lời callback)
// ============================================================

function sendText(chat_id, text, reply_to_message_id, message_thread_id) {
  var break_point = 3000;
  var lines = text.split("\n");
  var sub_mess = "";
  var result = [];

  for (var i = 0; i < lines.length; i++) {
    var line = lines[i];
    if ((sub_mess + "\n" + line).length > break_point) {
      if (sub_mess.length > break_point) {
        var cut_text = sub_mess;
        while (cut_text.length > 0) {
          var chunk = cut_text.substring(0, break_point);
          result.push(postTeleMessage(chat_id, chunk, reply_to_message_id, message_thread_id));
          cut_text = cut_text.substring(break_point);
          reply_to_message_id = null;
        }
      } else {
        result.push(postTeleMessage(chat_id, sub_mess, reply_to_message_id, message_thread_id));
        sub_mess = line;
        reply_to_message_id = null;
      }
    } else {
      sub_mess = sub_mess ? sub_mess + "\n" + line : line;
    }
    if (i == lines.length - 1 && sub_mess) {
      result.push(postTeleMessage(chat_id, sub_mess, reply_to_message_id, message_thread_id));
    }
  }
  return result;
}

function postTeleMessage(chat_id, text, reply_to_message_id, message_thread_id) {
  // SpreadsheetApp.openById(ssId).getSheetByName('testing').appendRow([chat_id, text, reply_to_message_id, message_thread_id])
  var params = {
    "chat_id": chat_id,
    "text": text,
    "parse_mode": "HTML",
    "link_preview_options": JSON.stringify({ "is_disabled": true })
  };
  if (reply_to_message_id) params["reply_to_message_id"] = reply_to_message_id;
  if (message_thread_id) params["message_thread_id"] = message_thread_id;

  var options = {
    "method": "post",
    "payload": params
  };
  var response = UrlFetchApp.fetch(telegramUrl + "/sendMessage", options);
  return JSON.parse(response.getContentText());
}

function sendPoll(chat_id, question, options, opts) {
  const o = opts || {};
  const params = {
    chat_id: chat_id,
    question: question,
    options: JSON.stringify(options),
    is_anonymous: false,
    shuffle: o.shuffle !== undefined ? !!o.shuffle : false,
    allows_multiple_answers: o.allows_multiple_answers !== undefined ? !!o.allows_multiple_answers : false
  };
  const response = UrlFetchApp.fetch(telegramUrl + "/sendPoll", {
    method: "post",
    payload: params
  });
  return JSON.parse(response.getContentText());
}

function stopPoll(chat_id, message_id) {
  const response = UrlFetchApp.fetch(telegramUrl + "/stopPoll", {
    method: "post",
    payload: { chat_id: chat_id, message_id: message_id }
  });
  return JSON.parse(response.getContentText());
}

function editMessageText(chat_id, message_id, text, inlineKeyboard) {
  const payload = {
    chat_id: chat_id,
    message_id: message_id,
    text: text,
    parse_mode: "HTML"
  };
  // Rich HTML (Bot API 10.1): nếu text dùng tag Rich HTML style (h1, mark, list...)
  // thì gửi qua rich_message. plain HTML → giữ nguyên parse_mode.
  if (typeof text === 'string' && /<(h[1-6]|mark|sub|sup|hr|footer|ul|ol|blockquote|aside|figure|table|details|tg-)/.test(text)) {
    delete payload.text;
    delete payload.parse_mode;
    payload.rich_message = { html: text };
  }
  if (inlineKeyboard) payload.reply_markup = JSON.stringify({ inline_keyboard: inlineKeyboard });
  return JSON.parse(UrlFetchApp.fetch(telegramUrl + "/editMessageText", {
    method: "post", payload: payload, muteHttpExceptions: true
  }).getContentText());
}

function answerCallbackQuery(callback_query_id, opts) {
  const payload = { callback_query_id: callback_query_id };
  if (opts && opts.text) payload.text = opts.text;
  if (opts && opts.show_alert) payload.show_alert = !!opts.show_alert;
  // muteHttpExceptions: không throw khi Telegram trả lỗi (400) — query id đã dùng/expired
  const resp = UrlFetchApp.fetch(telegramUrl + "/answerCallbackQuery", {
    method: "post",
    payload: payload,
    muteHttpExceptions: true
  });
  return JSON.parse(resp.getContentText());
}

function sendInlineKeyboard(chat_id, text, inlineKeyboard, opts) {
  const o = opts || {};
  const payload = {
    chat_id: String(chat_id),
    text: text,
    parse_mode: "HTML",
    reply_markup: JSON.stringify({ inline_keyboard: inlineKeyboard })
  };
  if (o.disable_web_page_preview !== false) {
    payload.link_preview_options = JSON.stringify({ is_disabled: true });
  }
  if (o.reply_to_message_id) payload.reply_to_message_id = o.reply_to_message_id;
  if (o.message_thread_id) payload.message_thread_id = o.message_thread_id;
  return JSON.parse(UrlFetchApp.fetch(telegramUrl + "/sendMessage", {
    method: "post",
    payload: payload,
    muteHttpExceptions: true
  }).getContentText());
}

function deleteMessage(chat_id, message_id) {
  return JSON.parse(UrlFetchApp.fetch(telegramUrl + "/deleteMessage", {
    method: "post",
    payload: { chat_id: String(chat_id), message_id: message_id },
    muteHttpExceptions: true
  }).getContentText());
}

// Gửi media (file từ Google Drive Blob) → photo/document/video.
// UrlFetchApp tự encode Blob thành multipart/form-data khi payload chứa Blob.
function sendMedia(chat_id, type, blob, caption, opts) {
  const o = opts || {};
  const field = { photo: 'photo', document: 'document', video: 'video' }[type] || 'document';
  const endpoint = '/' + (type === 'photo' ? 'sendPhoto' : (type === 'video' ? 'sendVideo' : 'sendDocument'));
  const payload = { chat_id: String(chat_id) };
  payload[field] = blob;
  if (caption) { payload.caption = caption; payload.parse_mode = 'HTML'; }
  if (o.reply_to_message_id) payload.reply_to_message_id = o.reply_to_message_id;
  if (o.message_thread_id) payload.message_thread_id = o.message_thread_id;
  return JSON.parse(UrlFetchApp.fetch(telegramUrl + endpoint, {
    method: 'post',
    payload: payload,
    muteHttpExceptions: true
  }).getContentText());
}

// ============================================================
// RICH OUTPUT — gửi message rich (Bot API 10.1+ /sendRichMessage)
// ============================================================

// Normalize node (string hoặc mảng phần) → string HTML để gửi.
// null → '', mảng → nối bằng \n, còn lại → String(node).
function richText(node) {
  if (node == null) return '';
  if (Array.isArray(node)) return node.map(richText).join('\n');
  return String(node);
}

// Gửi 1 rich message — endpoint /sendRichMessage (Bot API 10.1, June 2026).
// Payload: { chat_id, rich_message: { html: <chuỗi Rich HTML> } }.
// Rich HTML có thêm headings/mark/sub/sup/hr/list/checkbox/figure... (xem docs/rich-html-tags.md).
// Node rỗng → không gửi (trả null). Handler tự lo nội dung HTML hợp lệ.
function sendRichMess(chat_id, html, reply_to_message_id, message_thread_id) {
  if (html == null || html === '') return null;
  var params = {
    chat_id: String(chat_id),
    rich_message: { html: html }
  };
  if (reply_to_message_id) params["reply_to_message_id"] = reply_to_message_id;
  if (message_thread_id) params["message_thread_id"] = message_thread_id;
  var resp = UrlFetchApp.fetch(telegramUrl + "/sendRichMessage", {
  method: "post",
  payload: JSON.stringify(params),
  contentType: "application/json",
  muteHttpExceptions: true
});
  return JSON.parse(resp.getContentText());
}
