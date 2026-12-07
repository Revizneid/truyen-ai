# Báo cáo Triển khai Sprint 3 — Project Wizard & Arc/Beat Sheet Planner

Ngày: 2026-12-07

## 1. Hạng mục đã triển khai

### 1.1. Schema & Kiểu dữ liệu Studio (`src/types/novel.ts`, `src/lib/db.ts`)
- Bổ sung kiểu `StoryArcStatus`, `StoryArc`, `BlueprintStatus`, `SceneBeat`, `ChapterBlueprint`.
- Mở rộng `FactoryPipeline` thêm `plannedChapters` (mục tiêu số chương toàn bộ) và `structureTemplate` (quy cách phân cảnh mặc định, ví dụ `## 1, ## 2, ## 3`).
- Thêm migration idempotent trong `initSchemaAndSeed()` (`src/lib/db.ts`):
  - Cột `planned_chapters` và `structure_template` trên `factory_pipelines`.
  - Bảng `story_arcs` (có ràng buộc duy nhất `(novel_slug, arc_index)` và index `story_arcs_novel_idx`).
  - Bảng `chapter_blueprints` (có ràng buộc duy nhất `(novel_slug, chapter_number)` và index `chapter_blueprints_novel_idx`).

### 1.2. Pure Helpers & Repository (`src/lib/studio.ts`, `src/lib/studio-repo.ts`, `src/lib/factory.ts`, `src/lib/factory-repo.ts`)
- **`src/lib/studio.ts`**:
  - `buildProjectWizardPrompt()` & `parseProjectWizardOutput()`: sinh và parse trọn bộ đề án từ ý tưởng gốc gồm `title`, `synopsis`, `tags`, `worldRules`, `characters`, `plotOutline`, `styleGuide`, `currentArc` và mảng `arcs`.
  - `buildBeatSheetBatchPrompt()`, `parseBeatSheetBatchOutput()`, `normalizeSceneBeats()`: sinh và parse kịch bản phân cảnh 1–5 chương/lượt (`workingTitle`, `sceneBeats` chia mục tiêu chữ từng cảnh, `mustIncludeHooks`, `continuityNotes`).
  - `formatBlueprintForWriterPrompt()`: định dạng khối `Arc + Beat Sheet` chuẩn hóa để bơm trực tiếp vào `buildFactoryPrompt()`.
  - `mapStoryArcRow()` & `mapChapterBlueprintRow()`: ánh xạ row DB dùng chung giữa `studio-repo.ts` và `factory-repo.ts`.
- **`src/lib/studio-repo.ts`**:
  - `listStudioPlansDb()`, `upsertStoryArcDb()`, `deleteStoryArcDb()`, `upsertChapterBlueprintDb()`, `deleteChapterBlueprintDb()`.
  - `generateProjectWizardDraftWithCloud()` & `createNovelFromWizardDb()`: tạo mới đồng thời bản ghi trong `novels` (`status = 'Đang ra'`), `story_bibles`, `factory_pipelines` (`autoPublish = false`, `publishTimeLocal = '20:00'`) và `story_arcs` (Arc 1 đặt `active`).
  - `generateBeatSheetsWithCloud()`: gọi key `utility` trong Key Pool, sinh Beat Sheet 1–5 chương tiếp theo gắn đúng `arc_id` tương ứng.
- **Tích hợp vào Writer & QA (`src/lib/factory.ts`, `src/lib/factory-repo.ts`)**:
  - `buildContinuityPromptForChapter()` (dùng chung ở `claimFactoryJobDb`, `enqueueFactoryJobsDb`, `getFactoryContextPreviewDb`) tự động nạp `activeArc`, `chapterBlueprint` và `structureTemplate` vào `promptUsed`.
  - Khi job hoàn tất ở `qa_review`, Beat Sheet chuyển trạng thái `planned → drafted`; khi duyệt xuất bản (`approveFactoryDraftDb` hoặc autoPublish), Beat Sheet chuyển sang `approved`.
  - `getFactoryDraftContextDb()` trả thêm `blueprint` để Split-View QA Editor hiển thị đối chiếu kịch bản ngay khi duyệt chương.

