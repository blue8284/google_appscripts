const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function loadRemindContext(overrides = {}) {
  const propStore = { ...(overrides.scriptProps || {}) };
  const cacheStore = {};
  const fetchCalls = [];

  class FakeSheet {
    constructor(name, rows = []) {
      this.name = name;
      this.rows = rows.map(r => [...r]);
      this.formats = [];
    }
    getLastRow() {
      return this.rows.length;
    }
    getLastColumn() {
      return this.rows[0] ? this.rows[0].length : 0;
    }
    getRange(r, c, numRows = 1, numCols = 1) {
      const self = this;
      return {
        getValues() {
          const out = [];
          for (let i = 0; i < numRows; i++) {
            const row = self.rows[r - 1 + i] || [];
            const slice = [];
            for (let j = 0; j < numCols; j++) slice.push(row[c - 1 + j] ?? '');
            out.push(slice);
          }
          return out;
        },
        setValues(vals) {
          for (let i = 0; i < vals.length; i++) {
            self.rows[r - 1 + i] = [...vals[i]];
          }
        },
        setNumberFormat(fmt) {
          self.formats.push({ r, c, fmt });
        }
      };
    }
    appendRow(row) {
      this.rows.push([...row]);
    }
  }

  const eventHeaders = [
    'event_id', 'title', 'is_lunar', 'day', 'month', 'year', 'recurrence', 'start_date',
    'remind_offsets', 'remind_time', 'template', 'active', 'notes',
    'next_remind', 'last_status', 'last_sent_at', 'last_error', 'created_at', 'cal_status'
  ];

  const sheets = {
    'Chat log': new FakeSheet('Chat log', [['ts']]),
    EVENTS: new FakeSheet('EVENTS', overrides.eventRows || [eventHeaders]),
    ...(overrides.sheets || {})
  };

  const fakeSs = {
    getSheetByName: name => sheets[name] || null,
    insertSheet: name => (sheets[name] = new FakeSheet(name, []))
  };

  const ctx = {
    console,
    Logger: { log: () => {} },
    Date,
    Math,
    Set,
    Map,
    Array,
    Object,
    JSON,
    Error,
    Number,
    String,
    parseInt,
    isNaN,
    encodeURIComponent,
    Utilities: {
      formatDate: () => '2026-11-30',
      newBlob: (content, contentType, name) => ({ content, contentType, name })
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: k => (k in propStore ? propStore[k] : null)
      })
    },
    CacheService: {
      getScriptCache: () => ({
        get: k => (k in cacheStore ? cacheStore[k] : null),
        put: (k, v) => { cacheStore[k] = v; },
        remove: k => { delete cacheStore[k]; }
      })
    },
    LockService: {
      getScriptLock: () => ({
        tryLock: () => true,
        releaseLock: () => {}
      })
    },
    ContentService: {
      createTextOutput: s => ({ output: s })
    },
    DriveApp: {
      getFileById: () => ({ getBlob: () => ({ getDataAsString: () => '{}' }) })
    },
    SpreadsheetApp: {
      openById: id => {
        if (overrides.onOpenSs) overrides.onOpenSs(id);
        return fakeSs;
      }
    },
    UrlFetchApp: {
      fetch(url, opts) {
        fetchCalls.push({ url, opts });
        if (overrides.onFetch) return overrides.onFetch(url, opts, fetchCalls.length);
        return {
          getResponseCode: () => 200,
          getContentText: () => JSON.stringify({ ok: true, result: { message_id: 800 + fetchCalls.length } })
        };
      }
    },
    __fetchCalls: fetchCalls,
    __sheets: sheets,
    __cacheStore: cacheStore
  };

  vm.createContext(ctx);
  const files = [
    'config.js',
    'secrets.example.js',
    'telebot_in.js',
    'telebot_out.js',
    'routing.js',
    'Handler.js',
    'my_fx_call_AI_API.js',
    'my_fx_mail.js',
    'my_fx_remind.js',
    'main.js'
  ];
  const baseDir = path.join(__dirname, '..', 'tele-bot-handling');
  for (const f of files) {
    vm.runInContext(fs.readFileSync(path.join(baseDir, f), 'utf8'), ctx, { filename: f });
  }
  return ctx;
}

