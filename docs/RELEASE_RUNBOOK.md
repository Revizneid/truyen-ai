# Runbook phát hành tối — Mộc Văn / TruyệnAI

Tài liệu này dùng cho phát hành từ nhánh làm việc sang `main`, tiếp theo Vercel Production. Không push branch và không merge từ phiên phát hành này.

## Nguyên tắc

- Cơ sở dữ liệu migration chỉ chạy trên Neon branch `dev-factory` trước.
- Production không phải nơi tìm lỗi migration lần đầu.
- Cài đặt tối thiểu lúc phát hành: `DATABASE_URL`, `ADMIN_PASSWORD`, `ADMIN_SESSION_SECRET`.
- Không cần `CRON_SECRET`, `FACTORY_WORKER_TOKEN`, `ZAI_API_KEY`, `GEMINI_API_KEY` để build/start.
- Schema mới chỉ thêm cột/bảng/index; không đổi tên hoặc xóa cột; cột mới có nullable hoặc default phù hợp.

## SQL đếm dòng (chạy trước và sau deploy)

```sql
SELECT 'novels' AS table_name, count(*)::bigint AS rows FROM novels
UNION ALL SELECT 'chapters', count(*) FROM chapters
UNION ALL SELECT 'genres', count(*) FROM genres
UNION ALL SELECT 'chapter_revisions', count(*) FROM chapter_revisions
UNION ALL SELECT 'story_bibles', count(*) FROM story_bibles
UNION ALL SELECT 'chapter_summaries', count(*) FROM chapter_summaries
UNION ALL SELECT 'factory_pipelines', count(*) FROM factory_pipelines
UNION ALL SELECT 'factory_jobs', count(*) FROM factory_jobs;
```

## SQL kiểm tra schema

```sql
SELECT table_name, column_name, data_type, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name IN (
    'novels','chapters','genres','chapter_revisions','story_bibles',
    'chapter_summaries','factory_pipelines','factory_jobs','factory_job_drafts'
  )
ORDER BY table_name, ordinal_position;

SELECT table_name
FROM information_schema.tables
WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
ORDER BY table_name;

SELECT indexname, indexdef
FROM pg_indexes
WHERE schemaname = 'public' AND tablename = 'factory_jobs'
ORDER BY indexname;
```

## Checksum chương

Chạy trước và sau deploy; kết quả phải giống nhau:

```sql
SELECT md5(
  string_agg(
    md5(concat_ws('|', novel_slug, number::text, title, content::text,
      coalesce(is_published::text, ''), coalesce(publish_at, ''))),
    '|' ORDER BY novel_slug, number
  )
) AS chapter_aggregate_hash,
count(*)::bigint AS chapter_count
FROM chapters;
```

## Kiểm tra partial unique index và dữ liệu

```sql
SELECT indexname, indexdef
FROM pg_indexes
WHERE schemaname = 'public'
  AND indexname = 'factory_jobs_active_chapter_unique';

SELECT count(*)::integer AS violating_groups
FROM (
  SELECT novel_slug, target_chapter
  FROM factory_jobs
  WHERE status IN ('pending', 'running', 'qa_review', 'completed')
  GROUP BY novel_slug, target_chapter
  HAVING count(*) > 1
) duplicates;
```

Điều kiện đạt: index có tồn tại hoặc migration đã bỏ qua có chủ ý do dữ liệu vi phạm; `violating_groups` = 0 nếu index cần tồn tại.

## Thứ tự phát hành

### Bước 1 — Build và deploy tối

1. Chạy `npm.cmd test`, `npm.cmd run lint`, `npm.cmd run build` local.
2. Deploy code không thêm biến cron, worker hoặc API key.
3. Dùng tối thiểu `DATABASE_URL`, `ADMIN_PASSWORD`, `ADMIN_SESSION_SECRET`.

Điều kiện đạt:
- Build thành công.
- Migration tăng tối đa bảng/index/cột đã biết; không có mất dữ liệu hoặc checksum thay đổi.
- Không tạo job mới, không tạo chương mới.
- Không tạo pipeline mới; pipeline hiện có giữ `enabled` và `auto_publish` nguyên trạng.

