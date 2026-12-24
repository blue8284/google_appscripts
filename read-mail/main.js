// ============================================================
// MAIN — Auto-Kill cleanup + ROUTES processor (Trigger 1-5 phút)
// ============================================================

/**
 * Trích xuất địa chỉ email viết thường từ header From.
 * @param {string} fromHeader
 * @returns {string}
 */
function parseSenderEmail(fromHeader) {
  var raw = String(fromHeader || '').trim();
  var angleMatch = raw.match(/<([^>]+)>/);
  var email = angleMatch ? angleMatch[1] : raw;
  return email.trim().toLowerCase();
}

/**
 * Đọc tập hợp email trong tab AutoKill_Senders.
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} ss
 * @returns {Set<string>}
 */
function getAutoKillEmailSet(ss) {
  var sheet = ss.getSheetByName(AUTO_KILL_SHEET);
  var set = new Set();
  if (!sheet) return set;

  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return set;

  var rows = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
  for (var i = 0; i < rows.length; i++) {
    var email = String(rows[i][0] || '').trim().toLowerCase();
    if (email) set.add(email);
  }
  return set;
}

/**
 * Xóa vĩnh viễn mọi mail đến từ các địa chỉ trong AutoKill_Senders.
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} ss
 * @returns {number} Số thread đã xóa vĩnh viễn
 */
function cleanupAutoKillSenders(ss) {
  var autoKillSet = getAutoKillEmailSet(ss);
  if (autoKillSet.size === 0) return 0;

  var emails = Array.from(autoKillSet);
  var deletedCount = 0;
  var chunkSize = 15;

  for (var i = 0; i < emails.length; i += chunkSize) {
    var chunk = emails.slice(i, i + chunkSize);
    var query = '(' + chunk.map(function (e) { return 'from:' + e; }).join(' OR ') + ') in:anywhere';
    var threads = GmailApp.search(query, 0, 50);

    for (var j = 0; j < threads.length; j++) {
      var thread = threads[j];
      var msgs = thread.getMessages();
      var lastMsg = msgs[msgs.length - 1];
      var senderEmail = lastMsg ? parseSenderEmail(lastMsg.getFrom()) : '';

      if (!autoKillSet.has(senderEmail)) continue;

      try {
        Gmail.Users.Threads.remove('me', thread.getId());
        deletedCount++;
      } catch (err) {
        console.log('Auto-Kill remove failed for thread ' + thread.getId() + ': ' + err.message);
      }
    }
  }
  return deletedCount;
}

function mainGmailProcessor() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return;
  try {
    processGmailRoutes_();
  } finally {
    lock.releaseLock();
  }
}

function processGmailRoutes_() {
  const ss = SpreadsheetApp.openById(SPREADSHEET_ID);

  // Bước 1: Tự động xóa vĩnh viễn các mail thuộc danh sách Auto-Kill
  cleanupAutoKillSenders(ss);

  // Bước 2: Chạy các route tự động như cũ
  const processedLabel = GmailApp.getUserLabelByName(LABEL_NAME) || GmailApp.createLabel(LABEL_NAME);

  const senders = [...new Set(Object.values(ROUTES).map(r => r.from))];
  const query = `(${senders.map(f => 'from:' + f).join(' OR ')}) is:unread -label:${LABEL_NAME}`;

  const threads = GmailApp.search(query, 0, 10);
  if (threads.length === 0) return;

  threads.forEach(thread => {
    // Multiple bank notifications may share a Gmail thread.
    const messages = thread.getMessages().filter(m => m.isUnread());
    for (const message of messages) {
      const route = findRoute(message);
      if (route && ['Credit', 'Debit'].includes(route.handle?.sheet)) {
        runRoute(route, message, ss);
      } else if (route && message === messages[messages.length - 1]) {
        runRoute(route, message, ss);
      }
      message.markRead();
    }
    thread.addLabel(processedLabel);
  });
}

// ============================================================
// TEST ZONE
// ============================================================
function find_Mail_Id() {
  var threads = GmailApp.search('subject:"THÔNG BÁO HOÀN TIỀN THẺ VIETCOMBANK VISA"', 0, 1);
  if (threads.length === 0) { Logger.log('No email found'); return; }
  var msg = threads[0].getMessages().pop();
  Logger.log(msg.getId());
}

function testByMsgId() {
  var messId = '1a0a9d1b682f47d7';
  var message = GmailApp.getMessageById(messId);
  var route = findRoute(message);
  if (!route) { Logger.log('No route matched: ' + message.getFrom() + ' | ' + message.getSubject()); return; }
  Logger.log('Route: ' + route.name);
  runRoute(route, message, SpreadsheetApp.openById(SPREADSHEET_ID));
}