test('parseRemindParams and validateRemindFields handle all 5 recurrences & shorthand date', () => {
  const ctx = loadRemindContext();

  const p1 = ctx.parseRemindParams('Giỗ ông | lunar=true | date=15/8 | rec=yearly | offsets=D-7;D-1;D0 | time=8:00');
  const v1 = ctx.validateRemindFields(p1.fields, p1.errors);
  assert.equal(v1.valid, true);
  assert.equal(v1.normalized.title, 'Giỗ ông');
  assert.equal(v1.normalized.is_lunar, true);
  assert.equal(v1.normalized.day, 15);
  assert.equal(v1.normalized.month, 8);
  assert.equal(v1.normalized.remind_offsets, 'D-7;D-1;D0');
  assert.equal(v1.normalized.remind_time, '08:00');

  const p2 = ctx.parseRemindParams('Họp tuần | rec=weekly | start=07/12/2026');
  const v2 = ctx.validateRemindFields(p2.fields, p2.errors);
  assert.equal(v2.valid, true);
  assert.equal(v2.normalized.start_date, '2026-12-07');

  // Weekly with lunar=true must fail
  const pBad = ctx.parseRemindParams('Họp | rec=weekly | start=2026-12-07 | lunar=true');
  const vBad = ctx.validateRemindFields(pBad.fields, pBad.errors);
  assert.equal(vBad.valid, false);
  assert.ok(vBad.errors.some(e => e.includes('weekly không hỗ trợ âm lịch')));

  // Natural language with time "8:30" must NOT be mistaken as params mode
  assert.equal(ctx.isRemindParamsInput('nhắc họp nhóm thứ 2 hàng tuần lúc 8:30 sáng'), false);
  assert.equal(ctx.isRemindParamsInput('title: Họp | rec: weekly | start: 2026-12-07'), true);
});

test('cmd_remind enforces REMIND_ALLOWED_USERS and routes output to REMIND_CHAT_ID / REMIND_THREAD_ID', () => {
  let openedSsId = '';
  const ctx = loadRemindContext({
    scriptProps: {
      REMIND_SS_ID: 'ss-remind-1',
      REMIND_CHAT_ID: '-100888',
      REMIND_THREAD_ID: '55',
      REMIND_ALLOWED_USERS: '1321470100,9999'
    },
    onOpenSs: id => { openedSsId = id; }
  });

  // Denied user
  const denied = ctx.handleInput({
    update_type: 'normal_mess',
    from_user: { id: 777 },
    chat_box: { id: 777 },
    message: { id: 1, content: '/remind title=Test | rec=monthly | day=5' }
  });
  assert.match(denied.actions[0].message, /không có quyền/);
  assert.equal(ctx.__sheets.EVENTS.rows.length, 1);

  // Allowed user 9999 in DM -> saves row & sends to REMIND_CHAT_ID + REMIND_THREAD_ID
  const ok = ctx.handleInput({
    update_type: 'normal_mess',
    from_user: { id: 9999 },
    chat_box: { id: 9999 },
    message: { id: 2, content: '/remind Đóng tiền nhà | rec=monthly | day=5 | time=08:00' }
  });
  assert.equal(openedSsId, 'ss-remind-1');
  assert.equal(ctx.__sheets.EVENTS.rows.length, 2);
  assert.equal(ctx.__sheets.EVENTS.rows[1][0], 'evt_001');
  assert.equal(ctx.__sheets.EVENTS.rows[1][1], 'Đóng tiền nhà');
  assert.equal(ctx.__sheets.EVENTS.rows[1][6], 'monthly');
  assert.equal(ctx.__sheets.EVENTS.rows[1][11], true);

  const tgCall = ctx.__fetchCalls.find(c => c.url.includes('/sendMessage'));
  assert.equal(tgCall.opts.payload.chat_id, '-100888');
  assert.equal(tgCall.opts.payload.message_thread_id, '55');
  assert.match(ok.actions[0].message, /group cấu hình/);
});

