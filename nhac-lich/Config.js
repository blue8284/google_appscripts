/***** Config.gs — cấu hình + helper dùng chung *****/
var TZ = 'Asia/Ho_Chi_Minh';
var TZ_OFFSET_H = 7;          // Việt Nam không có DST
var NOW_OVERRIDE = null;      // chỉ dùng khi test (ms epoch)

var CFG = {
  SHEET_EVENTS: 'EVENTS',
  SHEET_LOG: 'DELIVERY_LOG',
  SHEET_JOB: 'JOB_LOG',
  SHEET_CAL: 'CAL_MAP',
  SHEET_HELP: 'HELP',
  CAL_NAME: 'Nhắc lịch (GAS)',

  CATCHUP_DAYS: 14,                 // gửi bù tối đa N ngày; cũ hơn -> SKIPPED_STALE
  DEFAULT_REMIND_TIME: '07:00',     // giờ gửi mặc định nếu cột remind_time trống
  DAILY_REPORT_TIME: '07:30',
  HEALTH_CHAT_ID: '-5489569090',
  TRIGGER_MINUTES: 15,

  MAX_ATTEMPTS: 5,
  BACKOFF_MIN: [5, 15, 60, 180, 720],   // phút chờ theo số lần đã thử
  SENDING_STUCK_MIN: 10,                // SENDING quá lâu -> UNKNOWN
  MAX_SEND_PER_RUN: 15,
  DIGEST_THRESHOLD: 5,                  // > N mốc trễ -> gộp 1 tin
  RUN_BUDGET_MS: 4 * 60 * 1000,

  LUNAR_DAY30_FALLBACK: true,           // ngày 30 âm không tồn tại -> lùi 29
  CAL_HORIZON_DAYS: { once: 1825, yearly: 1825, quarterly: 730, monthly: 365, weekly: 180 },
  CAL_OPS_PER_RUN: 80,
  CAL_VERIFY_DAYS: 60,                  // kiểm tra event Calendar bị xoá trong N ngày tới

  DEFAULT_TEMPLATE:
    '<h3>🔔 {title}</h3>' +
    '<p>{when} · {date}</p>' +
    '<details><summary>📅 Chi tiết</summary><ul>' +
    '<li>Ngày: {date}</li><li>Âm lịch: {lunar}</li><li>Mốc nhắc: {offset}</li>' +
    '</ul></details>'
};

var EVENT_COLS = ['event_id', 'title', 'is_lunar', 'day', 'month', 'year', 'recurrence', 'start_date',
  'remind_offsets', 'remind_time', 'template', 'active', 'notes',
  'next_remind', 'last_status', 'last_sent_at', 'last_error', 'created_at', 'cal_status'];
var USER_COL_COUNT = 13;   // 13 cột đầu do người dùng nhập, còn lại do hệ thống ghi
var REQUIRED_COLS = EVENT_COLS.slice(0, 12);
var LOG_COLS = ['delivery_id', 'event_id', 'occurrence_date', 'remind_date', 'offset', 'status', 'attempt_count',
  'last_attempt_at', 'next_attempt_at', 'sent_at', 'message_id', 'error_message'];
var JOB_COLS = ['run_id', 'started_at', 'ended_at', 'events', 'new_rows', 'sent', 'failed', 'dead', 'backlog', 'notes'];
var CAL_COLS = ['key', 'event_id', 'occurrence_date', 'calendar_event_id', 'hash', 'sync_status', 'synced_at', 'error'];

var OPEN_STATUSES = ['PENDING', 'SENDING', 'FAILED', 'UNKNOWN'];
var RETRYABLE = ['PENDING', 'FAILED', 'UNKNOWN'];
var RECURRENCES = ['once', 'weekly', 'monthly', 'quarterly', 'yearly'];
var WEEKDAYS = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];

/* ---------- Script Properties ---------- */
function prop_(k) { return PropertiesService.getScriptProperties().getProperty(k) || ''; }
function setProp_(k, v) { PropertiesService.getScriptProperties().setProperty(k, String(v)); }

/* ---------- Ngày giờ (toàn bộ theo UTC+7, lưu dạng text ISO) ---------- */
function pad2_(n) { return (n < 10 ? '0' : '') + n; }
function mkYmd_(y, m, d) { return y + '-' + pad2_(m) + '-' + pad2_(d); }
function parseYmd_(s) { var p = s.split('-'); return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])); }
function toYmd_(dt) { return dt.toISOString().slice(0, 10); }
function addDays_(s, n) { return toYmd_(new Date(parseYmd_(s).getTime() + n * 86400000)); }
function diffDays_(a, b) { return Math.round((parseYmd_(a) - parseYmd_(b)) / 86400000); }
function daysInMonth_(y, m) { return new Date(Date.UTC(y, m, 0)).getUTCDate(); }
function isValidYmd_(s) { return /^\d{4}-\d{2}-\d{2}$/.test(s) && toYmd_(parseYmd_(s)) === s; }

function nowMs_() { return NOW_OVERRIDE !== null ? NOW_OVERRIDE : Date.now(); }
function nowVn_() { return new Date(nowMs_() + TZ_OFFSET_H * 3600000); }
function todayYmd_() { return nowVn_().toISOString().slice(0, 10); }
function nowStr_() { return nowVn_().toISOString().slice(0, 19).replace('T', ' '); }
function nowHm_() { return nowVn_().toISOString().slice(11, 16); }
function tsToMs_(s) { return Date.parse(String(s).replace(' ', 'T') + '+07:00'); }
function msToTs_(ms) { return new Date(ms + TZ_OFFSET_H * 3600000).toISOString().slice(0, 19).replace('T', ' '); }

/** Chuẩn hoá giá trị ô (Date / yyyy-MM-dd / dd/MM/yyyy) về 'yyyy-MM-dd'. Rỗng -> ''. */
function normYmd_(v) {
  if (v instanceof Date) return toYmd_(new Date(v.getTime() + TZ_OFFSET_H * 3600000));
  var s = String(v == null ? '' : v).trim();
  if (!s) return '';
  var m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return mkYmd_(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (m) return mkYmd_(+m[3], +m[2], +m[1]);
  return s;
}
function normTime_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, TZ, 'HH:mm');
  var s = String(v == null ? '' : v).trim();
  var m = s.match(/^(\d{1,2}):(\d{2})/);
  return m ? pad2_(+m[1]) + ':' + m[2] : s;
}
function tsStr_(v) { return v instanceof Date ? msToTs_(v.getTime()) : String(v == null ? '' : v); }

function truthy_(v) {
  if (v === true) return true;
  return /^(true|1|x|yes|y|có|co|âm|am)$/i.test(String(v == null ? '' : v).trim());
}
function esc_(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
function djb2_(s) {
  var h = 5381;
  for (var i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}