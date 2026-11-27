function testHandleInput() {
  const fakeUpdate = {
    chat_box: { id: 123456789 },  // số dương = private chat
    message: { content: "số 9 có ý nghĩa gì?" },
    update_type: "normal_mess",
    parent_mess: "None"
  };

  const result = handleInput(fakeUpdate);
  Logger.log(JSON.stringify(result, null, 2));
}

function test()
{
  var a=  sendRichMess('1321470100', `<table bordered striped>\n<caption>📊 Data Reconciliation Report</caption>\n<tr>\n  <th>pair</th>\n  <th>CDP</th>\n  <th>Oracle</th>\n  <th>diff</th>\n  <th>tk(C/O)</th>\n  <th>status</th>\n  <th>last_sync_long_very_long</th>\n</tr>\n<tr>\n  <td>receipt</td>\n  <td>1,997,686,026</td>\n  <td>1,997,686,026</td>\n  <td>0</td>\n  <td>3759/3759</td>\n  <td>✓ OK</td>\n  <td nowrap>2026-08-28&nbsp;02:15</td>\n</tr>\n<tr>\n  <td>sku</td>\n  <td>1,997,686,026</td>\n  <td>1,997,686,026</td>\n  <td>0</td>\n  <td>3759/3759</td>\n  <td>✓ OK</td>\n  <td>2026-08-28 02:15</td>\n</tr>\n<tr>\n  <td>tender</td>\n  <td>1,997,686,026</td>\n  <td>2,000,011,553</td>\n  <td>-2,325,527</td>\n  <td>3759/3762</td>\n  <td>⚠️ DIFF</td>\n  <td>2026-08-28 02:15</td>\n</tr>\n<tr>\n  <td>payment</td>\n  <td>2,045,332,108</td>\n  <td>2,045,332,108</td>\n  <td>0</td>\n  <td>3845/3845</td>\n  <td>✓ OK</td>\n  <td>2026-08-28 02:16</td>\n</tr>\n<tr>\n  <td>discount</td>\n  <td>1,889,245,771</td>\n  <td>1,889,245,771</td>\n  <td>0</td>\n  <td>3552/3552</td>\n  <td>✓ OK</td>\n  <td>2026-08-28 02:16</td>\n</tr>\n<tr>\n  <td>refund</td>\n  <td>123,456,789</td>\n  <td>125,782,316</td>\n  <td>-2,325,527</td>\n  <td>232/235</td>\n  <td>⚠️ DIFF</td>\n  <td>2026-08-28 02:17</td>\n</tr>\n<tr>\n  <td>invoice</td>\n  <td>3,112,987,654</td>\n  <td>3,112,987,654</td>\n  <td>0</td>\n  <td>5850/5850</td>\n  <td>✓ OK</td>\n  <td>2026-08-28 02:17</td>\n</tr>\n</table>`
)
Logger.log(a)
}