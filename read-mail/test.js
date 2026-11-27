function testRichDetails() {
  var MY_CHAT_ID = "1321470100"; // thay bằng chat id của bạn

  // var html =
  //   '<h3>🧪 Test rich message: nhắc lịch GAS</h3>' +
  //   '<p>Tin test gồm 2 khối <b>details</b>.</p>' +

  //   '<details><summary>🔴 P0: chốt trước khi code</summary>' +
  //     '<ul>' +
  //       '<li><b>Nguồn sự thật:</b> DELIVERY_LOG là sự thật, next_remind chỉ là cache</li>' +
  //       '<li><b>Recurrence:</b> chốt ngữ nghĩa day/month/year/start_date theo từng loại</li>' +
  //       '<li><b>Backfill:</b> giới hạn catchup_days, gộp digest, đánh dấu SKIPPED_STALE</li>' +
  //       '<li><b>Status:</b> thêm SENDING, UNKNOWN, DEAD, CANCELLED</li>' +
  //     '</ul>' +
  //   '</details>' +

  //   '<details><summary>🟠 P1: độ tin cậy</summary>' +
  //     '<table bordered striped>' +
  //       '<tr><th>Mục</th><th>Đề xuất</th></tr>' +
  //       '<tr><td>Heartbeat</td><td>Ping healthchecks.io từ job</td></tr>' +
  //       '<tr><td>Retry</td><td>429 theo retry_after, 400 không retry</td></tr>' +
  //       '<tr><td>Calendar</td><td>Bảng CALENDAR_MAP, horizon theo recurrence</td></tr>' +
  //     '</table>' +
  //   '</details>';
  var status = 'VICTORY'
  var gameName= 'HMN'
  var winner= 'Xuân Đài'
  var html = `${status} | ${gameName}
<br>
Winner: ${winner}

`
  sendRichTable(MY_CHAT_ID, html)

;
}