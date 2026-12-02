# Mộc Văn — Truyện AI

Ứng dụng thư viện truyện tối giản xây dựng bằng Next.js App Router. Dự án hỗ trợ đọc truyện công khai, quản trị nội dung, lưu tiến độ trên trình duyệt và Nhà máy sáng tác chương bằng AI.

## Công nghệ

- Next.js 16.4.6 và React 19
- TypeScript
- Tailwind CSS 4
- Neon/PostgreSQL qua gói `postgres`
- Playwright Core cho worker Chrome/Z.ai
- Deploy trên Vercel

## Chức năng

### Trang đọc công khai

- Catalog truyện, tìm kiếm không dấu, lọc thể loại và trạng thái.
- Trang chi tiết truyện và trình đọc từng chương.
- Bookmark truyện, ghi tiến độ đọc và chế độ đọc tối giản.
- Hỗ trợ chủ đề sáng, sepia và tối; điều chỉnh cỡ chữ, giãn dòng và độ rộng.
- Nháp và chương hẹn giờ xuất bản được lọc theo `isPublished` và `publishAt`.
- Ghi lượt xem truyện/chương vào PostgreSQL.

### Trang quản trị

- Quản lý truyện, chương, thể loại, tags và trạng thái hoàn thành.
- Nhập/xóa chương hàng loạt, đánh lại số chương.
- Soạn thảo chương với live preview và lịch sử revision.
- Xuất/nhập catalog JSON và thống kê chất lượng thư viện.
- Tab **Nhà máy AI** cho Story Bible, pipeline, hàng đợi job và tóm tắt chương.

### Nhà máy AI

Trạng thái triển khai hiện tại:

- ✅ Schema PostgreSQL cho Bible, pipeline, summary và job.
- ✅ Ghép prompt từ Bible, năm tóm tắt gần nhất và đoạn cuối chương trước.
- ✅ REST API quản lý pipeline, Bible, job và summary.
- ✅ UI admin lập hàng đợi và xem prompt.
- ⚠️ Worker Z.ai local hiện ghi chương trực tiếp vào PostgreSQL, chưa poll đầy đủ `factory_jobs`.
- ⚠️ Hàng đợi có lịch xuất bản nhưng luồng worker chưa hoàn chỉnh.
- ❌ Chưa có cron cloud, QA retry tự động hoặc duyệt QA 1-click.

Các trạng thái job: `pending`, `running`, `qa_review`, `completed`, `failed`.

## Cấu trúc thư mục

```text
src/app/                 Routes, layouts và API route handlers
src/components/         UI public và admin
src/lib/                Database, repository, auth, storage và helper logic
src/data/novels.ts       Catalog mẫu fallback
src/types/novel.ts       Kiểu dữ liệu dùng chung
scripts/auto-zai.mjs     Worker local điều khiển Z.ai qua Chrome CDP
tests/                   Unit test Node
```

## Cài đặt

Yêu cầu Node.js và npm.

```bash
npm install
npm run dev
```

Mở `http://localhost:3000`.

### Biến môi trường

Tạo `.env.local` tại thư mục gốc:

```dotenv
DATABASE_URL=postgresql://...
ADMIN_PASSWORD=mat-khau-quan-tri
ADMIN_SESSION_SECRET=chuoi-bi-mat-hmac
FACTORY_WORKER_TOKEN=token-worker-tu-ngoai
ZAI_CHAT_URL=https://chat.z.ai/c/...
ZAI_NOVEL_SLUG=vox-famiglia
CHROME_CDP_URL=http://127.0.0.1:9222
CRON_SECRET=token-cron
ZAI_API_KEY=
GEMINI_API_KEY=
LEASE_MINUTES=15
MAX_ATTEMPTS=3
CRON_MAX_JOBS_PER_RUN=1
CRON_MAX_CHAPTERS_PER_DAY=3
FACTORY_CLOUD_PROVIDER=zai-api
```

- Không cấu hình `DATABASE_URL`: dùng catalog built-in và `localStorage`.
- Có `ADMIN_PASSWORD`: `/admin` yêu cầu đăng nhập bằng cookie HTTP-only.
- `FACTORY_WORKER_TOKEN`: xác thực worker qua header `Authorization: Bearer <token>`.
- Không nên commit `.env.local`.

## Lệnh dự án

```bash
npm run dev       # Chạy development server
npm run build     # Build production
npm run start     # Chạy production build
npm run lint      # Chạy ESLint
npm test          # Chạy unit test
npm run auto:zai  # Chạy worker Z.ai local qua Chrome CDP
```

