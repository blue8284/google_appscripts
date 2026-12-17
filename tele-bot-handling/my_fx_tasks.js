// Tasks do người dùng soạn trong Sheet. Chỉ dòng cha được gửi hoặc đặt lịch nhắc.
const TASK_COLUMNS = [
  'task_id', 'parent_id', 'title', 'send', 'remind_at', 'done_at',
  'telegram_message_id', 'reminder_message_id'
];
const TASK_ID_PATTERN = /^[A-Za-z0-9_-]{1,40}$/;

function initializeTasksSheet() {
  const file = SpreadsheetApp.openById(getSecret('TASKS_SS_ID'));
  const sheet = file.getSheetByName('Tasks') || file.insertSheet('Tasks');
  if (sheet.getLastRow()) {
    readTasks_(sheet);
  } else {
    sheet.getRange(1, 1, 1, TASK_COLUMNS.length).setValues([TASK_COLUMNS]);
    sheet.getRange('A:B').setNumberFormat('@');
    sheet.getRange('D2:D').setDataValidation(SpreadsheetApp.newDataValidation().requireCheckbox().build());
    sheet.getRange('E:F').setNumberFormat('yyyy-mm-dd hh:mm');
    sheet.setFrozenRows(1);
  }

  const dueHeader = sheet.getRange(1, 9);
  if (dueHeader.getValue() && dueHeader.getValue() !== 'due_at') {
    throw new Error('Cột I trong Tasks cần để trống hoặc có tiêu đề due_at.');
  }
  dueHeader.setValue('due_at');
  sheet.getRange('I2:I').setNumberFormat('yyyy-mm-dd hh:mm');
  taskRemindersSheet_(file, true);
}

function taskSheet_() {
  const sheet = SpreadsheetApp.openById(getSecret('TASKS_SS_ID')).getSheetByName('Tasks');
  if (!sheet) throw new Error('Chạy initializeTasksSheet để tạo tab Tasks.');
  return sheet;
}

function readTasks_(sheet) {
  const [headers, ...values] = sheet.getRange(1, 1, Math.max(1, sheet.getLastRow()), TASK_COLUMNS.length + 1).getValues();
  if (TASK_COLUMNS.some((name, index) => headers[index] !== name)) {
    throw new Error('Tab Tasks cần có đúng tên và thứ tự cột như trong hướng dẫn.');
  }

  const tasks = new Map();
  values.forEach(([id, parentId, title, send, remindAt, doneAt, messageId, reminderId, dueAt], index) => {
    if (!id && !title && !parentId && send !== true && !remindAt) return;
    id = String(id).trim();
    parentId = String(parentId).trim();
    title = String(title).trim();
    if (!TASK_ID_PATTERN.test(id) || !title || tasks.has(id)) {
      throw new Error('Dòng ' + (index + 2) + ' cần task_id hợp lệ, duy nhất và có title.');
    }
    if (remindAt && (!(remindAt instanceof Date) || isNaN(remindAt.getTime()))) {
      throw new Error('Dòng ' + (index + 2) + ' cần remind_at kiểu ngày giờ.');
    }
    tasks.set(id, {
      id, parentId, title, send, remindAt, doneAt, messageId, reminderId,
      dueAt: headers[TASK_COLUMNS.length] === 'due_at' ? dueAt : null,
      row: index + 2,
      children: []
    });
  });

  tasks.forEach(task => {
    if (!task.parentId) return;
    const parent = tasks.get(task.parentId);
    if (!parent || parent.parentId || task.send === true || task.remindAt) {
      throw new Error('Dòng ' + task.row + ' cần task cha cấp cao nhất. Cột send và remind_at chỉ dùng ở dòng cha.');
    }
    parent.children.push(task);
  });
  return tasks;
}

