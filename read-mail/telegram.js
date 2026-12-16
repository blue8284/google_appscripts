// ============================================================
// TELEGRAM & FORMAT HELPERS
// ============================================================

function sendText(chatId, text, messageThreadId = null, is_preview = true) {
  var url = telegramUrl + '/sendMessage?chat_id=' + chatId +
            '&text=' + encodeURIComponent(text) +
            '&parse_mode=HTML';

  if (messageThreadId) {
    url += '&message_thread_id=' + messageThreadId;
  }

  if (is_preview === false) {
    var linkPreviewOptions = { is_disabled: true };
    url += '&link_preview_options=' + encodeURIComponent(JSON.stringify(linkPreviewOptions));
  }

  var response = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
  if (response.getResponseCode() == 200) {
    var data = JSON.parse(response.getContentText());
    return data.result.message_id;
  }

  console.log('Error: ' + response.getContentText());
  return -1;
}

function sendPhoto(chatId, photoUrl, caption = '', messageThreadId = null, fallbackText = '') {
  var url = telegramUrl + '/sendPhoto';
  var payload = {
    chat_id: String(chatId),
    photo: photoUrl,
    caption: caption,
    parse_mode: 'HTML'
  };
  if (messageThreadId) {
    payload.message_thread_id = Number(messageThreadId) || messageThreadId;
  }

  var response = UrlFetchApp.fetch(url, {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  });
  if (response.getResponseCode() == 200) {
    var data = JSON.parse(response.getContentText());
    return data.result.message_id;
  }

  console.log('sendPhoto URL failed (' + response.getResponseCode() + '): ' + response.getContentText());

  try {
    var imgRes = UrlFetchApp.fetch(photoUrl, { muteHttpExceptions: true });
    if (imgRes.getResponseCode() == 200 && typeof imgRes.getBlob === 'function') {
      var formPayload = {
        chat_id: String(chatId),
        photo: imgRes.getBlob().setName('vietqr.png'),
        caption: caption,
        parse_mode: 'HTML'
      };
      if (messageThreadId) {
        formPayload.message_thread_id = String(messageThreadId);
      }
      var uploadRes = UrlFetchApp.fetch(url, {
        method: 'post',
        payload: formPayload,
        muteHttpExceptions: true
      });
      if (uploadRes.getResponseCode() == 200) {
        return JSON.parse(uploadRes.getContentText()).result.message_id;
      }
      console.log('sendPhoto Blob failed (' + uploadRes.getResponseCode() + '): ' + uploadRes.getContentText());
    }
  } catch (err) {
    console.log('sendPhoto Blob exception: ' + err.message);
  }

  return sendText(chatId, fallbackText || caption, messageThreadId, true);
}

function sendRichTable(destination, htmlTable) {
  var url = telegramUrl + '/sendRichMessage';
  var payload = {
    chat_id: destination,
    rich_message: { html: htmlTable }
  };
  UrlFetchApp.fetch(url, {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  });
}

function formatDate(date) {
  var yyyy = date.getFullYear();
  var mm = ('0' + (date.getMonth() + 1)).slice(-2);
  var dd = ('0' + date.getDate()).slice(-2);
  return yyyy + '-' + mm + '-' + dd;
}
