# Báo cáo Hiện trạng & Phương án Tổng thể: Nhà máy Sáng tác & Đăng truyện Tự động Mộc Văn

**Ngày cập nhật**: 2026-11-30  
**Production URL**: https://mocvan.vercel.app  
**Trang Quản trị / Nhà máy AI**: https://mocvan.vercel.app/admin  
**Repository**: https://github.com/Revizneid/truyen-ai (nhánh `main`)  

---

## 1. Báo cáo Hiện trạng Hệ thống (Đã hoàn thành đến hết Sprint 1)

### 1.1. Hạ tầng Webapp & Database
- **Frontend & Backend**: Next.js 16.4.6 (App Router, Turbopack), TypeScript, Tailwind CSS v4, deploy trên Vercel (`mocvan`).
- **Database**: Neon PostgreSQL (`mocvan-db`) đã kết nối trực tiếp (`DATABASE_URL` trên Production, Preview, Development).
- **Bảo mật**: Đã cấu hình `ADMIN_PASSWORD` trên Vercel, xác thực bằng HMAC-SHA256 HTTP-only cookie (`src/lib/auth.ts`) và hỗ trợ `FACTORY_WORKER_TOKEN` (`Authorization: Bearer ...`) cho worker tự động.
- **Thư viện truyện hiện có**: 7 bộ truyện trên PostgreSQL, trong đó **Huyền Sử Gia Tộc** (`slug: vox-famiglia`) đã có đầy đủ **7 chương** (bao gồm Chương 7: *Xuống Long địa* lấy từ `chat.z.ai`).

### 1.2. Các hạng mục đã hoàn thành trong Sprint 1 (Nhà máy AI)
1. **Schema PostgreSQL mở rộng** (`src/lib/db.ts`):
   - `story_bibles`: Lưu hồ sơ thế giới, nhân vật, cốt truyện, văn phong, arc hiện tại, số chữ mục tiêu.
   - `chapter_summaries`: Lưu tóm tắt từng chương và trạng thái nhân vật để giữ trí nhớ dài hạn cho AI.
   - `factory_pipelines`: Lưu cấu hình tự động theo từng truyện (`enabled`, `provider`, `chat_url`, `auto_publish`, `publish_interval_hours`, `min_words`, `max_words`).
   - `factory_jobs`: Hàng đợi sản xuất (`pending`, `running`, `qa_review`, `completed`, `failed`), prompt đã đóng gói, điểm QA, số lần thử và lịch xuất bản.
2. **Logic & Helper thuần** (`src/lib/factory.ts`, `src/lib/factory-repo.ts`):
   - `buildFactoryPrompt`: Tự động ghép Story Bible + 5 tóm tắt chương gần nhất + đoạn kết chương trước thành prompt chuẩn cho từng chương mới.
   - `cleanGeneratedProse`: Loại bỏ câu chào/kết thừa của chatbot.
   - `computeScheduledPublishAt`: Tính mốc thời gian hẹn giờ đăng cách đều theo giờ.
3. **Factory REST APIs**:
   - `GET /api/admin/factory`
   - `POST /api/admin/factory/bible`
   - `POST /api/admin/factory/pipeline`
   - `POST / PATCH / DELETE /api/admin/factory/jobs`
   - `POST /api/admin/factory/summaries`
4. **Giao diện Webapp (`/admin` → Tab "Nhà máy AI")** (`src/components/admin/FactoryPanel.tsx`):
   - Chọn truyện, cấu hình Pipeline, biên tập Story Bible, đặt hàng sản xuất $N$ chương, xem/quản lý hàng đợi `factory_jobs` và cập nhật trí nhớ tóm tắt chương.
5. **Tool Auto cục bộ (MVP)** (`scripts/auto-zai.mjs`):
   - Kết nối Chrome Remote Debugging (`DevToolsActivePort`), điều khiển `chat.z.ai` viết chương tiếp theo và đẩy trực tiếp lên Neon PostgreSQL (`npm.cmd run auto:zai`).

---

## 2. Phương án Tổng thể Nhà máy Sáng tác & Đăng truyện Tự động

