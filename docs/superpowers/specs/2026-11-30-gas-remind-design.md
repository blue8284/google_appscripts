# Thiết kế lệnh `/remind` (Telegram Bot -> Sheet `EVENTS` của `nhac-lich`)

**Ngày:** 2026-11-30
**Phạm vi:** [`tele-bot-handling`](file:///home/ubuntu/GAS/tele-bot-handling) kết nối trực tiếp vào Google Sheet `EVENTS` của [`nhac-lich`](file:///home/ubuntu/GAS/nhac-lich).

---

## 1. Mục tiêu

1. **Giai đoạn 1 (Params mode):** Cho phép tạo nhắc việc trực tiếp từ Telegram bằng lệnh `/remind` với tham số có cấu trúc (`key=value`), kiểm tra hợp lệ theo đúng rule của [`nhac-lich/Schedule.js`](file:///home/ubuntu/GAS/nhac-lich/Schedule.js) và ghi thẳng vào tab `EVENTS`.
2. **Giai đoạn 2 (LLM mode + Fallback chi tiết):** Cho phép gõ câu tiếng Việt tự nhiên sau `/remind`; bot gọi Groq LLM trích xuất ra các cột của `EVENTS`:
   - Hợp lệ → hiện thẻ **Preview** với nút `[✅ Lưu vào EVENTS]` và `[❌ Hủy]`.
   - Thất bại (lỗi LLM, JSON hỏng, thiếu/sai rule) → gửi thông báo gồm **(1) lỗi cụ thể + dữ liệu LLM đã hiểu**, **(2) lệnh `/remind` dạng params điền sẵn để copy sửa**, **(3) bảng mô tả ngắn cách nhập bằng params**.
3. **Cấu hình & phân quyền riêng:** Tách riêng `REMIND_SS_ID`, `REMIND_CHAT_ID`, `REMIND_THREAD_ID`, `REMIND_ALLOWED_USERS` trong `secrets.js` / `Script Properties`.

---

## 2. Cấu hình & Phân quyền

Trong [`tele-bot-handling/secrets.js`](file:///home/ubuntu/GAS/tele-bot-handling/secrets.js) và [`secrets.example.js`](file:///home/ubuntu/GAS/tele-bot-handling/secrets.example.js):
- `REMIND_SS_ID`: Spreadsheet ID của Google Sheet chứa `nhac-lich`.
- `REMIND_CHAT_ID`: Chat/Group ID nhận output của `/remind` (trống = gửi về chat vừa gọi).
- `REMIND_THREAD_ID`: Thread/Topic ID (trống nếu không dùng topic).
- `REMIND_ALLOWED_USERS`: Danh sách user ID Telegram cách nhau dấu `,` (trống = fallback `ADMIN_CHAT_IDS`).

Trong [`tele-bot-handling/config.js`](file:///home/ubuntu/GAS/tele-bot-handling/config.js): thêm lazy getters `REMIND_SS_ID`, `REMIND_CHAT_ID`, `REMIND_THREAD_ID`, `REMIND_ALLOWED_USERS`.

---

## 3. Thiết kế chi tiết (`my_fx_remind.js` + `routing.js`)

### 3.1. Routing (`routing.js`)
- Command: `name: "/remind"`, `handlerFunction: "cmd_remind"` (`update_type == "normal_mess"`, `message.content starts_with "/remind"`).
- Callback: `data_prefix: "rm:"`, `handlerFunction: "cmd_cb_remind"`.

### 3.2. Params Parser (`parseRemindParams`)
- Nhận diện chế độ Params khi nội dung sau `/remind`:
  - Rỗng hoặc `help` / `?` → trả về hướng dẫn đầy đủ + ví dụ.
  - Chứa cặp `key=value` (hoặc `key: value` khi key nằm trong danh sách alias hợp lệ) phân tách bởi `|` hoặc xuống dòng `\n`. Nếu phần đầu không có dấu `=` / `:` thì gán làm `title`.
- Danh sách tham số & alias:
  - `title` (`t`, `ten`, `name`)
  - `rec` (`recurrence`, `repeat`, `chu_ky`): `once | weekly | monthly | quarterly | yearly`
  - `date` (`ngay_thang`): hỗ trợ `dd/MM/yyyy`, `dd/MM`, `yyyy-MM-dd`, `dd-MM-yyyy` (tự tách `day`, `month`, `year`; riêng `weekly` tự gán `start_date` nếu có đủ năm/tháng/ngày và chưa có `start_date`)
  - `day` (`d`, `ngay`), `month` (`m`, `thang`), `year` (`y`, `nam`)
  - `lunar` (`is_lunar`, `am`): `true/false/1/0/co/yes/am` (mặc định `false`)
  - `start` (`start_date`): `yyyy-MM-dd` hoặc `dd/MM/yyyy` (chuẩn hóa sang `yyyy-MM-dd`)
  - `offsets` (`remind_offsets`, `nhac`): vd `D-7;D-1;D0` (mặc định `D0`)
  - `time` (`remind_time`, `gio`): `H:mm` hoặc `HH:mm` (chuẩn hóa `HH:mm`; trống = `''` để `nhac-lich` dùng mặc định `07:00`)
  - `active`: mặc định `true`
  - `notes` (`note`, `ghi_chu`), `template` (`tpl`)

### 3.3. Validator chuẩn `nhac-lich` (`validateRemindFields`)
Khớp 100% logic của [`nhac-lich/Schedule.js`](file:///home/ubuntu/GAS/nhac-lich/Schedule.js):
- Kiểm tra `title` không rỗng, `recurrence` thuộc `once|weekly|monthly|quarterly|yearly`.
- Kiểm tra `offsets` theo regex `^D(?:([+-])(\d{1,3})|0)$`.
- Kiểm tra `remind_time` dạng `HH:mm` (`00:00`–`23:59`).
- Kiểm tra `start_date` dạng `yyyy-MM-dd` hợp lệ (nếu có).
- Kiểm tra `year` trong khoảng `1900..2200` (nếu có).
- Theo `recurrence`:
  - `once`: bắt buộc `year`, `month` (1–12), `day` (1–30 âm hoặc 1–`daysInMonth(year, month)` dương).
  - `yearly`: bắt buộc `month` (1–12), `day` (1–30 âm hoặc 1–`daysInMonth(2024, month)` dương).
  - `monthly`: bắt buộc `day` (1–30 âm hoặc 1–31 dương).
  - `quarterly`: bắt buộc `month`, `day` (1–31), không hỗ trợ `is_lunar=true`.
  - `weekly`: bắt buộc `start_date`, không hỗ trợ `is_lunar=true`.

### 3.4. Ghi vào Sheet `EVENTS` (`saveRemindToSheet`)
- Đọc `REMIND_SS_ID` (nếu rỗng báo lỗi cấu hình rõ ràng).
- Mở tab `EVENTS`, đọc dòng header (row 1) để map đúng chỉ số cột (không hardcode vị trí).
- Dùng `LockService.getScriptLock()` + `CacheService` idempotency (`cmdseen:remind:<chat>:<msg>`).
- Tìm `maxId` theo prefix `evt_(\d+)` trong cột `event_id` → tạo `evt_XXX` kế tiếp, điền `created_at = hôm nay (yyyy-MM-dd, GMT+7)`.
- Đặt định dạng text `@` cho các cột text (`start_date`, `remind_offsets`, `remind_time`, `template`, `created_at`) sau khi append để Sheets không ép kiểu ngày/giờ sai.

### 3.5. LLM Mode & Fallback (`parseRemindWithLLM` + `buildLlmFailureHtml`)
- Khi input không phải dạng Params: gọi `callAIWithFallback` kèm ngày giờ hiện tại (`GMT+7`) và thứ trong tuần.
- Yêu cầu LLM trả đúng 1 JSON `{ ok, error, fields: { ... } }`.
- Chuẩn hóa + chạy `validateRemindFields`:
  - **Thành công:** Lưu nháp vào `CacheService` với key `rmdraft:<draftId>` (TTL 3600s), gửi thẻ Preview đến `REMIND_CHAT_ID`/`REMIND_THREAD_ID` kèm nút `[✅ Lưu vào EVENTS]` (`rm:ok:<draftId>`) và `[❌ Hủy]` (`rm:no:<draftId>`).
  - **Thất bại:** Gửi tin nhắn gồm:
    1. ❌ Chi tiết lỗi (từ validator hoặc lỗi parse LLM) + những trường LLM đã nhận diện được.
    2. 📋 Mẫu lệnh `/remind ...` dạng params đã điền sẵn phần nhận diện được (chỗ thiếu ghi `<cần_điền>`).
    3. 📖 Mô tả ngắn gọn cách nhập bằng params.

### 3.6. Callback (`cmd_cb_remind`)
- Kiểm tra `isRemindAllowedUser(from_user.id)` và gọi `answerCallbackQuery` ngay.
- `rm:ok:<draftId>`: đọc draft từ `CacheService`, gọi `saveRemindToSheet`, xóa draft khỏi cache, sửa thẻ Preview thành thông báo đã lưu kèm `event_id`.
- `rm:no:<draftId>`: xóa draft khỏi cache, sửa thẻ Preview thành `❌ Đã hủy tạo nhắc việc.`
