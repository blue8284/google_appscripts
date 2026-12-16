/***** Calendar.gs — đồng bộ Google Calendar (lớp dự phòng), chống tạo trùng bằng CAL_MAP *****/

function calStateHash_(ctx) {
  var s = ctx.events.filter(function (e) { return e.valid; }).map(function (e) {
    return [e.id, e.title, e.lunar, e.day, e.month, e.year, e.rec, e.start, e.offsets.list.map(function (o) { return o.label; }).join(';'), e.active].join('|');
  }).join('\n');
  return djb2_(s);
}

/** Chạy trong runJob: khi dữ liệu đổi, hoặc 1 lần/ngày sau 02:00, hoặc khi bị ép. */
function maybeSyncCalendar_(ctx, run, t0, force) {
  var h = calStateHash_(ctx), today = todayYmd_();
  var need = force || h !== prop_('CAL_STATE_HASH') || (prop_('LAST_CAL_SYNC') !== today && nowHm_() >= '02:00');
  if (!need) return;
  var done = syncCalendar_(ctx, run, t0);
  if (done) { setProp_('CAL_STATE_HASH', h); setProp_('LAST_CAL_SYNC', today); }
}

function getCal_() {
  var id = prop_('CALENDAR_ID'), cal = id ? CalendarApp.getCalendarById(id) : null;
  if (!cal) {
    cal = CalendarApp.createCalendar(CFG.CAL_NAME, { timeZone: TZ });
    setProp_('CALENDAR_ID', cal.getId());
  }
  return cal;
}

function setCalReminders_(e, ev) {
  e.removeAllReminders();
  var seen = {};
  ev.offsets.list.forEach(function (o) {
    if (o.delta > 0) return;
    var min = Math.min(Math.max(0, -o.delta * 1440 - 480), 40320);    // D-n: 08:00 ngày đó (D0: 00:00)
    if (!seen[min]) { seen[min] = 1; e.addPopupReminder(min); }
  });
}

function createCalEvent_(cal, d) {
  var p = d.date.split('-');
  var e = cal.createAllDayEvent(d.ev.title, new Date(+p[0], +p[1] - 1, +p[2]), { description: d.desc });
  setCalReminders_(e, d.ev);
  return e.getId();
}

function readCalMap_() {
  var sh = sheet_(CFG.SHEET_CAL), vals = sh.getDataRange().getValues(), map = {}, rows = [];
  for (var r = 1; r < vals.length; r++) {
    if (!vals[r][0]) continue;
    var o = {};
    CAL_COLS.forEach(function (c, i) { o[c] = vals[r][i]; });
    o.occurrence_date = normYmd_(o.occurrence_date);
    o.synced_at = tsStr_(o.synced_at);
    map[o.key] = o; rows.push(o);
  }
  return { sh: sh, map: map, rows: rows };
}

function writeCalMap_(cm) {
  var sh = cm.sh, n = cm.rows.length;
  if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, CAL_COLS.length).clearContent();
  if (n) sh.getRange(2, 1, n, CAL_COLS.length).setValues(cm.rows.map(function (o) {
    return CAL_COLS.map(function (c) { return o[c] == null ? '' : o[c]; });
  }));
}

/** Trả true nếu đã xử lý hết (không bị cắt vì quota/thời gian). */
function syncCalendar_(ctx, run, t0) {
  var today = todayYmd_(), cal = getCal_(), cm = readCalMap_(), desired = {}, ops = 0, complete = true, changed = false;
  ctx.events.forEach(function (ev) {
    if (!ev.valid || !ev.active) return;
    genOccurrences_(ev, today, addDays_(today, CFG.CAL_HORIZON_DAYS[ev.rec] || 365)).forEach(function (oc) {
      var l = solarToLunar_(oc.date);
      var key = ev.id + '|' + oc.date;
      desired[key] = { key: key, ev: ev, date: oc.date,
        hash: djb2_(ev.title + '|' + ev.offsets.list.map(function (o) { return o.label; }).join(';')),
        desc: 'Âm lịch: ' + lunarText_(l) + '\nKênh chính: Telegram. Event này do GAS tạo, đừng sửa tay.' };
    });
  });

  var keys = Object.keys(desired).sort(function (a, b) { return desired[a].date < desired[b].date ? -1 : 1; });
  var stamp = function (o, status, err, id) {
    o.sync_status = status; o.error = err || ''; o.synced_at = nowStr_(); if (id) o.calendar_event_id = id; changed = true;
  };
  for (var i = 0; i < keys.length; i++) {
    if (ops >= CFG.CAL_OPS_PER_RUN || Date.now() - t0 > CFG.RUN_BUDGET_MS) { complete = false; break; }
    var d = desired[keys[i]], m = cm.map[d.key];
    try {
      if (!m || m.sync_status !== 'OK') {
        var id = createCalEvent_(cal, d);
        if (!m) { m = { key: d.key, event_id: d.ev.id, occurrence_date: d.date }; cm.map[d.key] = m; cm.rows.push(m); }
        m.hash = d.hash; stamp(m, 'OK', '', id); ops++; Utilities.sleep(200);
      } else if (m.hash !== d.hash) {
        var e = cal.getEventById(m.calendar_event_id);
        if (!e) { m.calendar_event_id = createCalEvent_(cal, d); }
        else { e.setTitle(d.ev.title); e.setDescription(d.desc); setCalReminders_(e, d.ev); }
        m.hash = d.hash; stamp(m, 'OK'); ops++; Utilities.sleep(200);
      } else if (diffDays_(d.date, today) <= CFG.CAL_VERIFY_DAYS && !cal.getEventById(m.calendar_event_id)) {
        m.calendar_event_id = createCalEvent_(cal, d);          // event bị xoá tay -> tạo lại
        stamp(m, 'OK', 'đã tạo lại do bị xoá'); ops++; Utilities.sleep(200);
      }
    } catch (err) {
      if (m) stamp(m, 'ERROR', String(err).slice(0, 200));
      run.notes.push('cal lỗi ' + d.key + ': ' + String(err).slice(0, 80));
      ops++;
    }
  }

  cm.rows.forEach(function (m) {            // gỡ event không còn nằm trong kế hoạch (đổi ngày, tắt active...)
    if (m.sync_status === 'OK' && !desired[m.key] && m.occurrence_date >= today && ops < CFG.CAL_OPS_PER_RUN) {
      try { var e = cal.getEventById(m.calendar_event_id); if (e) e.deleteEvent(); stamp(m, 'DELETED'); ops++; Utilities.sleep(200); }
      catch (err) { stamp(m, 'ERROR', String(err).slice(0, 200)); }
    }
  });

  if (changed) writeCalMap_(cm);
  var okCount = {};
  cm.rows.forEach(function (m) { if (m.sync_status === 'OK') okCount[m.event_id] = (okCount[m.event_id] || 0) + 1; });
  ctx.events.forEach(function (ev) { writeSys_(ctx, ev, 'cal_status', ev.valid && ev.active ? 'OK ' + (okCount[ev.id] || 0) : ''); });
  if (ops) run.work = true;
  return complete;
}