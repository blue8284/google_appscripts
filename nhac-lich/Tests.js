/***** Tests.gs — self-test cho phần logic thuần (chạy được trong Apps Script và Node) *****/

function runSelfTests() {
  var T = { total: 0, fail: 0, failures: [] };
  var eq = function (name, actual, expected) {
    T.total++;
    var a = JSON.stringify(actual), e = JSON.stringify(expected);
    if (a !== e) { T.fail++; T.failures.push(name + ': got ' + a + ' expected ' + e); }
  };
  var mk = function (o) {      // dựng event nhanh
    var raw = { event_id: o.id || 'e1', title: o.title || 'T', is_lunar: !!o.lunar, day: o.day || '', month: o.month || '', year: o.year || '',
      recurrence: o.rec, start_date: o.start || '', remind_offsets: o.off || '', remind_time: o.time || '', template: o.tpl || '', active: true,
      created_at: o.created || '', notes: o.notes || '' };
    var ev = normalizeEvent_(raw, 2);
    ev.errors = validateEvent_(ev); ev.valid = !ev.errors.length;
    return ev;
  };
  var dates = function (arr) { return arr.map(function (x) { return x.date; }); };

  /* --- 1. Âm lịch: mùng 1 Tết --- */
  var tet = { 2020: '2020-01-25', 2021: '2021-02-12', 2022: '2022-02-01', 2023: '2023-01-22', 2024: '2024-02-10',
    2025: '2025-01-29', 2026: '2026-02-17', 2027: '2027-02-06', 2028: '2028-01-26', 2029: '2029-02-13', 2030: '2030-02-02' };   // 2030: VN (UTC+7) lệch TQ (UTC+8) 1 ngày
  Object.keys(tet).forEach(function (y) {
    eq('tet ' + y + ' L->S', lunarToSolar_(1, 1, +y, false), tet[y]);
    var l = solarToLunar_(tet[y]);
    eq('tet ' + y + ' S->L', [l.d, l.m, l.y, l.leap], [1, 1, +y, false]);
  });
  eq('vu lan 2025 (sau thang nhuan 6)', lunarToSolar_(15, 7, 2025, false), '2025-09-06');

  /* --- 2. Bất biến: round-trip, độ dài tháng/năm --- */
  var bad = 0, months = {}, order = [], d = '2015-01-01', prev = null;
  for (; d <= '2035-12-31'; d = addDays_(d, 1)) {
    var l2 = solarToLunar_(d);
    if (lunarToSolar_(l2.d, l2.m, l2.y, l2.leap) !== d) bad++;
    var key = l2.y + '-' + l2.m + (l2.leap ? 'L' : '');
    if (!months[key]) { months[key] = 0; order.push(key); }
    months[key]++;
  }
  eq('round-trip lỗi', bad, 0);
  var badLen = 0, yearDays = {}, yearMonths = {};
  order.slice(1, -1).forEach(function (k) {                       // bỏ tháng đầu/cuối (bị cắt)
    if (months[k] !== 29 && months[k] !== 30) badLen++;
    var y = k.split('-')[0];
    yearDays[y] = (yearDays[y] || 0) + months[k]; yearMonths[y] = (yearMonths[y] || 0) + 1;
  });
  eq('độ dài tháng 29/30', badLen, 0);
  var badYear = 0;
  Object.keys(yearDays).forEach(function (y) {
    if (+y < 2016 || +y > 2034) return;
    var v = yearDays[y]; if (!((v >= 353 && v <= 355) || (v >= 383 && v <= 385))) badYear++;
  });
  eq('độ dài năm âm', badYear, 0);

  /* --- 3. Ngày 30 âm --- */
  var badClamp = 0;
  for (var y3 = 2026; y3 <= 2028; y3++) for (var m3 = 1; m3 <= 12; m3++) {
    var s30 = lunarDayFor_(30, m3, y3), l30 = solarToLunar_(s30);
    if (!(l30.m === m3 && (l30.d === 29 || l30.d === 30) && !l30.leap)) badClamp++;
  }
  eq('clamp ngày 30', badClamp, 0);

  /* --- 4. Recurrence --- */
  eq('yearly lunar 19/1/2026', dates(genOccurrences_(mk({ rec: 'yearly', lunar: true, day: 19, month: 1 }), '2026-01-01', '2026-12-31')), ['2026-03-07']);
  var g12 = genOccurrences_(mk({ rec: 'yearly', lunar: true, day: 17, month: 12 }), '2026-01-01', '2026-12-31');
  var gl = solarToLunar_(g12[0].date);
  eq('giẫy mả 17/12 âm', [g12.length, gl.d, gl.m], [1, 17, 12]);
  eq('yearly solar 5/5', dates(genOccurrences_(mk({ rec: 'yearly', day: 5, month: 5 }), '2026-01-01', '2027-12-31')), ['2026-05-05', '2027-05-05']);
  eq('yearly có year gốc', dates(genOccurrences_(mk({ rec: 'yearly', day: 5, month: 5, year: 2027 }), '2025-01-01', '2028-12-31')), ['2027-05-05', '2028-05-05']);
  eq('yearly 29/2', dates(genOccurrences_(mk({ rec: 'yearly', day: 29, month: 2 }), '2026-01-01', '2028-12-31')), ['2026-02-28', '2027-02-28', '2028-02-29']);
  var mon = dates(genOccurrences_(mk({ rec: 'monthly', day: 31 }), '2026-01-01', '2026-12-31'));
  eq('monthly 31', [mon.length, mon[1], mon[3]], [12, '2026-02-28', '2026-04-30']);
  eq('monthly lunar 1: 12-13 lần/năm', [12, 13].indexOf(genOccurrences_(mk({ rec: 'monthly', lunar: true, day: 1 }), '2026-02-01', '2027-01-31').length) >= 0, true);
  eq('quarterly', dates(genOccurrences_(mk({ rec: 'quarterly', day: 15, month: 1 }), '2026-01-01', '2026-12-31')), ['2026-01-15', '2026-04-15', '2026-07-15', '2026-10-15']);
  eq('weekly', dates(genOccurrences_(mk({ rec: 'weekly', start: '2026-10-14' }), '2026-10-15', '2026-11-05')), ['2026-10-21', '2026-10-28', '2026-11-04']);
  eq('once', dates(genOccurrences_(mk({ rec: 'once', day: 3, month: 4, year: 2026 }), '2026-01-01', '2026-12-31')), ['2026-04-03']);

  /* --- 5. Validate + offsets --- */
  eq('offsets', parseOffsets_('D0; D-1;D-3,D+2').list.map(function (o) { return o.label; }), ['D-3', 'D-1', 'D0', 'D+2']);
  eq('offsets sai', parseOffsets_('D3;x').errors.length, 2);
  eq('validate weekly thiếu start', mk({ rec: 'weekly' }).valid, false);
  eq('validate lunar quarterly', mk({ rec: 'quarterly', lunar: true, day: 1, month: 1 }).valid, false);
  eq('validate 31/4', mk({ rec: 'once', day: 31, month: 4, year: 2026 }).valid, false);
  eq('validate ok', mk({ rec: 'yearly', lunar: true, day: 30, month: 10 }).valid, true);

  /* --- 6. Mốc nhắc, created_at, idempotent --- */
  var e5 = mk({ id: 'e5', rec: 'yearly', day: 5, month: 5, off: 'D-3;D0', created: '2026-01-01' });
  eq('expected 05-06', expectedRows_(e5, '2026-05-01', '2026-05-06').map(function (r) { return r.delivery_id; }), ['e5|2026-05-05|D-3', 'e5|2026-05-05|D0']);
  eq('expected chưa tới D0', expectedRows_(e5, '2026-05-01', '2026-05-03').map(function (r) { return r.offset; }), ['D-3']);
  var e5b = mk({ id: 'e5', rec: 'yearly', day: 5, month: 5, off: 'D-3;D0', created: '2026-05-04' });
  eq('không backfill trước created_at', expectedRows_(e5b, '2026-05-01', '2026-05-06').map(function (r) { return r.offset; }), ['D0']);
  eq('next_remind', nextRemind_(e5, '2026-05-06', []), '2027-05-02');
  eq('next_remind có mốc mở', nextRemind_(e5, '2026-05-06', ['2026-05-05']), '2026-05-05');

  /* --- 7. Reconcile: gửi bù, idempotent, huỷ, stale --- */
  var rc = planReconcile_([e5], [], '2026-05-06', '2026-05-02');
  eq('backfill sau khi job ngừng', rc.create.map(function (r) { return r.offset; }), ['D-3', 'D0']);
  var existing = rc.create.map(function (r) { return { delivery_id: r.delivery_id, event_id: r.event_id, status: 'SUCCESS', remind_date: r.remind_date }; });
  eq('chạy lại không tạo trùng', planReconcile_([e5], existing, '2026-05-06', '2026-05-02').create.length, 0);
  var oldRow = [{ delivery_id: 'e5|2026-05-04|D0', event_id: 'e5', status: 'PENDING', remind_date: '2026-05-04' }];
  eq('huỷ mốc cũ khi đổi ngày', planReconcile_([e5], oldRow, '2026-05-06', '2026-05-06').cancel, ['e5|2026-05-04|D0']);
  var st = planReconcile_([mk({ id: 'e6', rec: 'yearly', day: 1, month: 3, off: 'D0', created: '2025-01-01' })], [], '2026-05-06', '2026-02-01');
  eq('mốc quá cũ -> stale, không tạo', [st.create.length, st.stale.length], [0, 1]);

  /* --- 8. dueState / classify --- */
  var ev8 = mk({ rec: 'yearly', day: 5, month: 5, time: '09:00' }); ev8.valid = true;
  var row = function (o) { return Object.assign({ status: 'PENDING', remind_date: '2026-05-06', next_attempt_at: '' }, o); };
  eq('chưa tới giờ', dueState_(row({}), ev8, '2026-05-06', '08:59', 0), '');
  eq('tới giờ', dueState_(row({}), ev8, '2026-05-06', '09:00', 0), 'SEND');
  eq('trễ ngày -> gửi ngay', dueState_(row({ remind_date: '2026-05-05' }), ev8, '2026-05-06', '00:10', 0), 'SEND');
  eq('stale', dueState_(row({ remind_date: '2026-04-01' }), ev8, '2026-05-06', '10:00', 0), 'STALE');
  eq('backoff chưa tới', dueState_(row({ status: 'FAILED', next_attempt_at: '2026-05-06 10:30:00' }), ev8, '2026-05-06', '10:00', tsToMs_('2026-05-06 10:00:00')), '');
  eq('backoff đã tới', dueState_(row({ status: 'FAILED', next_attempt_at: '2026-05-06 10:30:00' }), ev8, '2026-05-06', '10:31', tsToMs_('2026-05-06 10:31:00')), 'SEND');
  eq('event tắt thì giữ', dueState_(row({}), Object.assign({}, ev8, { active: false }), '2026-05-06', '10:00', 0), '');
  eq('SUCCESS không gửi lại', dueState_(row({ status: 'SUCCESS' }), ev8, '2026-05-06', '10:00', 0), '');
  eq('cls ok', classifyResult_({ ok: true }, 1).status, 'SUCCESS');
  eq('cls network -> UNKNOWN', classifyResult_({ ok: false, network: true }, 1).status, 'UNKNOWN');
  eq('cls 429', [classifyResult_({ ok: false, code: 429, retryAfter: 90 }, 1).rateLimited, classifyResult_({ ok: false, code: 429, retryAfter: 90 }, 1).waitMin], [true, 2]);
  eq('cls 500 backoff', classifyResult_({ ok: false, code: 502 }, 3).waitMin, 60);
  eq('cls 403 DEAD', classifyResult_({ ok: false, code: 403 }, 1).status, 'DEAD');

  /* --- 9. Template --- */
  var evT = mk({ id: 'eT', title: 'Giỗ <ông> & bà', rec: 'yearly', lunar: true, day: 19, month: 1, year: 2000, notes: 'ghi chú' });
  var rowT = { occurrence_date: '2026-03-07', offset: 'D-3' };
  var out = renderTemplate_('{title} | {when} | {date} | {years} năm | {notes} | {x}', evT, rowT, '2026-03-04');
  eq('template plain', out, '<p>Giỗ &lt;ông&gt; &amp; bà | Còn 3 ngày | Thứ Bảy, 07/03/2026 | 26 năm | ghi chú | {x}</p>');
  eq('template lunar var', renderTemplate_('{lunar}', evT, rowT, '2026-03-04'), '<p>19/1 ÂL Bính Ngọ</p>');
  eq('template mặc định có details', renderTemplate_('', evT, rowT, '2026-03-04').indexOf('<details>') > 0, true);
  eq('when nhắc bù', defaultVars_(evT, rowT, '2026-03-09').when, 'Đã qua 2 ngày (nhắc bù)');
  eq('placeholder lạ', templateWarnings_(Object.assign({}, evT, { template: '{title}{abc}' })), ['{abc}']);
  eq('stripTags', stripTags_('<h3>A &amp; B</h3><p>x</p>'), 'A & B\nx');

  console.log('SELF-TEST ' + (T.total - T.fail) + '/' + T.total + (T.fail ? '\n' + T.failures.join('\n') : ' PASS'));
  return T;
}