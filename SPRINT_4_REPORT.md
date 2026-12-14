# Báo cáo Triển khai Sprint 4 — Continuity Critic, Lore Glossary, Finale & Export

Ngày: 2026-12-07

## 1. Hạng mục đã triển khai

### 1.1. Schema & Kiểu dữ liệu ([src/types/novel.ts](file:///d:/Projects/TruyenAI/src/types/novel.ts), [src/lib/db.ts](file:///d:/Projects/TruyenAI/src/lib/db.ts))
- Bổ sung `loreGlossary?: string` trên `StoryBible` và `enableCritic?: boolean` trên `FactoryPipeline`.
- Bổ sung `CriticSeverity`, `CriticCategory`, `CriticIssue`, `ContinuityCriticReport`.
- Thêm migration idempotent trong `initSchemaAndSeed()`:
  - `ALTER TABLE story_bibles ADD COLUMN IF NOT EXISTS lore_glossary TEXT NOT NULL DEFAULT ''`
  - `ALTER TABLE factory_pipelines ADD COLUMN IF NOT EXISTS enable_critic BOOLEAN NOT NULL DEFAULT false`

### 1.2. Continuity Critic & Export Engine ([src/lib/factory-critic.ts](file:///d:/Projects/TruyenAI/src/lib/factory-critic.ts), [src/lib/factory.ts](file:///d:/Projects/TruyenAI/src/lib/factory.ts))
- **`buildContinuityCriticPrompt()` & `parseContinuityCriticOutput()`**:
  - Đánh số từng đoạn văn (`[Đoạn 1]`, `[Đoạn 2]`...) đối chiếu với `StoryBible`, `loreGlossary`, 5 tóm tắt gần nhất, `previousEnding` và `Beat Sheet`.
  - Chấm 5 nhóm tiêu chí (`character_name`, `world_rule`, `beat_sheet`, `structure`, `style`), tự động gán `verdict: "needs_polish"` khi có lỗi `severity === "high"` hoặc điểm < 75.
- **`buildNovelExportPayload()` & `buildNovelExportMarkdown()`**:
  - Đóng gói dữ liệu lưu trữ gồm metadata truyện, `StoryBible` + `loreGlossary`, `story_arcs`, `chapter_blueprints`, `chapter_summaries` và toàn văn các chương theo thứ tự tăng dần.
- **Tích hợp Lore Glossary**:
  - `buildFactoryPrompt()` và `buildDraftPolishPrompt()` trong `src/lib/factory.ts` tự động chèn mục `Lore Glossary` khi có dữ liệu.

### 1.3. Repository, Cloud & API Routes
- **[src/lib/factory-repo.ts](file:///d:/Projects/TruyenAI/src/lib/factory-repo.ts)**:
  - Thống nhất mapper `mapStoryBibleRow()` đọc/ghi `lore_glossary` (bảo toàn `loreGlossary` khi `syncNovelMemoryWithCloud` cập nhật Bible).
  - Thêm `saveDraftCriticReportDb()` lưu `criticReport` vào `qa_json`, `markNovelStatusDb()` cho luồng Finale và `getNovelExportBundleDb()` cho Export.
- **[src/lib/factory-cloud.ts](file:///d:/Projects/TruyenAI/src/lib/factory-cloud.ts)**:
  - Thêm `runContinuityCriticWithCloud()` dùng key `utility` qua Key Pool Router.
  - `runSingleCloudFactoryJob()` tự động chạy Continuity Critic sau khi bản nháp vào `qa_review` nếu pipeline bật `enableCritic`.
- **API Routes Admin (yêu cầu `isAdminAuthenticated()`)**:
  - `POST` [critic/route.ts](file:///d:/Projects/TruyenAI/src/app/api/admin/factory/jobs/[id]/critic/route.ts): chạy AI Continuity Critic cho bản nháp `qa_review`.
  - `POST` [finale/route.ts](file:///d:/Projects/TruyenAI/src/app/api/admin/factory/finale/route.ts): chuyển trạng thái bộ truyện sang `"Hoàn thành"` hoặc mở lại `"Đang ra"`.
  - `GET` [export/route.ts](file:///d:/Projects/TruyenAI/src/app/api/admin/factory/export/route.ts): tải trọn bộ truyện định dạng `.md` hoặc `.json`.
  - Cập nhật [bible/route.ts](file:///d:/Projects/TruyenAI/src/app/api/admin/factory/bible/route.ts) (`loreGlossary`) và [pipeline/route.ts](file:///d:/Projects/TruyenAI/src/app/api/admin/factory/pipeline/route.ts) (`enableCritic`).

### 1.4. Giao diện Admin Studio ([FactoryPanel.tsx](file:///d:/Projects/TruyenAI/src/components/admin/FactoryPanel.tsx), [StudioPlannerSection.tsx](file:///d:/Projects/TruyenAI/src/components/admin/StudioPlannerSection.tsx), [AdminClient.tsx](file:///d:/Projects/TruyenAI/src/components/AdminClient.tsx))
- **Phòng Biên tập QA Split-View**: nút **Kiểm tra nhất quán (AI Critic)** và khung hiển thị điểm/danh sách lỗi theo từng `[Đoạn N]` kèm nút **Nạp vào Sửa AI** 1-click sang ô `Targeted Polish`.
- **Story Bible & Cài đặt Pipeline**: thêm ô **Lore Glossary** và tuỳ chọn **Tự động chạy AI Continuity Critic sau khi tạo nháp QA**.
- **Release, Finale & Export (Tab `Arc & Beat Sheet`)**: cảnh báo **Chuẩn bị Kết truyện** khi đạt `plannedChapters - 2`, nút 1-click **Chốt Hoàn thành / Mở lại Đang ra**, và 2 nút tải **Export .md** / **Export .json**.

---

## 2. Kết quả kiểm thử sau chỉnh sửa cuối

- **`npm.cmd test`**: **63/63** unit test qua **15 suites** pass (`fail 0`, bổ sung [tests/factory-critic.test.ts](file:///d:/Projects/TruyenAI/tests/factory-critic.test.ts)); riêng [tests/factory-integration.test.ts](file:///d:/Projects/TruyenAI/tests/factory-integration.test.ts) bị `# SKIP` do chưa có `TEST_DATABASE_URL` hợp lệ.
- **`npm.cmd run lint`**: Đạt (0 lỗi).
- **`npm.cmd run build`**: Next.js 16.4.6 compile & typecheck thành công **64/64** route/trang không có cảnh báo prerender.

