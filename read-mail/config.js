// ============================================================
// CONFIG — đọc secrets linh hoạt (Script Properties -> secrets.js)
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
    iNoti_group: function () { return getSecret('NOTI_CHAT_ID'); },
    iPopup: function () { return getSecret('POPUP_CHAT_ID'); },
    CHAT: function () {
      return {
        noti: getSecret('NOTI_CHAT_ID'),
        popup: getSecret('POPUP_CHAT_ID')
      };
    },
    SPREADSHEET_ID: function () { return getSecret('MAIL_SS_ID'); }
  };
  Object.keys(defs).forEach(function (k) {
    Object.defineProperty(g, k, { configurable: true, enumerable: true, get: defs[k] });
  });
})(this);

const LABEL_NAME = 'AutoRead';
const AUTO_KILL_SHEET = 'AutoKill_Senders';
