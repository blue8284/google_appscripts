// ============================================================
// MAIL TRIAGE — /mail command & ml:* inline callbacks
// ============================================================

var MAIL_TRIAGE_HEADERS = [
  'batch_id', 'group_idx', 'created_at', 'sender_email', 'sender_name',
  'thread_ids_json', 'subjects_json', 'category', 'summary', 'status', 'tg_msg_id'
];
var AUTO_KILL_HEADERS = ['email', 'sender_name', 'added_at', 'source'];

/**
 * Escape ký tự đặc biệt HTML trước khi gửi Telegram HTML / Rich HTML.
 * @param {string} str
 * @returns {string}
 */
function escapeHtml(str) {
  return String(str == null ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Tách tên hiển thị và email viết thường từ header From.
 * @param {string} fromHeader
 * @returns {{name: string, email: string}}
 */
function parseFromHeader(fromHeader) {
  var raw = String(fromHeader || '').trim();
  var angleMatch = raw.match(/^(.*?)<([^>]+)>/);
  var email = angleMatch ? angleMatch[2].trim().toLowerCase() : raw.toLowerCase();
  var name = angleMatch ? angleMatch[1].replace(/^["']|["']$/g, '').trim() : '';
  if (!name) name = email.split('@')[0] || email || 'Unknown';
  return { name: name, email: email };
}

/**
 * Kiểm tra user Telegram có nằm trong ADMIN_CHAT_IDS hay không.
 * @param {string|number} userId
 * @returns {boolean}
 */
function isMailAdmin(userId) {
  var raw = getSecret('ADMIN_CHAT_IDS', '1321470100');
  var list = Array.isArray(raw)
    ? raw.map(function (x) { return String(x).trim(); })
    : String(raw).split(',').map(function (x) { return x.trim(); }).filter(Boolean);
  return list.indexOf(String(userId)) !== -1;
}

/**
 * Xác định chat/thread đích cho output /mail (ưu tiên MAIL_OUTPUT_CHAT_ID nếu đã cấu hình).
 * @param {Object} data
 * @returns {{chatId: string, threadId: string|null, isExternal: boolean}}
 */
function resolveMailTarget(data) {
  var outChat = String(getSecret('MAIL_OUTPUT_CHAT_ID', '') || '').trim();
  var outThread = String(getSecret('MAIL_OUTPUT_THREAD_ID', '') || '').trim();
  var callerChat = String(data.chat_box && data.chat_box.id);
  var callerThread = (data.chat_box && data.chat_box.thread_id) ? String(data.chat_box.thread_id) : null;

  if (outChat) {
    var targetThread = outThread || null;
    return {
      chatId: outChat,
      threadId: targetThread,
      isExternal: outChat !== callerChat || String(targetThread || '') !== String(callerThread || '')
    };
  }
  return { chatId: callerChat, threadId: callerThread, isExternal: false };
}

/**
 * Đọc số lượng thread tối đa cần quét từ lệnh /mail [limit].
 * @param {string} text
 * @returns {number}
 */
function extractScanLimit(text) {
  var m = String(text || '').trim().match(/^\/mail(?:@\w+)?\s+(\d+)/i);
  if (!m) return MAIL_TRIAGE_CONFIG.defaultScanLimit;
  var n = parseInt(m[1], 10);
  if (isNaN(n) || n < 1) return 1;
  return Math.min(n, MAIL_TRIAGE_CONFIG.maxScanLimit);
}

/**
 * Lấy hoặc khởi tạo tab Sheet kèm dòng tiêu đề.
 */
function ensureSheetWithHeaders(ss, name, headers) {
  var sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
    sheet.appendRow(headers);
    return sheet;
  }
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(headers);
  }
  return sheet;
}

/**
 * Đọc tập hợp email bị Auto-Kill.
 * @returns {Set<string>}
 */
function getAutoKillSet(ss) {
  var sheet = ensureSheetWithHeaders(ss, MAIL_TRIAGE_CONFIG.sheetAutoKill, AUTO_KILL_HEADERS);
  var set = new Set();
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return set;
  var vals = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
  for (var i = 0; i < vals.length; i++) {
    var em = String(vals[i][0] || '').trim().toLowerCase();
    if (em) set.add(em);
  }
  return set;
}

/**
 * Thêm email vào danh sách AutoKill_Senders (chống trùng).
 */
function addAutoKillSender(ss, email, senderName, source) {
  var norm = String(email || '').trim().toLowerCase();
  if (!norm) return false;
  var sheet = ensureSheetWithHeaders(ss, MAIL_TRIAGE_CONFIG.sheetAutoKill, AUTO_KILL_HEADERS);
  var existing = getAutoKillSet(ss);
  if (existing.has(norm)) return false;

  var nowStr = Utilities.formatDate(new Date(), 'GMT+7', 'yyyy-MM-dd HH:mm:ss');
  sheet.appendRow([norm, senderName || '', nowStr, source || 'tg_callback']);
  return true;
}

/**
 * Gom danh sách GmailThread theo người gửi và tự động xóa thread thuộc AutoKill_Senders.
 */
function groupThreadsBySender(threads, autoKillSet) {
  var map = new Map();
  var autoKilledCount = 0;

  for (var i = 0; i < threads.length; i++) {
    var thread = threads[i];
    var msgs = thread.getMessages();
    var msg = msgs[msgs.length - 1];
    if (!msg) continue;

    var parsed = parseFromHeader(msg.getFrom());
    if (autoKillSet && autoKillSet.has(parsed.email)) {
      try {
        Gmail.Users.Threads.remove('me', thread.getId());
        autoKilledCount++;
      } catch (err) {
        Logger.log('AutoKill remove failed (' + thread.getId() + '): ' + err.message);
      }
      continue;
    }

    var group = map.get(parsed.email);
    if (!group) {
      group = {
        idx: map.size,
        senderEmail: parsed.email,
        senderName: parsed.name,
        threadIds: [],
        subjects: [],
        previews: [],
        _threads: []
      };
      map.set(parsed.email, group);
    }

    var subject = String(msg.getSubject() || '(Không tiêu đề)').trim();
    var plain = String(msg.getPlainBody() || '').replace(/\s+/g, ' ').trim();
    var preview = plain.slice(0, 220);

    group.threadIds.push(thread.getId());
    group.subjects.push(subject);
    if (group.previews.length < 3 && preview) group.previews.push(preview);
    group._threads.push(thread);
  }

  return {
    groups: Array.from(map.values()),
    autoKilledCount: autoKilledCount
  };
}

/**
 * Gọi AI phân loại và tóm tắt hàng loạt cho các nhóm người gửi; fallback an toàn nếu lỗi.
 */
function classifyAndSummarizeGroups(groups) {
  var fallback = {};
  for (var i = 0; i < groups.length; i++) {
    var g = groups[i];
    fallback[g.idx] = {
      category: 'Chưa phân loại',
      summary: g.previews[0] || g.subjects[0] || '(Không có nội dung xem trước)',
      suggest_route: false
    };
  }
  if (groups.length === 0) return fallback;

  var payload = groups.map(function (g) {
    return {
      idx: g.idx,
      sender_name: g.senderName,
      sender_email: g.senderEmail,
      count: g.threadIds.length,
      subjects: g.subjects.slice(0, 5),
      previews: g.previews.slice(0, 2)
    };
  });

  var systemPrompt = 'Bạn là trợ lý phân loại email tiếng Việt. Chỉ trả về JSON hợp lệ, không giải thích thêm.';
  var prompt = [
    'Phân loại và tóm tắt từng nhóm email theo người gửi dưới đây.',
    'Trả về đúng 1 JSON array gồm các object dạng:',
    '{"idx":0,"category":"...","summary":"1-2 câu tiếng Việt ngắn gọn","suggest_route":false}',
    'Các giá trị category gợi ý: "Tài chính/Hóa đơn", "Công việc", "Đơn hàng/Booking", "Bảo mật/Tài khoản", "Bản tin/Quảng cáo", "Khác".',
    'Đặt suggest_route=true nếu đây là mail thông báo/biến động/hóa đơn định kỳ đáng tự động hóa thành route riêng.',
    'Dữ liệu:',
    JSON.stringify(payload)
  ].join('\n');

  try {
    var raw = callAIWithFallback(prompt, null, systemPrompt);
    var cleaned = String(raw || '').replace(/```json|```/gi, '').trim();
    var arrMatch = cleaned.match(/\[[\s\S]*\]/);
    if (!arrMatch) return fallback;
    var parsed = JSON.parse(arrMatch[0]);
    if (!Array.isArray(parsed)) return fallback;

    for (var j = 0; j < parsed.length; j++) {
      var item = parsed[j];
      if (item && fallback[item.idx]) {
        fallback[item.idx] = {
          category: String(item.category || 'Khác').trim(),
          summary: String(item.summary || fallback[item.idx].summary).trim(),
          suggest_route: !!item.suggest_route
        };
      }
    }
  } catch (err) {
    Logger.log('classifyAndSummarizeGroups fallback: ' + err.message);
  }
  return fallback;
}

/**
 * Tạo nội dung HTML cho 1 card người gửi trên Telegram.
 */
function formatSenderCardHtml(group, aiInfo) {
  var info = aiInfo || { category: 'Khác', summary: '', suggest_route: false };
  var count = group.threadIds.length;
  var header = '[' + escapeHtml(info.category) + '] <b>' + escapeHtml(group.senderName) + '</b> ' +
               '(<code>' + escapeHtml(group.senderEmail) + '</code>) — ' + count + ' mail';

  var maxSubjects = 5;
  var shown = group.subjects.slice(0, maxSubjects).map(function (s) {
    return '• ' + escapeHtml(s);
  });
  if (group.subjects.length > maxSubjects) {
    shown.push('• <i>...và ' + (group.subjects.length - maxSubjects) + ' mail khác</i>');
  }

  var lines = [header, shown.join('\n')];
  if (info.summary) lines.push('📝 ' + escapeHtml(info.summary));
  if (info.suggest_route) lines.push('💡 <i>Gợi ý: có thể thêm vào ROUTES</i>');
  return lines.join('\n');
}

function cleanMailBody(body) {
  return String(body || '')
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function formatReadItemsFromThreads(threadIds) {
  var items = [];
  for (var i = 0; i < threadIds.length; i++) {
    var thread = null;
    try {
      thread = GmailApp.getThreadById(threadIds[i]);
    } catch (e) {
      thread = null;
    }
    if (!thread) continue;

    var msgs = thread.getMessages();
    var msg = msgs[msgs.length - 1];
    if (!msg) continue;

    var dateStr = Utilities.formatDate(msg.getDate(), 'GMT+7', 'yyyy-MM-dd HH:mm');
    var body = cleanMailBody(msg.getPlainBody());
    items.push({
      threadId: threadIds[i],
      subject: String(msg.getSubject() || '(Không tiêu đề)').trim(),
      from: String(msg.getFrom() || '').trim(),
      dateStr: dateStr,
      body: body
    });
    thread.markRead();
  }
  return items;
}

function buildReadRichHtml(senderName, senderEmail, items) {
  var blocks = items.map(function (it) {
    return '<details><summary>' + escapeHtml(it.subject) + ' — ' + escapeHtml(it.dateStr) + '</summary>' +
           '<p>' + escapeHtml(it.body).replace(/\n/g, '<br>') + '</p></details>';
  });
  return '<h3>📧 ' + escapeHtml(senderName) + ' (' + escapeHtml(senderEmail) + ')</h3>\n' + blocks.join('\n');
}

function buildReadMarkdown(senderName, senderEmail, items) {
  var parts = ['# ' + senderName + ' <' + senderEmail + '>', ''];
  for (var i = 0; i < items.length; i++) {
    var it = items[i];
    var body = it.body.length > 12000 ? it.body.slice(0, 12000) + '\n\n...(đã cắt bớt vì quá dài)' : it.body;
    parts.push('## ' + (i + 1) + '. ' + it.subject);
    parts.push('- **From:** ' + it.from);
    parts.push('- **Date:** ' + it.dateStr);
    parts.push('');
    parts.push(body || '*(Không có nội dung văn bản)*');
    parts.push('\n---\n');
  }
  return parts.join('\n');
}

/**
 * Command /mail [limit]: quét unread Gmail, chống trùng bằng TriageSent, gom theo người gửi & gửi card.
 */
function cmd_mail(data) {
  if (!data || !data.from_user) {
    Logger.log('cmd_mail: thiếu tham số data. Để chạy thử trong GAS Editor, hãy chọn hàm test_mail_scan.');
    return { actions: [] };
  }
  if (!isMailAdmin(data.from_user.id)) {
    if (data.chat_box && data.chat_box.id > 0) {
      return { actions: [{ action: 'send_mess', message: 'Bạn không có quyền chạy lệnh /mail.' }] };
    }
    return { actions: [] };
  }

  var callerChatId = String(data.chat_box && data.chat_box.id);
  var callerMsgId = String(data.message && data.message.id);
  var dedupKey = 'cmdseen:mail:' + callerChatId + ':' + callerMsgId;
  var cache = CacheService.getScriptCache();
  if (cache.get(dedupKey)) return { actions: [] };
  cache.put(dedupKey, '1', 120);

  var lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) {
    return { actions: [{ action: 'send_mess', message: '⏳ Đang có phiên quét mail khác chạy, thử lại sau vài giây.' }] };
  }

  try {
    var target = resolveMailTarget(data);
    var ss = SpreadsheetApp.openById(MAIL_SS_ID);
    var triageSheet = ensureSheetWithHeaders(ss, MAIL_TRIAGE_CONFIG.sheetTriage, MAIL_TRIAGE_HEADERS);
    var autoKillSet = getAutoKillSet(ss);

    var triageLabel = GmailApp.getUserLabelByName(MAIL_TRIAGE_CONFIG.labelTriageSent) ||
                      GmailApp.createLabel(MAIL_TRIAGE_CONFIG.labelTriageSent);

    var limit = extractScanLimit(data.message && data.message.content);
    var query = 'in:inbox is:unread -label:' + MAIL_TRIAGE_CONFIG.labelAutoRead +
                ' -label:' + MAIL_TRIAGE_CONFIG.labelTriageSent;
    var threads = GmailApp.search(query, 0, limit);

    var grouped = groupThreadsBySender(threads, autoKillSet);
    if (grouped.groups.length === 0) {
      var emptyMsg = grouped.autoKilledCount > 0
        ? '📭 Không có mail mới cần duyệt (đã tự xóa vĩnh viễn ' + grouped.autoKilledCount + ' mail Auto-Kill).'
        : '📭 Không có mail mới chưa đọc.';
      sendText(target.chatId, emptyMsg, null, target.threadId);
      return target.isExternal ? { actions: [{ action: 'send_mess', message: emptyMsg }] } : { actions: [] };
    }

    var batchId = Date.now().toString(36);
    var aiMap = classifyAndSummarizeGroups(grouped.groups);
    var nowStr = Utilities.formatDate(new Date(), 'GMT+7', 'yyyy-MM-dd HH:mm:ss');
    var totalMails = 0;
    var sentGroups = 0;

    for (var i = 0; i < grouped.groups.length; i++) {
      var g = grouped.groups[i];
      var aiInfo = aiMap[g.idx];
      var cardHtml = formatSenderCardHtml(g, aiInfo);
      var buttons = [[
        { text: '📖 Read',      callback_data: 'ml:r:' + batchId + ':' + g.idx },
        { text: '🗑️ Kill',      callback_data: 'ml:k:' + batchId + ':' + g.idx },
        { text: '⛔ Auto-Kill', callback_data: 'ml:ak:' + batchId + ':' + g.idx }
      ]];

      var sendOpts = {};
      if (target.threadId) sendOpts.message_thread_id = target.threadId;
      var resp = sendInlineKeyboard(target.chatId, cardHtml, buttons, sendOpts);
      if (!resp || !resp.ok) {
        Logger.log('sendInlineKeyboard failed for ' + g.senderEmail + ': ' + JSON.stringify(resp));
        continue;
      }

      var tgMsgId = resp.result && resp.result.message_id ? resp.result.message_id : '';
      for (var t = 0; t < g._threads.length; t++) {
        g._threads[t].addLabel(triageLabel);
      }

      triageSheet.appendRow([
        batchId,
        g.idx,
        nowStr,
        g.senderEmail,
        g.senderName,
        JSON.stringify(g.threadIds),
        JSON.stringify(g.subjects),
        aiInfo.category,
        aiInfo.summary,
        'PENDING',
        tgMsgId
      ]);
      totalMails += g.threadIds.length;
      sentGroups++;
    }

    if (sentGroups > 0) {
      var summaryText = '📬 Đã quét <b>' + totalMails + '</b> mail từ <b>' + sentGroups + '</b> người gửi.' +
        (grouped.autoKilledCount > 0 ? '\n⛔ Đã tự xóa vĩnh viễn ' + grouped.autoKilledCount + ' mail Auto-Kill.' : '');
      var summaryOpts = {};
      if (target.threadId) summaryOpts.message_thread_id = target.threadId;
      sendInlineKeyboard(
        target.chatId,
        summaryText,
        [[{ text: '✓ Mark all as read (lô này)', callback_data: 'ml:ma:' + batchId }]],
        summaryOpts
      );
    }

    if (target.isExternal) {
      return { actions: [{ action: 'send_mess', message: '📬 Đã gửi ' + sentGroups + ' nhóm (' + totalMails + ' mail) sang group output.' }] };
    }
    return { actions: [] };
  } finally {
    lock.releaseLock();
  }
}

/**
 * Tìm các dòng thuộc batchId (và optional groupIdx) trong Mail_Triage.
 * Trả về [{ rowNum, rowValues }] (rowNum 1-based trên sheet).
 */
function findTriageRows(sheet, batchId, groupIdx) {
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];
  var values = sheet.getRange(2, 1, lastRow - 1, MAIL_TRIAGE_HEADERS.length).getValues();
  var hits = [];
  for (var i = 0; i < values.length; i++) {
    if (String(values[i][0]) !== String(batchId)) continue;
    if (groupIdx !== undefined && groupIdx !== null && String(values[i][1]) !== String(groupIdx)) continue;
    hits.push({ rowNum: i + 2, data: values[i] });
  }
  return hits;
}

function permanentlyDeleteThreads(threadIds) {
  var count = 0;
  for (var i = 0; i < threadIds.length; i++) {
    try {
      Gmail.Users.Threads.remove('me', threadIds[i]);
      count++;
    } catch (err) {
      Logger.log('Threads.remove failed (' + threadIds[i] + '): ' + err.message);
    }
  }
  return count;
}

/**
 * Callback xử lý các nút ml:r / ml:k / ml:ak / ml:ma.
 */
function cmd_cb_mail(data) {
  var cb = data.message && data.message.callback_query;
  if (!cb) return { actions: [] };

  if (!isMailAdmin(data.from_user && data.from_user.id)) {
    answerCallbackQuery(cb.id, { text: 'Bạn không có quyền thao tác.' });
    return { actions: [] };
  }

  var parts = String(cb.data || '').split(':');
  var action = parts[1];
  var batchId = parts[2];
  var groupIdx = parts[3];

  var toastMap = {
    r: '📖 Đang mở nội dung mail...',
    k: '🗑️ Đang xóa vĩnh viễn...',
    ak: '⛔ Đang bật Auto-Kill & xóa vĩnh viễn...',
    ma: '✓ Đang đánh dấu đã đọc...'
  };
  answerCallbackQuery(cb.id, { text: toastMap[action] || 'Đang xử lý...' });

  var chatId = String(data.chat_box && data.chat_box.id);
  var msgId = data.message && data.message.id;
  var threadId = (data.chat_box && data.chat_box.thread_id) ||
                 String(getSecret('MAIL_OUTPUT_THREAD_ID', '') || '').trim() ||
                 null;

  var lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) {
    sendText(chatId, '⏳ Hệ thống đang bận, bạn bấm lại sau nhé.', msgId, threadId);
    return { actions: [] };
  }

  try {
    var ss = SpreadsheetApp.openById(MAIL_SS_ID);
    var triageSheet = ensureSheetWithHeaders(ss, MAIL_TRIAGE_CONFIG.sheetTriage, MAIL_TRIAGE_HEADERS);

    if (action === 'ma') {
      var batchRows = findTriageRows(triageSheet, batchId, null);
      var marked = 0;
      for (var i = 0; i < batchRows.length; i++) {
        var r = batchRows[i];
        if (String(r.data[9]) !== 'PENDING') continue;
        var tids = JSON.parse(r.data[5] || '[]');
        for (var j = 0; j < tids.length; j++) {
          try {
            var th = GmailApp.getThreadById(tids[j]);
            if (th) { th.markRead(); marked++; }
          } catch (e) { /* ignore missing thread */ }
        }
        triageSheet.getRange(r.rowNum, 10).setValue('MARKED_READ');
      }
      editMessageText(chatId, msgId, '✅ Đã đánh dấu đã đọc toàn bộ lô (' + marked + ' mail).', []);
      return { actions: [] };
    }

    var hits = findTriageRows(triageSheet, batchId, groupIdx);
    if (hits.length === 0) {
      sendText(chatId, '⚠️ Không tìm thấy dữ liệu lô mail này trong Sheet.', msgId, threadId);
      return { actions: [] };
    }

    var hit = hits[0];
    var senderEmail = String(hit.data[3] || '');
    var senderName = String(hit.data[4] || '');
    var threadIds = JSON.parse(hit.data[5] || '[]');
    var currentStatus = String(hit.data[9] || '');

    if (action === 'r') {
      if (currentStatus === 'KILLED' || currentStatus === 'AUTOKILLED') {
        sendText(chatId, '⚠️ Mail từ ' + escapeHtml(senderEmail) + ' đã bị xóa trước đó.', msgId, threadId);
        return { actions: [] };
      }

      var items = formatReadItemsFromThreads(threadIds);
      if (items.length === 0) {
        sendText(chatId, '⚠️ Không tìm thấy mail trên Gmail (có thể đã bị xóa).', msgId, threadId);
        return { actions: [] };
      }

      var richHtml = buildReadRichHtml(senderName, senderEmail, items);
      var sentOk = false;
      if (richHtml.length <= MAIL_TRIAGE_CONFIG.richHtmlMaxChars) {
        var richResp = sendRichMess(chatId, richHtml, msgId, threadId);
        sentOk = !!(richResp && richResp.ok);
      }

      if (!sentOk) {
        var md = buildReadMarkdown(senderName, senderEmail, items);
        var safeSlug = senderEmail.replace(/[^a-zA-Z0-9._-]+/g, '_').slice(0, 40) || 'mail';
        var dateTag = Utilities.formatDate(new Date(), 'GMT+7', 'yyyyMMdd_HHmm');
        var blob = Utilities.newBlob(md, 'text/markdown', safeSlug + '_' + dateTag + '.md');
        var caption = '📄 <b>' + escapeHtml(senderName) + '</b> (<code>' + escapeHtml(senderEmail) + '</code>) — ' + items.length + ' mail';
        sendMedia(chatId, 'document', blob, caption, { reply_to_message_id: msgId, message_thread_id: threadId });
      }

      triageSheet.getRange(hit.rowNum, 10).setValue('READ');
      return { actions: [] };
    }

    if (action === 'k') {
      var deleted = permanentlyDeleteThreads(threadIds);
      triageSheet.getRange(hit.rowNum, 10).setValue('KILLED');
      editMessageText(
        chatId,
        msgId,
        '🗑️ Đã xóa vĩnh viễn <b>' + deleted + '</b> mail từ <code>' + escapeHtml(senderEmail) + '</code>.',
        []
      );
      return { actions: [] };
    }

    if (action === 'ak') {
      addAutoKillSender(ss, senderEmail, senderName, 'tg_callback');
      var akDeleted = permanentlyDeleteThreads(threadIds);
      triageSheet.getRange(hit.rowNum, 10).setValue('AUTOKILLED');
      editMessageText(
        chatId,
        msgId,
        '⛔ Đã xóa vĩnh viễn <b>' + akDeleted + '</b> mail & bật <b>Auto-Kill</b> cho <code>' + escapeHtml(senderEmail) + '</code>.',
        []
      );
      return { actions: [] };
    }

    return { actions: [] };
  } finally {
    lock.releaseLock();
  }
}

/**
 * Hàm chạy thử trực tiếp trong GAS Editor (không cần tham số).
 */
function test_mail_scan() {
  var rawAdmin = getSecret('ADMIN_CHAT_IDS', '1321470100');
  var firstAdmin = Array.isArray(rawAdmin) ? rawAdmin[0] : String(rawAdmin).split(',')[0].trim();
  var adminId = Number(firstAdmin) || firstAdmin;
  return cmd_mail({
    update_type: 'normal_mess',
    from_user: { id: adminId },
    chat_box: { id: adminId },
    message: { id: Date.now(), content: '/mail 5' }
  });
}
