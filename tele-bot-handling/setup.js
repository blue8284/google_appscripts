// ============================================================
// SETUP — chạy 1 lần để gắn webhook cho bot.
// Trong Apps Script Editor: chọn function "setup" rồi Run.
// ============================================================
function setup() {
  var url = webAppUrl;
  var secret = String(getSecret('TASKS_WEBHOOK_SECRET', ''));
  var payload = { url: url };
  if (secret) {
    if (!/^[A-Za-z0-9_-]{32,128}$/.test(secret)) {
      throw new Error('TASKS_WEBHOOK_SECRET cần 32–128 ký tự A-Z, a-z, 0-9, _ hoặc -.');
    }
    payload.url = url.replace(/\/$/, '') + '/tasks/' + secret;
    var info = JSON.parse(UrlFetchApp.fetch(telegramUrl + '/getWebhookInfo').getContentText());
    if (info.result && Array.isArray(info.result.allowed_updates) && info.result.allowed_updates.length) {
      payload.allowed_updates = Array.from(new Set(info.result.allowed_updates.concat('callback_query')));
    }
  }
  var response = UrlFetchApp.fetch(telegramUrl + '/setWebhook', {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  });
  var result = JSON.parse(response.getContentText());
  if (!result.ok) throw new Error('Telegram từ chối đăng ký webhook (' + result.error_code + ').');
  Logger.log('Đã đăng ký webhook Telegram.');
}

function getMe() {
  var url = telegramUrl + "/getMe";
  var response = UrlFetchApp.fetch(url);
  Logger.log(response.getContentText());
}