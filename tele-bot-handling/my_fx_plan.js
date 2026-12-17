const PLAN_DRAFT_TTL = 3600;
const PLAN_MAX_TASKS = 8;
const PLAN_MAX_REMINDERS = 3;
const PLAN_TIME_ZONE = 'Asia/Ho_Chi_Minh';

function planDraftKey_(chatId, messageId) {
  return 'plan:' + chatId + ':' + messageId;
}

function planReply_(data, text) {
  sendText(data.chat_box.id, text, data.message.id, data.chat_box.thread_id);
  return { actions: [] };
}

function parsePlanDate_(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}\+07:00$/.test(value)) {
    throw new Error('Ngày giờ chưa đúng định dạng.');
  }
  const date = new Date(value);
  if (isNaN(date.getTime()) || new Date(date.getTime() + 7 * 3600000).toISOString().slice(0, 16) !== value.slice(0, 16)) {
    throw new Error('Ngày giờ không hợp lệ.');
  }
  return date;
}

function normalizePlan_(value, now) {
  if (!value || typeof value !== 'object') throw new Error('AI chưa tạo được kế hoạch.');
  if (typeof value.question === 'string' && value.question.trim()) {
    return { question: Array.from(value.question.trim()).slice(0, 240).join('') };
  }
  function title(text) {
    if (typeof text !== 'string' || !text.trim() || Array.from(text.trim()).length > 100) {
      throw new Error('Tiêu đề phải dài từ 1 đến 100 ký tự.');
    }
    return text.trim().replace(/\s+/g, ' ');
  }
  if (!Array.isArray(value.steps) || !value.steps.length || value.steps.length > PLAN_MAX_TASKS) {
    throw new Error('Kế hoạch cần từ 1 đến ' + PLAN_MAX_TASKS + ' bước.');
  }
  const dueAt = value.due_at === null ? null : parsePlanDate_(value.due_at);
  if (dueAt && dueAt <= now) throw new Error('Hạn chót cần nằm trong tương lai.');
  const steps = value.steps.map(step => {
    if (!step || !Array.isArray(step.remind_at) || step.remind_at.length > PLAN_MAX_REMINDERS) {
      throw new Error('Mỗi bước có thể có tối đa ' + PLAN_MAX_REMINDERS + ' giờ nhắc.');
    }
    const reminders = Array.from(new Set(step.remind_at.map(value => {
      const date = parsePlanDate_(value);
      if (date <= now || (dueAt && date > dueAt)) throw new Error('Giờ nhắc cần ở tương lai và trong hạn.');
      return value;
    }))).sort();
    return { title: title(step.title), remind_at: reminders };
  });
  return { title: title(value.title), due_at: value.due_at, steps };
}

function generatePlan_(request, previous, now) {
  const prompt = [
    'Giờ hiện tại: ' + Utilities.formatDate(now, PLAN_TIME_ZONE, "yyyy-MM-dd'T'HH:mmXXX") + ' (giờ Việt Nam).',
    'Trả một JSON object theo một trong hai dạng:',
    '{"question":"Một câu hỏi ngắn bằng tiếng Việt nếu thiếu mốc hoặc khung giờ ảnh hưởng đến lịch."}',
    '{"title":"Tiêu đề", "due_at":null, "steps":[{"title":"Bước thực hiện", "remind_at":["2027-05-12T09:00+07:00"]}]}',
    'due_at là null nếu người dùng chưa đặt hạn, hoặc chuỗi ngày giờ đầy đủ yyyy-MM-ddTHH:mm+07:00.',
    'Tối đa ' + PLAN_MAX_TASKS + ' bước, mỗi bước tối đa ' + PLAN_MAX_REMINDERS + ' giờ nhắc, dùng [] cho bước không nhắc.',
    'Tiêu đề tối đa 100 ký tự. Chỉ chọn giờ nhắc ở tương lai, trước hoặc đúng hạn, theo khung giờ người dùng.',
    'Nếu có bản nháp, chỉ sửa phần người dùng yêu cầu. Nếu đang làm rõ thông tin, kết hợp câu trả lời với yêu cầu ban đầu.',
    'Yêu cầu ban đầu: ' + JSON.stringify(previous ? previous.original : request),
    'Kế hoạch gần nhất: ' + JSON.stringify(previous ? previous.lastPlan : null),
    'Câu hỏi đang chờ: ' + JSON.stringify(previous ? previous.plan.question || '' : ''),
    'Các câu trả lời hoặc chỉnh sửa gần đây: ' + JSON.stringify(previous ? previous.replies : []),
    'Chỉnh sửa hoặc câu trả lời mới: ' + JSON.stringify(previous ? request : '')
  ].join('\n');
  const models = AI_CONFIG.DEFAULT_PRIORITY;
  const skill = { model_key: models[0], fallback_model: models[1], temperature: 0.2, max_tokens: 2200 };
  const raw = callAIWithFallback(prompt, skill, 'Bạn lập checklist nhắc việc bằng tiếng Việt. Chỉ trả đúng JSON, không dùng Markdown.');
  const json = String(raw || '').trim().replace(/^\x60\x60\x60(?:json)?\s*|\s*\x60\x60\x60$/gi, '');
  return normalizePlan_(JSON.parse(json), now);
}

