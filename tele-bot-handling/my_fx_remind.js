// ============================================================
// REMIND — Tạo nhắc việc cho nhac-lich (Params trước, LLM sau)
// ============================================================

var REMIND_RECURRENCES = ['once', 'weekly', 'monthly', 'quarterly', 'yearly'];
var REMIND_WEEKDAYS = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
var REMIND_DRAFT_TTL_SEC = 3600;

var REMIND_KEY_ALIASES = {
  title: 'title', t: 'title', ten: 'title', name: 'title',
  rec: 'recurrence', recurrence: 'recurrence', repeat: 'recurrence', chu_ky: 'recurrence', chuky: 'recurrence',
  date: 'date', ngay_thang: 'date',
  day: 'day', d: 'day', ngay: 'day',
  month: 'month', m: 'month', thang: 'month',
  year: 'year', y: 'year', nam: 'year',
  lunar: 'is_lunar', is_lunar: 'is_lunar', am: 'is_lunar', amlich: 'is_lunar',
  start: 'start_date', start_date: 'start_date',
  offsets: 'remind_offsets', remind_offsets: 'remind_offsets', nhac: 'remind_offsets',
  time: 'remind_time', remind_time: 'remind_time', gio: 'remind_time',
  active: 'active',
  notes: 'notes', note: 'notes', ghi_chu: 'notes', ghichu: 'notes',
  template: 'template', tpl: 'template'
};

function rmEsc_(str) {
  if (typeof escapeHtml === 'function') return escapeHtml(str);
  return String(str == null ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function isRemindAllowedUser(userId) {
  var raw = String(getSecret('REMIND_ALLOWED_USERS', '') || '').trim();
  if (!raw) raw = String(getSecret('ADMIN_CHAT_IDS', '1321470100') || '').trim();
  var allowed = raw.split(/[\s,]+/).map(function (x) { return x.trim(); }).filter(Boolean);
  return allowed.indexOf(String(userId)) !== -1;
}

function resolveRemindTarget(data) {
  var outChat = String(getSecret('REMIND_CHAT_ID', '') || '').trim();
  var outThread = String(getSecret('REMIND_THREAD_ID', '') || '').trim();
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

function rmTodayYmd_() {
  return Utilities.formatDate(new Date(), 'GMT+7', 'yyyy-MM-dd');
}

function rmPad2_(n) {
  return (n < 10 ? '0' : '') + n;
}

function rmDaysInMonth_(y, m) {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

function rmIsValidYmd_(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(s || ''))) return false;
  var p = s.split('-');
  var dt = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2]));
  return dt.toISOString().slice(0, 10) === s;
}

function rmNormDateStr_(v) {
  var s = String(v == null ? '' : v).trim();
  if (!s) return '';
  var m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) return m[1] + '-' + rmPad2_(+m[2]) + '-' + rmPad2_(+m[3]);
  m = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (m) return m[3] + '-' + rmPad2_(+m[2]) + '-' + rmPad2_(+m[1]);
  return s;
}

function rmNormTimeStr_(v) {
  var s = String(v == null ? '' : v).trim();
  if (!s) return '';
  var m = s.match(/^(\d{1,2}):(\d{2})$/);
  if (m) return rmPad2_(+m[1]) + ':' + m[2];
  m = s.match(/^(\d{1,2})h(\d{2})?$/i);
  if (m) return rmPad2_(+m[1]) + ':' + rmPad2_(m[2] ? +m[2] : 0);
  return s;
}

function rmParseBool_(v, defaultVal) {
  if (v === true || v === false) return v;
  var s = String(v == null ? '' : v).trim().toLowerCase();
  if (!s) return defaultVal;
  if (/^(true|1|x|yes|y|có|co|âm|am)$/.test(s)) return true;
  if (/^(false|0|no|n|không|khong|dương|duong)$/.test(s)) return false;
  return defaultVal;
}