Trên Windows PowerShell có thể dùng `npm.cmd test`, `npm.cmd run lint` hoặc `npm.cmd run build` nếu chính sách script của shell không cho phép chạy `npm` trực tiếp.

## Worker Z.ai local

Worker cần Chrome đang chạy với Remote Debugging. Một ví dụ:

```powershell
chrome.exe --remote-debugging-port=9222
npm.cmd run auto:zai -- --count 1 --slug vox-famiglia
```

Các tùy chọn script: `--slug`, `--chat-url`, `--cdp-url`, `--count`, `--prompt`, `--draft`, `--dry-run`, `--timeout-ms` (mặc định 300.000 ms), `--watch`, `--api-base`, `--poll-seconds`, `--max-jobs`, `--once`. Script không gọi `browser.close()` và chỉ ngắt kết nối Playwright/CDP khi process kết thúc, không đóng Chrome của bạn.

Chế độ thường giữ hành vi cũ có thể ghi trực tiếp. Chế độ `--watch` chỉ claim job `local`, không đọc hoặc ghi PostgreSQL trực tiếp; server nhận submit qua worker API, chạy QA và viết chapter/draft/summary trong transaction.

Cảnh báo: chế độ `--watch` không đọc và không sử dụng `DATABASE_URL`, chỉ cần `--api-base` và `FACTORY_WORKER_TOKEN`. Chế độ không `--watch` (chế độ cũ) vẫn ghi thẳng PostgreSQL và bắt buộc `DATABASE_URL` trong `.env.local` hoặc environment khi chạy.

```powershell
npm.cmd run auto:zai -- --watch --once
npm.cmd run auto:zai -- --watch --api-base https://mocvan.vercel.app --poll-seconds 15 --max-jobs 5
npm.cmd run auto:zai -- --watch --dry-run --once
```

Cần `FACTORY_WORKER_TOKEN` trong `.env.local` ở chế độ watch thật. `--watch --dry-run` không cần token và không claim/nộp job.

Script hiện lấy số chương tiếp theo từ PostgreSQL, yêu cầu Z.ai sinh nội dung, parse tiêu đề/nội dung rồi ghi chương. Luồng này chưa tự lấy và cập nhật `pending` jobs trong hàng đợi.

## Database

Database được tự khởi tạo khi repository được gọi và `DATABASE_URL` đã được cấu hình. Các bảng chính:

- `novels`
- `chapters`
- `genres`
- `chapter_revisions`
- `story_bibles`
- `chapter_summaries`
- `factory_pipelines`
- `factory_jobs`

Nếu database trống, dữ liệu catalog mẫu trong `src/data/novels.ts` được seed lần đầu.

## Kiểm thử

Hiện có 37 unit test cho auth, helper truyện/catalog và Nhà máy AI:

```bash
npm test
```

Kết quả kiểm tra gần nhất: 37/37 test pass và ESLint không báo lỗi.

## Quy ước phát triển

- Giữ helpers thuần trong `src/lib/novels.ts` và `src/lib/factory.ts` để dễ test.
- Giữ truy cập PostgreSQL trong repository modules, không query trực tiếp trong component.
- Tất cả mutation admin phải xác thực bằng `isAdminAuthenticated()` hoặc auth worker phù hợp.
- Kiểm tra payload route trước khi ghi database.
- Giữ fallback built-in/localStorage độc lập với luồng PostgreSQL.
- Khi thay Next.js, đọc tài liệu tương ứng trong `node_modules/next/dist/docs/` vì phiên bản dự án có thể khác rõ rệt với kiến thức Next.js cũ.

## Nhà máy AI — trạng thái triển khai

- ✅ Worker local `--watch` claim/job lease, heartbeat, submit và xử lý lỗi hạ tầng.
- ✅ Provider cloud Z.ai API/Gemini và cron Vercel `/api/cron/factory`.
- ✅ QA toàn phần, bản nháp `factory_job_drafts`, duyệt/viết lại/từ chối 1-click.
- ✅ Lịch xuất bản 7 ngày theo giờ Việt Nam và đổi `publishAt` của chương hẹn giờ.
- ✅ `autoPublish=false` mặc định; chương đạt QA vẫn có thể vào `qa_review` thay vì tự đăng.
- ⚠️ Migration/database thật chỉ được chạy sau khi xác nhận Neon branch thử. Không chạy worker/cron migration bằng DATABASE_URL Production.

Vercel Hobby giới hạn cron dày. Dự án chỉ giữ một cron ngày: `0 21 * * *` (04:00 giờ VN). Cron chỉ tạo nháp/QA; thời điểm xuất bản thực tế do `publishAt` quyết định.