function formatPlan_(draft) {
  const plan = draft.plan;
  const lines = [PLAN_PREVIEW_HEADING];
  const keyboard = [];
  const callbackData = action => 'plan:' + action + ':' + draft.revision;
  if (plan.question) {
    lines.push(rmEsc_(plan.question), '', 'Reply tin nhắn này để bổ sung thông tin.');
  } else {
    const displayDate = value => Utilities.formatDate(parsePlanDate_(value), PLAN_TIME_ZONE, 'dd/MM/yyyy HH:mm');
    lines.push('<b>' + rmEsc_(plan.title) + '</b>', 'Giờ Việt Nam (UTC+7)');
    if (plan.due_at) lines.push('Hạn chót · ' + displayDate(plan.due_at));
    let count = 0;
    plan.steps.forEach(step => {
      count += step.remind_at.length;
      lines.push('• ' + rmEsc_(step.title));
      if (step.remind_at.length) lines.push('   ⏰ ' + step.remind_at.map(displayDate).join(' · '));
    });
    lines.push('', 'Reply tin nhắn này để chỉnh kế hoạch.');
    keyboard.push([{ text: count ? '✅ Tạo ' + count + ' nhắc việc' : '✅ Tạo checklist', callback_data: callbackData('save') }]);
  }
  keyboard.push([{ text: 'Hủy', callback_data: callbackData('cancel') }]);
  return { text: lines.join('\n'), keyboard };
}

function cmd_plan(data) {
  if (!isTaskUser_(data) || !isTaskTopic_(data)) return { actions: [] };
  const request = data.message.content.replace(/^\/plan(?:@\w+)?\s*/i, '').trim();
  if (!request) {
    return planReply_(data, 'Ví dụ /plan Chuẩn bị demo BGA thứ Sáu lúc 15h, chia bước và nhắc tôi buổi sáng.');
  }
  if (request.length > 2000) return planReply_(data, 'Anh rút yêu cầu xuống tối đa 2.000 ký tự nhé.');

  const cache = CacheService.getScriptCache();
  const seen = 'plancmd:' + data.chat_box.id + ':' + data.message.id;
  if (cache.get(seen)) return { actions: [] };
  cache.put(seen, '1', 120);
  try {
    const plan = generatePlan_(request, null, new Date());
    const draft = {
      owner: String(data.from_user.id), original: request, plan, revision: 1,
      lastPlan: plan.question ? null : plan, replies: []
    };
    const preview = formatPlan_(draft);
    const result = sendInlineKeyboard(data.chat_box.id, preview.text, preview.keyboard, {
      reply_to_message_id: data.message.id,
      message_thread_id: data.chat_box.thread_id
    });
    if (!result || !result.ok || !result.result || !result.result.message_id) {
      throw new Error('Không gửi được bản nháp Telegram.');
    }
    cache.put(planDraftKey_(data.chat_box.id, result.result.message_id), JSON.stringify(draft), PLAN_DRAFT_TTL);
  } catch (err) {
    return planReply_(data, 'Chưa tạo được bản nháp. Anh thử lại với mục tiêu và mốc thời gian cụ thể nhé.');
  }
  return { actions: [] };
}

function cmd_planReply(data) {
  if (!isTaskUser_(data) || !isTaskTopic_(data)) return { actions: [] };
  const text = data.message.content.trim();
  if (text.length > 2000) return planReply_(data, 'Anh rút nội dung chỉnh sửa xuống tối đa 2.000 ký tự nhé.');
  const cache = CacheService.getScriptCache();
  const key = planDraftKey_(data.chat_box.id, data.parent_mess.id);
  const raw = cache.get(key);
  if (!raw) return planReply_(data, 'Bản nháp đã hết hạn hoặc đã được xử lý. Anh dùng /plan để tạo bản mới.');
  const draft = JSON.parse(raw);
  if (draft.owner !== String(data.from_user.id)) return { actions: [] };
  if (draft.lastEditMessage === data.message.id) return { actions: [] };
  let plan;
  try {
    plan = generatePlan_(text, draft, new Date());
  } catch (err) {
    return planReply_(data, 'Chưa sửa được bản nháp. Anh thử nêu rõ bước cần thay đổi và giờ mới nhé.');
  }

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return planReply_(data, 'Bot đang bận. Anh reply lại sau vài giây nhé.');
  try {
    const current = cache.get(key);
    if (current !== raw) {
      return planReply_(data, 'Bản nháp vừa thay đổi. Anh xem lại rồi reply nếu còn cần chỉnh.');
    }
    const updated = Object.assign({}, draft, {
      plan, revision: draft.revision + 1, lastEditMessage: data.message.id,
      lastPlan: plan.question ? draft.lastPlan : plan, replies: draft.replies.concat(text).slice(-5)
    });
    const preview = formatPlan_(updated);
    const result = editMessageText(data.chat_box.id, data.parent_mess.id, preview.text, preview.keyboard);
    if (!result || !result.ok) return planReply_(data, 'Chưa cập nhật được tin nhắn. Anh reply lại để thử nhé.');
    cache.put(key, JSON.stringify(updated), PLAN_DRAFT_TTL);
  } finally {
    lock.releaseLock();
  }
  return { actions: [] };
}

