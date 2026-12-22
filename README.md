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
- Liên kết **Nhà máy AI / Studio** (`/admin/studio`) tách biệt cho Studio Map, Story Bible, pipeline, hàng đợi job, Chapter Workbench và quản lý API Key (`?tab=factory` tự chuyển hướng sang `/admin/studio`).

### Nhà máy AI

Trạng thái triển khai hiện tại:

- ✅ Schema PostgreSQL cho Bible, pipeline, summary, job và bản nháp QA.
- ✅ Ghép prompt từ Bible, năm tóm tắt gần nhất và đoạn cuối chương trước.
- ✅ REST API quản lý pipeline, Bible, job, summary và worker claim/heartbeat/submit.
- ✅ UI Studio tách route (`/admin/studio`, `/admin/studio/[slug]/{plan,queue,bible,settings,workbench/[jobId]}`, `/admin/studio/keys`), Studio Map với thẻ "Việc nên làm tiếp", Chapter Workbench 3 khung + autosave, xem prompt, đổi giờ lịch 7 ngày và duyệt/viết lại/từ chối bản nháp.
- ✅ Prose Linter 0-token (`src/lib/prose-linter.ts`), resumable `stage` (`queued` → `outline_done` → `draft_done` → `length_checked` → `summary_done` → `critic_done`), telemetry tách `task_type` & `prompt_version` (`v1.1`).
- ✅ Worker Z.ai local hỗ trợ chế độ `--watch` với lease, heartbeat và nộp kết quả qua API.
- ✅ Provider cloud Z.ai API/Gemini và cron Vercel `/api/cron/factory`.
- ✅ Lịch xuất bản 7 ngày theo giờ Việt Nam; `autoPublish=false` mặc định.
- ⚠️ Migration database Production chỉ chạy sau kiểm tra trên Neon branch thử.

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
GEMINI_API_KEYS=
API_KEY_ENCRYPTION_SECRET=
GEMINI_MODEL=gemini-3.5-flash-lite
GEMINI_UTILITY_MODEL=gemini-3.5-flash-lite
ZAI_MODEL=glm-5.3
LEASE_MINUTES=15
MAX_ATTEMPTS=3
CRON_MAX_JOBS_PER_RUN=1
CRON_MAX_CHAPTERS_PER_DAY=3
FACTORY_CLOUD_PROVIDER=zai-api
PROTECTED_DB_HOSTS=
FACTORY_WORD_TOLERANCE_RATIO=0.10
STAGE_PAYLOAD_RETENTION_DAYS=30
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
- `factory_job_drafts`
- `admin_credentials`

Nếu database trống, dữ liệu catalog mẫu trong `src/data/novels.ts` được seed lần đầu.

## Kiểm thử

Hiện có 98 unit test (trên 27 suite) cho auth, helper truyện/catalog, Nhà máy AI, Studio Map, Context Packer, Prose Linter, an toàn SQL/DB, resumable pipeline, telemetry, Workbench autosave/diff và cloud LLM (`tests/factory-integration.test.ts` bỏ qua suite DB khi không chạy tích hợp):

```bash
npm test
```

Kết quả kiểm tra mới nhất: 98/98 test pass, ESLint không báo lỗi và Next.js production build thành công.

## Quy ước phát triển

- Giữ helpers thuần trong `src/lib/novels.ts` và `src/lib/factory.ts` để dễ test.
- Giữ truy cập PostgreSQL trong repository modules, không query trực tiếp trong component.
- Tất cả mutation admin phải xác thực bằng `isAdminAuthenticated()` hoặc auth worker phù hợp.
- Kiểm tra payload route trước khi ghi database.
- Giữ fallback built-in/localStorage độc lập với luồng PostgreSQL.
- Khi thay Next.js, đọc tài liệu tương ứng trong `node_modules/next/dist/docs/` vì phiên bản dự án có thể khác rõ rệt với kiến thức Next.js cũ.

## Nhà máy AI — trạng thái triển khai

