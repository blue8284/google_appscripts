/***** Schedule.gs — logic thuần (không đụng Sheets): validate, recurrence, mốc nhắc, template *****/

/* ---------- Offsets ---------- */
function parseOffsets_(s) {
  var str = String(s == null ? '' : s).trim();
  if (!str) return { list: [{ label: 'D0', delta: 0 }], errors: [] };
  var list = [], errors = [], seen = {};
  str.split(/[;,\s]+/).filter(Boolean).forEach(function (tok) {
    var m = tok.toUpperCase().match(/^D(?:([+-])(\d{1,3})|0)$/);
    if (!m) { errors.push('offset sai: ' + tok); return; }
    var delta = m[1] ? (m[1] === '-' ? -1 : 1) * (+m[2]) : 0;
    var label = delta === 0 ? 'D0' : (delta < 0 ? 'D' + delta : 'D+' + delta);
    if (!seen[label]) { seen[label] = 1; list.push({ label: label, delta: delta }); }
  });
  list.sort(function (a, b) { return a.delta - b.delta; });
  return { list: list, errors: errors };
}

/* ---------- Chuẩn hoá + validate một dòng EVENTS ---------- */
function normalizeEvent_(raw, rowNum) {
  var s = function (v) { return v == null ? '' : (v instanceof Date ? normYmd_(v) : String(v).trim()); };
  var n = function (v) { var x = parseInt(v, 10); return isNaN(x) ? 0 : x; };
  var ev = {
    row: rowNum, raw: raw,
    id: s(raw.event_id), title: s(raw.title), lunar: truthy_(raw.is_lunar),
    day: n(raw.day), month: n(raw.month), year: n(raw.year),
    rec: s(raw.recurrence).toLowerCase(), start: normYmd_(raw.start_date),
    template: raw.template == null ? '' : String(raw.template),
    active: truthy_(raw.active), created: normYmd_(raw.created_at),
    remindTime: normTime_(raw.remind_time)
  };
  ev.offsets = parseOffsets_(raw.remind_offsets);
  ev.lb = ev.start || (((ev.rec === 'monthly' || ev.rec === 'quarterly') && ev.year) ? mkYmd_(ev.year, ev.month || 1, 1) : '');
  return ev;
}

function validateEvent_(ev) {
  var e = [], maxDay = ev.lunar ? 30 : 31;
  if (!ev.title) e.push('thiếu title');
  if (RECURRENCES.indexOf(ev.rec) < 0) e.push('recurrence phải là ' + RECURRENCES.join('/'));
  ev.offsets.errors.forEach(function (x) { e.push(x); });
  if (ev.remindTime && !/^([01]\d|2[0-3]):[0-5]\d$/.test(ev.remindTime)) e.push('remind_time phải dạng HH:mm');
  if (ev.start && !isValidYmd_(ev.start)) e.push('start_date phải dạng yyyy-MM-dd');
  if (ev.year && (ev.year < 1900 || ev.year > 2200)) e.push('year không hợp lệ');
  var needDM = function () {
    if (ev.month < 1 || ev.month > 12) e.push('month phải 1-12');
    if (ev.day < 1 || ev.day > maxDay) e.push('day phải 1-' + maxDay);
  };
  switch (ev.rec) {
    case 'once':
      if (!ev.year) e.push('once cần year');
      needDM();
      if (!ev.lunar && ev.year && ev.month >= 1 && ev.month <= 12 && ev.day > daysInMonth_(ev.year, ev.month)) e.push('ngày dương không tồn tại');
      break;
    case 'yearly':
      needDM();
      if (!ev.lunar && ev.month >= 1 && ev.month <= 12 && ev.day > daysInMonth_(2024, ev.month)) e.push('ngày dương không tồn tại');
      break;
    case 'monthly':
      if (ev.day < 1 || ev.day > maxDay) e.push('day phải 1-' + maxDay);
      break;
    case 'quarterly':
      needDM();
      if (ev.lunar) e.push('quarterly không hỗ trợ âm lịch');
      break;
    case 'weekly':
      if (!ev.start) e.push('weekly cần start_date (lấy thứ trong tuần)');
      if (ev.lunar) e.push('weekly không hỗ trợ âm lịch');
      break;
  }
  return e;
}

/** Cảnh báo (không chặn gửi): placeholder không tồn tại trong template. */
function templateWarnings_(ev) {
  var tpl = ev.template || CFG.DEFAULT_TEMPLATE, out = [], m, re = /\{([A-Za-z0-9_]+)\}/g;
  var known = { date: 1, lunar: 1, when: 1, years: 1, offset: 1 };
  while ((m = re.exec(tpl))) {
    var k = m[1].toLowerCase();
    if (!known[k] && !Object.prototype.hasOwnProperty.call(ev.raw, k)) out.push('{' + m[1] + '}');
  }
  return out;
}

