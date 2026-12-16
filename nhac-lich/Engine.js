/***** Engine.gs — vòng chạy chính: reconcile -> gửi -> trạng thái -> báo cáo *****/

function runJob() { runJob_(false); }

function runJob_(forceCal) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) { console.warn('runJob: đang có job khác chạy'); return; }
  var t0 = Date.now(), ok = true;
  var run = { id: Utilities.getUuid().slice(0, 8), started: nowStr_(), events: 0, created: 0, sent: 0, failed: 0, dead: 0, backlog: 0, notes: [], work: false };
  try {
    var ctx = loadContext_();
    run.events = ctx.events.filter(function (e) { return e.valid && e.active; }).length;
    reconcile_(ctx, run);
    recoverStuck_(ctx, run);
    sendDue_(ctx, run, t0);
    maybeSyncCalendar_(ctx, run, t0, forceCal);
    refreshEventStatus_(ctx, run);
    maybeDailyReport_(ctx, run);
    run.backlog = ctx.log.filter(function (o) { return OPEN_STATUSES.indexOf(o.status) >= 0; }).length;
    setProp_('LAST_RUN_AT', nowStr_());
  } catch (e) {
    ok = false;
    run.notes.push('JOB_ERROR: ' + e);
    alertEmail_('job', '[Nhắc lịch] Job lỗi', String(e && e.stack || e));
  } finally {
    try { writeJobLog_(run); } catch (e2) { console.error(e2); }
    try { heartbeat_(ok); } catch (e3) { console.error(e3); }
    lock.releaseLock();
  }
}

/* ===================== ĐỌC DỮ LIỆU ===================== */
function sheet_(name) {
  var sh = SpreadsheetApp.getActive().getSheetByName(name);
  if (!sh) throw new Error('Thiếu sheet ' + name + ' — chạy setup() trước');
  return sh;
}

function loadEvents_() {
  var sh = sheet_(CFG.SHEET_EVENTS), vals = sh.getDataRange().getValues();
  var headers = vals[0].map(function (h) { return String(h).trim().toLowerCase(); });
  var col = {};
  headers.forEach(function (h, i) { col[h] = i; });
  REQUIRED_COLS.forEach(function (c) { if (col[c] === undefined) throw new Error('EVENTS thiếu cột ' + c); });

  var ctx = { sh: sh, col: col, events: [] }, maxId = 0, today = todayYmd_(), seen = {};
  var rows = [];
  for (var r = 1; r < vals.length; r++) {
    var blank = headers.every(function (h, i) {      // checkbox trống (FALSE) không tính là dữ liệu
      var v = vals[r][i];
      return h === 'is_lunar' || h === 'active' || v === '' || v === null;
    });
    if (blank) continue;
    var raw = {};
    headers.forEach(function (h, i) { raw[h] = vals[r][i]; });
    rows.push(normalizeEvent_(raw, r + 1));
  }
  rows.forEach(function (ev) { var m = /^evt_(\d+)$/.exec(ev.id); if (m) maxId = Math.max(maxId, +m[1]); });
  rows.forEach(function (ev) {
    if (!ev.id) { ev.id = 'evt_' + ('000' + (++maxId)).slice(-3); writeSys_(ctx, ev, 'event_id', ev.id, true); }
    if (!ev.created) { ev.created = today; writeSys_(ctx, ev, 'created_at', today); }
    ev.errors = validateEvent_(ev);
    if (seen[ev.id]) ev.errors.push('event_id trùng');
    seen[ev.id] = 1;
    ev.valid = ev.errors.length === 0;
    ctx.events.push(ev);
  });
  return ctx;
}

function logFromArray_(arr, rowNum) {
  var o = { _row: rowNum };
  LOG_COLS.forEach(function (c, i) { o[c] = arr[i]; });
  o.occurrence_date = normYmd_(o.occurrence_date);
  o.remind_date = normYmd_(o.remind_date);
  ['last_attempt_at', 'next_attempt_at', 'sent_at'].forEach(function (c) { o[c] = tsStr_(o[c]); });
  o.attempt_count = +o.attempt_count || 0;
  return o;
}
function logToArray_(o) { return LOG_COLS.map(function (c) { return o[c] === undefined || o[c] === null ? '' : o[c]; }); }

