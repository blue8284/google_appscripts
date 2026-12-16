/***** Setup.gs — khởi tạo sheet, dữ liệu mẫu, trigger, menu *****/

function onOpen() {
  SpreadsheetApp.getUi().createMenu('🔔 Nhắc lịch')
    .addItem('Chạy ngay', 'menuRunNow')
    .addItem('Gửi tin xem thử (dòng đang chọn)', 'menuPreviewRow')
    .addItem('Kiểm tra dữ liệu EVENTS', 'menuValidate')
    .addItem('Đồng bộ Calendar ngay', 'menuSyncCalendar')
    .addSeparator()
    .addItem('Cài đặt Token / Chat ID / Email', 'menuSetSecrets')
    .addItem('Gửi tin test Telegram', 'menuTestTelegram')
    .addItem('Chạy self-test', 'menuSelfTest')
    .addToUi();
}

/* ---------- Khởi tạo (chạy 1 lần) ---------- */
function setup() {
  var ss = SpreadsheetApp.getActive();
  ss.setSpreadsheetTimeZone(TZ);
  var ev = ensureSheet_(CFG.SHEET_EVENTS, EVENT_COLS);
  var lg = ensureSheet_(CFG.SHEET_LOG, LOG_COLS);
  ensureSheet_(CFG.SHEET_JOB, JOB_COLS);
  ensureSheet_(CFG.SHEET_CAL, CAL_COLS);

  // định dạng: text cho mọi cột ngày/giờ để Sheets không tự đổi kiểu
  var txt = function (sh, names, cols) {
    names.forEach(function (n) { sh.getRange(2, cols.indexOf(n) + 1, sh.getMaxRows() - 1, 1).setNumberFormat('@'); });
  };
  txt(ev, ['start_date', 'remind_offsets', 'remind_time', 'template', 'next_remind', 'last_sent_at', 'created_at'], EVENT_COLS);
  txt(lg, LOG_COLS.filter(function (c) { return c !== 'attempt_count'; }), LOG_COLS);
  txt(sheet_(CFG.SHEET_JOB), ['started_at', 'ended_at'], JOB_COLS);
  txt(sheet_(CFG.SHEET_CAL), ['occurrence_date', 'synced_at'], CAL_COLS);

  // validation cho EVENTS
  var rows = 500, c = function (n) { return EVENT_COLS.indexOf(n) + 1; };
  ev.getRange(2, c('is_lunar'), rows, 1).insertCheckboxes();
  ev.getRange(2, c('active'), rows, 1).insertCheckboxes();
  ev.getRange(2, c('recurrence'), rows, 1).setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(RECURRENCES, true).build());
  ev.getRange(2, c('day'), rows, 3).setNumberFormat('0');
  // cột hệ thống: cảnh báo khi sửa tay
  ev.getRange(2, USER_COL_COUNT + 1, rows, EVENT_COLS.length - USER_COL_COUNT).protect().setWarningOnly(true);
  ev.getRange(1, USER_COL_COUNT + 1, 1, EVENT_COLS.length - USER_COL_COUNT).setBackground('#e8eaed');
  ev.setColumnWidth(c('title'), 180); ev.setColumnWidth(c('template'), 260);

  if (!hasEventRows_(ev)) writeSampleData_(ev);
  writeHelp_();
  installTriggers();
  SpreadsheetApp.getUi().alert('Đã khởi tạo. Tiếp theo: menu 🔔 Nhắc lịch > Cài đặt Token / Chat ID / Email, rồi "Gửi tin test Telegram".');
}

function ensureSheet_(name, cols) {
  var ss = SpreadsheetApp.getActive(), sh = ss.getSheetByName(name) || ss.insertSheet(name);
  if (sh.getLastRow() < 1) sh.getRange(1, 1, 1, cols.length).setValues([cols]);
  sh.getRange(1, 1, 1, cols.length).setFontWeight('bold');
  sh.setFrozenRows(1);
  return sh;
}

function hasEventRows_(sh) {
  var t = EVENT_COLS.indexOf('title') + 1;
  return sh.getRange(2, t, sh.getMaxRows() - 1, 1).getValues().some(function (r) { return r[0] !== ''; });
}

