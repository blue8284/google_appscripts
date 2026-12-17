# Gửi task từ Google Sheet sang Telegram

Google Sheet lưu task và trạng thái. Task được gửi khi đánh dấu vào cột `send`. Telegram dùng nút **Xong** cho task đơn hoặc từng mục của checklist. Khi checklist hết mục cần làm, bot ghi thời điểm hoàn thành vào cả dòng cha. Mỗi task đã gửi có thể nhận một tin nhắc theo giờ anh đặt.

## Cài vào bot hiện tại

1. Cập nhật project Apps Script hiện tại từ thư mục `tele-bot-handling`. Nếu cập nhật trong Apps Script Editor, thêm file `my_fx_tasks.gs` từ nội dung `my_fx_tasks.js` và cập nhật ba file tương ứng `main`, `routing`, `setup`. Nếu dùng `clasp`, kiểm tra project đích bằng `clasp status` trong thư mục rồi chạy `clasp push`. Giữ bản cấu hình và secret đang dùng trên project của anh.
2. Vào **Project Settings → Script properties**, giữ các thiết lập hiện có và thêm các giá trị sau.

   | Property | Giá trị |
   |---|---|
   | `TASKS_SS_ID` | ID của Google Sheet, phần giữa `/d/` và `/edit` trong URL. |
   | `TASKS_CHAT_ID` | ID số của chat riêng hoặc nhóm bot sẽ gửi vào. Trong chat riêng, ID cũng là Telegram user ID của anh. Mở chat và nhắn bot trước. |
   | `TASKS_ALLOWED_USERS` | Danh sách Telegram user ID được bấm **Xong**, ngăn cách bằng dấu phẩy. Bắt buộc để thành viên trong nhóm cập nhật task. Có thể để trống khi gửi vào chat riêng của chính anh. |
   | `TASKS_THREAD_ID` | ID topic nếu gửi vào một topic của nhóm forum. Có thể bỏ trống. |
   | `TASKS_WEBHOOK_SECRET` | Chuỗi ngẫu nhiên bí mật, ví dụ tạo bằng `openssl rand -hex 32`. |

   Anh có thể lấy ID từ tab `Chat log` của bot sau khi nhắn trong chat đích. Cột C là chat ID, cột D là user ID. Với nhóm forum, `chat_box.thread_id` nằm trong JSON ở cột J khi nhắn trong topic.

3. Chọn hàm `initializeTasksSheet` trong editor, bấm **Run** và cấp quyền nếu Google hỏi. Hàm tạo tab `Tasks` với đúng các cột. Trong Google Sheet, kiểm tra **File → Settings → Time zone** trước khi nhập giờ nhắc.
4. Vào **Deploy → Manage deployments**, sửa deployment Web App đang dùng, chọn **New version** rồi **Deploy**. Giữ quyền truy cập hiện tại của bot. Kiểm tra `WEB_APP_URL` là URL `/exec` của deployment đó. Chạy hàm `setup` một lần để đăng ký lại webhook có đường dẫn bí mật cho nút task. URL `WEB_APP_URL` chỉ cần tới `/exec`, hàm `setup` tự nối phần còn lại.
5. Trong Apps Script, vào **Triggers → Add Trigger**, chọn `processTelegramTasks` → **Time-driven** → **Minutes timer** → **Every 5 minutes**. Chỉ cần một trigger cho cả gửi task và nhắc việc. Anh có thể bấm **Run** hàm này để thử ngay. Giờ gửi tự động phụ thuộc lịch chạy của Apps Script.

## Nhập thử một checklist

| task_id | parent_id | title | send | remind_at |
|---|---|---|---|---|
| bga-demo | | Chuẩn bị demo BGA | ☑ | Chọn một thời điểm sắp tới |
| bga-data | bga-demo | Kiểm tra dữ liệu demo | ☐ | |
| bga-flow | bga-demo | Chạy thử luồng demo | ☐ | |
| fafi-check | | Kiểm tra báo cáo FAFI | ☑ | |