function loadLog_(ctx) {
  ctx.logSh = sheet_(CFG.SHEET_LOG);
  var vals = ctx.logSh.getDataRange().getValues();
  ctx.log = []; ctx.logIndex = {};
  for (var r = 1; r < vals.length; r++) {
    if (!vals[r][0]) continue;
    var o = logFromArray_(vals[r], r + 1);
    ctx.log.push(o); ctx.logIndex[o.delivery_id] = o;
  }
}

function loadContext_() { var ctx = loadEvents_(); loadLog_(ctx); return ctx; }

function saveLogRow_(ctx, o) { ctx.logSh.getRange(o._row, 1, 1, LOG_COLS.length).setValues([logToArray_(o)]); }

function appendLogRows_(ctx, objs) {
  if (!objs.length) return;
  var start = ctx.logSh.getLastRow() + 1;
  ctx.logSh.getRange(start, 1, objs.length, LOG_COLS.length).setValues(objs.map(logToArray_));
  objs.forEach(function (o, i) { o._row = start + i; ctx.log.push(o); ctx.logIndex[o.delivery_id] = o; });
}

/** Ghi 1 ô hệ thống của EVENTS, chỉ khi giá trị đổi. */
function writeSys_(ctx, ev, name, value, force) {
  var c = ctx.col[name];
  if (c === undefined) return;
  var cur = ev.raw[name], curS = cur instanceof Date ? normYmd_(cur) : String(cur == null ? '' : cur);
  if (!force && curS === String(value)) return;
  ctx.sh.getRange(ev.row, c + 1).setValue(value);
  ev.raw[name] = value;
}

function mkLogRow_(r, status, err) {
  return { delivery_id: r.delivery_id, event_id: r.event_id, occurrence_date: r.occurrence_date, remind_date: r.remind_date,
    offset: r.offset, status: status, attempt_count: 0, last_attempt_at: '', next_attempt_at: '', sent_at: '', message_id: '', error_message: err || '' };
}

/* ===================== RECONCILE ===================== */
function reconcile_(ctx, run) {
  var today = todayYmd_();
  var plan = planReconcile_(ctx.events, ctx.log, today, prop_('LAST_RECONCILED'));
  var rows = plan.create.map(function (r) { return mkLogRow_(r, 'PENDING'); });
  plan.stale.forEach(function (r) { rows.push(mkLogRow_(r, 'SKIPPED_STALE', 'job ngừng quá ' + CFG.CATCHUP_DAYS + ' ngày')); });
  appendLogRows_(ctx, rows);
  plan.cancel.forEach(function (id) {
    var o = ctx.logIndex[id];
    o.status = 'CANCELLED'; o.error_message = 'sự kiện đã sửa/đổi mốc'; o.next_attempt_at = '';
    saveLogRow_(ctx, o);
  });
  run.created = plan.create.length;
  if (plan.stale.length) {
    run.notes.push('bỏ qua ' + plan.stale.length + ' mốc quá cũ');
    alertEmail_('stale', '[Nhắc lịch] Bỏ qua mốc quá cũ', 'Job ngừng lâu: ' + plan.stale.length + ' mốc bị SKIPPED_STALE (xem DELIVERY_LOG).');
  }
  if (plan.create.length || plan.stale.length || plan.cancel.length) run.work = true;
  setProp_('LAST_RECONCILED', today);
}

function recoverStuck_(ctx, run) {
  var limit = nowMs_() - CFG.SENDING_STUCK_MIN * 60000;
  ctx.log.forEach(function (o) {
    if (o.status === 'SENDING' && (!o.last_attempt_at || tsToMs_(o.last_attempt_at) < limit)) {
      o.status = 'UNKNOWN'; o.next_attempt_at = ''; o.error_message = 'job dừng giữa chừng, chưa rõ đã gửi hay chưa';
      saveLogRow_(ctx, o); run.work = true;
    }
  });
}

/* ===================== GỬI ===================== */
function cmpRows_(a, b) {
  return a.remind_date < b.remind_date ? -1 : a.remind_date > b.remind_date ? 1 :
    a.occurrence_date < b.occurrence_date ? -1 : a.occurrence_date > b.occurrence_date ? 1 :
      a.delivery_id < b.delivery_id ? -1 : 1;
}

