// ============================================================
// CONFIG — mọi biến cấu hình tập trung ở đây (Script Properties -> secrets.js)
// Dùng lazy getter để không phụ thuộc thứ tự load file trong GAS V8.
// ============================================================

/**
 * Đọc cấu hình theo thứ tự: PropertiesService -> SECRETS -> fallback.
 * @param {string} key
 * @param {*} [fallback]
 * @returns {*}
 */
function getSecret(key, fallback) {
  try {
    var prop = PropertiesService.getScriptProperties().getProperty(key);
    if (prop !== null && prop !== '') return prop;
  } catch (e) {
    // Bỏ qua nếu chạy trong môi trường test chưa stub PropertiesService
  }
  if (typeof SECRETS !== 'undefined' && SECRETS[key] !== undefined && SECRETS[key] !== '') {
    return SECRETS[key];
  }
  if (fallback !== undefined) return fallback;
  throw new Error('Missing secret: ' + key);
}

(function (g) {
  var defs = {
    token: function () { return getSecret('TELEGRAM_BOT_TOKEN'); },
    telegramUrl: function () { return 'https://api.telegram.org/bot' + getSecret('TELEGRAM_BOT_TOKEN'); },
    webAppUrl: function () { return getSecret('WEB_APP_URL'); },
    ssId: function () { return getSecret('BOT_SS_ID'); },
    MAIL_SS_ID: function () { return getSecret('MAIL_SS_ID'); },
    MAIL_OUTPUT_CHAT_ID: function () { return String(getSecret('MAIL_OUTPUT_CHAT_ID', '') || '').trim(); },
    MAIL_OUTPUT_THREAD_ID: function () { return String(getSecret('MAIL_OUTPUT_THREAD_ID', '') || '').trim(); },
    REMIND_SS_ID: function () { return String(getSecret('REMIND_SS_ID', '') || '').trim(); },
    REMIND_CHAT_ID: function () { return String(getSecret('REMIND_CHAT_ID', '') || '').trim(); },
    REMIND_THREAD_ID: function () { return String(getSecret('REMIND_THREAD_ID', '') || '').trim(); },
    REMIND_ALLOWED_USERS: function () { return String(getSecret('REMIND_ALLOWED_USERS', '') || '').trim(); }
  };
  Object.keys(defs).forEach(function (k) {
    Object.defineProperty(g, k, { configurable: true, enumerable: true, get: defs[k] });
  });
})(this);

var MAIL_TRIAGE_CONFIG = {
  labelAutoRead: 'AutoRead',
  labelTriageSent: 'TriageSent',
  sheetTriage: 'Mail_Triage',
  sheetAutoKill: 'AutoKill_Senders',
  defaultScanLimit: 25,
  maxScanLimit: 30,
  richHtmlMaxChars: 3500
};
