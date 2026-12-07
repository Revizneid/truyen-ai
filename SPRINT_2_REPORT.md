# Báo cáo Triển khai Sprint 2 — Editorial QA Room, Targeted Polish & Chẩn đoán Vercel Sprint 1

Ngày: 2026-12-07

## 1. Kết quả điều tra nguyên nhân không thấy API & UI Sprint 1 trên `mocvan.vercel.app`

- **Hiện tượng quan sát được**:
  - `GET https://mocvan.vercel.app/api/admin/factory/keys` trả về `404`.
  - `GET https://mocvan.vercel.app/api/admin/factory` trả về schema cũ (`cloudProviders` chưa có `geminiUtilityModel`, `geminiKeyCount`, `geminiActiveKeyCount`).
- **Nguyên nhân gốc rễ (đã xác minh từ Vercel CLI)**:
  - Trên máy local và `origin/main` đã có commit Sprint 1 `646f6f3` (`feat: implement story factory and key pool management system`, timestamp `13:24:34 +07:00` / `06:24:34 UTC`).
  - Tuy nhiên, bản build Production đang gắn alias `https://mocvan.vercel.app` (`mocvan-b2cqm0ryf-revizneids-projects.vercel.app`, ID `dpl_6JK2Ufff2ttAgUtBFCfCFoJyeG72`, tạo lúc `06:26:01 UTC`) lại **clone commit `9c2b961`**, nên trong danh sách route của bản build đó hoàn toàn chưa có `/api/admin/factory/keys` và `/api/admin/factory/keys/[id]/test`, cũng chưa có `KeyPoolSection.tsx`.
- **Cách khắc phục**:
  - Sau khi hoàn thành Sprint 2 và kiểm thử sạch (`npm.cmd test`, `npm.cmd run lint`, `npm.cmd run build`), cần deploy bản mới nhất lên Production Vercel (qua push nhánh `main` và `vercel deploy --prod`) để đưa cả **Sprint 1 (Tab API Keys & Quota)** và **Sprint 2** lên `https://mocvan.vercel.app`.

---

## 2. Các hạng mục đã triển khai trong Sprint 2

### 2.1. Chế độ sản xuất Cloud AI (`economy` vs `studio-quality`)
- **`src/types/novel.ts`**, **`src/lib/db.ts`**:
  - Thêm type `FactoryProductionMode = "economy" | "studio-quality"`.
  - Thêm cột idempotent `production_mode TEXT NOT NULL DEFAULT 'economy'` vào `factory_pipelines`.
- **`src/lib/factory-repo.ts`**, **`src/app/api/admin/factory/pipeline/route.ts`**:
  - Lưu, đọc và truyền `productionMode` trong `getFactoryOverviewFromStore`, `upsertFactoryPipelineDb`, `claimFactoryJobDb`.
- **`src/lib/factory-cloud.ts`**:
  - Chế độ **`economy`** (mặc định tối ưu Free Tier): rút gọn còn **2 call chính** (`Writer` → `Summary JSON`), chỉ gọi bước chỉnh độ dài nếu bản thảo bị lệch ra ngoài `[minWords, maxWords]`.
  - Chế độ **`studio-quality`**: chạy đầy đủ quy trình `Outline Planner` → `Writer` → `Word Count Revision` (nếu lệch ngưỡng) → `Summary JSON`.

### 2.2. Sửa bản nháp có chủ đích bằng AI (`Targeted Polish`) & Lịch sử bản cũ
- **`src/lib/factory.ts`**: Thêm pure helper `buildDraftPolishPrompt()` giữ Story Bible, đoạn kết Chương N-1, văn phong và sửa đúng theo chỉ dẫn biên tập.
- **`src/lib/factory-repo.ts`**:
  - `getFactoryDraftContextDb()`: Trả về bản nháp cùng `previousEnding` (4 đoạn cuối Chương N-1), `targetWords`, `minWords`, `maxWords` để hiển thị đối chiếu 2 cột.
  - `applyPolishedDraftDb()`: Lưu bản cũ thành `DraftRevisionSnapshot` vào `qa_json.revisionHistory` (giữ tối đa 5 bản gần nhất để khôi phục nhanh), chấm lại QA score và cập nhật `factory_job_drafts` + `factory_jobs` trong transaction.
  - `approveFactoryDraftDb()`: Bảo toàn `revisionHistory` khi duyệt bản nháp.
- **`src/lib/factory-cloud.ts`** & **`src/app/api/admin/factory/jobs/[id]/polish/route.ts`**:
  - Tạo route Admin `PATCH /api/admin/factory/jobs/[id]/polish` (`maxDuration = 300`), xác thực `isAdminAuthenticated()`, validate chỉ dẫn `<= 2.000` ký tự, gọi Key Pool và lưu kết quả QA mới.

### 2.3. Giao diện Phòng Biên tập QA Split-View & Batch Production Runner
- **`src/components/admin/FactoryPanel.tsx`**:
  - **Phòng Biên tập QA 2 cột**:
    - Cột trái: hiển thị đoạn kết Chương N-1 để kiểm tra móc nối, QA checklist (`hardErrors`, `softWarnings`), đếm chữ trực tiếp và danh sách `Lịch sử chỉnh sửa` kèm nút **Khôi phục vào khung sửa**.
    - Cột phải: thanh **Sửa có chủ đích bằng AI (Targeted Polish)**, trình soạn thảo tiêu đề/nội dung (đếm đoạn + đếm chữ trực tiếp)/tóm tắt/`keyEvents`/`characterStates`, cùng các nút **Duyệt & Hẹn giờ**, **Duyệt & Đăng ngay (`publishNow: true`)**, **Viết lại** và **Từ chối**.
  - **Batch Production Runner**: Cho phép nhập số lượng `1–10` chương, chạy tuần tự với chỉ báo tiến độ trực tiếp và nút **Dừng**. Ở chế độ mặc định `autoPublish=false`, batch tự dừng lịch sự ngay khi chương đầu tạo xong bản nháp chờ duyệt QA để admin kiểm soát chất lượng; khi bật `autoPublish=true`, batch viết nối tiếp tự động nhiều chương và xoay vòng Gemini Key Pool.
  - **Cài đặt Pipeline**: Bổ sung bộ chọn `Chế độ sản xuất Cloud AI (Production Mode)`.

---

## 3. Kiểm thử & Lưu ý vận hành

- Đã bổ sung unit test cho `buildDraftPolishPrompt` trong `tests/factory.test.ts`.
- Kết quả kiểm thử local sau chỉnh sửa cuối cùng:
  - `npm.cmd test`: 57/57 unit test qua 13 suites đạt (`fail 0`, riêng `tests/factory-integration.test.ts` bị skip vì không có kết nối nhánh Neon thử hợp lệ).
  - `npm.cmd run lint`: 0 lỗi, 0 cảnh báo.
  - `npm.cmd run build`: Next.js 16.4.6 compile & typecheck thành công, build 59/59 route bao gồm `/api/admin/factory/keys`, `/api/admin/factory/keys/[id]/test` và `/api/admin/factory/jobs/[id]/polish`.
- Lưu ý: Trên `mocvan.vercel.app`, biến môi trường `API_KEY_ENCRYPTION_SECRET` đã được cấu hình sẵn trên Production; migration idempotent (`ADD COLUMN IF NOT EXISTS production_mode`) chạy tự động khi route factory đầu tiên kết nối Neon PostgreSQL.

