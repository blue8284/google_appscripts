const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function loadBot() {
  let now = Date.parse('2031-05-12T01:00:00Z');
  class Clock extends Date {
    constructor(...args) { super(...(args.length ? args : [now])); }
    static now() { return now; }
  }

  class Sheet {
    constructor(rows = []) {
      this.rows = rows;
      this.capacity = 5;
    }
    getParent() { return workbook; }
    getLastRow() { return this.rows.length; }
    getMaxRows() { return this.capacity; }
    insertRowsAfter(_, count) { this.capacity += count; }
    appendRow(values) { this.rows.push(values); }
    getRange(row, col, count = 1, width = 1) {
      const write = (r, c, value) => {
        if (r + 1 > this.capacity) throw new Error('Row outside grid');
        this.rows[r] ||= [];
        this.rows[r][c] = value;
      };
      const read = (r, c) => this.rows[r]?.[c] ?? '';
      return {
        getValues: () => Array.from({ length: count }, (_, r) =>
          Array.from({ length: width }, (_, c) => read(row + r - 1, col + c - 1))),
        getValue: () => read(row - 1, col - 1),
        setValue: value => write(row - 1, col - 1, value),
        setValues: rows => {
          if (this.failBatch) {
            this.failBatch = false;
            throw new Error('Temporary sheet write failure');
          }
          rows.forEach((values, r) => values.forEach((value, c) => write(row + r - 1, col + c - 1, value)));
        },
        clearContent: () => {
          for (let r = 0; r < count; r++) {
            for (let c = 0; c < width; c++) write(row + r - 1, col + c - 1, '');
          }
        }
      };
    }
  }

  const sheets = {
    Tasks: new Sheet([
      ['task_id', 'parent_id', 'title', 'send', 'remind_at', 'done_at', 'telegram_message_id', 'reminder_message_id', 'due_at'],
      ['', '', '', false], ['', '', '', false], ['', '', '', false], ['', '', '', false]
    ]),
    Task_Reminders: new Sheet([['reminder_id', 'task_id', 'remind_at', 'telegram_message_id']]),
    'Chat log': new Sheet()
  };
  const workbook = { getSheetByName: name => sheets[name] || null };
  const props = {
    TASKS_SS_ID: 'sheet', BOT_SS_ID: 'sheet', TASKS_CHAT_ID: '-100123',
    TASKS_THREAD_ID: '45', TASKS_ALLOWED_USERS: '123,456', TASKS_WEBHOOK_SECRET: 'secret'
  };
  const cache = new Map();
  const ai = [], prompts = [], sent = [], edited = [], answers = [];
  const context = vm.createContext({
    Date: Clock, ssId: 'sheet', Logger: { log() {} },
    AI_CONFIG: { DEFAULT_PRIORITY: ['first', 'second'] },
    getSecret: (key, fallback) => props[key] ?? fallback,
    SpreadsheetApp: { openById: () => workbook, flush() {} },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    CacheService: { getScriptCache: () => ({
      get: key => cache.get(key), put: (key, value) => cache.set(key, value), remove: key => cache.delete(key)
    }) },
    Utilities: { formatDate: date => date.toISOString() },
    ContentService: { createTextOutput: value => value },
    callAIWithFallback: prompt => { prompts.push(prompt); return JSON.stringify(ai.shift()); },
    sendInlineKeyboard: (chat, text, keyboard, opts) => {
      const id = sent.length + 800;
      sent.push({ chat, text, keyboard, opts, id });
      return { ok: true, result: { message_id: id } };
    },
    editMessageText: (chat, id, text, keyboard) => { edited.push({ id, text, keyboard }); return { ok: true }; },
    sendText: () => {},
    answerCallbackQuery: (id, opts) => answers.push(opts.text)
  });
  const files = ['my_fx_remind.js', 'routing.js', 'Handler.js', 'telebot_in.js', 'main.js',
    'my_fx_tasks.js', 'my_fx_task_reminders.js', 'my_fx_plan.js'];
  for (const file of files) {
    const source = fs.readFileSync(path.join(__dirname, '../tele-bot-handling', file), 'utf8');
    vm.runInContext(source, context, { filename: file });
  }

  let sequence = 100;
  const chat = { id: -100123, type: 'supergroup' };
  function post(update, authenticated) {
    return context.doPost({
      pathInfo: authenticated ? 'tasks/secret' : '',
      postData: { contents: JSON.stringify(update) }
    });
  }
  function message(text, reply, authenticated = true) {
    post({ message: { text, chat, date: 1, message_id: sequence++, message_thread_id: 45,
      from: { id: 123, first_name: 'User' }, reply_to_message: reply && { message_id: reply.id, text: reply.text } } }, authenticated);
  }
  function click(text, msg, person = 123, authenticated = true) {
    post({ callback_query: { id: String(sequence++), data: text, from: { id: person, first_name: 'User' },
      message: { chat, date: 1, message_id: Number(msg.id), message_thread_id: 45 } } }, authenticated);
  }
  return { context, sheets, ai, prompts, sent, edited, answers, message, click, moveTo: value => { now = Date.parse(value); } };
}

const draftPlan = {
  title: 'Demo <BGA>',
  due_at: '2031-05-12T15:00+07:00',
  steps: [
    { title: 'Chuẩn bị dữ liệu', remind_at: ['2031-05-12T09:00+07:00', '2031-05-12T10:00+07:00'] },
    { title: 'Chạy thử', remind_at: ['2031-05-12T11:00+07:00'] }
  ]
};