/* ---------- Sinh các lần xuất hiện (ngày dương) trong [from, to] ---------- */
function solarDate_(y, m, d) { return mkYmd_(y, m, Math.min(d, daysInMonth_(y, m))); }

function genOccurrences_(ev, from, to) {
  var out = [], fy = +from.slice(0, 4), ty = +to.slice(0, 4), Y, m;
  var add = function (date, y) {
    if (date && date >= from && date <= to && (!ev.lb || date >= ev.lb)) out.push({ date: date, y: y });
  };
  switch (ev.rec) {
    case 'once':
      add(ev.lunar ? lunarDayFor_(ev.day, ev.month, ev.year) : solarDate_(ev.year, ev.month, ev.day), ev.year);
      break;
    case 'yearly':
      for (Y = fy - 1; Y <= ty; Y++) {
        if (ev.year && Y < ev.year) continue;
        add(ev.lunar ? lunarDayFor_(ev.day, ev.month, Y) : solarDate_(Y, ev.month, ev.day), Y);
      }
      break;
    case 'monthly':
      if (ev.lunar) {
        for (Y = fy - 1; Y <= ty; Y++) for (m = 1; m <= 12; m++) add(lunarDayFor_(ev.day, m, Y), Y);
      } else {
        var y = fy; m = +from.slice(5, 7);
        var em = +to.slice(5, 7);
        while (y < ty || (y === ty && m <= em)) { add(solarDate_(y, m, ev.day), y); m++; if (m > 12) { m = 1; y++; } }
      }
      break;
    case 'quarterly':
      var yy = fy; m = +from.slice(5, 7);
      var emq = +to.slice(5, 7);
      while (yy < ty || (yy === ty && m <= emq)) {
        if ((((m - ev.month) % 3) + 3) % 3 === 0) add(solarDate_(yy, m, ev.day), yy);
        m++; if (m > 12) { m = 1; yy++; }
      }
      break;
    case 'weekly':
      if (!ev.start) break;
      var diff = diffDays_(from, ev.start);
      var k = diff > 0 ? Math.ceil(diff / 7) : 0;
      for (var d = addDays_(ev.start, 7 * k); d <= to; d = addDays_(d, 7)) add(d, +d.slice(0, 4));
      break;
  }
  out.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
  return out.filter(function (o, i) { return i === 0 || o.date !== out[i - 1].date; });
}

/* ---------- Các mốc nhắc "đáng lẽ phải có" trong [winStart, today] ---------- */
function offsetRange_(ev) {
  var mn = 0, mx = 0;
  ev.offsets.list.forEach(function (o) { mn = Math.min(mn, o.delta); mx = Math.max(mx, o.delta); });
  return { min: mn, max: mx };
}

function expectedRows_(ev, winStart, today) {
  var r = offsetRange_(ev), rows = [];
  genOccurrences_(ev, addDays_(winStart, -r.max), addDays_(today, -r.min)).forEach(function (oc) {
    ev.offsets.list.forEach(function (o) {
      var rd = addDays_(oc.date, o.delta);
      if (rd < winStart || rd > today) return;
      if (ev.created && rd < ev.created) return;       // không gửi bù mốc trước ngày tạo sự kiện
      rows.push({ delivery_id: ev.id + '|' + oc.date + '|' + o.label, event_id: ev.id,
        occurrence_date: oc.date, remind_date: rd, offset: o.label });
    });
  });
  return rows;
}

/** next_remind: ngày nhắc gần nhất còn phải xử lý (mốc đang mở hoặc mốc tương lai). */
function nextRemind_(ev, today, openRemindDates) {
  var best = openRemindDates.length ? openRemindDates.slice().sort()[0] : '';
  var r = offsetRange_(ev);
  genOccurrences_(ev, addDays_(today, -r.max), addDays_(today, 800 - r.min)).forEach(function (oc) {
    ev.offsets.list.forEach(function (o) {
      var rd = addDays_(oc.date, o.delta);
      if (rd > today && (!best || rd < best)) best = rd;
    });
  });
  return best;
}

/* ---------- Kế hoạch reconcile (thuần, dễ test) ---------- */
function planReconcile_(events, log, today, last) {
  var minStart = addDays_(today, -CFG.CATCHUP_DAYS);
  var winStart = !last ? today : (last < minStart ? minStart : last);
  var gapEnd = addDays_(minStart, -1);
  var idx = {}, create = [], stale = [], cancel = [];
  log.forEach(function (o) { idx[o.delivery_id] = o; });
  events.forEach(function (ev) {
    if (!ev.valid || !ev.active) return;
    var keys = {};
    expectedRows_(ev, minStart, today).forEach(function (r) {
      keys[r.delivery_id] = 1;
      if (!idx[r.delivery_id] && r.remind_date >= winStart) create.push(r);
    });
    if (last && last < minStart) {
      expectedRows_(ev, last, gapEnd).forEach(function (r) { if (!idx[r.delivery_id]) stale.push(r); });
    }
    log.forEach(function (o) {
      if (o.event_id === ev.id && RETRYABLE.indexOf(o.status) >= 0 &&
        o.remind_date >= minStart && o.remind_date <= today && !keys[o.delivery_id]) cancel.push(o.delivery_id);
    });
  });
  return { create: create, stale: stale.slice(0, 500), cancel: cancel, winStart: winStart };
}

