# Werewolf Online – Company Edition

Nền tảng Ma Sói trực tuyến, tổ chức theo npm workspaces để frontend, API/realtime server và hợp đồng chia sẻ được phát triển độc lập.

## Cấu trúc

```text
apps/
  server/       Express API và Socket.IO server (TypeScript)
  web/          React, Vite, Tailwind CSS và Socket.IO client
packages/
  shared/       Kiểu sự kiện realtime dùng chung
.env.example
```

## Chức năng hiện có

- Trang chủ responsive, tạo phòng và tham gia bằng mã 6 ký tự.
- Sảnh chờ realtime: danh sách người chơi, trạng thái sẵn sàng, chat và quyền chủ phòng.
- Sức chứa cấu hình được từ 6 đến 12; chỉ bắt đầu khi đủ chính xác số người đã chọn, mọi người trực tuyến/sẵn sàng và số vai trò khớp sức chứa.
- HOST chọn bộ vai trò Classic, Balanced, Special hoặc Custom; mọi thay đổi được xác thực và đồng bộ từ server.
- Mười vai trò: Dân làng, Ma Sói, Tiên tri, Bảo vệ, Phù thủy, Thợ săn, Cupid, Dân làng bị nguyền, Người hóa sói và Thầy đồng.
- Đêm: mỗi Sói chọn một mục tiêu; nếu các lựa chọn Sói hòa nhau, server chọn ngẫu nhiên một mục tiêu và chỉ xử lý một đòn cắn. Tiên tri điều tra riêng tư, Bảo vệ che chở, Phù thủy cứu/độc và Cupid ghép đôi đêm đầu. Trong pha biểu quyết, chỉ Sói còn sống thấy mũi tên đánh dấu mục tiêu Sói đã chọn.
- Người hóa sói luôn thuộc phe Dân, nhưng Tiên tri nhận kết quả Ma Sói; họ không tham gia chat Sói hoặc tính là Sói khi xét thắng. Dân làng bị nguyền vẫn hóa Sói nếu bị tấn công mà không được bảo vệ/cứu.
- Thầy đồng trò chuyện với toàn bộ người chết trong kênh linh hồn ban đêm và có 15 giây để hồi sinh một người sau khi xử lý tử vong/Thợ săn của đêm, trước khi server kiểm tra chiến thắng. Người chết giữ nguyên role và kỹ năng; kỹ năng đã dùng được giữ qua reconnect.
- Thợ săn có thể bắn khi chết; hiệu ứng tình nhân và điều kiện thắng được xử lý trên server.
- Ban ngày có 15 phút thảo luận theo deadline của server, đồng hồ đồng bộ qua timestamp khi kết nối lại; hết giờ tự chuyển sang biểu quyết kín có tổng phiếu realtime, hòa phiếu không loại ai.
- Chat sảnh, chat Sói ban đêm, chat công khai, chat người chết và kênh linh hồn ban đêm được giới hạn người nhận phía server.
- Kết quả cho phép người chơi quay lại cùng sảnh; ván mới chỉ mở khi toàn bộ thành viên còn trong phòng đã xác nhận.
- Kết nối lại bằng session trong `sessionStorage` (không lưu vai trò bí mật ở trình duyệt).
- Voice dùng kết nối WebRTC trực tiếp giữa các trình duyệt, báo hiệu qua Socket.IO đã xác thực theo phòng; micro mặc định tắt, loa và âm lượng từng người được điều khiển riêng trên thiết bị người nghe.
- API kiểm tra trạng thái tại `GET /api/health`; CORS giới hạn theo `ALLOWED_ORIGINS`.

### Luật mặc định của vai trò mới

- Phù thủy có một bình cứu và một bình độc trong cả ván; mặc định có thể dùng cả hai cùng một đêm. Bình cứu chỉ chặn mục tiêu bị Sói chọn; bình độc vẫn giết mục tiêu đó.
- Cupid không thể chọn chính mình theo mặc định. Nếu ghép đôi khác phe, cặp đôi thắng khi là hai người sống cuối cùng.
- Thợ săn được phép bỏ lượt bắn theo cấu hình. Nếu không phản hồi trong 30 giây, lượt bắn tự bỏ để ván không bị kẹt.
- Bảo vệ có thể tự bảo vệ nhưng không thể chọn cùng một người trong hai đêm liên tiếp. Dân làng bị nguyền không hóa Sói nếu đòn bị chặn/cứu; nếu đồng thời trúng độc thì chết ở vai trò bị nguyền.
- Nếu số phiếu cao nhất bị hòa, không ai bị loại trong ngày đó.

Tài khoản, mật khẩu phòng, danh sách phòng công khai và PostgreSQL/Prisma chưa được triển khai. Phòng, cấu hình và ván chơi lưu trong bộ nhớ của tiến trình backend; khởi động lại backend sẽ kết thúc các phòng đang chơi.

## Chạy trên máy tính

Yêu cầu Node.js 20 trở lên và npm.

Mở PowerShell tại thư mục dự án. Nếu terminal đang ở thư mục khác, chuyển đến thư mục dự án trước:

```powershell
Set-Location "D:\Work\Werewolf online"
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
npm.cmd install
npm.cmd run dev
```