function cmd_cb_plan(data) {
  const callback = data.message.callback_query;
  const match = /^plan:(save|cancel):(\d+)$/.exec(callback.data);
  if (!match || !isTaskUser_(data) || !isTaskTopic_(data)) {
    answerCallbackQuery(callback.id, { text: 'Bạn chưa có quyền thao tác với kế hoạch này.' });
    return { actions: [] };
  }
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) {
    answerCallbackQuery(callback.id, { text: 'Bot đang bận. Anh thử bấm lại nhé.' });
    return { actions: [] };
  }
  try {
    const cache = CacheService.getScriptCache();
    const key = planDraftKey_(data.chat_box.id, data.message.id);
    const raw = cache.get(key);
    const draft = raw && JSON.parse(raw);
    if (!draft || draft.owner !== String(data.from_user.id) || String(draft.revision) !== match[2]) {
      answerCallbackQuery(callback.id, { text: 'Bản nháp đã đổi, hết hạn hoặc thuộc người khác.' });
      return { actions: [] };
    }
    if (match[1] === 'cancel') {
      cache.remove(key);
      answerCallbackQuery(callback.id, { text: 'Đã hủy.' });
      editMessageText(data.chat_box.id, data.message.id, 'Đã hủy bản nháp kế hoạch.', []);
      return { actions: [] };
    }
    if (draft.plan.question) {
      answerCallbackQuery(callback.id, { text: 'Anh reply để bổ sung thông tin trước nhé.' });
      return { actions: [] };
    }
    answerCallbackQuery(callback.id, { text: 'Đang lưu kế hoạch…' });
    try {
      saveTaskPlan_(draft.plan, data.chat_box.id, data.message.id);
    } catch (err) {
      return planReply_(data, 'Chưa lưu được kế hoạch. ' + rmEsc_(err.message));
    }
    cache.remove(key);
    editMessageText(data.chat_box.id, data.message.id, '✅ Đã lưu kế hoạch <b>' + rmEsc_(draft.plan.title) +
      '</b>. Bot sẽ gửi checklist vào lần chạy tiếp theo.', []);
  } finally {
    lock.releaseLock();
  }
  return { actions: [] };
}

function saveTaskPlan_(plan, chatId, messageId) {
  const sheet = taskSheet_();
  const tasks = readTasks_(sheet);
  const id = 'p' + String(chatId).replace(/^-/, 'g') + '_' + messageId;
  if (tasks.has(id)) return;
  const now = new Date();
  // Kiểm tra lại giờ vì bản nháp có thể đã nằm chờ trước khi bấm Lưu.
  normalizePlan_(plan, now);
  if (sheet.getRange(1, 9).getValue() !== 'due_at') throw new Error('Chạy lại initializeTasksSheet để nâng cấp tab Tasks.');
  const schedules = taskRemindersSheet_(sheet.getParent(), true);
  const existing = readTaskReminders_(schedules);
  const oldRows = existing.filter(reminder => reminder.id.startsWith(id + '_'));
  const pending = [];
  const safeTitle = value => /^[=']/.test(value) ? "'" + value : value;
  const rows = [[id, '', safeTitle(plan.title), true, '', '', '', '', plan.due_at ? parsePlanDate_(plan.due_at) : '']];
  plan.steps.forEach((step, index) => {
    const taskId = id + '_' + (index + 1);
    rows.push([taskId, id, safeTitle(step.title), false, '', '', '', '', '']);
    step.remind_at.forEach((value, position) => {
      pending.push([taskId + '_' + (position + 1), taskId, parsePlanDate_(value), '']);
    });
  });
  // Ghi lịch trước. Worker bỏ qua lịch chưa có dòng task, kể cả khi lần lưu bị ngắt.
  // Khi thử lại, thay các lịch chưa được kích hoạt bằng bản nháp đang xác nhận.
  for (const reminder of oldRows) schedules.getRange(reminder.row, 1, 1, 4).clearContent();
  if (pending.length) writePlanRows_(schedules, schedules.getLastRow() + 1, pending);
  SpreadsheetApp.flush();
  // Các sheet cũ có thể chứa checkbox FALSE đến tận cuối lưới.
  const start = Array.from(tasks.values()).reduce((last, task) => Math.max(last, task.row), 1) + 1;
  writePlanRows_(sheet, start, rows);
  SpreadsheetApp.flush();
}

function writePlanRows_(sheet, start, rows) {
  const capacity = sheet.getMaxRows();
  const extra = start + rows.length - 1 - capacity;
  if (extra > 0) sheet.insertRowsAfter(capacity, extra);
  sheet.getRange(start, 1, rows.length, rows[0].length).setValues(rows);
}
