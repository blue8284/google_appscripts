const TASK_REMINDER_COLUMNS = ['reminder_id', 'task_id', 'remind_at', 'telegram_message_id'];

function taskRemindersSheet_(file, create) {
  const existing = file.getSheetByName('Task_Reminders');
  if (!create) return existing;
  if (existing && existing.getLastRow()) {
    readTaskReminders_(existing);
    return existing;
  }
  const sheet = existing || file.insertSheet('Task_Reminders');
  sheet.getRange(1, 1, 1, TASK_REMINDER_COLUMNS.length).setValues([TASK_REMINDER_COLUMNS]);
  sheet.getRange('A:B').setNumberFormat('@');
  sheet.getRange('C2:C').setNumberFormat('yyyy-mm-dd hh:mm');
  sheet.setFrozenRows(1);
  return sheet;
}

function readTaskReminders_(sheet) {
  if (!sheet) return [];
  const [headers, ...rows] = sheet.getRange(1, 1, Math.max(1, sheet.getLastRow()), TASK_REMINDER_COLUMNS.length).getValues();
  if (TASK_REMINDER_COLUMNS.some((name, index) => headers[index] !== name)) {
    throw new Error('Tab Task_Reminders cần đúng tên và thứ tự cột trong hướng dẫn.');
  }
  const ids = new Set();
  const reminders = [];
  rows.forEach(([id, taskId, at, messageId], index) => {
    if (!id && !taskId && !at && !messageId) return;
    id = String(id).trim();
    taskId = String(taskId).trim();
    if (!TASK_ID_PATTERN.test(id) || ids.has(id) || !TASK_ID_PATTERN.test(taskId) ||
        !(at instanceof Date) || isNaN(at.getTime())) {
      throw new Error('Task_Reminders dòng ' + (index + 2) + ' cần ID duy nhất, task_id và giờ nhắc hợp lệ.');
    }
    ids.add(id);
    reminders.push({ id, taskId, at, messageId, row: index + 2 });
  });
  return reminders;
}

function renderScheduledReminder_(item, parent, reminder) {
  const title = value => rmEsc_(Array.from(value).slice(0, 180).join(''));
  const lines = ['⏰ Nhắc việc', '<b>' + title(item.title) + '</b>'];
  if (item !== parent) lines.push('Kế hoạch · ' + title(parent.title));
  if (item.doneAt || parent.doneAt) {
    lines.push('✅ Đã xong');
    return { text: lines.join('\n'), keyboard: [] };
  }
  return {
    text: lines.join('\n'),
    keyboard: [[
      { text: '✅ Xong', callback_data: 'task:done:' + reminder.id },
      { text: 'Nhắc lại sau 1 giờ', callback_data: 'task:snooze:' + reminder.id }
    ]]
  };
}