function rmParseOffsets_(s) {
  var str = String(s == null ? '' : s).trim();
  if (!str) return { formatted: 'D0', list: [{ label: 'D0', delta: 0 }], errors: [] };
  var list = [];
  var errors = [];
  var seen = {};
  str.split(/[;,\s]+/).filter(Boolean).forEach(function (tok) {
    var m = tok.toUpperCase().match(/^D(?:([+-])(\d{1,3})|0)$/);
    if (!m) {
      errors.push('remind_offsets sai định dạng: ' + tok + ' (đúng dạng: D-7;D-1;D0 hoặc D+2)');
      return;
    }
    var delta = m[1] ? (m[1] === '-' ? -1 : 1) * (+m[2]) : 0;
    var label = delta === 0 ? 'D0' : (delta < 0 ? 'D' + delta : 'D+' + delta);
    if (!seen[label]) {
      seen[label] = 1;
      list.push({ label: label, delta: delta });
    }
  });
  list.sort(function (a, b) { return a.delta - b.delta; });
  return {
    formatted: list.length ? list.map(function (o) { return o.label; }).join(';') : str,
    list: list,
    errors: errors
  };
}

function rmApplyDateShorthand_(fields, dateRaw) {
  var s = String(dateRaw || '').trim();
  if (!s) return null;
  var m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) {
    if (!fields.year) fields.year = +m[1];
    if (!fields.month) fields.month = +m[2];
    if (!fields.day) fields.day = +m[3];
    return null;
  }
  m = s.match(/^(\d{1,2})[\/\-](\d{1,2})(?:[\/\-](\d{4}))?$/);
  if (m) {
    if (!fields.day) fields.day = +m[1];
    if (!fields.month) fields.month = +m[2];
    if (m[3] && !fields.year) fields.year = +m[3];
    return null;
  }
  return 'date không đúng định dạng (hỗ trợ dd/MM/yyyy, dd/MM, yyyy-MM-dd): ' + s;
}

/**
 * Kiểm tra liệu đoạn text sau /remind có phải chế độ params hay câu tự nhiên.
 */
function isRemindParamsInput(body) {
  var s = String(body || '').trim();
  if (!s || /^(help|\?)$/i.test(s)) return true;
  if (s.indexOf('=') !== -1) return true;
  var segs = s.split(/\||\n/);
  for (var i = 0; i < segs.length; i++) {
    var m = segs[i].trim().match(/^([A-Za-z0-9_]+)\s*:\s*(.*)$/);
    if (m && REMIND_KEY_ALIASES[m[1].toLowerCase()]) return true;
  }
  return false;
}

/**
 * Parse chuỗi tham số key=value / key: value (ngăn bởi | hoặc xuống dòng).
 */
function parseRemindParams(body) {
  var s = String(body || '').trim();
  if (!s || /^(help|\?)$/i.test(s)) return { isHelp: true, fields: {}, errors: [] };

  var fields = {};
  var errors = [];
  var segs = s.split(/\||\n/).map(function (x) { return x.trim(); }).filter(Boolean);

  for (var i = 0; i < segs.length; i++) {
    var seg = segs[i];
    var eqMatch = seg.match(/^([A-Za-z0-9_]+)\s*=\s*([\s\S]*)$/);
    var colonMatch = !eqMatch ? seg.match(/^([A-Za-z0-9_]+)\s*:\s*([\s\S]*)$/) : null;
    var kv = eqMatch || (colonMatch && REMIND_KEY_ALIASES[colonMatch[1].toLowerCase()] ? colonMatch : null);

    if (!kv) {
      if (i === 0 && !fields.title) {
        fields.title = seg;
      } else {
        errors.push('Không hiểu đoạn tham số: "' + seg + '" (dùng dạng key=value)');
      }
      continue;
    }

    var rawKey = kv[1].toLowerCase();
    var val = kv[2].trim();
    var canonical = REMIND_KEY_ALIASES[rawKey];
    if (!canonical) {
      errors.push('Tham số không hỗ trợ: "' + kv[1] + '"');
      continue;
    }
    if (canonical === 'date') {
      var dateErr = rmApplyDateShorthand_(fields, val);
      if (dateErr) errors.push(dateErr);
    } else {
      fields[canonical] = val;
    }
  }

  return { isHelp: false, fields: fields, errors: errors };
}