### 2.1. Kiến trúc 2 tầng (Control Plane + Worker Plane)
- **Web Control Plane (`mocvan.vercel.app/admin`)**: Trung tâm điều phối dữ liệu — lưu Story Bible, trí nhớ tóm tắt, hàng đợi công việc, kết quả QA và lịch đăng.
- **Worker Execution Plane (2 chế độ chạy song song hoặc thay thế)**:
  - **Local Chrome Worker (`scripts/auto-zai.mjs`)**: Poll job `pending` từ `mocvan.vercel.app/api/admin/factory`, gửi `promptUsed` vào `chat.z.ai`, thu kết quả, chạy QA và đẩy chương + tóm tắt về server.
  - **Cloud API Worker (Vercel Cron `/api/cron/factory`)**: Khi gắn `ZAI_API_KEY` hoặc `GEMINI_API_KEY`, server tự động chạy định kỳ 24/7 trên cloud mà không cần bật máy tính.

### 2.2. Quy trình sản xuất khép kín 6 bước
1. **Context Builder**: Ghép Story Bible + 5 tóm tắt chương gần nhất + 500 chữ cuối chương trước.
2. **Outline Planner**: Lập dàn ý 3–5 cảnh cho chương mới để giữ nhịp truyện ổn định.
3. **Writer**: Sinh toàn văn đúng định dạng `# Chương N: <Tiêu đề>` và độ dài mục tiêu.
4. **Quality Gate (QA)**: Cắt lời thừa AI, kiểm tra ngưỡng chữ (`min_words..max_words`), kiểm tra trùng lặp; tự retry nếu lỗi hoặc đưa vào `qa_review` để Admin duyệt.
5. **Auto-Summarizer**: Tự trích xuất tóm tắt 150–250 chữ sau mỗi chương lưu vào `chapter_summaries`.
6. **Smart Scheduler**: Gán `publishAt` để rải lịch xuất bản đều đặn (ví dụ 20:00 mỗi ngày) dù nhà máy viết dồn nhiều chương trước.

---

## 3. Lộ trình tiếp theo (Sprint 2 & Sprint 3)

### Sprint 2 — Nâng cấp `auto-zai.mjs` thành Worker kết nối Hàng đợi & QA
- Thêm chế độ `npm.cmd run auto:zai -- --watch` để worker tự poll `GET /api/admin/factory` (dùng `FACTORY_WORKER_TOKEN`).
- Tự động lấy `promptUsed` từ job `pending`, chuyển trạng thái sang `running`, gửi lên `chat.z.ai`, chạy `cleanGeneratedProse` + kiểm tra `minWords`/`maxWords`.
- Nếu đạt QA: đăng chương vào `/api/admin/novels/[slug]/chapters` (kèm `scheduledPublishAt`), yêu cầu Z.ai tóm tắt ngắn chương vừa viết để lưu vào `/api/admin/factory/summaries`, và đánh dấu job `completed`.

### Sprint 3 — Cloud Cron & Duyệt QA 1-click trên Web
- Bổ sung `/api/cron/factory` hỗ trợ gọi Z.ai API / Gemini API trực tiếp trên Vercel Cron.
- Bổ sung nút **Duyệt & Đăng** ngay trên danh sách job `qa_review` và chế độ **Lịch xuất bản 7 ngày tới** trong tab **Nhà máy AI**.

---

## A. Trạng thái Sprint 2–3 đã triển khai

- ✅ Worker local `--watch` claim atomically, lease/heartbeat, submit, retry hạ tầng và phát hành lại job treo.
- ✅ Provider interface cloud Z.ai API/Gemini; cron 1 lần/ngày cho pipeline `runner='cloud'`.
- ✅ QA tổng hợp trong một transaction, bản nháp riêng, duyệt/viết lại/từ chối 1-click.
- ✅ Lịch 7 ngày theo giờ Việt Nam; thay đổi chương hẹn giờ qua route admin và kiểm tra trùng slot/quá khứ.
- ✅ `autoPublish=false` là mặc định. Chương đạt QA và không auto publish đi vào `qa_review`.
- ✅ Trường hẹn giờ hiện hành là `publishAt` trong model và `publish_at` trong database. Không dùng tên `scheduledPublishAt` cho Chapter.

Các mục QA retry/cloud cron/local watch đã có source và test; migration database Production chưa được thực hiện trong môi trường chưa xác nhận nhánh thử.

