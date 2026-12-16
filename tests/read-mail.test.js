const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function loadReadMailContext(overrides = {}) {
  const propStore = { ...(overrides.scriptProps || {}) };
  const sheets = overrides.sheets || {};
  const fetchCalls = [];
  const removedThreads = [];

  class FakeSheet {
    constructor(name, rows = []) {
      this.name = name;
      this.rows = rows.map(r => [...r]);
    }
    getLastRow() {
      return this.rows.length;
    }
    getRange(r, c, numRows, numCols) {
      const self = this;
      if (typeof r === 'string') {
        // e.g. 'A2:A' or 'E2:E'
        const colLetter = r[0];
        const colIdx = colLetter.charCodeAt(0) - 65;
        return {
          getValues: () => self.rows.slice(1).map(row => [row[colIdx] ?? ''])
        };
      }
      return {
        getValues: () => {
          const out = [];
          for (let i = 0; i < numRows; i++) {
            const row = self.rows[r - 1 + i] || [];
            const slice = [];
            for (let j = 0; j < numCols; j++) slice.push(row[c - 1 + j] ?? '');
            out.push(slice);
          }
          return out;
        }
      };
    }
    getDataRange() {
      return { getValues: () => this.rows.map(r => [...r]) };
    }
    appendRow(row) {
      this.rows.push([...row]);
    }
  }

  const fakeSs = {
    getSheetByName(name) {
      if (!sheets[name]) return null;
      if (!(sheets[name] instanceof FakeSheet)) {
        sheets[name] = new FakeSheet(name, sheets[name]);
      }
      return sheets[name];
    }
  };

  const labels = {};
  const ctx = {
    console,
    Logger: { log: () => {} },
    Date,
    Set,
    Array,
    Object,
    JSON,
    Error,
    encodeURIComponent,
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: k => (k in propStore ? propStore[k] : null)
      })
    },
    UrlFetchApp: {
      fetch(url, opts) {
        fetchCalls.push({ url, opts });
        if (overrides.urlFetch) return overrides.urlFetch(url, opts, fetchCalls);
        return {
          getResponseCode: () => 200,
          getContentText: () => JSON.stringify({ ok: true, result: { message_id: 900 + fetchCalls.length } })
        };
      }
    },
    SpreadsheetApp: {
      openById: () => fakeSs
    },
    GmailApp: {
      getUserLabelByName: name => labels[name] || null,
      createLabel: name => (labels[name] = { name }),
      search: overrides.gmailSearch || (() => []),
      getMessageById: overrides.getMessageById || (() => null),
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
    __fetchCalls: fetchCalls,
    __removedThreads: removedThreads,
    __fakeSs: fakeSs
  };

  vm.createContext(ctx);
  const files = [
    'config.js',
    'secrets.example.js',
    'routes.js',
    'telegram.js',
    'sheet_mapping.js',
    'fx_handlers.js',
    'main.js'
  ];
  const baseDir = path.join(__dirname, '..', 'read-mail');
  for (const f of files) {
    vm.runInContext(fs.readFileSync(path.join(baseDir, f), 'utf8'), ctx, { filename: f });
  }
  return ctx;
}

test('getSecret prioritizes ScriptProperties over SECRETS and handles fallbacks', () => {
  const ctx = loadReadMailContext({ scriptProps: { TELEGRAM_BOT_TOKEN: 'override-token' } });
  assert.equal(ctx.getSecret('TELEGRAM_BOT_TOKEN'), 'override-token');
  assert.equal(ctx.getSecret('MAIL_SS_ID'), 'YOUR_SPREADSHEET_ID');
  assert.equal(ctx.getSecret('NON_EXISTENT', 'fb'), 'fb');
  assert.throws(() => ctx.getSecret('NON_EXISTENT'), /Missing secret/);
});

test('ROUTES + FX.replace matches vpbCashback and bgaYourTurn', () => {
  const ctx = loadReadMailContext();
  const msg = {
    getFrom: () => 'i2bservices@vpb.com.vn',
    getSubject: () => 'Sao kê hoàn tiền thẻ tháng 11',
    getPlainBody: () => 'We congratulate you on 150,000 VND cashback from 01/10/2026 to 31/10/2026.',
  };
  const route = ctx.findRoute(msg);
  assert.equal(route.name, 'vpbCashback');
  ctx.runRoute(route, msg, ctx.__fakeSs);
  assert.equal(ctx.__fetchCalls.length, 1);
  assert.match(decodeURIComponent(ctx.__fetchCalls[0].url), /150,000 VND/);
  assert.match(decodeURIComponent(ctx.__fetchCalls[0].url), /01\/10\/2026 - 31\/10\/2026/);
});

test('FX.vcbDebit sends Telegram alert and appends row with tgMsgId', () => {
  const ctx = loadReadMailContext({
    sheets: {
      Statistic: [
        ['PayTo', 'Alias', 'Category'],
        ['123456789', 'Shop', 'Ăn uống']
      ],
      Debit: [['Date', 'Type']]
    }
  });
  const msg = {
    getFrom: () => 'VCBDigibank@info.vietcombank.com.vn',
    getSubject: () => 'Biên lai chuyển tiền',
    getDate: () => new Date('2026-11-27T10:00:00Z'),
    getId: () => 'msg-1',
    isUnread: () => true,
    getPlainBody: () => [
      'Debit Account: 0011223344',
      '*Amount* 250,000',
      'Trans Date Time* 10:15 27/11/2026',
      'Credit Account: 123456789',
      'Beneficiary Name: NGUYEN VAN A',
      'Details of Payment: tra tien com'
    ].join('\n')
  };
  const route = ctx.findRoute(msg);
  ctx.runRoute(route, msg, ctx.__fakeSs);
  const debitSheet = ctx.__fakeSs.getSheetByName('Debit');
  assert.equal(debitSheet.rows.length, 2);
  assert.equal(debitSheet.rows[1][3], -250000);
  assert.equal(debitSheet.rows[1][11], 901);
});