/**
 * Chuẩn hóa + validate đúng rule của nhac-lich/Schedule.js.
 */
function validateRemindFields(rawFields, preErrors) {
  var f = rawFields || {};
  var errors = (preErrors || []).slice();
  var toInt = function (v) {
    if (v === '' || v == null) return '';
    var n = parseInt(v, 10);
    return isNaN(n) ? NaN : n;
  };

  var rec = String(f.recurrence || '').trim().toLowerCase();
  var isLunar = rmParseBool_(f.is_lunar, false);
  var day = toInt(f.day);
  var month = toInt(f.month);
  var year = toInt(f.year);
  var startDate = rmNormDateStr_(f.start_date);
  var remindTime = rmNormTimeStr_(f.remind_time);
  var off = rmParseOffsets_(f.remind_offsets);
  var active = rmParseBool_(f.active, true);
  var title = String(f.title || '').trim();
  var notes = String(f.notes || '').trim();
  var template = String(f.template || '').trim();

  if (rec === 'weekly' && !startDate && year && month && day && !isNaN(year) && !isNaN(month) && !isNaN(day)) {
    startDate = year + '-' + rmPad2_(month) + '-' + rmPad2_(day);
  }

  if (!title) errors.push('thiếu title (tên nhắc việc)');
  if (REMIND_RECURRENCES.indexOf(rec) < 0) {
    errors.push('recurrence phải là: ' + REMIND_RECURRENCES.join(' / '));
  }
  off.errors.forEach(function (e) { errors.push(e); });

  if (remindTime && !/^([01]\d|2[0-3]):[0-5]\d$/.test(remindTime)) {
    errors.push('remind_time phải dạng HH:mm (vd 08:00)');
  }
  if (startDate && !rmIsValidYmd_(startDate)) {
    errors.push('start_date phải dạng yyyy-MM-dd (vd 2026-12-07)');
  }
  if (year !== '' && (isNaN(year) || year < 1900 || year > 2200)) {
    errors.push('year không hợp lệ (1900-2200)');
  }

  var maxDay = isLunar ? 30 : 31;
  var checkDM = function () {
    if (month === '' || isNaN(month) || month < 1 || month > 12) errors.push('month phải từ 1-12');
    if (day === '' || isNaN(day) || day < 1 || day > maxDay) errors.push('day phải từ 1-' + maxDay);
  };

  switch (rec) {
    case 'once':
      if (year === '' || isNaN(year)) errors.push('once cần có year');
      checkDM();
      if (!isLunar && year && month >= 1 && month <= 12 && day >= 1 && day > rmDaysInMonth_(year, month)) {
        errors.push('ngày dương không tồn tại (' + day + '/' + month + '/' + year + ')');
      }
      break;
    case 'yearly':
      checkDM();
      if (!isLunar && month >= 1 && month <= 12 && day >= 1 && day > rmDaysInMonth_(2024, month)) {
        errors.push('ngày dương không tồn tại (' + day + '/' + month + ')');
      }
      break;
    case 'monthly':
      if (day === '' || isNaN(day) || day < 1 || day > maxDay) errors.push('monthly cần day từ 1-' + maxDay);
      break;
    case 'quarterly':
      checkDM();
      if (isLunar) errors.push('quarterly không hỗ trợ âm lịch (is_lunar=false)');
      break;
    case 'weekly':
      if (!startDate) errors.push('weekly cần start_date (yyyy-MM-dd để lấy thứ trong tuần)');
      if (isLunar) errors.push('weekly không hỗ trợ âm lịch (is_lunar=false)');
      break;
  }

  return {
    valid: errors.length === 0,
    errors: errors,
    normalized: {
      title: title,
      is_lunar: isLunar,
      day: (day === '' || isNaN(day)) ? '' : day,
      month: (month === '' || isNaN(month)) ? '' : month,
      year: (year === '' || isNaN(year)) ? '' : year,
      recurrence: rec,
      start_date: startDate,
      remind_offsets: off.formatted,
      remind_time: remindTime,
      template: template,
      active: active,
      notes: notes
    }
  };
}

