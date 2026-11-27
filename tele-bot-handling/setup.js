// ============================================================
// SETUP — chạy 1 lần để gắn webhook cho bot.
// Trong Apps Script Editor: chọn function "setup" rồi Run.
// ============================================================
function setup() {
  var url = telegramUrl + "/setWebhook?url=" + webAppUrl;
  var response = UrlFetchApp.fetch(url);
  Logger.log(response.getContentText());
}

function getMe() {
  var url = telegramUrl + "/getMe";
  var response = UrlFetchApp.fetch(url);
  Logger.log(response.getContentText());
}