### 1.3. API Routes mới (`isAdminAuthenticated()` + validation)
- `POST /api/admin/factory/wizard` ([wizard/route.ts](file:///d:/Projects/TruyenAI/src/app/api/admin/factory/wizard/route.ts)): hỗ trợ `action: "generate"` (AI lập đề án nháp) và `action: "create"` (khởi tạo truyện mới + Bible + Pipeline + Arcs).
- `GET / POST / PATCH / DELETE /api/admin/factory/arcs` ([arcs/route.ts](file:///d:/Projects/TruyenAI/src/app/api/admin/factory/arcs/route.ts)): quản lý lộ trình Arc.
- `GET / POST / PATCH / DELETE /api/admin/factory/blueprints` ([blueprints/route.ts](file:///d:/Projects/TruyenAI/src/app/api/admin/factory/blueprints/route.ts)): xem, sinh hàng loạt 1–5 Beat Sheet bằng AI (`action: "generate"`), tạo tay, chỉnh sửa phân cảnh hoặc xóa.
- Cập nhật [pipeline/route.ts](file:///d:/Projects/TruyenAI/src/app/api/admin/factory/pipeline/route.ts) lưu `plannedChapters`, `structureTemplate` và [draft/route.ts](file:///d:/Projects/TruyenAI/src/app/api/admin/factory/jobs/[id]/draft/route.ts) trả `blueprint`.

### 1.4. Giao diện Admin Studio (`StudioPlannerSection.tsx`, `FactoryPanel.tsx`, `AdminClient.tsx`)
- **`src/components/admin/StudioPlannerSection.tsx`**:
  - **`ProjectWizardModal`**: nhập ý tưởng + thể loại + số chương dự kiến + mẫu phân cảnh → bấm **1. AI Lập Đề Án** → rà soát/sửa trực tiếp đề án & Arc → bấm **2. Tạo Dự Án Studio** để tạo truyện mới và chuyển thẳng sang workspace quản lý Arc & Beat Sheet.
  - **`StudioPlannerSection`** (tab **Arc & Beat Sheet**): thanh tiến độ toàn bộ bộ truyện (`latestChapter / plannedChapters`), CRUD Lộ trình Arc, nút **Lập Beat Sheet (1–5 ch.) bằng AI**, thêm tay và trình chỉnh sửa phân cảnh từng chương.
- **`FactoryPanel.tsx` & `AdminClient.tsx`**:
  - Nút **Tạo Truyện Studio Mới** tại thanh điều khiển chính và tự động đồng bộ truyện vừa tạo vào danh sách Admin.
  - Hiển thị Beat Sheet ở cột trái trong **Phòng Biên tập QA Split-View** và cấu hình `plannedChapters`, `structureTemplate` trong tab **Cài đặt & Lịch đăng**.

---

## 2. Kết quả kiểm thử sau chỉnh sửa cuối

- **`npm.cmd test`**: **60/60** unit test qua **14 suites** pass (`fail 0`, bổ sung [tests/studio.test.ts](file:///d:/Projects/TruyenAI/tests/studio.test.ts)); riêng [tests/factory-integration.test.ts](file:///d:/Projects/TruyenAI/tests/factory-integration.test.ts) bị `# SKIP` do chưa có `TEST_DATABASE_URL` hợp lệ.
- **`npm.cmd run lint`**: Đạt (0 lỗi).
- **`npm.cmd run build`**: Next.js 16.4.6 compile & typecheck thành công, build **62/62** route/trang bao gồm `/api/admin/factory/wizard`, `/api/admin/factory/arcs`, `/api/admin/factory/blueprints`.