function writeSampleData_(sh) {
  var tpl = function (icon) { return icon + ' {title}\n{when} · {date}\nÂm lịch: {lunar}'; };
  var h = function (title, lunar, d, m, off, icon) {
    return ['', title, lunar, d, m, '', 'yearly', '', off, '', tpl(icon), true, ''];
  };
  var data = [
    h('Giải phóng miền Nam 30/4', false, 30, 4, 'D-30', '🇻🇳'),
    h('Quốc tế Lao động 1/5', false, 1, 5, 'D-30', '👷'),
    h('Tết Dương lịch', false, 1, 1, 'D-7;D0', '🎆'),
    h('Tết Nguyên đán', true, 1, 1, 'D-7;D-1;D0', '🧧'),
    h('Tết Trung thu', true, 15, 8, 'D-7;D0', '🥮')
  ];
  var today = todayYmd_();
  data = data.map(function (r, i) {
    r[0] = 'evt_' + ('000' + (i + 1)).slice(-3);
    return r.concat(['', '', '', '', today, '']);       // 6 cột hệ thống
  });
  sh.getRange(2, 1, data.length, EVENT_COLS.length).setValues(data);
}

function writeHelp_() {
  var sh = SpreadsheetApp.getActive().getSheetByName(CFG.SHEET_HELP) || SpreadsheetApp.getActive().insertSheet(CFG.SHEET_HELP);
  sh.clear();
  var t = [
    ['HƯỚNG DẪN', ''],
    ['Biến mặc định trong template', '{date} thứ, ngày dương | {lunar} ngày âm | {when} còn bao lâu | {years} số năm (cần cột year) | {offset} mốc nhắc'],
    ['Biến từ cột', '{tên_cột} bất kỳ của EVENTS, ví dụ {title} {notes} {day} {month}. Giá trị được escape tự động.'],
    ['Template', 'Trống = dùng mẫu mặc định. Có thể là text thuần (mỗi dòng 1 đoạn) hoặc HTML rich: <h3> <p> <b> <ul><li> <details><summary> <table>.'],
    ['recurrence once', 'Cần year + month + day. Lịch âm: year là năm âm.'],
    ['recurrence yearly', 'month + day. year (nếu có) = năm gốc, dùng cho {years}. Lịch âm: năm âm.'],
    ['recurrence monthly', 'Chỉ day (hỗ trợ âm lịch: mùng 1, rằm). Ngày không tồn tại thì lùi về cuối tháng.'],
    ['recurrence quarterly', 'month + day của lần đầu, lặp mỗi 3 tháng. Chỉ dương lịch.'],
    ['recurrence weekly', 'Cần start_date (lấy thứ trong tuần). Chỉ dương lịch.'],
    ['remind_offsets', 'D-3;D-1;D0 (trước 3 ngày, 1 ngày, đúng ngày). D+2 = sau 2 ngày. Trống = D0. Tính theo ngày dương.'],
    ['remind_time', 'HH:mm, trống = ' + CFG.DEFAULT_REMIND_TIME + '. Job chạy mỗi ' + CFG.TRIGGER_MINUTES + ' phút nên có thể trễ tối đa chừng đó.'],
    ['Ngày 30 âm', 'Tháng chỉ có 29 ngày thì nhắc ngày 29.'],
    ['active', 'Tick = bật. Bỏ tick = tạm dừng (mốc đang chờ giữ nguyên).'],
    ['Cột hệ thống (xám)', 'next_remind, last_status, last_sent_at, last_error, created_at, cal_status: do script ghi, đừng sửa.'],
    ['Trạng thái DELIVERY_LOG', 'PENDING chờ gửi | SENDING đang gửi | SUCCESS | FAILED chờ retry | UNKNOWN chưa rõ đã gửi chưa | DEAD thất bại hẳn | CANCELLED sự kiện đã sửa | SKIPPED_STALE quá cũ'],
    ['Thêm sự kiện mới', 'Chỉ cần điền title, is_lunar, day, month, recurrence, active. event_id và created_at tự điền ở lần chạy sau.']
  ];
  sh.getRange(1, 1, t.length, 2).setValues(t);
  sh.getRange(1, 1, 1, 2).setFontWeight('bold');
  sh.setColumnWidth(1, 220); sh.setColumnWidth(2, 700);
  sh.getRange(1, 2, t.length, 1).setWrap(true);
}