/* ---------- Quyết định gửi / bỏ qua một dòng log ---------- */
function dueState_(o, ev, today, hm, nowMs) {
  if (RETRYABLE.indexOf(o.status) < 0) return '';
  if (o.remind_date < addDays_(today, -CFG.CATCHUP_DAYS)) return 'STALE';
  if (!ev || !ev.valid || !ev.active) return '';
  if (o.status !== 'PENDING' && o.next_attempt_at && tsToMs_(o.next_attempt_at) > nowMs) return '';
  if (o.remind_date > today) return '';
  if (o.remind_date === today && hm < (ev.remindTime || CFG.DEFAULT_REMIND_TIME)) return '';
  return 'SEND';
}

/** Phân loại kết quả Telegram. res: {ok, code, network, retryAfter} */
function classifyResult_(res, attempt) {
  var backoff = CFG.BACKOFF_MIN[Math.min(Math.max(attempt, 1) - 1, CFG.BACKOFF_MIN.length - 1)];
  if (res.ok) return { status: 'SUCCESS', waitMin: 0, rateLimited: false };
  if (res.network) return { status: 'UNKNOWN', waitMin: backoff, rateLimited: false };   // có thể đã tới nơi
  if (res.code === 429) return { status: 'FAILED', waitMin: Math.max(1, Math.ceil((res.retryAfter || 60) / 60)), rateLimited: true };
  if (res.code >= 500) return { status: 'FAILED', waitMin: backoff, rateLimited: false };
  return { status: 'DEAD', waitMin: 0, rateLimited: false };   // 4xx: lỗi vĩnh viễn
}

/* ---------- Template ---------- */
function cellText_(v) { return v instanceof Date ? normYmd_(v) : String(v == null ? '' : v); }

function defaultVars_(ev, row, today) {
  var occ = row.occurrence_date, p = occ.split('-'), days = diffDays_(occ, today);
  var l = solarToLunar_(occ), years = '';
  if (ev.year && (ev.rec === 'yearly' || ev.rec === 'once')) years = String((ev.lunar ? l.y : +p[0]) - ev.year);
  return {
    date: WEEKDAYS[parseYmd_(occ).getUTCDay()] + ', ' + p[2] + '/' + p[1] + '/' + p[0],
    lunar: lunarText_(l),
    when: days === 0 ? 'Hôm nay' : days === 1 ? 'Ngày mai' : days > 1 ? 'Còn ' + days + ' ngày' : 'Đã qua ' + (-days) + ' ngày (nhắc bù)',
    years: years,
    offset: row.offset
  };
}

function renderTemplate_(tpl, ev, row, today) {
  tpl = (tpl && String(tpl).trim()) ? String(tpl) : CFG.DEFAULT_TEMPLATE;
  if (tpl.indexOf('<') < 0) {      // template text thuần: mỗi dòng 1 đoạn
    tpl = tpl.split(/\r?\n/).filter(function (l) { return l.trim(); })
      .map(function (l) { return '<p>' + l + '</p>'; }).join('');
  }
  var v = defaultVars_(ev, row, today);
  return tpl.replace(/\{([A-Za-z0-9_]+)\}/g, function (m, k) {
    k = k.toLowerCase();
    if (Object.prototype.hasOwnProperty.call(v, k)) return esc_(v[k]);
    if (Object.prototype.hasOwnProperty.call(ev.raw, k)) return esc_(cellText_(ev.raw[k]));
    return m;
  });
}

function buildDigestHtml_(rows, evById, today) {
  var items = rows.map(function (o) {
    var ev = evById[o.event_id], v = defaultVars_(ev, o, today);
    return '<li><b>' + esc_(ev.title) + '</b>: ' + esc_(v.date) + ' · ' + esc_(o.offset) + ' (' + esc_(v.when) + ')</li>';
  }).join('');
  return '<h3>📬 Nhắc bù (' + rows.length + ' mốc)</h3><p>Hệ thống chạy lại sau thời gian gián đoạn.</p>' +
    '<details><summary>Danh sách</summary><ul>' + items + '</ul></details>';
}

function stripTags_(html) {
  return html.replace(/<\/(p|h\d|li|tr|details|summary)>/gi, '\n').replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
    .replace(/\n{3,}/g, '\n\n').trim();
}