function sendDue_(ctx, run, t0) {
  var today = todayYmd_(), hm = nowHm_(), now = nowMs_(), evById = {}, due = [];
  ctx.events.forEach(function (e) { evById[e.id] = e; });
  ctx.log.forEach(function (o) {
    var st = dueState_(o, evById[o.event_id], today, hm, now);
    if (st === 'STALE') {
      o.status = 'SKIPPED_STALE'; o.error_message = 'quá ' + CFG.CATCHUP_DAYS + ' ngày'; o.next_attempt_at = '';
      saveLogRow_(ctx, o); run.work = true;
    } else if (st === 'SEND') due.push(o);
  });
  due.sort(cmpRows_);

  var late = due.filter(function (o) { return o.remind_date < today; });
  var inDigest = {}, calls = 0, stop = false;
  if (late.length > CFG.DIGEST_THRESHOLD) {
    var c0 = deliver_(ctx, late, buildDigestHtml_(late, evById, today), run);
    calls++; late.forEach(function (o) { inDigest[o.delivery_id] = 1; });
    if (c0.rateLimited) stop = true;
  }
  for (var i = 0; i < due.length; i++) {
    var o = due[i];
    if (inDigest[o.delivery_id]) continue;
    if (stop || calls >= CFG.MAX_SEND_PER_RUN || Date.now() - t0 > CFG.RUN_BUDGET_MS) break;
    if (calls > 0) Utilities.sleep(1100);        // Telegram: ~1 tin/giây/chat
    var html = renderTemplate_(evById[o.event_id].template, evById[o.event_id], o, today);
    if (o.status === 'UNKNOWN') html = '<p>⚠️ Có thể trùng với tin trước (lần gửi trước chưa xác nhận được).</p>' + html;
    var cls = deliver_(ctx, [o], html, run);
    calls++;
    if (cls.rateLimited) stop = true;
  }
  if (run.failed >= 3 && run.sent === 0) {
    alertEmail_('tg-down', '[Nhắc lịch] Telegram gửi lỗi liên tục', 'Có ' + run.failed + ' lần lỗi, 0 thành công trong 1 lượt chạy. Xem DELIVERY_LOG.');
  }
}

/** Gửi 1 tin cho 1+ dòng log. Ghi SENDING trước khi gọi Telegram (write-ahead). */
function deliver_(ctx, rows, html, run) {
  var ts = nowStr_();
  rows.forEach(function (o) {
    o.prev_status = o.status; o.status = 'SENDING';
    o.attempt_count = (+o.attempt_count || 0) + 1; o.last_attempt_at = ts;
    saveLogRow_(ctx, o);
  });
  var res = tgSend_(html);
  if (res.config) {      // thiếu cấu hình: không tính là một lần thử
    rows.forEach(function (o) { o.status = o.prev_status; o.attempt_count--; saveLogRow_(ctx, o); });
    throw new Error(res.desc);
  }
  rows.forEach(function (o) {
    var cls = classifyResult_(res, o.attempt_count);
    o.error_message = res.ok ? (res.note || '') : String(res.desc || res.code || '').slice(0, 300);
    if (cls.status === 'SUCCESS') {
      o.status = 'SUCCESS'; o.sent_at = nowStr_(); o.message_id = res.messageId || ''; o.next_attempt_at = '';
      run.sent++;
    } else if (cls.status === 'DEAD' || o.attempt_count >= CFG.MAX_ATTEMPTS) {
      o.status = 'DEAD'; o.next_attempt_at = ''; run.dead++;
      alertEmail_('dead', '[Nhắc lịch] Mốc nhắc gửi thất bại hẳn', o.delivery_id + '\n' + o.error_message);
    } else {
      o.status = cls.status; o.next_attempt_at = msToTs_(nowMs_() + cls.waitMin * 60000); run.failed++;
    }
    delete o.prev_status;
    saveLogRow_(ctx, o);
  });
  run.work = true;
  return classifyResult_(res, rows[0].attempt_count);
}

