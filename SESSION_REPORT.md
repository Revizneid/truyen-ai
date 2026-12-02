# Báo cáo hoàn thiện Mộc Văn — Admin Giai đoạn 1, 2 & 3

**Ngày cập nhật**: 2026-12-02  
**Repository**: https://github.com/Revizneid/truyen-ai (nhánh `main`)  
**Production URL**: https://mocvan.vercel.app  
**Trang Quản trị**: https://mocvan.vercel.app/admin  

---

## 1. Bảo mật & Hạ tầng Vercel
- **`ADMIN_PASSWORD`**: Đã thiết lập trên cả 3 môi trường Vercel (`Production`, `Preview`, `Development`). Truy cập `/admin` chưa đăng nhập sẽ tự động chuyển hướng sang `/admin/login`.
- **Database Neon PostgreSQL (`mocvan-db`)**: Đã kết nối trực tiếp vào project `mocvan` (`DATABASE_URL`). Tự động tạo và nâng cấp schema cho 4 bảng:
  - `novels` (thêm `tags`, `views`)
  - `chapters` (thêm `is_published`, `publish_at`, `views`)
  - `genres` (quản lý thể loại động)
  - `chapter_revisions` (lưu lịch sử sửa từng chương)

---

## 2. Tính năng Giai đoạn 1 (Trình biên tập nâng cao)
- **Nhập hàng loạt chương (Bulk Import)**: Hỗ trợ tải file `.txt` / `.md` hoặc dán văn bản dài, tự động nhận diện tiêu đề (`Chương 1: ...`, `Hồi 2 - ...`, `Chapter ...`), xem trước số chương/số chữ và chọn **Xuất bản ngay** hoặc **Lưu Nháp** (`POST /api/admin/novels/[slug]/chapters/bulk`).
- **Trạng thái Nháp & Hẹn giờ đăng (`publishAt`)**: Cho phép lưu chương nháp hoặc đặt lịch xuất bản theo ngày/giờ; các trang đọc công khai tự động lọc và chỉ hiển thị chương đã đến hạn xuất bản.
- **Đánh lại số chương (`1..N`)**: Nút **Đánh lại số** sắp xếp và đánh số tuần tự lại toàn bộ chương khi chèn/xóa chương giữa chừng (`POST /api/admin/novels/[slug]/chapters/reindex`).
- **Xem trước trực tiếp (Live Reader Preview)** & **Tự động lưu nháp (Auto-save)**: Chia đôi màn hình khi soạn chương để xem trước đúng font `Lora` như trang đọc, đồng thời tự lưu nháp vào `localStorage` để khôi phục nếu lỡ đóng tab.

---

## 3. Tính năng Giai đoạn 3 (Vận hành, Thể loại động & Thống kê)
- **Quản lý thể loại động & Tags**: Tab **Thể loại** trong `/admin` cho phép thêm/xóa thể loại (`GET/POST/DELETE /api/admin/genres`), đồng bộ trực tiếp ra bộ lọc trang chủ (`/`), kèm trường `tags` trên mỗi truyện.
- **Lịch sử sửa chương (Revision History)**: Tự động lưu phiên bản cũ vào `chapter_revisions` mỗi lần cập nhật chương trên PostgreSQL; hỗ trợ xem lại và **Khôi phục** (`GET /api/admin/novels/[slug]/chapters/[number]/revisions`).
- **Thống kê lượt đọc thực tế (`POST /api/views`)**: Ghi nhận lượt đọc theo truyện và từng chương khi độc giả mở trang đọc; hiển thị Top truyện theo lượt đọc trong tab **Thống kê & Kiểm tra**.
- **Kiểm tra chất lượng nội dung (`analyzeLibraryQuality`)**: Tự động cảnh báo truyện chưa có chương, chương bị lệch/nhảy số thứ tự, chương quá ngắn (< 80 chữ) và số lượng chương đang ở trạng thái Nháp.

---

## 4. Kết quả kiểm thử
- `npm.cmd test`: **40/40** unit test pass (`tests/novels.test.ts`, `tests/auth.test.ts`, `tests/factory.test.ts`, `tests/factory-integration.test.ts`, `tests/llm-provider.test.ts`).
- `npm.cmd run lint`: **0 lỗi**.
- `npm.cmd run build`: Build production Next.js 16.4.6 thành công.