function renderTask_(task, reminder) {
  const items = task.children.length ? task.children : [task];
  const completed = items.filter(item => item.doneAt).length;
  const heading = reminder ? '⏰ Nhắc việc' : '📋 Việc cần làm';
  let text = heading + '\n<b>' + rmEsc_(Array.from(task.title).slice(0, 180).join('')) + '</b>';
  if (task.dueAt instanceof Date && !isNaN(task.dueAt.getTime())) {
    text += '\nHạn chót · ' + Utilities.formatDate(task.dueAt, PLAN_TIME_ZONE, 'dd/MM/yyyy HH:mm') + ' (UTC+7)';
  }
  if (task.children.length) {
    text += '\n' + completed + '/' + items.length + ' đã xong';
  } else if (completed) {
    text += '\n✅ Đã xong';
  }

  const keyboard = [];
  items.forEach(item => {
    if (task.children.length) {
      const title = Array.from(item.title).slice(0, 75).join('');
      text += '\n' + (item.doneAt ? '✅ ' : '⬜ ') + rmEsc_(title);
    }
    if (!item.doneAt) {
      keyboard.push([{
        text: task.children.length ? 'Xong · ' + Array.from(item.title).slice(0, 45).join('') : '✅ Xong',
        callback_data: 'task:' + item.id
      }]);
    }
  });
  return { text, keyboard };
}

function processTelegramTasks() {
  const chatId = String(getSecret('TASKS_CHAT_ID')).trim();
  const threadId = String(getSecret('TASKS_THREAD_ID', '')).trim();
  if (!/^-?[1-9]\d*$/.test(chatId) || (threadId && !/^[1-9]\d*$/.test(threadId))) {
    throw new Error('TASKS_CHAT_ID và TASKS_THREAD_ID cần ID Telegram dạng số.');
  }
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return;
  try {
    const sheet = taskSheet_();
    const tasks = readTasks_(sheet);
    const now = new Date();
    let attempts = 0;
    for (const task of tasks.values()) {
      if (attempts >= 10) break;
      if (task.parentId || task.doneAt || (task.children.length && task.children.every(item => item.doneAt))) continue;

      const initial = task.send === true && !task.messageId;
      const reminder = /^[1-9]\d*$/.test(String(task.messageId)) &&
        task.remindAt && task.remindAt <= now && !task.reminderId;
      if (!initial && !reminder) continue;
      if (task.children.length > 20) {
        Logger.log('Task ' + task.id + ': tối đa 20 subtask trong một checklist.');
        continue;
      }
      attempts++;
      sendTaskToTelegram_(sheet.getRange(task.row, initial ? 7 : 8), task.id,
        renderTask_(task, !initial), chatId, threadId);
      if (initial) {
        // Lịch theo bước bắt đầu được gửi sau khi checklist gốc đến Telegram.
        task.messageId = sheet.getRange(task.row, 7).getValue();
      }
    }

    const schedules = taskRemindersSheet_(sheet.getParent(), false);
    for (const reminder of readTaskReminders_(schedules)) {
      if (attempts >= 10) break;
      if (reminder.messageId || reminder.at > now) continue;
      const item = tasks.get(reminder.taskId);
      const parent = item && (item.parentId ? tasks.get(item.parentId) : item);
      if (!item || item.doneAt || parent.doneAt || !isTaskMessageId_(parent.messageId)) continue;
      attempts++;
      sendTaskToTelegram_(schedules.getRange(reminder.row, 4), reminder.id,
        renderScheduledReminder_(item, parent, reminder), chatId, threadId);
    }
  } finally {
    lock.releaseLock();
  }
}

function isTaskUser_(data) {
  const chatId = String(getSecret('TASKS_CHAT_ID', '')).trim();
  const allowed = String(getSecret('TASKS_ALLOWED_USERS', '')).trim();
  const allowedUsers = allowed ? allowed.split(/[\s,]+/) : (data.chat_box.tele_type === 'private' ? [chatId] : []);
  return String(data.chat_box.id) === chatId && allowedUsers.includes(String(data.from_user.id));
}

function isTaskTopic_(data) {
  const topic = String(getSecret('TASKS_THREAD_ID', '')).trim();
  return !topic || String(data.chat_box.thread_id) === topic;
}

function isTaskMessageId_(value) {
  return /^[1-9]\d*$/.test(String(value));
}