function tgCall_(method, payload, chatOverride) {
  var token = prop_('BOT_TOKEN'), chat = chatOverride || prop_('CHAT_ID');
  if (!token || !chat) return { ok: false, code: 0, config: true, desc: 'Thiếu BOT_TOKEN/CHAT_ID (menu Nhắc lịch > Cài đặt)' };
  payload.chat_id = chat;
  try {
    var res = UrlFetchApp.fetch('https://api.telegram.org/bot' + token + '/' + method, {
      method: 'post', contentType: 'application/json', payload: JSON.stringify(payload), muteHttpExceptions: true
    });
    var code = res.getResponseCode(), body = {};
    try { body = JSON.parse(res.getContentText()); } catch (e) { }
    if (code === 200 && body.ok) return { ok: true, code: code, messageId: (body.result && body.result.message_id) || '' };
    return { ok: false, code: code, desc: body.description || ('HTTP ' + code), retryAfter: (body.parameters && body.parameters.retry_after) || 0 };
  } catch (e) {
    return { ok: false, code: 0, network: true, desc: String(e).slice(0, 200) };
  }
}

/** Ưu tiên sendRichMessage; nếu 400/404 (HTML lỗi, API chưa có) thì rơi về văn bản thuần. */
function tgSend_(html, chatOverride) {
  var r = tgCall_('sendRichMessage', { rich_message: { html: html } }, chatOverride);
  if (!r.ok && (r.code === 400 || r.code === 404)) {
    var r2 = tgCall_('sendMessage', { text: stripTags_(html).slice(0, 4000), disable_web_page_preview: true }, chatOverride);
    if (r2.ok) { r2.note = 'fallback văn bản thuần (rich lỗi: ' + String(r.desc).slice(0, 120) + ')'; return r2; }
    r2.desc = 'rich: ' + r.desc + ' | plain: ' + r2.desc;
    return r2;
  }
  return r;
}

/* ===================== TRẠNG THÁI EVENTS ===================== */
function refreshEventStatus_(ctx, run) {
  var today = todayYmd_(), recent = addDays_(today, -30), byEv = {};
  ctx.log.forEach(function (o) { (byEv[o.event_id] = byEv[o.event_id] || []).push(o); });
  ctx.events.forEach(function (ev) {
    var status, err = '', next = '', sent = '';
    var rows = (byEv[ev.id] || []).filter(function (o) { return o.remind_date >= recent; });
    var all = byEv[ev.id] || [];
    all.forEach(function (o) { if (o.status === 'SUCCESS' && o.sent_at > sent) sent = o.sent_at; });
    if (!ev.valid) { status = 'INVALID'; err = ev.errors.join('; '); }
    else if (!ev.active) { status = 'INACTIVE'; }
    else {
      var open = rows.filter(function (o) { return OPEN_STATUSES.indexOf(o.status) >= 0; });
      var dead = rows.filter(function (o) { return o.status === 'DEAD'; });
      status = dead.length ? 'DEAD ' + dead.length : open.length ? 'OPEN ' + open.length : 'OK';
      var bad = rows.filter(function (o) { return o.error_message && ['FAILED', 'DEAD', 'UNKNOWN'].indexOf(o.status) >= 0; })
        .sort(function (a, b) { return a.last_attempt_at < b.last_attempt_at ? 1 : -1; })[0];
      if (bad) err = bad.error_message;
      next = nextRemind_(ev, today, open.map(function (o) { return o.remind_date; }));
    }
    writeSys_(ctx, ev, 'last_status', status);
    writeSys_(ctx, ev, 'last_sent_at', sent);
    writeSys_(ctx, ev, 'last_error', err);
    writeSys_(ctx, ev, 'next_remind', next);
  });
}

/* ===================== BÁO CÁO NGÀY ===================== */
function maybeDailyReport_(ctx, run) {
  var today = todayYmd_();
  if (prop_('LAST_REPORT_DATE') === today || nowHm_() < CFG.DAILY_REPORT_TIME) return;
  var res = tgSend_(buildDailyReport_(ctx, today), CFG.HEALTH_CHAT_ID);
  if (res.ok) { setProp_('LAST_REPORT_DATE', today); trimSheet_(CFG.SHEET_JOB, 1000, 500); }
  else run.notes.push('báo cáo ngày lỗi: ' + res.desc);
  var bad = ctx.events.filter(function (e) { return !e.valid; });
  if (bad.length) alertEmail_('invalid', '[Nhắc lịch] Có ' + bad.length + ' dòng EVENTS không hợp lệ',
    bad.map(function (e) { return 'dòng ' + e.row + ' ' + e.title + ': ' + e.errors.join('; '); }).join('\n'));
}