function installTriggers() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'runJob') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('runJob').timeBased().everyMinutes(CFG.TRIGGER_MINUTES).create();
}

/* ---------- Menu ---------- */
function menuRunNow() { runJob_(false); SpreadsheetApp.getUi().alert('Đã chạy xong. Xem JOB_LOG / DELIVERY_LOG.'); }
function menuSyncCalendar() { runJob_(true); SpreadsheetApp.getUi().alert('Đã chạy đồng bộ Calendar. Xem CAL_MAP.'); }

function menuValidate() {
  var ctx = loadEvents_(), out = [];
  ctx.events.forEach(function (ev) {
    var w = templateWarnings_(ev);
    if (ev.errors.length) out.push('Dòng ' + ev.row + ' (' + ev.title + '): LỖI ' + ev.errors.join('; '));
    if (w.length) out.push('Dòng ' + ev.row + ' (' + ev.title + '): placeholder lạ ' + w.join(', '));
  });
  SpreadsheetApp.getUi().alert(out.length ? out.join('\n') : 'Dữ liệu hợp lệ (' + ctx.events.length + ' dòng).');
}

function menuSetSecrets() {
  var ui = SpreadsheetApp.getUi();
  [['BOT_TOKEN', 'Bot token (để trống = giữ nguyên)'], ['CHAT_ID', 'Chat ID nhận tin'],
  ['ALERT_EMAIL', 'Email cảnh báo dự phòng (trống = email tài khoản)'], ['HEARTBEAT_URL', 'URL ping healthchecks.io (tuỳ chọn)']
  ].forEach(function (p) {
    var r = ui.prompt(p[1], ui.ButtonSet.OK_CANCEL);
    if (r.getSelectedButton() === ui.Button.OK && r.getResponseText().trim()) setProp_(p[0], r.getResponseText().trim());
  });
  ui.alert('Đã lưu vào Script Properties.');
}

function menuTestTelegram() {
  var html = '<h3>🧪 Test nhắc lịch</h3><p>Nếu bạn thấy 2 khối dưới là gửi rich message OK.</p>' +
    '<details><summary>Khối 1</summary><p>Nội dung khối 1</p></details>' +
    '<details><summary>Khối 2</summary><ul><li>Dòng A</li><li>Dòng B</li></ul></details>';
  var r = tgSend_(html);
  SpreadsheetApp.getUi().alert(r.ok ? 'OK ' + (r.note || '') : 'Lỗi: ' + r.desc);
}

/** Gửi thử template của dòng đang chọn với lần xuất hiện kế tiếp. */
function menuPreviewRow() {
  var sh = SpreadsheetApp.getActiveSheet(), ui = SpreadsheetApp.getUi();
  if (sh.getName() !== CFG.SHEET_EVENTS) { ui.alert('Chọn một ô trong sheet EVENTS.'); return; }
  var row = sh.getActiveRange().getRow(), ctx = loadEvents_();
  var ev = ctx.events.filter(function (e) { return e.row === row; })[0];
  if (!ev) { ui.alert('Dòng này chưa có dữ liệu.'); return; }
  if (!ev.valid) { ui.alert('Dòng không hợp lệ: ' + ev.errors.join('; ')); return; }
  var today = todayYmd_(), oc = genOccurrences_(ev, today, addDays_(today, 800))[0];
  if (!oc) { ui.alert('Không tìm thấy lần xuất hiện sắp tới.'); return; }
  var off = ev.offsets.list[0].label;
  var r = tgSend_(renderTemplate_(ev.template, ev, { occurrence_date: oc.date, offset: off }, today));
  ui.alert(r.ok ? 'Đã gửi xem thử (không ghi log).' : 'Lỗi: ' + r.desc);
}

function menuSelfTest() {
  var r = runSelfTests();
  SpreadsheetApp.getUi().alert(r.fail ? 'FAIL ' + r.fail + '/' + r.total + '\n' + r.failures.join('\n') : 'PASS ' + r.total + '/' + r.total);
}