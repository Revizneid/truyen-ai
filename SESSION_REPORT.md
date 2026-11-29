# Báo cáo kết quả Session — Mộc Văn (`mocvan.vercel.app`)

**Ngày cập nhật**: 2026-11-29  
**Repository**: https://github.com/Revizneid/truyen-ai (nhánh `main`)  
**Production URL**: https://mocvan.vercel.app  
**Vercel Dashboard**: https://vercel.com/revizneids-projects/mocvan  

---

## 1. Các hạng mục đã hoàn thành

### A. MVP Trang đọc truyện chữ phong cách Minimalism
- **Khung ứng dụng**: Next.js 16.4.6 (App Router, Turbopack), TypeScript, Tailwind CSS v4, `lucide-react`, font `Lora` / `Inter` / `JetBrains Mono`.
- **Trang chủ (`/`)**:
  - Banner **Đọc tiếp** hiển thị truyện đọc gần nhất và tiến độ `%`.
  - Tìm kiếm không dấu tiếng Việt (phím tắt `/`), lọc theo thể loại và trạng thái (`Hoàn thành`, `Đang ra`).
  - 6 tác phẩm mẫu hoàn chỉnh trong `src/data/novels.ts`.
- **Chi tiết truyện (`/truyen/[slug]`)**:
  - Thông tin tác phẩm, thời gian đọc ước tính, lưu vào tủ sách, mục lục đảo chiều (`Cũ → Mới` / `Mới → Cũ`).
- **Trình đọc tập trung (`/truyen/[slug]/[chapter]`)**:
  - Thanh tiến trình đọc `2px`, tự động lưu vị trí đọc vào `localStorage`.
  - Tùy chỉnh 3 nền giấy (`Sáng`, `Giấy vàng`, `Đêm tối`), font chữ (`Lora` / `Inter`), cỡ chữ (`15–26px`), giãn dòng (`1.6 / 1.8 / 2.0`), độ rộng trang (`Hẹp / Vừa / Rộng`).
  - Drawer Mục lục nhanh, **Chế độ tập trung (Zen Mode)**, phím tắt `←` / `→` chuyển chương.
- **Tủ sách (`/tu-sach`)**:
  - Quản lý danh sách **Đang đọc** và **Đã lưu**.

### B. Nâng cấp Admin Giai đoạn 2 (PostgreSQL + APIs + Auth)
- **Trang Quản trị (`/admin`)** & **Đăng nhập (`/admin/login`)**:
  - CRUD đầy đủ cho truyện và chương, đếm số đoạn / số chữ theo thời gian thực, Xuất/Nhập JSON, Khôi phục mặc định.
  - Xác thực qua `ADMIN_PASSWORD` (HMAC-SHA256 session cookie HTTP-only + `timingSafeEqual`).
- **REST APIs**:
  - `POST /api/admin/auth/login`, `POST /api/admin/auth/logout`
  - `GET/POST/PUT /api/admin/novels`, `DELETE /api/admin/novels/[slug]`
  - `POST /api/admin/novels/[slug]/chapters`, `DELETE /api/admin/novels/[slug]/chapters/[number]`
- **Cơ sở dữ liệu Neon PostgreSQL (`mocvan-db`)**:
  - Đã khởi tạo và gắn trực tiếp vào project `mocvan` trên Vercel (`production`, `preview`, `development`).
  - `src/lib/db.ts` tự động tạo bảng `novels`, `chapters` và seed dữ liệu mẫu khi chạy lần đầu.
  - Dữ liệu đăng từ `/admin` được lưu tập trung trên PostgreSQL, đồng bộ giữa máy tính và điện thoại.

---

## 2. Kiểm thử đã chạy
- `npm.cmd test`: **13/13** unit test pass (`tests/novels.test.ts`, `tests/auth.test.ts`).
- `npm.cmd run lint`: **0 lỗi**.
- `npm.cmd run build`: Build production thành công.

---

## 3. Lưu ý vận hành
1. **Khóa mật khẩu `/admin`**: Nếu muốn yêu cầu mật khẩu khi vào `/admin`, thêm biến môi trường `ADMIN_PASSWORD` trong **Vercel Dashboard → `mocvan` → Settings → Environment Variables** rồi redeploy.
2. **Truyện cũ từng lưu Local trên trình duyệt**: Nếu trước đó bạn có tạo truyện ở chế độ Local (trước khi gắn `mocvan-db`), hãy mở `/admin` trên máy cũ, bấm **Xuất JSON** (hoặc sao chép lại) rồi **Nhập JSON** vào bản đã kết nối PostgreSQL.
3. **Deployment Protection**: Project hiện đang bật `vercel_authentication` mặc định của team; nếu muốn mở công khai không cần đăng nhập Vercel, tắt Deployment Protection trong phần Settings của project trên Vercel.