/**
 * Dựng câu lệnh /remind dạng params điền sẵn phần đã hiểu (để user copy sửa khi thiếu).
 */
function buildPrefilledParamsCmd(fields) {
  var f = fields || {};
  var parts = [];
  parts.push('title=' + (f.title ? String(f.title).trim() : '<tên_nhắc_việc>'));

  var rec = String(f.recurrence || '').trim().toLowerCase();
  parts.push('rec=' + (REMIND_RECURRENCES.indexOf(rec) >= 0 ? rec : '<once|weekly|monthly|quarterly|yearly>'));

  if (f.is_lunar) parts.push('lunar=true');

  if (rec === 'weekly') {
    parts.push('start=' + (f.start_date ? rmNormDateStr_(f.start_date) : '<yyyy-MM-dd>'));
  } else if (rec === 'monthly') {
    parts.push('day=' + (f.day || '<1-31>'));
  } else if (rec === 'once') {
    parts.push('day=' + (f.day || '<ngày>'));
    parts.push('month=' + (f.month || '<tháng>'));
    parts.push('year=' + (f.year || '<năm>'));
  } else if (rec === 'yearly' || rec === 'quarterly') {
    parts.push('day=' + (f.day || '<ngày>'));
    parts.push('month=' + (f.month || '<tháng>'));
    if (f.year) parts.push('year=' + f.year);
  } else {
    if (f.day) parts.push('day=' + f.day);
    if (f.month) parts.push('month=' + f.month);
    if (f.year) parts.push('year=' + f.year);
    if (f.start_date) parts.push('start=' + rmNormDateStr_(f.start_date));
  }

  if (f.remind_offsets && f.remind_offsets !== 'D0') parts.push('offsets=' + f.remind_offsets);
  if (f.remind_time) parts.push('time=' + rmNormTimeStr_(f.remind_time));
  if (f.notes) parts.push('notes=' + f.notes);

  return '/remind ' + parts.join(' | ');
}

function buildParamsGuideText() {
  return [
    '<b>📖 Cách nhập bằng Params:</b>',
    '• <code>title</code>: tên sự kiện (bắt buộc)',
    '• <code>rec</code>: <code>once</code> | <code>weekly</code> | <code>monthly</code> | <code>quarterly</code> | <code>yearly</code>',
    '• <code>date</code>: <code>dd/MM/yyyy</code> hoặc <code>dd/MM</code> (hoặc tách <code>day</code>, <code>month</code>, <code>year</code>)',
    '• <code>lunar</code>: <code>true</code>/<code>false</code> (chỉ hỗ trợ <code>once</code>, <code>yearly</code>, <code>monthly</code>)',
    '• <code>start</code>: <code>yyyy-MM-dd</code> (bắt buộc với <code>weekly</code> để lấy thứ)',
    '• <code>offsets</code>: <code>D-7;D-1;D0</code> (trống = <code>D0</code>) | <code>time</code>: <code>HH:mm</code> (trống = <code>07:00</code>)',
    '• <code>notes</code>: ghi chú thêm'
  ].join('\n');
}

function buildParamsHelpHtml() {
  return [
    '<b>🔔 Hướng dẫn tạo nhắc việc (/remind)</b>',
    '',
    '<b>1. Nhập bằng Params (nhanh, chuẩn xác):</b>',
    '<code>/remind Đóng tiền điện | rec=monthly | day=10 | offsets=D-1;D0 | time=08:00</code>',
    '<code>/remind Giỗ ông nội | lunar=true | date=15/8 | rec=yearly | offsets=D-7;D-1;D0</code>',
    '<code>/remind Họp tuần | rec=weekly | start=2026-12-07 | time=09:00</code>',
    '<code>/remind Hạn đóng thuế | rec=once | date=31/12/2026 | offsets=D-3;D0</code>',
    '',
    buildParamsGuideText(),
    '',
    '<b>2. Nhập tự nhiên bằng LLM:</b>',
    '<code>/remind nhắc giỗ ông nội 15/8 âm hàng năm báo trước 7 ngày lúc 8h</code>'
  ].join('\n');
}

