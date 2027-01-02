# Báo cáo Kết nối Lưu trữ, Đẩy GitHub & Triển khai Production: Manga Studio

> **Ngày thực hiện:** 2026-12-29  
> **Repository:** `https://github.com/Revizneid/truyen-ai.git` (nhánh `main`, commit `eb7d050`)  
> **Production URL:** `https://mocvan.vercel.app`  
> **Vercel Deployment ID:** `dpl_LVWFcZCzrR2AwVz4WGBj5QYjeTdc` (`READY`)

---

## 1. Kết quả Kết nối Hạ tầng Lưu trữ Ảnh

| Nhà cung cấp | Trạng thái | Chi tiết kỹ thuật |
| :--- | :--- | :--- |
| **Vercel Blob (Ưu tiên)** | ✅ **Đã kết nối & Kiểm chứng live** | Đã tạo store **`mocvan-manga`** (`store_KxEgPMcTMuHYEXBn`) tại region **`sin1` (Singapore)**, access **`public`**, liên kết trực tiếp vào project `mocvan` trên Vercel (Production, Preview, Development) và đồng bộ `BLOB_READ_WRITE_TOKEN` về `.env.local`. Đã chạy test upload + xóa ảnh thật (`manga/healthcheck/init-test.png`) thành công. |
| **Cloudflare R2 (Song song / Fallback)** | ⚠️ **Chưa đăng nhập Cloudflare** | Driver `@aws-sdk/client-s3` và logic fallback trong `src/lib/media-storage.ts` đã sẵn sàng, nhưng `wrangler` trên máy chưa đăng nhập (`You are not authenticated. Please run wrangler login`). Cần bổ sung 5 biến môi trường R2 để kích hoạt chạy song song. |

### Hướng dẫn kích hoạt Cloudflare R2 song song (khi cần)
1. Tạo bucket R2 (ví dụ `mocvan-manga`) trên Cloudflare Dashboard (hoặc chạy `npx wrangler login` rồi `npx wrangler r2 bucket create mocvan-manga`), bật **Public Access / Custom Domain**.
2. Tạo **R2 API Token** (quyền Object Read & Write).
3. Thêm 5 biến sau vào **Vercel Project Settings → Environment Variables** (và `.env.local` nếu chạy local):
   - `R2_ACCOUNT_ID`
   - `R2_ACCESS_KEY_ID`
   - `R2_SECRET_ACCESS_KEY`
   - `R2_BUCKET_NAME`
   - `R2_PUBLIC_URL`
*(Không cần sửa code — `mediaStorage` sẽ tự động nhận diện R2 làm fallback song song cho Vercel Blob).*

---

## 2. Kết quả Đẩy GitHub & Triển khai Production

### 2.1. GitHub (`origin/main`)
- Commit **`eb7d050`**: `feat(manga-studio): implement monochrome Manga Studio MVP (Stages 1-4)`
- Tổng cộng **35 files** (gồm toàn bộ mã nguồn Giai đoạn 1–4, 4 bảng DB mới, unit tests `tests/manga.test.ts`, và 5 tài liệu báo cáo trong `docs/`). Không commit `.env.local` hay bất kỳ secret nào.

### 2.2. Vercel Production (`https://mocvan.vercel.app`)
- Triển khai qua `npx vercel --prod --yes` thành công (`readyState: READY`, thời gian build `33.4s`).
- Kiểm tra HTTP thực tế trên Production:
  - `GET https://mocvan.vercel.app/truyen/vox-famiglia` → **`200 OK`**
  - `GET https://mocvan.vercel.app/api/admin/manga/storage` (chưa đăng nhập) → **`401 Unauthorized`** (xác nhận bảo vệ admin hoạt động đúng).

---

## 3. Hướng dẫn Dùng thử Nhanh trên Production
1. Truy cập `https://mocvan.vercel.app/admin/login` và đăng nhập Admin.
2. Vào **Mộc Văn Studio** → chọn truyện (ví dụ *Huyền Sử Gia Tộc*) → mở tab **`Manga Studio`** (`/admin/studio/vox-famiglia/manga`).
3. Bấm **Kiểm tra Lưu trữ** để xác nhận kết nối `vercel-blob` trên Production.
4. Bấm **Trích xuất từ Story Bible (AI)** để tạo **Character Visual Sheets**.
5. Chọn **Chương 1** → bấm **Chuyển thể AI** → mở **Storyboard Editor** → bấm **Sinh ảnh Đen trắng**, kéo thả bong bóng thoại tiếng Việt và bấm **Xuất bản** để xem kết quả tại `/truyen/vox-famiglia/manga/1`.