Mở [http://localhost:5173](http://localhost:5173). Frontend chạy ở cổng `5173`, API và Socket.IO ở cổng `3001`.

`npm.cmd` gọi trực tiếp npm trên Windows, tránh lỗi PowerShell chặn chạy `npm.ps1`. Nếu dự án nằm ở đường dẫn khác, thay đường dẫn trong lệnh `Set-Location`.

## Cách chơi thử

1. Mở trang web, chọn **Tạo phòng mới**, nhập tên và tạo phòng.
2. Chọn sức chứa từ 6–12 và cấu hình vai trò; chia sẻ mã phòng 6 ký tự.
3. Mọi người chọn **Tham gia phòng**, nhập mã, rồi bấm **Tôi đã sẵn sàng**. Chỉ bắt đầu khi đủ chính xác sức chứa.
4. Mỗi người chỉ thấy vai trò và hành động riêng của mình. Làm theo hướng dẫn khi đêm xuống; ban ngày thảo luận và biểu quyết.
5. Sau kết quả, mỗi người chọn **Quay lại sảnh**. Sảnh được đặt lại khi tất cả thành viên còn trong phòng xác nhận; cấu hình và mã phòng được giữ nguyên.

Để thử trên một máy, mở nhiều cửa sổ trình duyệt riêng (hoặc dùng máy khác trong cùng mạng); mỗi cửa sổ tham gia bằng một tên khác nhau. Mọi cửa sổ cần truy cập được cùng một backend.

Để thiết bị khác trong cùng Wi-Fi truy cập máy dev, thêm origin Vite đang hiển thị dưới `Network` vào `ALLOWED_ORIGINS` trong `.env` (cùng với `http://localhost:5173`, phân tách bằng dấu phẩy), rồi khởi động lại backend. Đây chỉ là truy cập trong mạng nội bộ, chưa phải triển khai Internet công khai.

### Voice

Trong phòng, bật **Micro** để xin quyền truy cập; micro tắt mặc định và sẽ tự tắt khi mất kết nối hoặc rời phòng. **Loa** chỉ tắt tiếng đầu ra trên thiết bị của bạn. Mở danh sách voice để chỉnh âm lượng từng người và xem trạng thái kết nối/micro/đang nói. Trình duyệt cần HTTPS (hoặc localhost) và quyền micro để gửi âm thanh.

Voice hiện dùng WebRTC mesh với STUN miễn phí để các trình duyệt thử kết nối trực tiếp; Socket.IO chỉ chuyển tiếp tín hiệu cho người chơi trong cùng phòng. Một số NAT, firewall hoặc mạng công ty có thể chặn kết nối trực tiếp. Để voice hoạt động ổn định qua mọi loại mạng, cần triển khai TURN relay có thông tin xác thực an toàn; dự án hiện chưa cấu hình TURN/SFU. Kết nối mesh cũng tạo một kết nối tới mỗi người chơi khác, vì vậy tải mạng tăng theo số người bật micro.

Build và kiểm tra kiểu:

```powershell
npm.cmd run build
npm.cmd run typecheck
npm.cmd test
```

## Biến môi trường

| Tên | Mặc định | Mô tả |
| --- | --- | --- |
| `PORT` | `3001` | Cổng backend |
| `HOST` | `0.0.0.0` | Địa chỉ bind backend |
| `ALLOWED_ORIGINS` | `http://localhost:5173` | Danh sách origin frontend, phân tách bằng dấu phẩy |
| `VITE_SOCKET_URL` | `window.location.origin` | URL backend Socket.IO; đặt thành URL backend khi frontend và backend deploy riêng |
| `VITE_BASE_PATH` | `/` | Đường dẫn base của Vite; GitHub Pages workflow tự đặt theo tên repository |

## Triển khai

Frontend được triển khai lên GitHub Pages; backend Express/Socket.IO được triển khai thành Web Service trên Render.

1. Đẩy project lên GitHub. Workflow `.github/workflows/deploy-pages.yml` mặc định chạy khi có push lên nhánh `main`; nếu nhánh chính khác tên, cập nhật workflow.
2. Tạo Render Blueprint từ repository này để Render đọc `render.yaml`. Khi được yêu cầu, đặt `ALLOWED_ORIGINS` thành origin của GitHub Pages, ví dụ `https://TEN-TAI-KHOAN.github.io` (không thêm đường dẫn repository và không có dấu `/` cuối). Bật WebSocket và polling mặc định của Socket.IO.
3. Sau khi Render tạo backend, lấy URL service, ví dụ `https://werewolf-online-api.onrender.com`.
4. Trong GitHub repository, mở **Settings → Secrets and variables → Actions → Variables**, tạo biến `VITE_SOCKET_URL` với URL Render ở bước trước (không thêm `/` cuối).
5. Mở **Settings → Pages**, chọn **GitHub Actions** làm nguồn deploy. Push lên `main` hoặc chạy workflow thủ công; trang sẽ có URL dạng `https://TEN-TAI-KHOAN.github.io/TEN-REPOSITORY/`.

Workflow tự đặt Vite base path theo tên repository. GitHub Pages miễn phí thường yêu cầu repository public; mã nguồn trong repository public sẽ được mọi người xem. Nếu cần giữ mã nguồn riêng tư, hãy dùng Render Static Site cho frontend thay vì GitHub Pages.

Render Free có thể đưa backend vào trạng thái ngủ khi không hoạt động; lần kết nối đầu sau đó có thể chậm. Phòng và ván đang lưu trong bộ nhớ của một tiến trình backend, vì vậy restart hoặc redeploy sẽ kết thúc các ván đang chơi. Không chạy nhiều instance backend nếu chưa có shared state. Đây phù hợp để thử nghiệm, chưa phải cấu hình production có lưu trữ bền vững.
