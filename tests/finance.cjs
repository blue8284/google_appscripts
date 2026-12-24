const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const log = [], rows = [];
const sheet = {
  getLastColumn: () => 16,
  getRange: () => ({getValues: () => [[...Array(14).fill(''), 'Finance Alert','Finance State']]}),
  appendRow: row => {log.push('append'); rows.push(row);}
};
const ss = {getSheetByName: () => sheet};
const context = vm.createContext({
  CHAT:{noti:'-5'}, MAIL_SS_ID:'demo',
  sendText: (_,text) => {log.push('send'); return 42;},
  PropertiesService:{getScriptProperties:()=>({getProperty:()=> '7'})},
  SpreadsheetApp:{openById:()=>ss}, answerCallbackQuery:()=>{},
});
for (const file of ['read-mail/finance.js','read-mail/fx_handlers.js','tele-bot-handling/my_fx_update_cate.js']) {
  vm.runInContext(fs.readFileSync(file,'utf8'),context);
}
context.runRoute({chat:'noti',handle:{sheet:'Debit',fx:'vcbDebit'}},{
  getPlainBody:()=>'*Amount* 25,000\nCredit Account 000123\nBeneficiary Name A & B\nDetails of Payment tien san',
  getId:()=> 'mail',getDate:()=>new Date(),isUnread:()=>true
},ss);
assert.deepEqual(log,['send','append']);
assert.equal(rows[0][11],42);
assert.equal(rows[0][7],"'000123");
assert.match(JSON.parse(rows[0][14]).text,/A &amp; B/);
const data={updated_id:10,chat_box:{id:-5},parent_mess:{id:42},message:{content:'ăn tối'},from_user:{id:7}};
context.fx_update_cate(data);
context.fx_update_cate({...data,financeVerified:true,from_user:{id:8}});
assert.equal(rows.length,1);
context.fx_update_cate({...data,financeVerified:true});
assert.equal(rows[1][1],'tg:-5:42');
context.financeCallback_({...data,message:{id:42,callback_query:{id:'a',data:'fin:pin:3'}}});
assert.deepEqual(JSON.parse(rows[2][2]),{text:'ghi nhớ',version:3});
console.log('GAS finance OK');
