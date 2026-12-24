# Luồng giao dịch gia đình · v1

## Quyết định và ranh giới

Mỗi giao dịch mới có một cảnh báo Telegram. read-mail gửi ngay sau khi parse email rồi ghi giá trị vào Credit hoặc Debit. Chỉ có worker sửa chính tin đó để thêm phân loại, ghi chú và nút. Thời điểm cảnh báo vẫn phụ thuộc email, lịch Gmail và Telegram. Luôn bật thông báo chính thức của ngân hàng.

Google Sheets là nguồn dữ liệu chung. Fact chỉ lưu giá trị. Tab Finance Events là lịch sử và hàng đợi, thay cho SQLite trong bản này. Một worker chạy riêng trên VPS, kể cả khi dashboard đóng. Telegram và giao diện web cùng ghi sự kiện. Không cần thêm webhook VPS public. Báo cáo vẫn dùng tài khoản đọc riêng.

~~~mermaid
flowchart LR
    Gmail --> GAS[read-mail]
    GAS -->|sendMessage| TG[Telegram]
    GAS --> Facts[Credit và Debit]
    TG --> Bot[tele-bot-handling]
    Bot --> Events[Finance Events]
    Web -->|POST api/edit| Events
    Events --> Worker
    Facts --> Worker
    Rules[Statistic, Mapping, Rules] --> Worker
    Worker -->|RAW batchUpdate| Facts
    Worker -->|editMessageText| TG
    Facts --> API[GET api/report]
    API --> Web
~~~

## Sử dụng

- Reply tin gốc bằng mô tả, ví dụ “tiền sân cầu lông”. Các ghi chú nối tiếp nhau. Ghi chú mới có từ khóa được xét trước. Chọn nhóm thủ công để thay quyết định đã chốt.
- Reply `#Ăn uống` để xác nhận chi tiêu, `#card_payment Trả thẻ`, `#internal_transfer Nội bộ`, `#reimbursable Chi hộ` để đổi loại. Web hỗ trợ toàn bộ loại trong Finance Overrides.
- Bấm Đúng để xác nhận một nhóm chi. Ghi nhớ dùng nhóm đó cho cùng tài khoản nhận hoặc POS khi mô tả chưa rõ. Thận trọng với người nhận đa mục đích.
- Reply `chia 3 người` rồi `xác nhận chia` sau khi chọn nhóm chi. Ngân sách tính phần cá nhân làm tròn tới đồng, phần còn lại cộng vào chi hộ. Sao kê và dòng giao dịch vẫn giữ nguyên số tiền gốc. Chia 1 rồi xác nhận để bỏ chia.
- Bấm Không phải tôi hoặc reply “không phải tôi” để gắn cờ độc lập với phân loại. Bot không khóa thẻ. Liên hệ ngân hàng ngay nếu phát hiện giao dịch lạ.
- Web → Tra cứu giao dịch → mở dòng → Sửa giao dịch. HTTP 202 chỉ xác nhận đã xếp hàng. Chờ batch và làm mới. Nếu người khác đã chỉnh trước, tải lại rồi thực hiện trên phiên bản mới.

## Hợp đồng dữ liệu cho người bảo trì và AI

| Thành phần | Quy ước |
|---|---|
| Mã giao dịch | 12 ký tự đầu SHA-256 của tên tab + dấu hai chấm + Mess ID Gmail. Thiếu hoặc trùng ID thì worker bỏ qua. Không đổi tên tab, không sắp xếp, chèn hay xóa dòng khi worker chạy. |
| Credit | G là Mess ID, H là POS PayTo, I là PayFor, K là ID Telegram. |
| Debit | G là Mess ID, H là tài khoản nhận, I là người nhận, J là Describe, L là ID Telegram. Giữ định dạng văn bản cho tài khoản để bảo toàn số 0. |
| Finance Alert | JSON cuối dòng chứa chat, thread và text HTML gốc. ID Telegram chỉ có nghĩa trong một chat. |
| Finance State | JSON cuối dòng gồm id, version, type, category, source, note, suggestion, sent và các trường tùy chọn. Không đưa ID chat, tài khoản nhận hay text gốc lên API. |
| Finance Events | event, target, payload, actor, timestamp, result. Target là ID web hoặc tg:chat:message. Kết quả ok, invalid, stale, duplicate. Dòng chưa khớp để trống cho batch sau. Không sửa lịch sử bằng tay. |
| Quyền | Bot kiểm tra đường dẫn webhook bí mật và FINANCE_USERS. Nginx Basic Auth ghi đè X-Finance-User. API kiểm tra FINANCE_EDITORS, JSON, X-Finance-Edit, ID và version. Không public port 8080. |

Mỗi vòng worker đọc một snapshot, tính kết quả nền bằng normalizer trên bản sao bỏ Finance State, áp sự kiện theo thứ tự dòng và ghi các ô thay đổi bằng RAW. Kết quả và xác nhận sự kiện ghi chung. Tin đã sửa được đánh dấu bằng hash nội dung và phiên bản. Telegram lỗi được thử lại, “message is not modified” được coi như thành công. Chỉ gửi lại khi ID ban đầu bằng -1. Telegram không có bảo đảm exactly-once khi mất kết nối giữa gửi và lưu ID.

Ưu tiên quyết định thủ công, Finance Overrides cũ, quy tắc nghiệp vụ, ghi chú và mô tả, lịch sử xác nhận, Statistic A→C cho Debit hoặc Mapping A:B và E:F cho Credit, từ khóa POS và kết quả nền. Rule theo cụm từ nguyên vẹn, ưu tiên nhiều từ rồi thứ tự dòng. Finance Debit Rules được dùng cho cả hai nguồn. Không có tab thì dùng danh sách mặc định. Lịch sử cùng đối tác áp dụng từ 5 lần cùng nhóm chiếm ít nhất 95%, gợi ý từ 3 lần và 80%. Ghi nhớ được áp dụng ở batch kế tiếp. Tài khoản Debit hiện lấy theo chuỗi tài khoản, chưa có mã ngân hàng nhận riêng.