Điều kiện không đạt:
- Count/chapter checksum khác baseline.
- Migration lỗi.
- Pipeline hiện có bị đổi `enabled` hoặc `auto_publish`.
- Có schema/cột/index ngoài diff đã duyệt.

### Bước 2 — Bật worker local

1. Cấu hình `FACTORY_WORKER_TOKEN` ở máy worker và cùng giá trị trên Vercel nếu dùng worker API.
2. Chạy watch mode:

```powershell
npm.cmd run auto:zai -- --watch --api-base https://<production-domain> --poll-seconds 15 --max-jobs 5
```

Điều kiện đạt:
- Worker không cấu hình `DATABASE_URL` trong watch mode.
- `/api/worker/factory/claim` thiếu token trả 503, sai token trả 401.
- Job chỉ claim khi có hàng đợi hợp lệ.
- Job QA giữ `qa_review`; không tự publish khi `auto_publish=false`.

Điều kiện không đạt:
- Worker watch cố đọc/ghi `DATABASE_URL`.
- Worker nhận/sửa chapter ngoài luồng submit QA.
- Có tự động publish khi pipeline chưa bật `auto_publish=true`.

### Bước 3 — Bật cron cloud

1. Cấu hình `CRON_SECRET`.
2. Gọi cron với Bearer secret chính xác.
3. Chỉ sau đó cấu hình một provider key: `ZAI_API_KEY` hoặc `GEMINI_API_KEY`.

Kết quả mong đợi:
- Thiếu `CRON_SECRET`: cron trả 401 và không claim job.
- Có secret nhưng không có API key: cron trả `skipped=true`/`skipped>0`, không claim generation.
- Sai secret: 401.

Điều kiện đạt:
- Cron không tác dụng phụ khi thiếu secret/key.
- Pipeline mới chỉ chạy khi `enabled=true` và provider tương ứng có key.
- `autoPublish=false` mặc định vẫn giữ QA/draft.

Điều kiện không đạt:
- Cron claim job dù thiếu secret/key.
- Cron tự publish.
- Cron chạy pipeline không được bật.

## Smoke test sau deploy

- Trang chủ 200.
- Trang catalog `/tu-sach` 200.
- Một trang truyện công khai 200.
- Một trang chương công khai 200.
- Tìm kiếm hoạt động.
- `/admin` redirect hoặc hiển thị login đúng cấu hình.
- Route đọc công khai không trả data admin/secret.
- Chương `isPublished=false` ẩn công khai.
- Chương có `publishAt` tương lai ẩn công khai.

## Rollback code

1. Vercel: chọn deployment trước trong Dashboard và dùng **Instant Rollback**.
2. Không chạy migration ngược.
3. Schema thêm mới không làm code cũ ghi lỗi vì cột mới nullable hoặc có default và không đổi/xóa cột cũ.
4. Cấu hình biến mới có thể để trống; route cron/worker sẽ fail closed (401/503) thay vì tự chạy.

## Rollback dữ liệu

1. Dùng Neon branch/restore point chụp trước deploy.
2. Tạo hoặc restore branch backup, không ghi trực tiếp lên Production nếu có checksum khác baseline.
3. Nếu chỉ rollback code, không restore dữ liệu: chapter/job/catalog hiện có vẫn tương thích với code cũ.
4. Không xóa cột hoặc index mới trong rollback dữ liệu nhanh.

## Checklist dừng phát hành

- [ ] Counts pre/post giống các bảng cũ.
- [ ] Chapter aggregate checksum giống.
- [ ] Không tạo chương/job/pipeline ngoài dự kiến.
- [ ] Index partial unique tạo được hoặc vi phạm được ghi nhận.
- [ ] Build/test/lint pass.
- [ ] Worker local watch test được.
- [ ] Cron thiếu secret/key không có tác dụng phụ.
- [ ] Public visibility pass QA.

## Thay đổi về bảng credential Admin

- `admin_credentials`: chỉ lưu hash/salt/revision, không lưu mật khẩu rõ; reset về `ADMIN_PASSWORD` không ghi secret ra database.