test('FX.bgaEnd generates rich HTML table', () => {
  const ctx = loadReadMailContext();
  const msg = {
    getFrom: () => 'noreply@boardgamearena.com',
    getSubject: () => '[Board Game Arena] Harmonies #916388997: End of game. blue8284 wins!',
    getPlainBody: () => '#1 - blue8284 - 112\n#2 - alice - 98'
  };
  const route = ctx.findRoute(msg);
  ctx.runRoute(route, msg, ctx.__fakeSs);
  assert.equal(ctx.__fetchCalls.length, 1);
  const body = JSON.parse(ctx.__fetchCalls[0].opts.payload);
  assert.match(body.rich_message.html, /VICTORY \| Harmonies/);
  assert.match(body.rich_message.html, /<table bordered striped>/);
});

test('cleanupAutoKillSenders removes only exact matching senders', () => {
  const makeThread = (id, from) => ({
    getId: () => id,
    getMessages: () => [{ getFrom: () => from }],
    markRead: () => {},
    addLabel: () => {}
  });
  const ctx = loadReadMailContext({
    sheets: {
      AutoKill_Senders: [
        ['email', 'sender_name', 'added_at', 'source'],
        ['spam@promo.com', 'Spam', '2026-11-27', 'tg_callback']
      ]
    },
    gmailSearch: (query) => {
      if (query.includes('from:spam@promo.com')) {
        return [
          makeThread('t-spam', 'Promo <SPAM@promo.com>'),
          makeThread('t-other', 'Other <not-spam@promo.com>')
        ];
      }
      return [];
    }
  });
  ctx.mainGmailProcessor();
  assert.deepEqual(ctx.__removedThreads, [{ userId: 'me', threadId: 't-spam' }]);
});

test('buildVietQrPayload builds valid EMVCo NAPAS 247 string with CRC16', () => {
  const ctx = loadReadMailContext();
  const payload = ctx.buildVietQrPayload('970407', '19025450906046', '1000000', 'MPX 005 01 Payment fee in 12 2026');
  assert.equal(
    payload,
    '00020101021238580010A000000727012800069704070114190254509060460208QRIBFTTA5303704540710000005802VN62370833MPX 005 01 Payment fee in 12 20266304509C'
  );
  assert.equal(ctx.crc16Ccitt('123456789'), '29B1');
});

test('FX.bqlFee sends PNG QR via sendPhoto, records sheet, and skips duplicate period', () => {
  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = ('0' + (now.getMonth() + 1)).slice(-2);
  const ctx = loadReadMailContext({
    sheets: {
      'Apartment management fee': [['Period', 'Amount']]
    }
  });
  const msg = {
    getFrom: () => 'floramizuki-mp9-x-bql@vn.anabuki-g.com',
    getSubject: () => `THÔNG BÁO PHÍ THÁNG ${mm}/${yyyy}`,
    getPlainBody: () => 'I. ... II. ...\nIII. TỔNG CỘNG/ TOTAL (I + II): 1.250.000 VND'
  };
  const route = ctx.findRoute(msg);
  assert.equal(route.name, 'bqlFee');
  ctx.runRoute(route, msg, ctx.__fakeSs);

  const feeSheet = ctx.__fakeSs.getSheetByName('Apartment management fee');
  assert.equal(feeSheet.rows.length, 2);
  assert.deepEqual(feeSheet.rows[1], [`${yyyy}-${mm}-01`, '1250000']);

  assert.equal(ctx.__fetchCalls.length, 1);
  assert.match(ctx.__fetchCalls[0].url, /\/sendPhoto$/);
  const body = JSON.parse(ctx.__fetchCalls[0].opts.payload);
  assert.equal(body.message_thread_id, 1);
  assert.match(body.photo, /^https:\/\/quickchart\.io\/qr\?format=png&size=500&margin=2&text=/);
  assert.match(body.caption, /1,250,000 VND/);
  assert.match(body.caption, new RegExp(`MPX 005 01 Payment fee in ${mm} ${yyyy}`));

  // Duplicate period should be ignored
  ctx.runRoute(route, msg, ctx.__fakeSs);
  assert.equal(feeSheet.rows.length, 2);
  assert.equal(ctx.__fetchCalls.length, 1);
});

test('sendPhoto falls back to sendText when /sendPhoto and blob fetch fail', () => {
  const ctx = loadReadMailContext({
    urlFetch: (url) => {
      if (url.includes('/sendPhoto') || url.includes('quickchart.io')) {
        return { getResponseCode: () => 500, getContentText: () => 'error' };
      }
      return {
        getResponseCode: () => 200,
        getContentText: () => JSON.stringify({ ok: true, result: { message_id: 999 } })
      };
    }
  });
  const msgId = ctx.sendPhoto('chat-1', 'https://quickchart.io/qr?text=abc', 'cap', '1', 'fallback link');
  assert.equal(msgId, 999);
  const sendMsgCall = ctx.__fetchCalls.find(c => c.url.includes('/sendMessage'));
  assert.ok(sendMsgCall);
  assert.match(decodeURIComponent(sendMsgCall.url), /fallback link/);
});