function formatRemindSummaryHtml(norm, heading) {
  var dateDesc = norm.recurrence === 'weekly'
    ? ('từ ' + norm.start_date)
    : ([norm.day, norm.month, norm.year].filter(Boolean).join('/') || '(chưa có)');
  var lines = [
    '<b>' + rmEsc_(heading) + '</b>',
    '• <b>Tiêu đề:</b> ' + rmEsc_(norm.title),
    '• <b>Chu kỳ:</b> <code>' + rmEsc_(norm.recurrence) + '</code> | <b>Lịch:</b> ' + (norm.is_lunar ? 'Âm lịch 🌙' : 'Dương lịch ☀️'),
    '• <b>Ngày:</b> ' + rmEsc_(dateDesc) + (norm.start_date && norm.recurrence !== 'weekly' ? ' (từ ' + rmEsc_(norm.start_date) + ')' : ''),
    '• <b>Mốc nhắc:</b> <code>' + rmEsc_(norm.remind_offsets || 'D0') + '</code> | <b>Giờ:</b> <code>' + rmEsc_(norm.remind_time || '07:00 (mặc định)') + '</code>'
  ];
  if (norm.notes) lines.push('• <b>Ghi chú:</b> ' + rmEsc_(norm.notes));
  return lines.join('\n');
}

function buildLlmFailureHtml(reason, rawFields, rawInput) {
  var parts = [
    '❌ <b>Không thể tạo nhắc việc từ mô tả tự nhiên</b>',
    '• <b>Lý do:</b> ' + rmEsc_(reason)
  ];

  var f = rawFields || {};
  var parsedSummary = [];
  if (f.title) parsedSummary.push('title=' + f.title);
  if (f.recurrence) parsedSummary.push('rec=' + f.recurrence);
  if (f.is_lunar !== undefined && f.is_lunar !== '') parsedSummary.push('lunar=' + f.is_lunar);
  if (f.day || f.month || f.year) parsedSummary.push('ngày=' + [f.day, f.month, f.year].filter(Boolean).join('/'));
  if (f.start_date) parsedSummary.push('start=' + f.start_date);
  if (f.remind_offsets) parsedSummary.push('offsets=' + f.remind_offsets);
  if (f.remind_time) parsedSummary.push('time=' + f.remind_time);

  parts.push('• <b>LLM đã hiểu:</b> ' + (parsedSummary.length ? rmEsc_(parsedSummary.join(', ')) : '<i>Chưa trích xuất được trường nào</i>'));
  if (rawInput) parts.push('• <b>Câu gốc:</b> <i>' + rmEsc_(rawInput.slice(0, 200)) + '</i>');

  parts.push('');
  parts.push('<b>📋 Lệnh Params gợi ý (copy để sửa &amp; gửi lại):</b>');
  parts.push('<code>' + rmEsc_(buildPrefilledParamsCmd(f)) + '</code>');
  parts.push('');
  parts.push(buildParamsGuideText());
  return parts.join('\n');
}

/**
 * Ghi 1 dòng sự kiện đã validate vào tab EVENTS của nhac-lich.
 */
