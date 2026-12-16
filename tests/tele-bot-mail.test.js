const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function loadTeleBotContext(overrides = {}) {
  const propStore = { ...(overrides.scriptProps || {}) };
  const cacheStore = {};
  const fetchCalls = [];
  const removedThreads = [];
  const mailThreads = overrides.mailThreads || [];

  class FakeSheet {
    constructor(name, rows = []) {
      this.name = name;
      this.rows = rows.map(r => [...r]);
    }
    getLastRow() {
      return this.rows.length;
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
        setValue(val) {
          if (!self.rows[r - 1]) self.rows[r - 1] = [];
          self.rows[r - 1][c - 1] = val;
        }
      };
    }
    appendRow(row) {
      this.rows.push([...row]);
    }
  }

  const sheets = {
    'Chat log': new FakeSheet('Chat log', [['ts']]),
    ...(overrides.sheets || {})
  };
  for (const [k, v] of Object.entries(sheets)) {
    if (!(v instanceof FakeSheet)) sheets[k] = new FakeSheet(k, v);
  }

  const fakeSs = {
    getSheetByName: name => sheets[name] || null,
    insertSheet: name => (sheets[name] = new FakeSheet(name, []))
  };

  const labels = {};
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
      formatDate: (d, tz, fmt) => {
        if (fmt === 'yyyyMMdd_HHmm') return '20261127_1845';
        return '2026-11-27 18:45:00';
      },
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
      openById: () => fakeSs
    },
    GmailApp: {
      getUserLabelByName: name => labels[name] || null,
      createLabel: name => (labels[name] = { name }),
      search: (q, start, max) => mailThreads.slice(start, start + max),
      getThreadById: id => mailThreads.find(t => t.getId() === id) || null
    },
    Gmail: {
      Users: {
        Threads: {
          remove(userId, threadId) {
            removedThreads.push({ userId, threadId });
          }
        }
      }
    },
    UrlFetchApp: {
      fetch(url, opts) {
        fetchCalls.push({ url, opts });
        if (overrides.onFetch) return overrides.onFetch(url, opts, fetchCalls.length);
        return {
          getResponseCode: () => 200,
          getContentText: () => JSON.stringify({ ok: true, result: { message_id: 500 + fetchCalls.length } })
        };
      }
    },
    __fetchCalls: fetchCalls,
    __removedThreads: removedThreads,
    __sheets: sheets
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
    'my_fx_update_cate.js',
    'my_fx_mail.js',
    'main.js'
  ];
  const baseDir = path.join(__dirname, '..', 'tele-bot-handling');
  for (const f of files) {
    vm.runInContext(fs.readFileSync(path.join(baseDir, f), 'utf8'), ctx, { filename: f });
  }
  return ctx;
}

function makeFakeThread(id, { from, subject, body, date = new Date('2026-11-27T10:00:00Z') }) {
  let read = false;
  const appliedLabels = [];
  return {
    getId: () => id,
    markRead: () => { read = true; },
    isRead: () => read,
    addLabel: lbl => appliedLabels.push(lbl.name),
    getAppliedLabels: () => appliedLabels,
    getMessages: () => [{
      getFrom: () => from,
      getSubject: () => subject,
      getPlainBody: () => body,
      getDate: () => date
    }]
  };
}

test('resolveMailTarget respects MAIL_OUTPUT_CHAT_ID and MAIL_OUTPUT_THREAD_ID', () => {
  const ctx = loadTeleBotContext({
    scriptProps: { MAIL_OUTPUT_CHAT_ID: '-100999', MAIL_OUTPUT_THREAD_ID: '42' }
  });
  const target = ctx.resolveMailTarget({ chat_box: { id: 1321470100 } });
  assert.equal(target.chatId, '-100999');
  assert.equal(target.threadId, '42');
  assert.equal(target.isExternal, true);

  const ctxLocal = loadTeleBotContext();
  const same = ctxLocal.resolveMailTarget({ chat_box: { id: -100111, thread_id: 7 } });
  assert.equal(same.chatId, '-100111');
  assert.equal(same.threadId, '7');
  assert.equal(same.isExternal, false);
});

