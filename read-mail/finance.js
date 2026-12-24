// Run once before switching the routes. Existing fact columns stay in place.
function setupFinance() {
  const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  for (const name of ['Credit', 'Debit']) {
    const sheet = ss.getSheetByName(name);
    const n = sheet.getLastColumn();
    const headers = sheet.getRange(1, 1, 1, n).getValues()[0];
    if (!headers.includes('Finance Alert')) {
      if (headers.includes('Finance State')) throw Error('Partial finance setup');
      sheet.insertColumnsAfter(n, 2);
      sheet.getRange(1, n + 1, 1, 2).setValues([['Finance Alert', 'Finance State']]);
    }
  }
  if (!ss.getSheetByName('Finance Events')) {
    ss.insertSheet('Finance Events').appendRow(['event','target','payload','actor','timestamp','result']);
  }
}

function escapeFinance(text) {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function appendFinance(ss, h, text, row) {
  const sheet = ss.getSheetByName(h.sheet);
  const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
  const idx = headers.indexOf('Finance Alert');
  if (idx >= row.length) {
    while (row.length < idx) row.push('');
    row.push(JSON.stringify({chat: String(h.financeChat), thread: h.financeThread, text}));
  }
  // Preserve identifiers, leading zeros and literal strings from external mail.
  sheet.appendRow(row.map((v,i) => typeof v === 'string' && (i === 2 || i === 6 || i === 7 || v.startsWith('=')) ? "'" + v : v));
}

// Explicit migration only. Run with writers paused, after checking calculated values.
function freezeFinanceFacts() {
  const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  const facts = ['Debit', 'Credit'].map(name => ss.getSheetByName(name));
  const stamp = Utilities.formatDate(new Date(), 'Asia/Ho_Chi_Minh', 'yyyyMMdd_HHmmss');
  const snapshots = facts.map(sheet => {
    const range = sheet.getDataRange();
    const values = range.getValues();
    if (!values[0].includes('Finance State') || values.some(row =>
        row.some(v => typeof v === 'string' && /^#(REF!|VALUE!|DIV\/0!|N\/A|ERROR!|NUM!)/.test(v)))) {
      throw Error('Check setup and calculation errors in ' + sheet.getName());
    }
    const backup = sheet.copyTo(ss).setName('Backup_' + sheet.getName() + '_' + stamp);
    return { range, backup, values };
  });
  SpreadsheetApp.flush();
  for (const {range, values} of snapshots) {
    // Keep typed dates and the original number formats. Escape literal '='.
    range.setValues(values.map(row => row.map(v =>
      typeof v === 'string' && v.startsWith('=') ? "'" + v : v)));
  }
}

function sendFinanceAlert(send, text) {
  try {
    return send(text);
  } catch (err) {
    // A transport error must not discard the fact. Worker retries from saved HTML.
    console.warn('Finance alert transport failed');
    return -1;
  }
}