function buildDailyReport_(ctx, today) {
  var todayItems = [], upItems = [];
  ctx.events.forEach(function (ev) {
    if (!ev.valid || !ev.active) return;
    genOccurrences_(ev, today, addDays_(today, 7)).forEach(function (oc) {
      var v = defaultVars_(ev, { occurrence_date: oc.date, offset: '' }, today);
      var li = '<li><b>' + esc_(ev.title) + '</b> — ' + esc_(v.date) + ' (' + esc_(v.when) + ') · ' + esc_(v.lunar) + '</li>';
      (oc.date === today ? todayItems : upItems).push({ d: oc.date, li: li });
    });
  });
  var byDate = function (a, b) { return a.d < b.d ? -1 : 1; };
  var li = function (arr) { return arr.sort(byDate).map(function (x) { return x.li; }).join(''); };
  var recent = addDays_(today, -30);
  var cnt = function (sts) { return ctx.log.filter(function (o) { return o.remind_date >= recent && sts.indexOf(o.status) >= 0; }).length; };
  var invalid = ctx.events.filter(function (e) { return !e.valid; });
  var d = today.split('-');
  return '<h3>🩺 Báo cáo ngày ' + d[2] + '/' + d[1] + '/' + d[0] + '</h3>' +
    '<p>' + (todayItems.length ? 'Hôm nay có <b>' + todayItems.length + '</b> sự kiện.' : 'Hôm nay không có sự kiện.') + '</p>' +
    (todayItems.length ? '<ul>' + li(todayItems) + '</ul>' : '') +
    '<details><summary>📆 7 ngày tới (' + upItems.length + ')</summary>' +
    (upItems.length ? '<ul>' + li(upItems) + '</ul>' : '<p>Không có.</p>') + '</details>' +
    '<details><summary>🔧 Sức khoẻ hệ thống</summary><ul>' +
    '<li>Sự kiện đang bật: ' + ctx.events.filter(function (e) { return e.valid && e.active; }).length + '</li>' +
    '<li>Mốc đang chờ/lỗi (30 ngày): ' + cnt(['PENDING', 'FAILED', 'UNKNOWN', 'SENDING']) + '</li>' +
    '<li>Mốc DEAD (30 ngày): ' + cnt(['DEAD']) + '</li>' +
    '<li>Dòng EVENTS không hợp lệ: ' + invalid.length + (invalid.length ? ' (' + esc_(invalid.map(function (e) { return e.title || ('dòng ' + e.row); }).join(', ')) + ')' : '') + '</li>' +
    '<li>Đồng bộ Calendar gần nhất: ' + esc_(prop_('LAST_CAL_SYNC') || 'chưa') + '</li>' +
    '<li>Job chạy mỗi ' + CFG.TRIGGER_MINUTES + ' phút</li></ul></details>';
}

/* ===================== LOG / CẢNH BÁO ===================== */
function writeJobLog_(run) {
  var today = todayYmd_(), first = prop_('LAST_JOBLOG_DATE') !== today;
  if (!(run.work || first || run.notes.length)) return;
  setProp_('LAST_JOBLOG_DATE', today);
  sheet_(CFG.SHEET_JOB).appendRow([run.id, run.started, nowStr_(), run.events, run.created, run.sent, run.failed, run.dead, run.backlog, run.notes.join(' | ').slice(0, 500)]);
}

function trimSheet_(name, maxRows, drop) {
  var sh = sheet_(name);
  if (sh.getLastRow() > maxRows) sh.deleteRows(2, drop);
}

function alertEmail_(key, subject, body) {
  if (nowMs_() - (+prop_('ALERT_' + key) || 0) < 6 * 3600000) return;     // tối đa 1 mail/6 giờ/loại
  var to = prop_('ALERT_EMAIL');
  if (!to) { try { to = Session.getEffectiveUser().getEmail(); } catch (e) { } }
  if (!to) return;
  try { MailApp.sendEmail(to, subject, body); setProp_('ALERT_' + key, nowMs_()); } catch (e) { console.error(e); }
}

/** Dead-man's switch bên ngoài (healthchecks.io hoặc n8n). Mất ping -> dịch vụ ngoài báo. */
function heartbeat_(ok) {
  var url = prop_('HEARTBEAT_URL');
  if (!url) return;
  UrlFetchApp.fetch(ok ? url : url.replace(/\/$/, '') + '/fail', { muteHttpExceptions: true });
}