function saveRemindToSheet(norm) {
  var remindSsId = String(getSecret('REMIND_SS_ID', '') || '').trim();
  if (!remindSsId) {
    throw new Error('Chưa cấu hình REMIND_SS_ID trong secrets.js hoặc Script Properties.');
  }

  var ss = SpreadsheetApp.openById(remindSsId);
  var sh = ss.getSheetByName('EVENTS');
  if (!sh) throw new Error('Không tìm thấy sheet EVENTS trong file ' + remindSsId);

  var lastCol = sh.getLastColumn();
  var headers = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) {
    return String(h || '').trim().toLowerCase();
  });
  var colMap = {};
  headers.forEach(function (h, i) { colMap[h] = i; });
  if (colMap.title === undefined || colMap.recurrence === undefined) {
    throw new Error('Sheet EVENTS thiếu cột chuẩn (title / recurrence).');
  }

  var maxId = 0;
  var lastRow = sh.getLastRow();
  if (lastRow >= 2 && colMap.event_id !== undefined) {
    var idVals = sh.getRange(2, colMap.event_id + 1, lastRow - 1, 1).getValues();
    for (var i = 0; i < idVals.length; i++) {
      var m = /^evt_(\d+)$/.exec(String(idVals[i][0] || '').trim());
      if (m) maxId = Math.max(maxId, +m[1]);
    }
  }
  var eventId = 'evt_' + ('000' + (++maxId)).slice(-3);
  var today = rmTodayYmd_();

  var rowObj = {
    event_id: eventId,
    title: norm.title,
    is_lunar: !!norm.is_lunar,
    day: norm.day,
    month: norm.month,
    year: norm.year,
    recurrence: norm.recurrence,
    start_date: norm.start_date,
    remind_offsets: norm.remind_offsets,
    remind_time: norm.remind_time,
    template: norm.template,
    active: norm.active !== false,
    notes: norm.notes,
    created_at: today
  };

  var rowArr = headers.map(function (h) {
    return Object.prototype.hasOwnProperty.call(rowObj, h) ? rowObj[h] : '';
  });

  var newRowNum = lastRow + 1;
  sh.getRange(newRowNum, 1, 1, headers.length).setValues([rowArr]);

  ['start_date', 'remind_offsets', 'remind_time', 'template', 'created_at'].forEach(function (colName) {
    if (colMap[colName] !== undefined) {
      sh.getRange(newRowNum, colMap[colName] + 1).setNumberFormat('@');
    }
  });

  return { eventId: eventId, rowNum: newRowNum };
}

/**
 * Dùng Groq LLM trích xuất câu tự nhiên thành object fields của EVENTS.
 */
function parseRemindWithLLM(text) {
  var now = new Date();
  var today = rmTodayYmd_();
  var vnNow = new Date(now.getTime() + 7 * 3600000);
  var weekday = REMIND_WEEKDAYS[vnNow.getUTCDay()];

  var systemPrompt = 'Bạn là bộ phân tích câu nhắc việc tiếng Việt sang JSON cho hệ thống nhắc lịch. Chỉ trả về đúng 1 JSON object hợp lệ, không giải thích thêm.';
  var prompt = [
    'Hôm nay là: ' + weekday + ', ' + today + ' (GMT+7).',
    'Hãy phân tích câu yêu cầu nhắc việc sau thành JSON object có cấu trúc:',
    '{',
    '  "ok": true|false,',
    '  "error": "nếu thiếu thông tin hoặc mơ hồ thì giải thích ngắn bằng tiếng Việt, ngược lại rỗng",',
    '  "fields": {',
    '    "title": "tên sự kiện ngắn gọn",',
    '    "is_lunar": true|false,',
    '    "day": số nguyên 1-31 hoặc "",',
    '    "month": số nguyên 1-12 hoặc "",',
    '    "year": số nguyên 1900-2200 hoặc "",',
    '    "recurrence": "once|weekly|monthly|quarterly|yearly",',
    '    "start_date": "yyyy-MM-dd (bắt buộc nếu weekly, dùng ngày phù hợp gần nhất từ hôm nay nếu user nói thứ trong tuần) hoặc \"\"",',
    '    "remind_offsets": "chuỗi mốc như D-7;D-1;D0 hoặc D0",',
    '    "remind_time": "HH:mm hoặc \"\"",',
    '    "notes": "ghi chú thêm nếu có hoặc \"\""',
    '  }',
    '}',
    'Quy tắc bắt buộc:',
    '- once: cần đủ year, month, day.',
    '- yearly: cần month, day (year chỉ điền nếu user nói năm gốc/sinh năm).',
    '- monthly: cần day.',
    '- quarterly: cần month, day, is_lunar=false.',
    '- weekly: cần start_date (yyyy-MM-dd), is_lunar=false.',
    '- Nếu user không nói rõ ngày/chu kỳ cần thiết -> đặt ok=false, ghi rõ thiếu gì trong error, vẫn điền các field đã hiểu vào fields.',
    'Câu của user: ' + JSON.stringify(text)
  ].join('\n');

  try {
    var raw = callAIWithFallback(prompt, null, systemPrompt);
    var cleaned = String(raw || '').replace(/```json|```/gi, '').trim();
    var objMatch = cleaned.match(/\{[\s\S]*\}/);
    if (!objMatch) {
      return { ok: false, error: 'LLM không trả về JSON hợp lệ (' + cleaned.slice(0, 120) + ')', fields: {} };
    }
    var parsed = JSON.parse(objMatch[0]);
    var fields = (parsed && parsed.fields && typeof parsed.fields === 'object') ? parsed.fields : {};
    if (!parsed || parsed.ok === false) {
      return { ok: false, error: (parsed && parsed.error) || 'LLM không đủ thông tin để tạo nhắc việc.', fields: fields };
    }
    return { ok: true, error: '', fields: fields };
  } catch (err) {
    return { ok: false, error: 'Lỗi gọi/parse LLM: ' + err.message, fields: {} };
  }
}