AI chỉ gợi ý cho chi ra mới còn thiếu nhóm, tối đa 3 yêu cầu mỗi vòng, có cache theo nội dung. Chỉ chấp nhận nhóm expense có trong rule. Mặc định tắt. Khi bật, mô tả, ghi chú và POS Credit đã lọc số và email được gửi tới OpenAI. Tên riêng vẫn có thể xuất hiện. Không bật nếu thông tin này cần giữ nội bộ.

## Triển khai có thể khôi phục

1. Thử trên bản sao workbook riêng và bot thử nghiệm. Kiểm tra workbook không chia sẻ công khai. Sao lưu workbook và phiên bản hai Apps Script. Tạm dừng trigger đọc mail và worker trong thời gian chuyển đổi. Không chạy hàm xóa thư để kiểm thử.
2. Cập nhật hai project Apps Script bằng mã tương ứng. Giữ secrets ngoài Git. Chạy `setupFinance()` trong read-mail để thêm hai cột cuối và tab sự kiện. Kiểm tra tiêu đề đúng như trên. Nếu có cột Remark hoặc Remarks thì worker cũng ghi chú vào đó. Tên cột phải duy nhất.
3. Kiểm tra công thức đã tính xong, đối chiếu số dư và số dòng. Chạy riêng `freezeFinanceFacts()` một lần để tạo hai bản sao Backup trong workbook rồi thay công thức ở hai fact bằng giá trị. Không chạy khi đang có ghi đồng thời. Sau khi đối chiếu, chuyển các backup công thức ra file lưu trữ riêng để giảm tải. Các báo cáo cũ dựa vào cột công thức như Month có thể cần chuyển sang API. Worker lưu kết quả mới trong Finance State, không tái tạo mọi cột công thức cũ.
4. Trong Script Properties của tele-bot-handling đặt FINANCE_USERS là các ID Telegram cách nhau bằng dấu phẩy. Cấu hình TASKS_WEBHOOK_SECRET và URL webhook hiện có kết thúc bằng /tasks/<secret>. Cập nhật deployment web app. Kiểm tra nhóm quản lý chi tiêu trong routing.js khớp NOTI_CHAT_ID. Nếu bỏ FINANCE_USERS, bot quay về luồng legacy ghi trực tiếp như trước.
5. Giữ service-account.json Viewer cho report. Tạo writer.json riêng có quyền Editor trên workbook và đặt cùng thư mục google đã mount. Bảo vệ file, chỉ cho UID container đọc. Cấu hình portfolio/.env theo mẫu dưới. Dùng token của đúng bot gửi cảnh báo. FINANCE_LEGACY_CHAT tùy chọn chỉ dùng nếu các ID cũ đều thuộc một chat. Reply cũ cập nhật dashboard, không sửa tin cũ thiếu HTML gốc.

~~~dotenv
FINANCE_SPREADSHEET_ID=
FINANCE_EDITORS=
FINANCE_BOT_TOKEN=
FINANCE_LEGACY_CHAT=
OPENAI_API_KEY=
FINANCE_MODEL=gpt-4.1-mini
~~~

6. FINANCE_EDITORS chứa tên đăng nhập Basic Auth cách nhau bằng dấu phẩy, không thêm khoảng trắng. Trong portfolio chạy các lệnh sau. Chỉ chạy một replica worker. Đảm bảo proxy HTTPS không cache API.

~~~sh
docker compose --profile finance config -q
docker compose --profile finance up -d --build finance-api finance-worker
docker compose up -d portfolio-web-1
docker compose exec portfolio-web-1 nginx -t
docker compose exec portfolio-web-1 nginx -s reload
docker compose --profile finance logs --tail=40 finance-worker
~~~

7. Bật lại trigger. Kiểm tra giao dịch mẫu theo thứ tự gửi ngay, ghi một dòng, thay đổi nội dung cùng ID, reply, sửa web, đối chiếu tổng chi và kiểm tra batch thứ hai không tạo tin mới. Worker nghỉ 30 giây sau mỗi vòng, dashboard cache 15 giây và làm mới 60 giây khi đang mở. Kiểm tra các event treo hoặc stale trên tab. Đối chiếu phân loại trước khi bật AI.
8. Khôi phục bằng cách dừng worker, tắt FINANCE_EDITORS, phục hồi phiên bản GAS và API trước đó. Giữ bản sao dữ liệu cùng sự kiện mới, ghép theo Mess ID trước khi khôi phục công thức. Không chép đè bản cũ lên giao dịch phát sinh mới.

## Kiểm thử và giới hạn

Từ google_appscripts chạy `node tests/finance.cjs`. Từ family-finance chạy `python3 -m unittest discover -s pipeline/tests -v` với requests như trong Docker. Bộ test dùng dữ liệu giả, không phát cảnh báo thật.

Batch hiện đọc toàn bộ hai fact và lịch sử sự kiện, chỉ ghi phần thay đổi. Theo dõi quota và thời gian xử lý khi dữ liệu lớn. Nếu cần mở rộng, chuyển sang chỉ mục theo Mess ID và hàng đợi có checkpoint. Các phần mở rộng chưa có trong v1 gồm đối soát khoản đã thu lại, chia nhiều nhóm tùy số tiền, tự phát hiện gian lận, nhắc chi định kỳ và tạo quy tắc nhiều điều kiện bằng hội thoại.
