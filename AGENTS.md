<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# AGENTS.md — TruyệnAI / Mộc Văn

Tài liệu này áp dụng cho toàn bộ workspace. Đọc `README.md` trước khi bắt đầu thay đổi lớn.

## Kiến trúc

- Next.js 16 App Router, React 19, TypeScript và Tailwind CSS 4.
- `src/app/`: layouts, public routes và API route handlers.
- `src/components/`: public reader/catalog và giao diện admin.
- `src/lib/`: database, repository, auth, browser storage và helper logic.
- `src/data/novels.ts`: catalog built-in dùng fallback và seed.
- `src/types/novel.ts`: các kiểu dữ liệu chung.
- `scripts/auto-zai.mjs`: worker local điều khiển Z.ai bằng Chrome CDP.

## Mô hình dữ liệu

Nguồn dữ liệu chính là Neon PostgreSQL qua `DATABASE_URL`. Khi không cấu hình database, ứng dụng dùng catalog trong `src/data/novels.ts` và dữ liệu tùy chỉnh trong `localStorage`.

Các bảng chính:

- `novels`, `chapters`, `genres`, `chapter_revisions`
- `story_bibles`, `chapter_summaries`
- `factory_pipelines`, `factory_jobs`

Giữ việc truy cập database trong `src/lib/db.ts` và các repository module. Không thêm truy vấn SQL trực tiếp vào component React.

## Quy tắc thay đổi Next.js

- Trước khi dùng API, convention hoặc file structure mới của Next.js, đọc guide tương ứng trong `node_modules/next/dist/docs/`.
- Dự án dùng Next.js 16 và `cacheComponents: true`; không giả định hành vi Next.js phiên bản cũ.
- `PageProps` và route params cần tuân theo API hiện hành của App Router.
- Kiểm tra server/client boundary trước khi import module Node.js hoặc browser-only APIs.

## Quy tắc code

- TypeScript, đặt alias `@/` theo `tsconfig.json`.
- Giữ helper thuần và không phụ thuộc React trong `src/lib/novels.ts`, `src/lib/factory.ts` và `src/lib/auth-token.ts` để dễ test.
- Dùng repository module cho PostgreSQL:
  - `src/lib/novel-repo.ts`: truyện, chương, thể loại, lượt xem.
  - `src/lib/factory-repo.ts`: Bible, pipeline, job và summary.
  - `src/lib/storage.ts`: persisted state của reader/admin trên trình duyệt.
- Luồng database phải có fallback hoặc thông báo `DATABASE_URL is not configured` khi thao tác yêu cầu PostgreSQL.
- Trước khi sửa route API, xác định rõ route dùng auth Admin hay auth Admin/Worker.

## Authentication và bảo mật

- Session Admin dùng cookie HTTP-only `mocvan_admin_session`, HMAC-SHA256 và cấu hình `ADMIN_PASSWORD`/`ADMIN_SESSION_SECRET`.
- Worker factory có thể dùng `FACTORY_WORKER_TOKEN` qua `Authorization: Bearer ...`.
- Không log mật khẩu, session cookie, database URL hoặc secret.
- Không trả secret hoặc dữ liệu quản trị trong public route.
- Mutation `/api/admin/**` phải kiểm tra authentication; route worker dùng `isAdminOrWorkerAuthenticated()` khi được phép.
- Với route nhận số lượng, giới hạn và validate đầu vào trước khi ghi hàng loạt.
- Mật khẩu Admin đổi qua giao diện được lưu hash scrypt trong `admin_credentials`; reset trả về `ADMIN_PASSWORD`.
- Route đổi/reset mật khẩu phải duy trì auth session và vô hiệu session cũ bằng credential revision.

## Quy tắc xuất bản

- `isPublished === false` nghĩa là nháp và không hiển thị công khai.
- `publishAt` trong tương lai cũng không hiển thị công khai.
- Dùng `isChapterVisible()` và `getVisibleChapters()` khi lọc chương ở UI/public data.
- Khi thêm hoặc sửa chương, giữ revision của nội dung cũ trong `chapter_revisions` nếu phù hợp với luồng hiện tại.
- Khi đánh lại số, dùng helper `reindexChapters()` thay vì cập nhật thủ công từng số chương.

## Nhà máy AI

Trạng thái hiện tại:

- Đã có Story Bible, pipeline, chapter summary, factory job và factory job draft trong database.
- Đã có prompt context ghép Bible, 5 summary gần nhất và đoạn cuối chương trước.
- Đã có enqueue, xem/xóa/chạy lại job, lease/heartbeat/submit worker và lưu summary.
- `scripts/auto-zai.mjs` hỗ trợ chế độ cũ ghi trực tiếp và chế độ `--watch` claim job qua API.
- Đã có QA, bản nháp, duyệt/viết lại/từ chối 1-click và provider cloud Z.ai/Gemini.
- `pending`, `running`, `qa_review`, `completed`, `failed` là các trạng thái cần bảo toàn.
- `autoPublish=false` là mặc định; không tuyên bố hay gọi tự động publish khi pipeline chưa bật auto publish.
- Cron cloud/API đã tồn tại trong source; migration Production chỉ thực hiện sau khi xác nhận trên Neon branch thử.

Khi implement worker:

1. Poll job `pending` qua route factory có bearer auth.
2. Chuyển job sang `running`.
3. Sinh nội dung từ `promptUsed`.
4. Cắt filler và parse chương.
5. Kiểm tra ngưỡng chữ và trùng lặp.
6. Ghi ở trạng thái QA review hoặc publish theo pipeline.
7. Lưu summary và đánh dấu job hoàn thành/thất bại.

Không thêm provider API mới mà không cập nhật type `FactoryProvider`, route admin và tài liệu cấu hình.

## Kiểm thử bắt buộc

Sau thay đổi, chạy:

```bash
npm test
npm run lint
npm run build
```

Trên PowerShell Windows, có thể dùng `npm.cmd test`, `npm.cmd run lint` và `npm.cmd run build`.

- Test nằm trong `tests/*.test.ts` và chạy bằng Node test runner.
- Với thay đổi helper thuần, thêm unit test trong `tests/novels.test.ts` hoặc `tests/factory.test.ts`.
- Với thay đổi auth, thêm hoặc cập nhật `tests/auth.test.ts`.
- Không chỉ lint file; chạy build để phát hiện lỗi Next.js/cacheComponents/route typing.

## Cấu hình môi trường

- `DATABASE_URL`
- `ADMIN_PASSWORD`
- `ADMIN_SESSION_SECRET`
- `FACTORY_WORKER_TOKEN`
- `CRON_SECRET`
- `ZAI_API_KEY`
- `GEMINI_API_KEY`
- `LEASE_MINUTES`
- `MAX_ATTEMPTS`
- `FACTORY_CLOUD_PROVIDER`

Không commit `.env.local`, token, cookie hoặc chuỗi kết nối database.

## Tài liệu

- Cập nhật `README.md` khi thay đổi setup, biến môi trường hoặc hướng dẫn chạy.
- Cập nhật `STORY_FACTORY_PLAN.md` khi thay đổi trạng thái/roadmap Nhà máy AI.
- Chỉ ghi trạng thái đã triển khai khi source hoặc test có thể xác minh.