/**
 * Command /remind: Params mode (lưu thẳng) hoặc LLM mode (preview + xác nhận).
 */
function cmd_remind(data) {
  if (!data || !data.from_user) {
    Logger.log('cmd_remind: thiếu tham số data. Dùng test_remind_params() để chạy thử trong GAS Editor.');
    return { actions: [] };
  }
  if (!isRemindAllowedUser(data.from_user.id)) {
    if (data.chat_box && data.chat_box.id > 0) {
      return { actions: [{ action: 'send_mess', message: 'Bạn không có quyền sử dụng lệnh /remind.' }] };
    }
    return { actions: [] };
  }

  var callerChatId = String(data.chat_box && data.chat_box.id);
  var callerMsgId = String(data.message && data.message.id);
  var dedupKey = 'cmdseen:remind:' + callerChatId + ':' + callerMsgId;
  var cache = CacheService.getScriptCache();
  if (cache.get(dedupKey)) return { actions: [] };
  cache.put(dedupKey, '1', 120);

  var target = resolveRemindTarget(data);
  var rawContent = String(data.message && data.message.content || '');
  var body = rawContent.replace(/^\/remind(?:@\w+)?\s*/i, '').trim();

  var sendReply = function (html) {
    sendText(target.chatId, html, target.isExternal ? null : callerMsgId, target.threadId);
    if (target.isExternal) {
      return { actions: [{ action: 'send_mess', message: '📌 Đã gửi kết quả /remind sang group cấu hình.' }] };
    }
    return { actions: [] };
  };

  // Mode 1: Params (hoặc help)
  if (isRemindParamsInput(body)) {
    var parsed = parseRemindParams(body);
    if (parsed.isHelp) return sendReply(buildParamsHelpHtml());

    var check = validateRemindFields(parsed.fields, parsed.errors);
    if (!check.valid) {
      var errHtml = [
        '❌ <b>Tham số chưa hợp lệ:</b>',
        check.errors.map(function (e) { return '• ' + rmEsc_(e); }).join('\n'),
        '',
        '<b>📋 Lệnh sửa nhanh:</b>',
        '<code>' + rmEsc_(buildPrefilledParamsCmd(parsed.fields)) + '</code>',
        '',
        buildParamsGuideText()
      ].join('\n');
      return sendReply(errHtml);
    }

    var lock = LockService.getScriptLock();
    if (!lock.tryLock(5000)) {
      return sendReply('⏳ Hệ thống đang bận ghi Sheet, bạn thử lại sau vài giây.');
    }
    try {
      var saved = saveRemindToSheet(check.normalized);
      var okHtml = formatRemindSummaryHtml(check.normalized, '✅ Đã thêm nhắc việc (' + saved.eventId + ')');
      return sendReply(okHtml);
    } catch (err) {
      return sendReply('❌ Lỗi ghi sheet EVENTS: ' + rmEsc_(err.message));
    } finally {
      lock.releaseLock();
    }
  }

  // Mode 2: LLM
  var llmRes = parseRemindWithLLM(body);
  if (!llmRes.ok) {
    return sendReply(buildLlmFailureHtml(llmRes.error, llmRes.fields, body));
  }

  var llmCheck = validateRemindFields(llmRes.fields, []);
  if (!llmCheck.valid) {
    return sendReply(buildLlmFailureHtml(llmCheck.errors.join('; '), llmRes.fields, body));
  }

  var draftId = Date.now().toString(36) + Math.floor(Math.random() * 1000).toString(36);
  cache.put('rmdraft:' + draftId, JSON.stringify(llmCheck.normalized), REMIND_DRAFT_TTL_SEC);

  var previewHtml = formatRemindSummaryHtml(llmCheck.normalized, '🤖 Xem trước nhắc việc (LLM)');
  var buttons = [[
    { text: '✅ Lưu vào EVENTS', callback_data: 'rm:ok:' + draftId },
    { text: '❌ Hủy',            callback_data: 'rm:no:' + draftId }
  ]];
  var sendOpts = {};
  if (!target.isExternal && callerMsgId) sendOpts.reply_to_message_id = callerMsgId;
  if (target.threadId) sendOpts.message_thread_id = target.threadId;

  sendInlineKeyboard(target.chatId, previewHtml, buttons, sendOpts);
  if (target.isExternal) {
    return { actions: [{ action: 'send_mess', message: '🤖 Đã gửi bản xem trước nhắc việc sang group cấu hình.' }] };
  }
  return { actions: [] };
}