function sendTaskToTelegram_(cell, label, message, chatId, threadId) {
  // Nếu kết quả gửi không rõ, giữ dấu để đối chiếu trước khi gửi lại.
  cell.setValue('sending');
  SpreadsheetApp.flush();
  let result;
  try {
    result = sendInlineKeyboard(chatId, message.text, message.keyboard, { message_thread_id: threadId });
  } catch (err) {
    Logger.log('Task ' + label + ': lỗi kết nối Telegram. Kiểm tra chat trước khi thử lại.');
    return;
  }
  if (result && result.ok && result.result && result.result.message_id) {
    cell.setValue(result.result.message_id);
  } else if (result && result.ok === false) {
    cell.setValue('error ' + (result.error_code || 'Telegram'));
    Logger.log('Task ' + label + ': ' + result.description);
  }
  SpreadsheetApp.flush();
}

function updateTaskTelegramMessage_(chatId, id, message, taskId) {
  if (!isTaskMessageId_(id)) return;
  try {
    const result = editMessageText(chatId, id, message.text, message.keyboard);
    if (result && !result.ok && !String(result.description).includes('message is not modified')) {
      Logger.log('Task ' + taskId + ': ' + result.description);
    }
  } catch (err) {
    Logger.log('Task ' + taskId + ': không sửa được tin nhắn Telegram.');
  }
}

function cmd_cb_task(data) {
  const callback = data.message.callback_query;
  if (!isTaskUser_(data)) {
    answerCallbackQuery(callback.id, { text: 'Bạn chưa có quyền cập nhật task.', show_alert: true });
    return { actions: [] };
  }

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) {
    answerCallbackQuery(callback.id, { text: 'Đang cập nhật task. Anh thử bấm lại nhé.' });
    return { actions: [] };
  }
  try {
    const sheet = taskSheet_();
    const tasks = readTasks_(sheet);
    const schedules = taskRemindersSheet_(sheet.getParent(), false);
    const reminders = readTaskReminders_(schedules);
    const parts = callback.data.split(':');
    const scheduled = parts.length === 3 && ['done', 'snooze'].includes(parts[1]);
    const reminder = scheduled && reminders.find(row => row.id === parts[2]);
    const item = tasks.get(scheduled ? reminder && reminder.taskId : parts[1]);
    const parent = item && (item.parentId ? tasks.get(item.parentId) : item);
    const messageId = String(data.message.id);
    const messageIds = scheduled ? [reminder && reminder.messageId] : [parent && parent.messageId, parent && parent.reminderId];
    if (!item || !messageIds.map(String).includes(messageId) || (parent.children.length && item === parent)) {
      answerCallbackQuery(callback.id, { text: 'Nút này thuộc task hoặc tin nhắn đã thay đổi.' });
      return { actions: [] };
    }

    const now = new Date();
    const chatId = data.chat_box.id;
    if (scheduled && parts[1] === 'snooze') {
      if (item.doneAt || parent.doneAt) {
        answerCallbackQuery(callback.id, { text: 'Task đã xong.' });
        return { actions: [] };
      }
      schedules.getRange(reminder.row, 3, 1, 2).setValues([[new Date(now.getTime() + 3600000), '']]);
      SpreadsheetApp.flush();
      answerCallbackQuery(callback.id, { text: 'Đã đặt nhắc lại sau 1 giờ.' });
      const card = renderScheduledReminder_(item, parent, reminder);
      updateTaskTelegramMessage_(chatId, messageId, { text: card.text + '\n⏳ Nhắc lại sau 1 giờ', keyboard: [] }, item.id);
      return { actions: [] };
    }

    if (!item.doneAt) {
      sheet.getRange(item.row, 6).setValue(now);
      item.doneAt = now;
    }
    if (parent !== item && !parent.doneAt && parent.children.every(child => child.doneAt)) {
      sheet.getRange(parent.row, 6).setValue(now);
      parent.doneAt = now;
    }
    SpreadsheetApp.flush();
    answerCallbackQuery(callback.id, { text: 'Đã ghi nhận.' });
    updateTaskTelegramMessage_(chatId, parent.messageId, renderTask_(parent, false), parent.id);
    updateTaskTelegramMessage_(chatId, parent.reminderId, renderTask_(parent, true), parent.id);
    for (const related of reminders) {
      if (related.taskId === item.id && isTaskMessageId_(related.messageId)) {
        updateTaskTelegramMessage_(chatId, related.messageId, renderScheduledReminder_(item, parent, related), item.id);
      }
    }
  } finally {
    lock.releaseLock();
  }
  return { actions: [] };
}