test('cmd_mail filters AutoKill, groups by sender, uses AI + fallback, labels TriageSent, and enforces 64B callback_data', () => {
  const tKill = makeFakeThread('th-kill', { from: 'Ads <ads@junk.com>', subject: 'Sale 90%', body: 'Buy now' });
  const t1 = makeFakeThread('th-1', { from: '"GitHub" <noreply@github.com>', subject: '[PR] Fix bug <1>', body: 'Merged PR & deployed.' });
  const t2 = makeFakeThread('th-2', { from: 'GitHub <noreply@github.com>', subject: '[Issue] New comment', body: 'Someone commented.' });
  const t3 = makeFakeThread('th-3', { from: 'billing@cloud.io', subject: 'Invoice #10', body: 'Amount: $20' });

  const ctx = loadTeleBotContext({
    mailThreads: [tKill, t1, t2, t3],
    sheets: {
      AutoKill_Senders: [['email', 'sender_name', 'added_at', 'source'], ['ads@junk.com', 'Ads', '2026-11-27', 'tg_callback']]
    },
    onFetch(url) {
      if (url.includes('groq.com')) {
        return {
          getResponseCode: () => 200,
          getContentText: () => JSON.stringify({
            choices: [{
              message: {
                content: JSON.stringify([
                  { idx: 0, category: 'Công việc', summary: '2 thông báo PR và Issue trên GitHub.', suggest_route: false },
                  { idx: 1, category: 'Tài chính/Hóa đơn', summary: 'Hóa đơn cloud tháng này $20.', suggest_route: true }
                ])
              }
            }]
          })
        };
      }
      return {
        getResponseCode: () => 200,
        getContentText: () => JSON.stringify({ ok: true, result: { message_id: 777 } })
      };
    }
  });

  const res = ctx.handleInput({
    update_type: 'normal_mess',
    from_user: { id: 1321470100 },
    chat_box: { id: 1321470100 },
    message: { id: 10, content: '/mail' }
  });

  assert.equal(res.actions.length, 0);
  // 1. AutoKill thread permanently deleted immediately
  assert.deepEqual(ctx.__removedThreads, [{ userId: 'me', threadId: 'th-kill' }]);
  // 2. Sent 2 sender cards + 1 summary card = 3 Telegram calls (plus 1 Groq call)
  const tgCalls = ctx.__fetchCalls.filter(c => c.url.includes('api.telegram.org'));
  assert.equal(tgCalls.length, 3);
  assert.match(tgCalls[0].opts.payload.text, /Fix bug &lt;1&gt;/);
  assert.match(tgCalls[1].opts.payload.text, /Gợi ý: có thể thêm vào ROUTES/);
  // Verify callback_data <= 64 bytes
  for (const call of tgCalls) {
    const kb = JSON.parse(call.opts.payload.reply_markup).inline_keyboard;
    for (const row of kb) {
      for (const btn of row) {
        assert.ok(Buffer.byteLength(btn.callback_data, 'utf8') <= 64, btn.callback_data);
      }
    }
  }
  // 3. TriageSent label attached, Mail_Triage has 2 data rows
  assert.deepEqual(t1.getAppliedLabels(), ['TriageSent']);
  assert.deepEqual(t2.getAppliedLabels(), ['TriageSent']);
  assert.deepEqual(t3.getAppliedLabels(), ['TriageSent']);
  assert.equal(ctx.__sheets.Mail_Triage.rows.length, 3);

  // 4. Repeat /mail with same message.id is deduplicated
  const beforeCount = ctx.__fetchCalls.length;
  ctx.handleInput({
    update_type: 'normal_mess',
    from_user: { id: 1321470100 },
    chat_box: { id: 1321470100 },
    message: { id: 10, content: '/mail' }
  });
  assert.equal(ctx.__fetchCalls.length, beforeCount);
});

