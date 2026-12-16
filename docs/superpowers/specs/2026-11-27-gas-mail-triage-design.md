# Thiết kế Refactor & Quản lý Email qua Telegram (`/mail`)

**Ngày:** 2026-11-27
**Phạm vi:** Hai Google Apps Script project trong `/home/ubuntu/GAS`:
- [`read-mail`](file:///home/ubuntu/GAS/read-mail) (`16LWKFOXn-c58PtzRPFZXXWf_32LAcuT7U5Ix8yEUGm-I-vwjPI-iEH8J`)
- [`tele-bot-handling`](file:///home/ubuntu/GAS/tele-bot-handling) (`1kioNXvViRjQGrzIvyQ7RcVXhNRnwTn-bji0oUtz8v9L_1beqQTutPFOK`)

---

## 1. Mục tiêu

1. **Refactor nền tảng & tách Secrets thống nhất** ở cả 2 project để an toàn khi push GitHub sau khi test xong, đồng thời giữ tính linh hoạt khi chạy trên Google Apps Script.
2. **Bổ sung luồng `/mail` trên Telegram** để chủ động quét hộp thư (không spam thông báo tự động), phân loại và tóm tắt theo **nhóm người gửi** (`senderName` + `senderEmail` + danh sách `subject`), giúp:
   - Đọc nhanh chi tiết mail bằng **Rich HTML** (`<details><summary>`) hoặc file **`.md`** nếu nội dung dài.
   - Dọn hòm thư ngay trên Telegram bằng nút **`Kill`** (xóa vĩnh viễn lô hiện tại) và **`Auto-Kill`** (xóa vĩnh viễn lô hiện tại + tự xóa vĩnh viễn mọi mail nhận sau này từ người gửi đó).
   - Đánh dấu đã đọc nhanh cả phiên quét với nút **`Mark all as read`**.
   - Gợi ý các email đáng chú ý để cân nhắc thêm vào `ROUTES`.
3. **Đồng bộ hai project qua Google Sheet dùng chung** (`MAIL_SS_ID`), không cần triển khai thêm Web App Engine trung gian.

---

## 2. Quy ước Secrets & Refactor cấu trúc

### 2.1. Quản lý Secrets thống nhất
- Trong `/home/ubuntu/GAS/.gitignore`, thêm `**/secrets.js` và `secrets.js` để file chứa key thật **không bao giờ** bị commit/push lên GitHub.
- Trong mỗi project (`read-mail/` và `tele-bot-handling/`):
  - Commit file mẫu `secrets.example.js` khai báo khung `const SECRETS = { ... };`.
  - Tạo file `secrets.js` local (chỉ đẩy lên GAS qua `clasp push`, không ignore trong `.claspignore`).
  - Trong `config.js`, định nghĩa helper:
    ```js
    function getSecret(key, fallback) {
      var prop = PropertiesService.getScriptProperties().getProperty(key);
      if (prop !== null && prop !== '') return prop;
      if (typeof SECRETS !== 'undefined' && SECRETS[key] !== undefined && SECRETS[key] !== '') {
        return SECRETS[key];
      }
      if (fallback !== undefined) return fallback;
      throw new Error('Missing secret: ' + key);
    }
    ```
  - Thứ tự ưu tiên: **Script Properties trên GAS** → **`SECRETS` trong `secrets.js`** → `fallback`/lỗi rõ ràng.

| Project | Các key trong `SECRETS` |
|---|---|
| `read-mail` | `TELEGRAM_BOT_TOKEN`, `MAIL_SS_ID`, `NOTI_CHAT_ID`, `POPUP_CHAT_ID` |
| `tele-bot-handling` | `TELEGRAM_BOT_TOKEN`, `GROQ_API_KEY`, `BOT_SS_ID`, `MAIL_SS_ID`, `WEB_APP_URL`, `SKILL_JSON_FILE_ID`, `ADMIN_CHAT_IDS`, `MAIL_OUTPUT_CHAT_ID`, `MAIL_OUTPUT_THREAD_ID` |

*(Ghi chú: `MAIL_OUTPUT_CHAT_ID` và `MAIL_OUTPUT_THREAD_ID` quy định group & topic đích nhận card/chi tiết `/mail`; nếu để trống sẽ gửi trả về đúng chat/thread vừa gọi lệnh. Google API key trong comment cũ của `my_fx_News.js` và `my_fx_call_AI_API.js`, cũng như token đang comment trong `config.js`, sẽ được dọn bỏ khi refactor. Khi sẵn sàng push GitHub sau bước test, lịch sử commit cũ chứa key sẽ được làm sạch trước khi push.)*

### 2.2. Cấu trúc file sau refactor

#### Project `read-mail/`
Tách `Code.js` (489 dòng) thành các module đơn trách nhiệm (giữ nguyên toàn bộ [`test.js`](file:///home/ubuntu/GAS/read-mail/test.js)):
- `secrets.js` *(gitignored)* + `secrets.example.js`
- `config.js` — `getSecret()`, `CHAT`, `SPREADSHEET_ID`, `LABEL_AUTO_READ`, `AUTO_KILL_SHEET`
- `routes.js` — bảng `ROUTES` hiện có (giữ nguyên toàn bộ behavior cũ)
- `telegram.js` — `sendText()`, `sendRichTable()`, `formatDate()`
- `sheet_mapping.js` — `getMappedONP()`, `getStatisticMap()`
- `fx_handlers.js` — `FX` (`replace`, `vcbDebit`, `vcbCredit`, `vpbCredit`, `bgaEnd`, `bqlFee`) và `extract()`, `render()`, `findRoute()`, `runRoute()`
- `main.js` — `mainGmailProcessor()` (Bước 1: chạy `cleanupAutoKillSenders()`, Bước 2: chạy `ROUTES` như cũ) + `find_Mail_Id()`, `testByMsgId()`
- `appsscript.json` — thêm `oauthScopes` đầy đủ gồm `https://mail.google.com/` để chạy `Gmail.Users.Threads.remove`.

#### Project `tele-bot-handling/`
Các file hiện có không sửa đổi vẫn **giữ nguyên hoàn toàn** (`Handler.js`, `setup.js`, `telebot_in.js`, `my_fx_call_functions.js`, `my_fx_create_poll.js`, `test_terminal.js`, và logic `my_fx_News.js` chỉ bỏ 2 dòng comment key cũ):
- `secrets.js` *(gitignored)* + `secrets.example.js`
- `config.js` — dùng `getSecret()` cho `token`, `telegramUrl`, `webAppUrl`, `ssId`, `MAIL_SS_ID`, `ADMIN_CHAT_IDS`, `MAIL_OUTPUT_CHAT_ID`, `MAIL_OUTPUT_THREAD_ID`
- `main.js` — sửa bug ở `doPost`: trong `catch (err)` phải `return ContentService.createTextOutput("ok")` để không chạy tiếp `handleInput(undefined)`.
- `telebot_out.js` — mở rộng `sendInlineKeyboard(chat_id, text, inlineKeyboard, opts)` hỗ trợ `reply_to_message_id`, `message_thread_id`, `link_preview_options`, `muteHttpExceptions: true`; đảm bảo `editMessageText` dùng `muteHttpExceptions: true` và xóa bàn phím khi truyền `inlineKeyboard = []`.
- `my_fx_call_AI_API.js` — đọc `GROQ_API_KEY` và `SKILL_JSON_FILE_ID` từ `config.js` / `getSecret()`, xóa key hardcode.
- `my_fx_update_cate.js` — bọc `data` test vào trong `test_fx_update_cate()`, dùng `MAIL_SS_ID` từ `config.js` thay vì hardcode ID.
- `routing.js` — thêm command `/mail` (`ADMIN_CHAT_IDS` check trong handler) và callback prefix `ml:` → `cmd_cb_mail`.
- `my_fx_mail.js` *(mới)* — toàn bộ logic `/mail` và xử lý nút `ml:*`.
- `appsscript.json` — thêm `oauthScopes` đầy đủ gồm `https://mail.google.com/`.

---

## 3. Thiết kế Google Sheet dùng chung (`MAIL_SS_ID`)

Trên Spreadsheet `13Bg8jKl4XP-uYEGOg7_sYisBL14mvlmJeIPIFiwkY6A`, tự động khởi tạo (nếu chưa có) 2 tab mới:

### 3.1. Tab `AutoKill_Senders`
| Cột | Mô tả |
|---|---|
| `email` | Địa chỉ email người gửi đã chuẩn hóa `lowercase.trim()` (khóa chính) |
| `sender_name` | Tên hiển thị lúc thêm |
| `added_at` | Thời điểm thêm (`yyyy-MM-dd HH:mm:ss`, `GMT+7`) |
| `source` | Nguồn thêm (vd: `tg_callback`) |

### 3.2. Tab `Mail_Triage`
Giải quyết giới hạn `callback_data <= 64 bytes` của Telegram và lưu bền vững qua nhiều ngày:

| Cột | Mô tả |
|---|---|
| `batch_id` | ID phiên quét ngắn (vd: `b3k9a1` hoặc timestamp base36) |
| `group_idx` | Thứ tự nhóm người gửi trong lô (`0`, `1`, `2`, ...) |
| `created_at` | Thời điểm quét |
| `sender_email` | Email người gửi |
| `sender_name` | Tên hiển thị |
| `thread_ids_json` | JSON array các `threadId` thuộc nhóm này |
| `subjects_json` | JSON array các `subject` |
| `category` | Nhóm do AI phân loại |
| `summary` | Tóm tắt ngắn |
| `status` | `PENDING` \| `READ` \| `KILLED` \| `AUTOKILLED` \| `MARKED_READ` |
| `tg_msg_id` | `message_id` của card đã gửi trên Telegram |

---

## 4. Thiết kế luồng hoạt động chi tiết

### 4.1. Lệnh `/mail` (Quét, chống trùng, gom nhóm, tóm tắt)
1. **Phân quyền & chống trùng lệnh**:
   - Chỉ thực thi nếu `ADMIN_CHAT_IDS.includes(String(data.from_user.id))`; nếu người khác gọi thì im lặng hoặc báo từ chối.
   - Chống Telegram retry / bấm đúp: dùng `CacheService.getScriptCache()` với key `cmdseen:mail:<chat_id>:<message_id>` (TTL 120s) + `LockService.getScriptLock().tryLock(5000)`.
   - Tùy chọn số lượng: `/mail` mặc định lấy tối đa `25` unread threads (`/mail 10` lấy `10`, tối đa chặn trần `30` để an toàn dưới timeout GAS 6 phút).
2. **Query Gmail chống trùng với `ROUTES` và các lần `/mail` trước**:
   - Đảm bảo tồn tại label `TriageSent`.
   - Query: `in:inbox is:unread -label:AutoRead -label:TriageSent`.
   - Với mỗi thread tìm được:
     - Lấy message mới nhất (hoặc toàn bộ message trong thread để trích xuất sender và subject).
     - Parse `From` thành `{ senderName, senderEmail }`.
     - Kiểm tra `senderEmail` có nằm trong `AutoKill_Senders` không: nếu có → gọi `Gmail.Users.Threads.remove('me', threadId)` ngay và bỏ qua không hiển thị.
     - Kiểm tra `senderEmail` có khớp route tự động hay không (phòng hờ mail mới chưa kịp chạy cron): nếu vẫn muốn tách riêng hoặc đưa vào triage khi chưa có `AutoRead`, giữ thống nhất loại trừ bằng `-label:AutoRead -label:TriageSent`.
3. **Gom nhóm theo người gửi**:
   - Gom các thread theo `senderEmail` (giữ thứ tự xuất hiện mới nhất).
   - Mỗi nhóm gồm: `senderName`, `senderEmail`, danh sách `threads` (`threadId`, `subject`, `date`, `snippet`).
4. **Phân loại & tóm tắt bằng Groq AI**:
   - Tạo 1 prompt JSON gọn gửi qua `callAIWithFallback` (model ưu tiên trong `AI_CONFIG`, `max_tokens` đủ cho batch) yêu cầu trả về mảng JSON theo từng `group_idx`:
     - `category`: một trong các nhãn rõ nghĩa (vd: `Tài chính/Hóa đơn`, `Công việc`, `Đơn hàng/Booking`, `Bảo mật/Tài khoản`, `Bản tin/Quảng cáo`, `Khác`).
     - `summary`: tóm tắt 1–2 câu tiếng Việt ngắn gọn cho toàn bộ các mail của người gửi đó.
     - `suggest_route`: `true`/`false` (gợi ý xem đây có phải loại mail thông báo/biến động định kỳ nên thêm vào `ROUTES` hay không).
   - **Fallback an toàn nếu AI lỗi/trả JSON sai**: tự fallback sang hiển thị `category: "Chưa phân loại"` + `summary` lấy từ snippet mail đầu tiên, không làm hỏng lệnh `/mail`.
5. **Gửi Telegram & gắn nhãn `TriageSent`**:
   - Với từng nhóm người gửi:
     - Gửi 1 message HTML ngắn gọn (escape HTML mọi dữ liệu email):
       - Header: `[Category] <b>Sender Name</b> (<code>sender@email</code>) — N mail`
       - Danh sách tối đa 5 subject gần nhất (`• Subject ...`, nếu > 5 ghi `+X mail khác`)
       - `📝 Tóm tắt: ...`
       - Nếu `suggest_route === true`: `💡 <i>Gợi ý: có thể thêm vào ROUTES</i>`
     - Kèm Inline Keyboard 3 nút:
       - `📖 Read` (`ml:r:<batchId>:<idx>`)
       - `🗑️ Kill` (`ml:k:<batchId>:<idx>`)
       - `⛔ Auto-Kill` (`ml:ak:<batchId>:<idx>`)
     - Ngay khi gửi card thành công: gắn label `TriageSent` cho các `thread` trong nhóm đó (để lần `/mail` sau không quét lại) và ghi dòng vào `Mail_Triage` (kèm `tg_msg_id`, `status = PENDING`).
   - Cuối phiên quét (nếu có ít nhất 1 nhóm):
     - Gửi tin tổng kết `📬 Đã quét X mail từ Y người gửi.` kèm 1 nút:
       - `✓ Mark all as read (lô này)` (`ml:ma:<batchId>`)
   - Nếu không có mail nào sau bước lọc AutoKill: gửi `📭 Không có mail mới chưa đọc.` (hoặc báo thêm đã tự dọn N mail Auto-Kill nếu có).

### 4.2. Xử lý Callback `ml:*` (`cmd_cb_mail`)
Mọi callback đều gọi `answerCallbackQuery` ngay đầu hàm để nút hết trạng thái quay, và kiểm tra `ADMIN_CHAT_IDS`:

- **`ml:r:<batchId>:<idx>` (`Read`)**:
  1. Tra dòng trong `Mail_Triage` theo `batchId` + `group_idx`. Nếu đã `KILLED`/`AUTOKILLED` → báo toast `Mail đã bị xóa trước đó`.
  2. Lấy nội dung từng thread từ `GmailApp.getThreadById(tid)` (bỏ qua nếu không còn tồn tại), lấy message cuối (hoặc các message unread/mới nhất trong thread), trích xuất plain text sạch (cắt bớt chữ ký/chuỗi lặp thừa nếu cần) và gọi `thread.markRead()`.
  3. **Quyết định định dạng gửi**:
     - Tính tổng độ dài HTML dự kiến khi dựng bằng Rich HTML:
       ```html
       <h3>📧 Sender Name (sender@email)</h3>
       <details>
         <summary>Subject 1 — yyyy-MM-dd HH:mm</summary>
         <p>...nội dung đã escapeHtml...</p>
       </details>
       ```
     - **Nếu tổng độ dài HTML `<= 3500` ký tự**: gửi bằng `sendRichMess(chatId, html, cardMsgId, threadId)`. (Nếu API `/sendRichMessage` trả lỗi, tự fallback sang gửi file `.md`.)
     - **Nếu dài hơn `3500` ký tự**: tạo nội dung Markdown sạch (tiêu đề người gửi, từng mail với `## Subject`, metadata ngày/từ, nội dung đầy đủ), đóng thành `Utilities.newBlob(md, 'text/markdown', fileName)` và gửi bằng `sendMedia(chatId, 'document', blob, caption, { reply_to_message_id: cardMsgId, message_thread_id: threadId })`.
  4. Cập nhật `status = READ` trong `Mail_Triage`.

- **`ml:k:<batchId>:<idx>` (`Kill`)**:
  1. Tra dòng trong `Mail_Triage`.
  2. Với mỗi `threadId`: gọi `Gmail.Users.Threads.remove('me', threadId)` để **xóa vĩnh viễn** (bắt lỗi nếu thread đã xóa trước đó thì bỏ qua).
  3. Cập nhật `status = KILLED` trong `Mail_Triage`.
  4. Sửa tin nhắn card Telegram qua `editMessageText`: hiển thị `🗑️ Đã xóa vĩnh viễn X mail từ <senderEmail>` và truyền `inlineKeyboard = []` để xóa nút.

- **`ml:ak:<batchId>:<idx>` (`Auto-Kill`)**:
  1. Tra dòng trong `Mail_Triage`.
  2. Ghi `sender_email`, `sender_name`, `added_at`, `source` vào tab `AutoKill_Senders` (chống trùng theo `email` lowercase).
  3. Xóa vĩnh viễn toàn bộ `threadIds` trong nhóm bằng `Gmail.Users.Threads.remove('me', threadId)`.
  4. Cập nhật `status = AUTOKILLED` trong `Mail_Triage`.
  5. Sửa tin nhắn card Telegram thành `⛔ Đã xóa vĩnh viễn & bật Auto-Kill cho <senderEmail>` và bỏ nút.

- **`ml:ma:<batchId>` (`Mark all as read`)**:
  1. Lấy toàn bộ các dòng `PENDING` thuộc `batchId` trong `Mail_Triage`.
  2. Với từng `threadId`, gọi `GmailApp.getThreadById(tid).markRead()` (bỏ qua nếu thread đã bị xóa).
  3. Cập nhật `status = MARKED_READ` cho các dòng `PENDING` đó.
  4. Sửa tin tổng kết Telegram thành `✅ Đã đánh dấu đã đọc toàn bộ lô (<N> mail)` và bỏ nút.

### 4.3. Cron tự động bên `read-mail` (`mainGmailProcessor`)
1. **`cleanupAutoKillSenders(ss)`** (chạy đầu `mainGmailProcessor`):
   - Đọc danh sách `email` từ tab `AutoKill_Senders`. Nếu trống → bỏ qua.
   - Chia nhóm query (vd 15–20 địa chỉ/lô để tránh query quá dài): `(${chunk.map(e => 'from:' + e).join(' OR ')}) in:anywhere`.
   - Lấy tối đa 50 threads/lần, xác minh lại người gửi đúng khớp chính xác `senderEmail` trong danh sách `AutoKill_Senders` (tránh xóa nhầm khi query substring), rồi gọi `Gmail.Users.Threads.remove('me', threadId)`.
2. **Chạy `ROUTES`** (giữ nguyên logic hiện có):
   - Lưu ý: giữ query `(${senders.map(f => 'from:' + f).join(' OR ')}) is:unread -label:${LABEL_NAME}` và toàn bộ xử lý `vcbDebit`, `vcbCredit`, `vpbCredit`, `vpbCashback`, `vcbCashback`, `caffi`, `bgaYourTurn`, `bgaEnd`, `bqlFee`, `cloudflareOtp`.

---

## 5. Xử lý lỗi, giới hạn & Kiểm thử

- **Giới hạn `oauthScopes`**: Khai báo rõ `oauthScopes` trong `appsscript.json` của cả 2 project. Cần thực hiện 1 lần Accept Permissions trên GAS Editor nếu Google yêu cầu nâng scope từ `gmail.modify` lên `https://mail.google.com/`.
- **Giới hạn thời gian GAS (6 phút)**: Trần `25` threads/lần gọi `/mail`, `1`–`2` batch AI call, dùng `LockService` tránh race condition khi ghi `Mail_Triage` / `AutoKill_Senders`.
- **An toàn HTML**: Helper `escapeHtml()` bắt buộc cho mọi dữ liệu lấy từ email (`senderName`, `senderEmail`, `subject`, `body`) trước khi đưa vào Telegram HTML hoặc `/sendRichMessage`.
- **Kiểm thử trước khi push Git**:
  1. Kiểm tra logic parse `From`, gom nhóm, render HTML/Markdown và parse AI JSON bằng test script local trên Node (hoặc hàm test trong GAS).
  2. `clasp push` cả 2 project lên Apps Script (`@HEAD`), kiểm tra trigger `mainGmailProcessor()` của `read-mail` không bị gãy các route cũ (test qua `testByMsgId()`).
  3. Redeploy bản web app của `tele-bot-handling` (hoặc tạo version + cập nhật deployment theo quy trình hiện tại) và test thực tế trên Telegram với `/mail`, `Read` (ngắn & dài `.md`), `Kill`, `Auto-Kill`, `Mark all as read`.
  4. Chỉ sau khi test thực tế thành công mới dọn git history khỏi key cũ và push lên `github.com/blue8284/google_appscripts`.