- Mỗi `task_id` là mã duy nhất, dài tối đa 40 ký tự, dùng chữ Latin, số, dấu gạch dưới hoặc gạch ngang. Giữ ID ổn định sau khi gửi. Tránh tái sử dụng ID cho việc khác.
- Một dòng không có `parent_id` là task cấp cao nhất. Chỉ tick `send` và điền `remind_at` ở dòng này. Mỗi task có tối đa 20 subtask, một cấp. Có thể dán nhiều dòng do AI soạn vào các cột đầu, rồi tick `send` khi đã duyệt.
- Nhập ngày và giờ thực trong `remind_at` theo múi giờ và định dạng của Sheet. Để trống nếu không cần nhắc. Bot chỉ nhắc task đã gửi và còn việc chưa xong. Mỗi dòng cha gửi tối đa một tin nhắc. Có thể đổi giờ trước khi tin nhắc được gửi.
- `done_at`, `telegram_message_id` và `reminder_message_id` do bot ghi. Nút Telegram cập nhật checklist trên tin gốc và tin nhắc nếu cả hai còn tồn tại. Hãy chốt danh sách subtask trước khi gửi để mọi mục đều có nút trên tin nhắn.
- Nếu ô ID tin nhắn hiện `error …`, xem **Executions** trong Apps Script để biết lý do. Nếu ô còn `sending`, đối chiếu chat trước. Khi đã xác nhận Telegram chưa gửi tin đó, anh có thể xóa ô ID tương ứng để thử lại. Nếu tin đã tới, điền message ID của tin đó vào đúng ô để khôi phục liên kết với các nút.
- Để thử từ đầu đến cuối, tick `send`, chạy `processTelegramTasks`, bấm **Xong** ở Telegram rồi kiểm tra `done_at`. Với một task khác, đặt `remind_at` sắp tới, để task mở và kiểm tra lần chạy trigger sau giờ nhắc. Nếu nút cứ quay, kiểm tra version đã deploy, bước chạy `setup` và danh sách quyền.

## Lập kế hoạch bằng AI trên Telegram

Sau khi cập nhật Apps Script, chạy lại `initializeTasksSheet` để thêm cột `due_at` vào tab `Tasks` và tạo tab `Task_Reminders`. Deploy lại cùng Web App. Trigger `processTelegramTasks` hiện tại xử lý cả lịch nhắc của kế hoạch. Bot gọi AI qua cấu hình provider có sẵn của project, cùng cơ chế fallback mà `/remind` đang dùng.

1. Trong chat đã cấu hình bằng `TASKS_CHAT_ID` và topic `TASKS_THREAD_ID` (nếu có), nhắn `/plan Chuẩn bị demo BGA thứ Sáu lúc 15h, chia bước và nhắc tôi vào các buổi sáng trước đó`.
2. Bot gửi bản nháp hoặc hỏi thêm nếu thiếu mốc quan trọng. Reply đúng tin nhắn của bot để trả lời hoặc chỉnh trực tiếp, ví dụ `Dời bước chạy thử sang 10h và bỏ giờ nhắc của bước kiểm tra dữ liệu`.
3. Bấm nút **Tạo nhắc việc** hoặc **Tạo checklist**. Bot lưu một task cha, các bước và lịch nhắc đã duyệt. Giờ trong bản nháp dùng giờ Việt Nam (UTC+7). Bản nháp chỉ chủ sở hữu được xác nhận, sửa hoặc hủy và có hiệu lực tối đa một giờ kể từ lần cập nhật gần nhất.
4. Bot gửi checklist khi trigger chạy. Tin nhắc từng bước có nút **Xong** và **Nhắc lại sau 1 giờ**. Bấm **Xong** sẽ bỏ qua các lần nhắc tiếp theo của bước đó. Nhắc lại chỉ dời lịch của tin nhắc vừa bấm. Hạn chót xem trong cột `due_at`.

Mỗi kế hoạch do AI tạo có tối đa 8 bước và 3 giờ nhắc trên mỗi bước. Tab `Task_Reminders` lưu các cột `reminder_id`, `task_id`, `remind_at`, `telegram_message_id`. Anh có thể chỉnh giờ của lịch chưa gửi ở cột `remind_at`. Quy tắc đối chiếu và thử lại khi cột `telegram_message_id` hiện `sending` hoặc `error …` giống với tab `Tasks`. Hãy đặt múi giờ của Google Sheet thành **Asia/Ho_Chi_Minh** nếu muốn giờ trên Sheet hiển thị giống bản nháp Telegram.