/**
 * Callback cho nút xác nhận LLM preview: rm:ok:<draftId> / rm:no:<draftId>.
 */
function cmd_cb_remind(data) {
  var cb = data.message && data.message.callback_query;
  if (!cb) return { actions: [] };

  if (!isRemindAllowedUser(data.from_user && data.from_user.id)) {
    answerCallbackQuery(cb.id, { text: 'Bạn không có quyền thao tác.' });
    return { actions: [] };
  }

  var parts = String(cb.data || '').split(':');
  var action = parts[1];
  var draftId = parts[2];

  answerCallbackQuery(cb.id, { text: action === 'ok' ? '💾 Đang lưu vào EVENTS...' : '❌ Đang hủy...' });

  var chatId = String(data.chat_box && data.chat_box.id);
  var msgId = data.message && data.message.id;
  var cache = CacheService.getScriptCache();
  var draftKey = 'rmdraft:' + draftId;

  if (action === 'no') {
    cache.remove(draftKey);
    editMessageText(chatId, msgId, '❌ Đã hủy tạo nhắc việc.', []);
    return { actions: [] };
  }

  if (action === 'ok') {
    var rawDraft = cache.get(draftKey);
    if (!rawDraft) {
      editMessageText(chatId, msgId, '⚠️ Bản nháp đã hết hạn hoặc đã được xử lý trước đó. Hãy chạy lại /remind.', []);
      return { actions: [] };
    }

    var lock = LockService.getScriptLock();
    if (!lock.tryLock(5000)) {
      sendText(chatId, '⏳ Sheet đang bận, bạn bấm lại Lưu nhé.', msgId);
      return { actions: [] };
    }
    try {
      var norm = JSON.parse(rawDraft);
      var saved = saveRemindToSheet(norm);
      cache.remove(draftKey);
      var okHtml = formatRemindSummaryHtml(norm, '✅ Đã lưu nhắc việc (' + saved.eventId + ')');
      editMessageText(chatId, msgId, okHtml, []);
      return { actions: [] };
    } catch (err) {
      sendText(chatId, '❌ Lỗi lưu sheet EVENTS: ' + rmEsc_(err.message), msgId);
      return { actions: [] };
    } finally {
      lock.releaseLock();
    }
  }

  return { actions: [] };
}

/**
 * Hàm test chạy thử Params validation (và ghi thử nếu đã set REMIND_SS_ID) trong GAS Editor.
 */
function test_remind_params() {
  var parsed = parseRemindParams('Test đóng tiền mạng | rec=monthly | day=15 | offsets=D-1;D0 | time=08:30');
  var check = validateRemindFields(parsed.fields, parsed.errors);
  Logger.log(JSON.stringify(check, null, 2));
  return check;
}