test('cmd_remind LLM mode sends preview card and rm:ok saves to EVENTS; rm:no cancels', () => {
  const ctx = loadRemindContext({
    scriptProps: {
      REMIND_SS_ID: 'ss-remind-1',
      REMIND_ALLOWED_USERS: '1321470100'
    },
    onFetch(url) {
      if (url.includes('groq.com')) {
        return {
          getResponseCode: () => 200,
          getContentText: () => JSON.stringify({
            choices: [{
              message: {
                content: JSON.stringify({
                  ok: true,
                  error: '',
                  fields: {
                    title: 'Đóng tiền điện',
                    is_lunar: false,
                    day: 10,
                    month: '',
                    year: '',
                    recurrence: 'monthly',
                    start_date: '',
                    remind_offsets: 'D-1;D0',
                    remind_time: '08:00',
                    notes: 'EVN'
                  }
                })
              }
            }]
          })
        };
      }
      return {
        getResponseCode: () => 200,
        getContentText: () => JSON.stringify({ ok: true, result: { message_id: 901 } })
      };
    }
  });

  ctx.handleInput({
    update_type: 'normal_mess',
    from_user: { id: 1321470100 },
    chat_box: { id: 1321470100 },
    message: { id: 20, content: '/remind nhắc đóng tiền điện ngày 10 hàng tháng lúc 8h sáng' }
  });

  // Not yet saved until user clicks Lưu
  assert.equal(ctx.__sheets.EVENTS.rows.length, 1);
  const previewCall = ctx.__fetchCalls.find(c => c.url.includes('/sendMessage') && c.opts.payload.reply_markup);
  assert.ok(previewCall);
  const kb = JSON.parse(previewCall.opts.payload.reply_markup).inline_keyboard[0];
  assert.ok(Buffer.byteLength(kb[0].callback_data, 'utf8') <= 64);
  assert.match(kb[0].callback_data, /^rm:ok:/);

  // Click Save
  ctx.handleInput({
    update_type: 'callback_query',
    from_user: { id: 1321470100 },
    chat_box: { id: 1321470100 },
    message: { id: 901, callback_query: { id: 'cb1', data: kb[0].callback_data } }
  });
  assert.equal(ctx.__sheets.EVENTS.rows.length, 2);
  assert.equal(ctx.__sheets.EVENTS.rows[1][1], 'Đóng tiền điện');
  assert.equal(ctx.__sheets.EVENTS.rows[1][12], 'EVN');
});

test('cmd_remind LLM failure returns error details, prefilled params command, and params guide', () => {
  const ctx = loadRemindContext({
    scriptProps: { REMIND_SS_ID: 'ss-remind-1' },
    onFetch(url) {
      if (url.includes('groq.com')) {
        return {
          getResponseCode: () => 200,
          getContentText: () => JSON.stringify({
            choices: [{
              message: {
                content: JSON.stringify({
                  ok: false,
                  error: 'Chưa rõ ngày/tháng cụ thể cho sự kiện hàng năm.',
                  fields: {
                    title: 'Sinh nhật mẹ',
                    recurrence: 'yearly',
                    is_lunar: true,
                    remind_time: '08:00'
                  }
                })
              }
            }]
          })
        };
      }
      return {
        getResponseCode: () => 200,
        getContentText: () => JSON.stringify({ ok: true, result: { message_id: 902 } })
      };
    }
  });

  ctx.handleInput({
    update_type: 'normal_mess',
    from_user: { id: 1321470100 },
    chat_box: { id: 1321470100 },
    message: { id: 21, content: '/remind sinh nhật mẹ âm lịch hàng năm lúc 8h sáng' }
  });

  const msgCall = ctx.__fetchCalls.find(c => c.url.includes('/sendMessage'));
  assert.ok(msgCall);
  const text = msgCall.opts.payload.text;
  assert.match(text, /Chưa rõ ngày\/tháng/);
  assert.match(text, /Sinh nhật mẹ/);
  assert.match(text, /\/remind title=Sinh nhật mẹ \| rec=yearly \| lunar=true \| day=&lt;ngày&gt; \| month=&lt;tháng&gt;/);
  assert.match(text, /Cách nhập bằng Params/);
});