test('cmd_cb_mail handles Read (Rich HTML & .md fallback), Kill, Auto-Kill, and Mark all as read', () => {
  const shortThread = makeFakeThread('th-short', {
    from: 'Alice <alice@example.com>',
    subject: 'Short <hello>',
    body: 'Line 1 & Line 2'
  });
  const longThread = makeFakeThread('th-long', {
    from: 'Report <report@example.com>',
    subject: 'Long report',
    body: 'A'.repeat(4000)
  });
  const killThread = makeFakeThread('th-kill-btn', {
    from: 'Promo <promo@example.com>',
    subject: 'Buy',
    body: 'Spam'
  });
  const akThread = makeFakeThread('th-ak-btn', {
    from: 'Spammer <spam@example.com>',
    subject: 'Spam forever',
    body: 'Spam'
  });
  const markThread = makeFakeThread('th-mark-btn', {
    from: 'News <news@example.com>',
    subject: 'Weekly digest',
    body: 'News'
  });

  const ctx = loadTeleBotContext({
    mailThreads: [shortThread, longThread, killThread, akThread, markThread],
    sheets: {
      Mail_Triage: [
        ['batch_id', 'group_idx', 'created_at', 'sender_email', 'sender_name', 'thread_ids_json', 'subjects_json', 'category', 'summary', 'status', 'tg_msg_id'],
        ['b1', 0, '2026-11-27', 'alice@example.com', 'Alice', '["th-short"]', '["Short"]', 'Work', 'Hi', 'PENDING', 101],
        ['b1', 1, '2026-11-27', 'report@example.com', 'Report', '["th-long"]', '["Long"]', 'Work', 'Long', 'PENDING', 102],
        ['b1', 2, '2026-11-27', 'promo@example.com', 'Promo', '["th-kill-btn"]', '["Buy"]', 'Ads', 'Buy', 'PENDING', 103],
        ['b1', 3, '2026-11-27', 'spam@example.com', 'Spammer', '["th-ak-btn"]', '["Spam"]', 'Ads', 'Spam', 'PENDING', 104],
        ['b1', 4, '2026-11-27', 'news@example.com', 'News', '["th-mark-btn"]', '["Weekly"]', 'News', 'News', 'PENDING', 105]
      ]
    }
  });

  const mkCb = (cbData, msgId) => ({
    update_type: 'callback_query',
    from_user: { id: 1321470100 },
    chat_box: { id: -1002057319646, thread_id: 99 },
    message: { id: msgId, callback_query: { id: 'cb-' + msgId, data: cbData } }
  });

  // 1. Read short -> sendRichMessage + markRead
  ctx.handleInput(mkCb('ml:r:b1:0', 101));
  assert.equal(shortThread.isRead(), true);
  assert.equal(ctx.__sheets.Mail_Triage.rows[1][9], 'READ');
  const richCall = ctx.__fetchCalls.find(c => c.url.includes('/sendRichMessage'));
  assert.ok(richCall);
  assert.match(JSON.parse(richCall.opts.payload).rich_message.html, /<details><summary>Short &lt;hello&gt;/);

  // 2. Read long -> sendDocument (.md) + markRead
  ctx.handleInput(mkCb('ml:r:b1:1', 102));
  assert.equal(longThread.isRead(), true);
  assert.equal(ctx.__sheets.Mail_Triage.rows[2][9], 'READ');
  const docCall = ctx.__fetchCalls.find(c => c.url.includes('/sendDocument'));
  assert.ok(docCall);
  assert.match(docCall.opts.payload.document.name, /\.md$/);
  assert.equal(docCall.opts.payload.document.contentType, 'text/markdown');

  // 3. Kill -> permanent delete + KILLED + editMessageText clearing buttons
  ctx.handleInput(mkCb('ml:k:b1:2', 103));
  assert.equal(ctx.__sheets.Mail_Triage.rows[3][9], 'KILLED');
  assert.ok(ctx.__removedThreads.some(x => x.threadId === 'th-kill-btn'));

  // 4. Auto-Kill -> added to AutoKill_Senders + permanent delete + AUTOKILLED
  ctx.handleInput(mkCb('ml:ak:b1:3', 104));
  assert.equal(ctx.__sheets.Mail_Triage.rows[4][9], 'AUTOKILLED');
  assert.ok(ctx.__removedThreads.some(x => x.threadId === 'th-ak-btn'));
  assert.equal(ctx.__sheets.AutoKill_Senders.rows[1][0], 'spam@example.com');

  // 5. Mark all as read -> marks remaining PENDING row (b1:4)
  ctx.handleInput(mkCb('ml:ma:b1', 106));
  assert.equal(markThread.isRead(), true);
  assert.equal(ctx.__sheets.Mail_Triage.rows[5][9], 'MARKED_READ');
});

test('doPost catch returns ok early without running handleInput on undefined data', () => {
  const ctx = loadTeleBotContext();
  const out = ctx.doPost({ postData: { contents: '{bad-json' } });
  assert.equal(out.output, 'ok');
  assert.ok(ctx.__fetchCalls.some(c => c.opts && c.opts.payload && String(c.opts.payload.text).includes('Error caught')));
});

test('cmd_mail(undefined) returns safely and test_mail_scan() runs cleanly', () => {
  const ctx = loadTeleBotContext();
  const emptyRes = ctx.cmd_mail();
  assert.equal(Array.isArray(emptyRes.actions) && emptyRes.actions.length, 0);

  const scanRes = ctx.test_mail_scan();
  assert.equal(Array.isArray(scanRes.actions) && scanRes.actions.length, 0);
  assert.ok(ctx.__fetchCalls.some(c => c.url.includes('/sendMessage')));
});