test('/plan previews, accepts owner replies and confirms the current revision once after a partial write', () => {
  const bot = loadBot();
  bot.ai.push(draftPlan, { ...draftPlan, title: 'Demo đã chỉnh' });
  bot.message('/plan Chuẩn bị demo BGA', null, false);
  assert.equal(bot.prompts.length, 0);
  bot.message('/plan Chuẩn bị demo BGA');
  const preview = bot.sent[0];
  assert.match(preview.text, /Demo &lt;BGA&gt;/);
  assert.equal(preview.opts.message_thread_id, 45);
  assert.equal(bot.sheets.Task_Reminders.rows.length, 1);

  bot.message('Đổi tên kế hoạch', preview);
  const revised = bot.edited.at(-1);
  assert.equal(revised.id, preview.id);
  assert.match(revised.text, /Demo đã chỉnh/);
  assert.match(bot.prompts.at(-1), /Đổi tên kế hoạch/);
  bot.click('plan:save:1', preview);
  bot.click('plan:save:2', preview, 456);
  assert.equal(bot.sheets.Tasks.rows[1][0], '');

  // If Sheets interrupts the second write, no reminder is active until the task rows exist.
  bot.sheets.Tasks.failBatch = true;
  bot.click('plan:save:2', preview);
  assert.equal(bot.sheets.Task_Reminders.rows.length, 4);
  assert.equal(bot.sheets.Tasks.rows[1][0], '');
  bot.context.processTelegramTasks();
  assert.equal(bot.sent.length, 1);
  bot.click('plan:save:2', preview);
  bot.click('plan:save:2', preview);
  assert.equal(bot.sheets.Tasks.rows.filter(row => row[0]).length, 4);
  assert.equal(bot.sheets.Tasks.rows[1][2], 'Demo đã chỉnh');
  assert.equal(bot.sheets.Task_Reminders.rows.slice(1).filter(row => row[0]).length, 3);
});

test('each step can snooze and complete, suppressing its other reminders', () => {
  const bot = loadBot();
  bot.ai.push(draftPlan);
  bot.message('/plan Lên kế hoạch demo');
  bot.click('plan:save:1', bot.sent[0]);
  bot.context.processTelegramTasks();
  const checklist = bot.sent[1];
  assert.match(checklist.text, /0\/2/);
  bot.moveTo('2031-05-12T02:00:00Z');
  bot.context.processTelegramTasks();
  const reminder = bot.sent[2];
  assert.match(reminder.text, /Chuẩn bị dữ liệu/);
  const snooze = reminder.keyboard[0][1].callback_data;
  bot.click(snooze, reminder, 123, false);
  assert.equal(Number(bot.sheets.Task_Reminders.rows[1][3]), reminder.id);
  bot.click(snooze, reminder);
  assert.equal(bot.sheets.Task_Reminders.rows[1][2].toISOString(), '2031-05-12T03:00:00.000Z');
  assert.equal(bot.sheets.Task_Reminders.rows[1][3], '');
  assert.equal(bot.sheets.Tasks.rows[1][8].toISOString(), '2031-05-12T08:00:00.000Z');
  bot.click(checklist.keyboard[0][0].callback_data, checklist);
  bot.moveTo('2031-05-12T04:00:00Z');
  bot.context.processTelegramTasks();
  assert.equal(bot.sent.length, 4);
  assert.match(bot.sent[3].text, /Chạy thử/);
  bot.click(bot.sent[3].keyboard[0][0].callback_data, bot.sent[3]);
  assert.ok(bot.sheets.Tasks.rows[1][5] instanceof Date);
  assert.ok(bot.edited.some(edit => edit.id === checklist.id && /2\/2/.test(edit.text)));
  bot.context.processTelegramTasks();
  assert.equal(bot.sent.length, 4);
});

test('clarification retains the original request and a cancelled draft schedules nothing', () => {
  const bot = loadBot();
  bot.ai.push({ question: 'Anh muốn nhắc ngày nào?' }, draftPlan);
  bot.message('/plan Lên kế hoạch demo');
  const clarification = bot.sent[0];
  assert.match(clarification.text, /ngày nào/);
  assert.equal(clarification.keyboard.length, 1);
  bot.message('Ngày 12/05/2031', clarification);
  assert.match(bot.prompts.at(-1), /Lên kế hoạch demo/);
  assert.match(bot.prompts.at(-1), /Anh muốn nhắc ngày nào/);
  bot.click('plan:cancel:2', clarification);
  bot.click('plan:save:2', clarification);
  assert.equal(bot.sheets.Task_Reminders.rows.length, 1);
});

test('rejects impossible dates, past alerts and alerts after the deadline', () => {
  const { context } = loadBot();
  const now = new Date('2031-05-12T01:00:00Z');
  assert.throws(() => context.parsePlanDate_('2031-02-30T09:00+07:00'), /không hợp lệ/);
  for (const value of ['2031-05-12T07:00+07:00', '2031-05-12T16:00+07:00']) {
    const invalid = { ...draftPlan, steps: [{ title: 'Demo', remind_at: [value] }] };
    assert.throws(() => context.normalizePlan_(invalid, now), /trong hạn/);
  }
});