- ✅ Worker local `--watch` claim/job lease, heartbeat, submit và xử lý lỗi hạ tầng.
- ✅ Multi-Account Gemini Key Pool (`ai_api_keys`, `ai_usage_logs`), mã hóa AES-256-GCM, xoay vòng 2 chiều `Key × Model` theo ngày Pacific Time, test key trực tiếp và quản trị trên tab **API Keys & Quota**.
- ✅ Provider cloud Z.ai API/Gemini (`GEMINI_API_KEY`, `GEMINI_API_KEYS`, `GEMINI_MODEL`), tự động fallback model khi 404/429/503, cron Vercel `/api/cron/factory` và chạy trực tiếp `/api/admin/factory/run`.
- ✅ Ngữ cảnh đa tầng cho Cloud AI (Master Story Bible + timeline `1→N-1` + 6 tóm tắt chi tiết + nguyên văn 2 chương liền trước + quy cách cấu trúc `## 1`, `## 2`), quy trình 2 bước (Outline Planner → Writer) + chỉnh độ dài, đồng bộ cuốn chiếu `1→N` (`/api/admin/factory/sync-memory`) và xem trước gói ngữ cảnh (`/api/admin/factory/context-preview`).
- ✅ **Tối ưu quy mô 100+ chương, Context Caching, Thống kê & Bảo trì Cron (Sprint 5)**: Nén timeline cho truyện dài >30 chương, tùy chọn `enableContextCache` (`cachedContents` API của Gemini có fallback tự động), thống kê 14 ngày theo model/truyện/chi phí (`GET /api/admin/factory/analytics` + biểu đồ trên tab **API Keys & Quota**), và tự động thu hồi lease hết hạn / xóa `ai_usage_logs` >30 ngày / nén `prompt_used` của job cũ trong `/api/cron/factory` & `POST /api/admin/factory/maintenance`.
- ✅ **Continuity Critic, Lore Glossary, Finale & Export (Sprint 4)**: Trường `loreGlossary` tách thuật ngữ/địa danh cố định trong Story Bible, `Continuity Critic` (`POST /api/admin/factory/jobs/[id]/critic` + tùy chọn tự động `enableCritic`) kiểm tra mâu thuẫn tên/quy tắc theo từng đoạn và nạp gợi ý sửa 1-click sang Targeted Polish, luồng `Finale` chốt `Hoàn thành` (`POST /api/admin/factory/finale`) và xuất lưu trữ Markdown / JSON (`GET /api/admin/factory/export`).
- ✅ **Project Wizard & Arc/Beat Sheet Planner (Sprint 3)**: Bảng `story_arcs` và `chapter_blueprints`, tạo bộ truyện mới trọn gói từ ý tưởng qua `/api/admin/factory/wizard` (Novel + Story Bible + Pipeline + Lộ trình Arc), lập Beat Sheet phân cảnh 1–5 chương/lượt tại tab **Arc & Beat Sheet** (`/api/admin/factory/arcs`, `/api/admin/factory/blueprints`) và tự động bơm Beat Sheet + Arc đang chạy vào ngữ cảnh của Writer & Split-View QA.
- ✅ **Editorial QA Room & Batch Production (Sprint 2)**: Chế độ `economy` (tiết kiệm Free Tier) / `studio-quality` trên `factory_pipelines`, API sửa bản nháp theo chỉ dẫn AI (`PATCH /api/admin/factory/jobs/[id]/polish`) có lưu tối đa 5 bản `revisionHistory`, giao diện Split-View QA (kết Chương N-1 + QA checklist + sửa/khôi phục + Duyệt & Đăng ngay) và Batch Runner 1–10 chương trên `/admin`.
- ✅ **Studio V2 Đợt 1 (1A–1D)**: Tách hoàn toàn khỏi `/admin` sang các route `/admin/studio/**` (`StudioMapClient`, `StudioPlanWorkspace`, `StudioQueueWorkspace`, `StudioBibleWorkspace`, `StudioSettingsWorkspace`, `ChapterWorkbenchClient` 3 khung + autosave theo version, `StudioScheduleCard`), xóa bỏ `FactoryPanel.tsx` cũ; bổ sung hàng rào `assertSafeDatabase()` (`PROTECTED_DB_HOSTS`), tối ưu `GET /api/admin/factory` (bỏ `prompt_used`, trả `promptChars`), resumable `stage` (`stage_payload`), `ProseLinter` 0-token, telemetry đa provider (`task_type`, `prompt_version = v1.1`) và dung sai độ dài ±10%.
- ✅ Lịch xuất bản 7 ngày theo giờ Việt Nam và đổi `publishAt` của chương hẹn giờ.
- ✅ `autoPublish=false` mặc định; chương đạt QA vẫn có thể vào `qa_review` thay vì tự đăng.
- ⚠️ Migration/database thật chỉ được chạy sau khi xác nhận Neon branch thử. Không chạy worker/cron migration bằng DATABASE_URL Production.

Vercel Hobby giới hạn cron dày. Dự án chỉ giữ một cron ngày: `0 21 * * *` (04:00 giờ VN). Cron chỉ tạo nháp/QA; thời điểm xuất bản thực tế do `publishAt` quyết định.

## Đổi và reset mật khẩu quản trị

Khi `DATABASE_URL` và `ADMIN_PASSWORD` đều được cấu hình, trang `/admin` có nút **Đổi mật khẩu**:

- Mật khẩu mới tối thiểu 8 ký tự và được lưu dưới dạng hash scrypt + salt trong PostgreSQL.
- Sau đổi hoặc reset, toàn bộ phiên Admin hiện tại bị vô hiệu và cần đăng nhập lại.
- **Reset về ADMIN_PASSWORD** xóa override trong database và sử dụng lại giá trị `ADMIN_PASSWORD` trong biến môi trường.
- Chức năng đổi/reset không hoạt động khi không có PostgreSQL hoặc chưa cấu hình `ADMIN_PASSWORD`.

### Triển khai Huyền Sử Gia Tộc

Khi database được kết nối, migration tự khởi tạo cấu hình an toàn cho truyện `vox-famiglia`:

- `zai-web` local worker;
- `enabled=true`;
- `autoPublish=false`;
- lịch hẹn mặc định 20:00 theo giờ Việt Nam;
- mục tiêu 1.500–4.000 chữ;
- tạo Story Bible tối thiểu để Admin tiếp tục điền lore, nhân vật và arc.

Khởi động worker local:

```powershell
chrome.exe --remote-debugging-port=9222
npm.cmd run auto:zai -- --watch --once
```

Worker sử dụng Z.ai chat mặc định của truyện. Job chỉ vào `qa_review` hoặc bản nháp khi đạt QA; Admin cần duyệt thủ công trước khi xuất bản.
