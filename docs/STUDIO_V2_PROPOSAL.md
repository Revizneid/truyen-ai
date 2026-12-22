# Đề xuất Lộ trình Nâng cấp Mộc Văn Studio V2 (4 Đợt)

**Ngày đề xuất**: 2026-12-14  
**Cơ sở thực tế**: Tổng hợp từ [STUDIO_UX_AUDIT.md](file:///d:/Projects/TruyenAI/docs/STUDIO_UX_AUDIT.md) và [STUDIO_QUALITY_AUDIT.md](file:///d:/Projects/TruyenAI/docs/STUDIO_QUALITY_AUDIT.md).  
**Nguyên tắc thiết kế**:
1. Tận dụng tối đa hạ tầng đã có (`story_arcs`, `chapter_blueprints`, `ai_api_keys`, `ai_usage_logs`, `factory_job_drafts`, `Targeted Polish`, `AI Critic`), không đập bỏ viết lại vô ích.
2. Mọi thay đổi schema PostgreSQL chỉ **thêm cột/bảng/index** (`ADD COLUMN IF NOT EXISTS` có default/nullable, `CREATE TABLE IF NOT EXISTS`), tương thích ngược 100% với code cũ và worker `auto-zai.mjs`.
3. Kiểm soát chặt ngân sách LLM Free Tier (mục tiêu giữ `economy` ở **2.0–2.5 lượt/chương**, `studio-quality` ở **3.0–3.5 lượt/chương**, và giảm token đầu vào từ ~22,000 xuống ≤8,000–10,000 tokens ở chương thứ 100+).

---

## 0. Đối chiếu Hiện trạng A–G: Cái nào Đã có, Cái nào Cần nâng cấp / Cắt tỉa

| Nhóm | Đã có sẵn trong codebase hiện tại | Chưa có / Đang lỗi / Cần làm | Quyết định phạm vi V2 |
|---|---|---|---|
| **A. Bible cấu trúc + Context Packer** | `story_bibles` 5 ô text + `lore_glossary` (nhưng rỗng 5/5 truyện); `getFactoryContextPreviewDb()` xem trước prompt & ước lượng token (`chars / 3.2`); nén sơ timeline >30 ch. | Không có thực thể cấu trúc, ma trận xưng hô, sổ cái hook/trạng thái; tại Ch. 100 timeline chiếm 45.5K chars (64.6%); không chọn/ghim/bỏ mục ngữ cảnh theo Beat Sheet | **Giữ trọn vẹn** (Đợt 2) |
| **B. Style Pack + Prose Linter** | `styleGuide` 1 ô text; `evaluateChapterQuality()` kiểm độ dài, cụt câu, lặp 2 câu liền kề | Không có đoạn mẫu, danh sách sáo ngữ cấm, giọng từng nhân vật; không kiểm lặp cách đoạn/nhịp câu/tên riêng bằng code; editor không highlight lỗi | **Giữ trọn vẹn** (Đợt 1 làm Linter nền + Đợt 2 làm Style Pack & highlight) |
| **C. Viết theo cảnh + Resumable `stage`** | `chapter_blueprints.scene_beats` (3 cảnh/chương) + `production_mode` (`economy` vs `studio-quality`) | Chưa có `stage` lưu DB (dừng ở bước 3–4 mất sạch kết quả bước 1–2); chưa có chế độ viết từng cảnh cho chương then chốt | **Giữ phần `stage` từ Đợt 1**; **giữ viết theo cảnh tùy chọn (chỉ bật cho chương then chốt)** ở Đợt 3 để tránh đội số lượt LLM |
| **D. Telemetry + Prompt version + Bộ vàng** | `ai_usage_logs` (704 dòng: model, token, latency cho `KeyPoolGeminiProvider`); `revisionHistory` tối đa 5 bản Polish | Thiếu log cho `ZaiLlmProvider`; `utility` gom chung 3 bước; không có `prompt_version`; không lưu bản AI gốc trước sửa tay; không đo `edit_ratio` & quyết định người; chưa có bộ test vàng | **Giữ chia 2 bước**: Telemetry cơ bản (`prompt_version`, tách `task_type`, log mọi provider) ở Đợt 1; `edit_ratio` & bộ vàng ở Đợt 4 |
| **E. Studio Map + Tách route + Kanban + Lịch kéo thả** | 5 sub-tab trong `FactoryPanel.tsx` (2,836 dòng), danh sách job, Lịch 7 ngày | State mất khi F5; `/api/admin/factory` tải 4.4 MB/lần; không có "Việc nên làm tiếp"; `datetime-local` bị cắt trên lịch | **Giữ**: Tách route + Studio Map + "Việc nên làm tiếp" (Đợt 1) + Lịch kéo thả/nút đổi slot nhanh (Đợt 3). **Cắt giảm nhẹ Kanban**: chỉ làm Kanban 4 cột gọn cho *chương theo tiến độ* (`Kế hoạch → Nháp/QA → Đã hẹn lịch → Đã đăng`) thay vì Kanban phức tạp đa bảng |
| **F. Chapter Workbench 3 khung + Diff + Mobile duyệt nhanh** | Split-View 2 cột nhúng trong item hàng đợi `FactoryPanel`, `Nạp vào Sửa AI`, `Duyệt & Hẹn giờ / Đăng ngay` | Khung chật 896px, cuộn 800px mới tới; không đánh số đoạn (`[Đoạn 15]`); không diff theo đoạn; mất `criticReport` khi Polish; không xem thử kiểu độc giả; mobile cuộn ~1,450px | **Giữ trọn vẹn** (Đợt 1 khung + Đợt 2 diff/highlight/reader preview/mobile sticky bar) |
| **G. Console job, Prompt preview, Capacity Planner, Thông báo, Preset, Checklist** | Đã có `context-preview` + ước lượng token ở tab Memory; đã có `isNearFinale` banner; đã có analytics 14 ngày | Chưa xem prompt preview ngay trước khi bấm `Viết`; chưa có Console log từng bước job; chưa ước tính năng lực từ `ai_usage_logs`; chưa có preset thể loại & checklist hoàn thành; thông báo QA nằm trong banner khi mở đúng truyện | **Giữ các hạng mục thiết thực** ở Đợt 1 & Đợt 3; **bỏ thông báo push/email phức tạp**, dùng badge & danh sách chờ duyệt toàn cục ngay trên Studio Map |

---

## 1. Tổng quan Lộ trình 4 Đợt

| Đợt | Trọng tâm | Hạng mục chính | Công sức |
|---|---|---|---|
| **Đợt 1** | **Khắc phục lỗi chặn & Kiến trúc Studio cốt lõi** | Vá Dark mode (`@custom-variant`), lỗi tải 4.4MB `/api/admin/factory`, stale closure Wizard, giữ `criticReport`; tách `FactoryPanel` thành các route `/admin/studio/[slug]/*` + Studio Map & thẻ "Việc nên làm tiếp" (E); Workbench 3 khung cơ bản + đánh số đoạn + autosave + xác nhận thao tác xóa (F); Lưu `stage` chạy tiếp + tách `task_type` & `prompt_version` (C, D); Prose Linter cơ bản bằng code (B) | **L** |
| **Đợt 2** | **Ngữ cảnh tinh gọn, Style Pack & Biên tập chuyên sâu** | Bible có cấu trúc (thực thể, ma trận xưng hô, sổ cái nhất quán) + Context Packer theo Beat Sheet có xem/ghim/bỏ (A); Style Pack (đoạn mẫu, sáo ngữ cấm, giọng nhân vật) + highlight lỗi Linter & Critic ngay trên đoạn văn (B, F); Diff từng đoạn trước/sau Polish, chế độ Xem như độc giả, thanh duyệt nhanh cho mobile 390px (F) | **L** |
| **Đợt 3** | **Điều phối Sản xuất, Viết theo cảnh & Năng lực vận hành** | Viết từng cảnh cho chương then chốt (C); Kanban tiến độ chương & Lịch xuất bản kéo thả / dời slot (E); Console job theo thời gian thực + xem trước prompt trước khi chạy + Capacity Planner tính từ `ai_usage_logs` + Preset thể loại + Checklist chốt Hoàn thành + Badge chờ duyệt toàn cục (G) | **M–L** |
| **Đợt 4** | **Vòng phản hồi & Kiểm thử hồi quy chất lượng** | Lưu bản AI gốc, ghi nhận quyết định biên tập viên (`human_decision`, lý do) & đo `edit_ratio` giữa bản AI và bản duyệt; Quản lý phiên bản prompt; Bộ kiểm thử vàng hồi quy so sánh 2 phiên bản cạnh nhau (D) | **M** |

---

## 2. Chi tiết từng Hạng mục Đề xuất

---

### ĐỢT 1 — Khắc phục Lỗi chặn, Tách Route, Workbench Cơ bản & Resumable Stage

#### Hạng mục 1.1: Vá lỗi chặn UX/Theme/Dữ liệu & Tối ưu tải API (`FactoryPanel` slimming)
- **Mô tả**:
  1. Thêm `@custom-variant dark (&:where([data-theme=dark], [data-theme=dark] *));` vào [globals.css](file:///d:/Projects/TruyenAI/src/app/globals.css) và bổ sung `dark:border-red-800 dark:text-red-300` cho nút `Từ chối` ([FactoryPanel.tsx:2183](file:///d:/Projects/TruyenAI/src/components/admin/FactoryPanel.tsx#L2183)).
  2. Sửa stale closure `loadFactory()` trong `onCreated` ([FactoryPanel.tsx:2827-2831](file:///d:/Projects/TruyenAI/src/components/admin/FactoryPanel.tsx#L2827-L2831)) bằng cách truyền `targetSlug` tường minh và đồng bộ cập nhật danh sách `novels` khi duyệt chương mới.
  3. Bảo toàn `criticReport` trong `qa_json` ở `approveFactoryDraftDb()` và `applyPolishedDraftDb()` ([factory-repo.ts:1424, 1714](file:///d:/Projects/TruyenAI/src/lib/factory-repo.ts#L1424)).
  4. Bỏ `prompt_used` (4.4 MB!) khỏi `GET /api/admin/factory` mặc định (chỉ trả `promptChars` + tải chi tiết qua `GET /api/admin/factory/jobs/[id]` khi bấm `Xem prompt`), hỗ trợ lọc theo `novelSlug` trực tiếp trong SQL.
  5. Thêm hộp thoại xác nhận cho 7 thao tác phá hủy (`Xóa job`, `Từ chối`, `Viết lại`, `Xoá Arc/Beat Sheet/Cảnh/Key`) + `Esc` đóng modal + `flex-wrap` cho `SiteHeader` và header `Bước 1` trên 390px.
- **Thay đổi dữ liệu**: Không cần đổi schema (chỉ thêm `SELECT` chọn cột trong `factory-repo.ts`).
- **Thay đổi API/UI**:
  - `GET /api/admin/factory?novelSlug=...&includePrompts=0` (mặc định `false`): giảm payload từ **4.40 MB → ~25–60 KB** (~98.5% băng thông).
  - Thêm `GET /api/admin/factory/jobs/[id]` trả `promptUsed` riêng khi cần.
- **Ảnh hưởng số lượt gọi LLM**: **0 lượt** (không tăng, không giảm).
- **Rủi ro**: Script `auto-zai.mjs` nếu đọc `/api/admin/factory` cần giữ tương thích nếu có tham số `includePrompts=1` (hoặc `/api/worker/factory/claim` đã tự trả `promptUsed` rồi).
- **Tiêu chí nghiệm thu**:
  - `GET /api/admin/factory` trả về `< 100 KB` với DB hiện tại.
  - Chế độ Tối (`data-theme="dark"`) đạt độ tương phản ≥ 4.5:1 ở toàn bộ badge QA, cảnh báo và nút `Từ chối`.
  - Tạo truyện 30 chương bằng Wizard xong hiển thị đúng `0 / 30 chương`; duyệt Chương 1 xong header cập nhật ngay `1 ch.`.
  - Reload trang giữ nguyên truyện/tab đang mở qua URL query/route.
- **Kế hoạch test**: Unit test `factory-repo` bảo toàn `criticReport` qua Polish & Approve; Playwright test kiểm tra payload `< 100 KB`, contrast Dark mode, Esc modal, và reload giữ trạng thái.
- **Công sức**: **M**

#### Hạng mục 1.2: Studio Map, Thẻ "Việc nên làm tiếp" & Tách `FactoryPanel` thành Route Workspace (E)
- **Mô tả**: Tách God Component `FactoryPanel.tsx` (2,836 dòng, 60 state) và `StudioPlannerSection.tsx` (1,399 dòng) thành các App Router route riêng có URL bền vững, với trang đích `/admin/studio` là **Studio Map** hiển thị tình trạng toàn bộ các bộ truyện và thẻ **"Việc nên làm tiếp"** tính tự động từ trạng thái thật (`chưa có Bible` → `chưa có Beat Sheet` → `có N chương chờ duyệt QA` → `sắp hết Beat Sheet` → `đạt mốc Finale` → `còn N ngày trống lịch`).
- **Thay đổi dữ liệu**: Không cần đổi schema (đọc từ `novels`, `story_bibles`, `story_arcs`, `chapter_blueprints`, `factory_jobs`, `factory_pipelines`).
- **Thay đổi API/UI**:
  - Route mới:
    - `/admin/studio`: Studio Map tổng quan toàn bộ dự án + "Việc nên làm tiếp" + nút mở Project Wizard.
    - `/admin/studio/[slug]/plan`: Arc & Beat Sheet Planner.
    - `/admin/studio/[slug]/queue`: Hàng đợi, Batch runner & Console job.
    - `/admin/studio/[slug]/workbench/[jobId]`: Chapter Workbench 3 khung (rộng tối đa `max-w-7xl` thay vì `896px`).
    - `/admin/studio/[slug]/bible`: Story Bible, Glossary, Summaries & Context Packer.
    - `/admin/studio/[slug]/settings`: Nguồn AI, Cài đặt & Lịch xuất bản.
    - `/admin/studio/keys`: Multi-Key Gemini Pool & Analytics 14 ngày (tách hẳn khỏi từng truyện).
  - Giữ link `/admin` điều hướng mượt sang `/admin/studio` (không phá bookmark cũ).
  - **ASCII Wireframe — Studio Map (`/admin/studio`)**:

```text
+-----------------------------------------------------------------------------------+
| MOC VAN STUDIO   [Thu vien] [Quan tri Truyen] [Studio Map] [Key Pool]   [Theme]   |
+-----------------------------------------------------------------------------------+
| [+ Tao Truyen Studio Moi]   [Bo loc: Tat ca | Dang ra | Co QA cho duyet]          |
|                                                                                   |
| +-- VIEC NEN LAM TIEP (Ưu tiên theo toàn bộ Studio) ----------------------------+ |
| | ! [Tieu Vo Han] Co 2 ban nhap cho duyet QA (Ch.31, Ch.32)   [Mo Workbench ->] | |
| | * [Huyen Su Gia Toc] Het Beat Sheet tu Ch.22                [Lap 5 Beat ->]   | |
| | * [Vo Ngon Kiem Pho] 3 ngay toi trong lich dang (20:00 VN)  [San xuat 2 ch->] | |
| +-------------------------------------------------------------------------------+ |
|                                                                                   |
| +-- CAC DU AN TRUYEN -----------------------------------------------------------+ |
| | 1. Huyen Su Gia Toc      [Dang ra]   21 ch. | Trí nhớ 21/21 | Gemini | QA: 0  | |
| |    Arc: Phan 1           [Ke hoach] [Hang doi] [Bible] [Cai dat]              | |
| | 2. Ban Long              [Hoan thanh] 100/100 ch. (100%)    | Export: .md/.json| |
| |    ...                                                                        | |
| +-------------------------------------------------------------------------------+ |
+-----------------------------------------------------------------------------------+
```

- **Ảnh hưởng số lượt gọi LLM**: **0 lượt** (pure aggregation trên DB).
- **Rủi ro**: Nếu giữ song song cả `/admin` tab cũ và `/admin/studio/*` dễ trùng code; cần thay thế tab `Nhà máy AI` trong `AdminClient` thành nút link trực tiếp sang `/admin/studio`.
- **Tiêu chí nghiệm thu**:
  - Mỗi workspace có file component < 500 dòng, URL bookmark/F5 giữ nguyên đúng truyện và màn hình.
  - Chunk JS khi mở `/admin` (quản lý truyện thường) không tải code Studio.
  - Thẻ "Việc nên làm tiếp" hiển thị đúng ưu tiên cho ít nhất 4 trạng thái (QA chờ duyệt, thiếu Beat Sheet, trống lịch, gần Finale).
- **Kế hoạch test**: Unit test hàm thuần tính danh sách "Việc nên làm tiếp"; Playwright test điều hướng qua 6 route + F5 reload giữ nguyên URL và state.
- **Công sức**: **L**

#### Hạng mục 1.3: Resumable Pipeline theo `stage` + Telemetry `task_type` & `prompt_version` (C, D)
- **Mô tả**:
  1. Lưu trạng thái trung gian của job sinh chương theo từng `stage` (`queued` → `outline_done` → `draft_done` → `length_checked` → `summary_done` → `critic_done`) vào bảng `factory_job_stages` (hoặc cột `stage` + `stage_payload` JSONB trên `factory_jobs`). Khi bước Summary hoặc Critic lỗi/timeout, lần chạy lại đọc tiếp `draftText` đã lưu thay vì gọi lại `Outline + Writer`.
  2. Tách `taskType` trong `runSingleCloudFactoryJob()` thành `"outline"`, `"writer"`, `"word_count"`, `"summary"`, `"critic"`, `"polish"` thay vì gộp chung `"utility"`.
  3. Bắt buộc `ZaiLlmProvider` và single-key `GeminiLlmProvider` cũng ghi `ai_usage_logs` (với `key_id = NULL`, `key_label = 'env'`), thêm cột `prompt_version` và `prompt_hash` vào `factory_jobs` & `ai_usage_logs`.
- **Thay đổi dữ liệu** (chỉ thêm, tương thích ngược):
  - `ALTER TABLE factory_jobs ADD COLUMN IF NOT EXISTS stage TEXT NOT NULL DEFAULT 'queued';`
  - `ALTER TABLE factory_jobs ADD COLUMN IF NOT EXISTS stage_payload JSONB NOT NULL DEFAULT '{}'::jsonb;`
  - `ALTER TABLE factory_jobs ADD COLUMN IF NOT EXISTS prompt_version TEXT NOT NULL DEFAULT 'v1';`
  - `ALTER TABLE ai_usage_logs ADD COLUMN IF NOT EXISTS prompt_version TEXT NOT NULL DEFAULT 'v1';`
- **Thay đổi API/UI**:
  - `runSingleCloudFactoryJob()` kiểm tra `job.stage` & `job.stagePayload` trước mỗi bước: nếu `stage === 'draft_done'` thì nhảy thẳng sang bước `summary`.
  - Hiển thị tiến độ `stage` trên job card (`Đã xong Dàn ý → Đang viết văn xuôi...`).
- **Ảnh hưởng số lượt gọi LLM**:
  - Trường hợp chạy suôn sẻ: **0 lượt tăng thêm** (`economy` vẫn 2–3 lượt, `studio-quality` vẫn 3–4 lượt).
  - Trường hợp lỗi giữa chừng ở bước 3/4 (ví dụ lỗi Summary JSON hoặc `503`): **giảm 2–3 lượt gọi lại thừa** (tiết kiệm 50–75% token so với chạy lại từ đầu).
- **Rủi ro**: `stage_payload` chứa văn bản trung gian (~15 KB/job) cần được dọn cùng hàm `pruneOldStudioTelemetryDb()` sau khi job `completed` >30 ngày để không phình DB.
- **Tiêu chí nghiệm thu**: Mô phỏng lỗi ở bước Summary (bước 4) với stub provider → chạy lại job chỉ gọi đúng 1 lượt `summary` chứ không gọi lại `outline`/`writer`.
- **Kế hoạch test**: Integration test trên stub `LlmProvider` ép fail ở lần gọi Summary đầu tiên, xác nhận lần chạy 2 chỉ gọi Summary và hoàn tất `qa_review`.
- **Công sức**: **M**

#### Hạng mục 1.4: Prose Linter bằng code (vòng kiểm tra 0-token) (B)
- **Mô tả**: Nâng cấp `evaluateChapterQuality()` thành bộ **Prose Linter** thuần TypeScript trong `src/lib/prose-linter.ts` chạy 0-token trước và trong khi biên tập:
  - Phát hiện lặp cụm từ ≥ 5 từ xuất hiện ≥ 3 lần trong toàn chương (không chỉ 2 câu liền kề).
  - Phát hiện lặp cấu trúc mở đầu đoạn (≥ 4 đoạn liên tiếp bắt đầu bằng cùng tên nhân vật/từ khóa).
  - Kiểm tra đối chiếu tên nhân vật/địa danh gần giống (typo/lệch danh từ từ `Lore Glossary` & danh sách thực thể).
  - Phát hiện danh sách sáo ngữ AI tiếng Việt mặc định + tùy chỉnh (ví dụ: *"ánh mắt lóe lên tia...", "khóe miệng nhếch lên...", "không khỏi hít một hơi khí lạnh..."*).
  - Trả về danh sách `LintIssue { ruleId, severity, paragraphIndex, snippet, message }` để UI đánh dấu đúng số đoạn.
- **Thay đổi dữ liệu**: Lưu kết quả `lintIssues` vào `factory_job_drafts.qa_json` (JSONB sẵn có).
- **Thay đổi API/UI**: Trả `lintIssues` trong `GET /api/admin/factory/jobs/[id]/draft` và hiển thị ngay trong cột QA mà không cần bấm gọi LLM Critic.
- **Ảnh hưởng số lượt gọi LLM**: **0 lượt** (chạy 100% bằng code local ~5ms/chương, giúp giảm số lần phải bấm `Targeted Polish` hay `AI Critic` cho các lỗi bề mặt).
- **Rủi ro**: Danh sách sáo ngữ quá gắt có thể gây false positive với văn phong cố ý (đặc biệt truyện tiên hiệp/huyền huyễn); cần phân mức `info`/`warning` (không trừ hardError) và cho phép tắt từng rule theo truyện.
- **Tiêu chí nghiệm thu**: Bắt đúng các lỗi cài cắm (lặp cụm cách đoạn, lặp đầu đoạn, sáo ngữ cấm, sai tên glossary) kèm chính xác `paragraphIndex` trong < 20ms.
- **Kế hoạch test**: Unit test trong `tests/prose-linter.test.ts` với mẫu văn tiếng Việt có dấu và không dấu.
- **Công sức**: **S–M**

---

### ĐỢT 2 — Ngữ cảnh Tinh gọn, Style Pack & Chapter Workbench Chuyên nghiệp

#### Hạng mục 2.1: Bible Có Cấu trúc & Context Packer theo Beat Sheet (A)
- **Mô tả**:
  1. Bổ sung cấu trúc JSON song song với các ô text hiện có (giữ tương thích ngược):
     - **Thực thể & Nhân vật** (`entities`: tên chuẩn, bí danh, vai trò, giọng nói, trạng thái hiện tại).
     - **Ma trận xưng hô** (`pronounMatrix`: `[{ from, to, callAs, selfAs, context }]`).
     - **Sổ cái nhất quán** (`continuityLedger`: mở/đóng `plot_hooks`, vật chứng, vết thương, vị trí nhân vật).
  2. Xây dựng **Context Packer** (`src/lib/context-packer.ts`): thay vì nhồi tuyến tính toàn bộ 45.5K chars lịch sử chương ở Ch. 100, Packer trích xuất:
     - Các nhân vật xuất hiện trong `Beat Sheet` chương sắp viết + cặp xưng hô tương ứng;
     - Các mục `lore_glossary` & `continuityLedger` đang `open` hoặc được nhắc trong Beat Sheet;
     - Tóm tắt **cửa sổ trượt** 8 chương gần nhất + mốc Arc (chỉ tóm tắt theo Arc cho chương cũ hơn thay vì in 100 dòng chương 1..90) + chỉ đoạn cuối (1,200–1,800 chữ) của Chương N-1 thay vì nhồi 2 nguyên văn chương (~16.5K chars).
  3. Trên UI `Bible & Context Packer`, hiển thị từng khối ngữ cảnh kèm số token ước lượng và nút **Xem / Ghim (Pin) / Bỏ (Exclude)** trước khi tạo job hoặc chạy.
  4. Tự động nhắc/gợi ý cập nhật Sổ cái & trạng thái nhân vật sau khi duyệt chương (`approveFactoryDraftDb`), đánh dấu hoàn thành `story_arcs` khi duyệt hết `end_chapter`.
- **Thay đổi dữ liệu** (chỉ thêm, tương thích ngược):
  - `ALTER TABLE story_bibles ADD COLUMN IF NOT EXISTS structured_entities JSONB NOT NULL DEFAULT '[]'::jsonb;`
  - `ALTER TABLE story_bibles ADD COLUMN IF NOT EXISTS pronoun_matrix JSONB NOT NULL DEFAULT '[]'::jsonb;`
  - `ALTER TABLE story_bibles ADD COLUMN IF NOT EXISTS continuity_ledger JSONB NOT NULL DEFAULT '[]'::jsonb;`
  - `ALTER TABLE chapter_blueprints ADD COLUMN IF NOT EXISTS pinned_context_ids JSONB NOT NULL DEFAULT '[]'::jsonb;`
  - `ALTER TABLE chapter_blueprints ADD COLUMN IF NOT EXISTS excluded_context_ids JSONB NOT NULL DEFAULT '[]'::jsonb;`
- **Thay đổi API/UI**:
  - `GET /api/admin/factory/context-preview` trả thêm `blocks: Array<{ id, category, title, chars, estTokens, pinned, excluded, preview }>` để UI toggle Ghim/Bỏ và lưu về `chapter_blueprints`.
  - `buildFactoryPrompt()` ưu tiên dùng `ContextPacker` khi có dữ liệu cấu trúc/ngắn gọn, giữ fallback tương thích nếu truyện chưa chuyển đổi sang cấu trúc mới.
- **Ảnh hưởng số lượt gọi LLM**: **0 lượt tăng thêm**; **giảm mạnh kích thước prompt ở chương 100 từ ~22,000 tokens (70.4K chars) xuống ~6,500–9,000 tokens (~21–28K chars)** — giảm ~60–70% prompt tokens/lượt gọi và tăng độ bám sát chi tiết đúng cảnh! *(Ngoài ra, rút ngắn prompt giúp tránh hết TPM/RPD Free Tier khi chạy Batch.)*
- **Rủi ro**: Nếu cắt bớt chương cũ quá tay, AI có thể quên một chi tiết ở Ch. 10 nếu chưa đưa vào `continuity_ledger`. Giảm rủi ro bằng cách giữ nút **Ghim** thủ công và tự động trích `open` hooks từ `key_events` khi sync.
- **Tiêu chí nghiệm thu**: Prompt Ch. 100 của `Bàn Long` giảm xuống ≤ 10,000 est. tokens mà vẫn chứa đủ 100% nhân vật có mặt trong Beat Sheet + cặp xưng hô + hooks đang mở; người dùng ghim/bỏ mục trên UI thấy token preview đổi ngay lập tức.
- **Kế hoạch test**: Unit test `context-packer.test.ts` kiểm tra ngân sách token, ưu tiên mục Ghim, lọc bỏ mục Exclude, và fallback khi Bible chưa có JSON cấu trúc.
- **Công sức**: **L**

#### Hạng mục 2.2: Style Pack + Đánh dấu Linter/Critic trong Editor (B)
- **Mô tả**:
  1. Thêm **Style Pack** theo từng truyện (hoặc kế thừa từ Preset thể loại):
     - `exemplars`: 2–3 đoạn văn mẫu (tổng ~400–600 chữ) minh họa nhịp điệu, cách tả và lời thoại chuẩn của bộ truyện để thay thế/bổ trợ cho việc nhồi 2 nguyên văn chương trước (~16.5K chars).
     - `bannedPhrases`: danh sách sáo ngữ cấm của riêng truyện (kế thừa bộ chung).
     - `characterVoices`: ghi chú khẩu khí/cách nói của các nhân vật chính.
  2. Tích hợp vào `buildFactoryPrompt()` (Writer) và `ProseLinter` (code check).
  3. Trong Chapter Workbench, thay `<textarea>` đơn thuần bằng danh sách đoạn đánh số (`[1]`, `[2]`, ...) hoặc editor có thanh chỉ báo bên lề gắn đúng badge màu cho lỗi `ProseLinter` & `AI Critic` (`[Đoạn 15]`), bấm vào issue bên trái tự cuộn & highlight đoạn tương ứng bên phải.
- **Thay đổi dữ liệu** (chỉ thêm, tương thích ngược):
  - `ALTER TABLE story_bibles ADD COLUMN IF NOT EXISTS style_pack JSONB NOT NULL DEFAULT '{}'::jsonb;` *(chứa `exemplars[]`, `bannedPhrases[]`, `characterVoices[]`)*.
- **Thay đổi API/UI**: Mở rộng `POST /api/admin/factory/bible` nhận `stylePack`; UI tab Bible thêm mục quản lý Style Pack.
- **Ảnh hưởng số lượt gọi LLM**: **0 lượt tăng thêm**; giảm ~3,000–4,000 tokens/chương nếu dùng 500 chữ đoạn mẫu chuẩn thay vì nhồi full 2 chương gần nhất khi viết truyện dài.
- **Rủi ro**: Editor từng đoạn có thể bất tiện khi muốn copy/dán cả chương; cần giữ cả chế độ chuyển đổi nhanh **Soạn từng đoạn (có highlight & số đoạn)** ↔ **Toàn văn thô (Raw Markdown)** + autosave `localStorage` mỗi 2 giây.
- **Tiêu chí nghiệm thu**: Bấm vào issue `[Đoạn 15]` của Critic tự cuộn và sáng khung đoạn 15; Prose Linter đánh dấu đúng sáo ngữ trong `bannedPhrases`; F5 không mất nội dung đang sửa tay nhờ autosave.
- **Kế hoạch test**: Unit test `stylePack` prompt builder + `ProseLinter` đọc `bannedPhrases`; Playwright test highlight đoạn & autosave khôi phục sau reload.
- **Công sức**: **M**

#### Hạng mục 2.3: Chapter Workbench 3 Khung, Diff theo Đoạn, Xem như Độc giả & Duyệt nhanh Mobile (F)
- **Mô tả**: Xây dựng `/admin/studio/[slug]/workbench/[jobId]` rộng `max-w-7xl` thay thế cho accordion chật chội trong `FactoryPanel`:
  - **Cột trái (Ngữ cảnh & Kế hoạch)**: Beat Sheet, Mạch kết Chương N-1, Thực thể/Xưng hô liên quan, Lịch sử chỉnh sửa (Revision).
  - **Cột giữa (Biên tập Văn xuôi)**: Tiêu đề, thanh chuyển 3 chế độ xem (`Soạn thảo theo đoạn` | `So sánh Diff` | `Xem như độc giả` dùng đúng typography `Lora` / `Inter` + theme Light/Sepia/Dark của trang đọc), đếm chữ live, autosave `localStorage`.
  - **Cột phải (QA, Critic & Polish)**: Điểm QA kỹ thuật + Prose Linter + AI Critic (bấm là nhảy tới đoạn lỗi), khung nhập chỉ dẫn `Targeted Polish` (có preset nhanh như *"Sửa xưng hô"*, *"Giảm sáo ngữ"*, *"Kéo dài/rút gọn"*), và thanh action **Duyệt & Hẹn giờ / Duyệt & Đăng ngay / Viết lại / Từ chối** (có confirm).
  - **Diff theo từng đoạn**: So sánh từng đoạn giữa bản hiện tại vs bản trước trong `revisionHistory` (hoặc bản AI gốc) với tô màu thêm/sửa/xóa ngay ở cột giữa.
  - **Mobile 390px duyệt nhanh**: Chuyển 3 khung thành 3 tab gọn (`[Văn bản]`, `[Ngữ cảnh]`, `[QA & Sửa]`) đặt mặc định ở `[Văn bản]`, kèm **thanh action cố định dưới đáy màn hình** (`Duyệt & Hẹn giờ`, `Đăng ngay`, `Sửa AI`) để duyệt trong 1–2 lần chạm không cần cuộn 1,450px.
- **Thay đổi dữ liệu**: Không cần đổi schema (tận dụng `factory_job_drafts` + `revisionHistory`).
- **Thay đổi API/UI**:
  - **ASCII Wireframe — Chapter Workbench (`/admin/studio/[slug]/workbench/[jobId]`)**:

```text
Desktop (1440px, max-w-7xl):
+-------------------------------------------------------------------------------------------+
| <- Hang doi | Chuong 12: Dau vet thu hai   [QA: 93/100] [1.864 chu]   [Doc thu] [Diff]    |
+----------------------+-----------------------------------------+--------------------------+
| KHUNG TRAI: NGU CANH | KHUNG GIUA: BIEN TAP & DIFF             | KHUNG PHAI: QA & POLISH  |
| (24% - cuon doc lap) | (50% - cuon doc lap)                    | (26% - cuon doc lap)     |
|                      |                                         |                          |
| [Beat Sheet Ch.12]   | Tiêu đề: [# Chương 12: ...]             | [Linter Code - 0 tok]    |
|  1. Mo cua gian...   | --------------------------------------- |  ! Doan 7: Lap cum tu    |
|  2. Chia khoa dong   | [Soan theo doan] [Diff] [Nhu doc gia]   |  ! Doan 15: Sao ngu      |
|  Hooks: So do dac    |                                         |                          |
|                      | [01] ## 1                               | [AI Continuity Critic]   |
| [Xung ho lien quan]  | [02] Lam Khai khep cua lai sau lung...  |  Score: 82/100           |
|  Khai <-> Co Sau     | ...                                     |  * [Doan 15] style       |
|                      | [15] (!) Ngoai hien, gio dem thoi tat   |    [Nhay toi] [Nap sua]  |
| [Mach ket Ch.11]     |          ngon den dau... [Loi Critic]   |                          |
|  "...tieng chuong"   |                                         | [Sua AI (Polish)]        |
|                      | (Hoac che do Diff:                      |  [Nhap chi dan...]       |
| [Lich su sua (2)]    |  - Doan 15 cu: "...để lại vệt sáng"     |  [Sua theo chi dan]      |
|  Ban #1 (1864 chu)   |  + Doan 15 moi: "...tiếng chuông đồng") |                          |
+----------------------+-----------------------------------------+--------------------------+
| Autosave: Da luu cuc bo 2s truoc    | [Viet lai] [Tu choi] | [Duyet & Hen gio] [Dang ngay]|
+-------------------------------------------------------------------------------------------+

Mobile (390px):
+--------------------------------------+
| <- Ch.12  [QA 93] [1.864c]  [Doc thu]|
| [Van ban*]   [Ngu canh]   [QA & Sua] |  <-- Mac dinh mo ngay Van ban
+--------------------------------------+
| [01] ## 1                            |
| [02] Lam Khai khep cua...            |
| [15] (!) Ngoai hien... (cham xem loi)|
+--------------------------------------+
| [Sua AI] [Viet lai] [Duyet & Hen gio]|  <-- Thanh action co dinh day man hinh
+--------------------------------------+
```

- **Ảnh hưởng số lượt gọi LLM**: **0 lượt** (diff & reader preview chạy thuần client; bấm `Targeted Polish` vẫn tốn 2 lượt `polish + summary` như cũ).
- **Rủi ro**: Chế độ Diff theo đoạn cần thuật toán diff nhẹ (LCS theo đoạn + word diff cấp câu) thuần JS không thêm thư viện ngoài (giữ bundle nhẹ).
- **Tiêu chí nghiệm thu**: Ở 1440px hiển thị trọn 3 khung không cần cuộn trang tổng; ở 390px chạm ngay nút Duyệt ở thanh đáy không cần cuộn qua ngữ cảnh; chế độ Diff chỉ ra chính xác đoạn thay đổi trước/sau Polish.
- **Kế hoạch test**: Unit test hàm `diffChapterParagraphs()` thuần TS; Playwright test ở 1440px & 390px (Light & Dark).
- **Công sức**: **L**

---

### ĐỢT 3 — Viết theo Cảnh cho Chương then chốt, Lịch kéo thả & Công cụ Vận hành (C, E, G)

#### Hạng mục 3.1: Viết theo từng cảnh cho chương then chốt (Scene-by-Scene Engine) (C)
- **Mô tả**: Bổ sung tùy chọn `isKeyChapter` (hoặc chọn trên Beat Sheet từng chương: `Tiêu chuẩn` vs `Viết theo từng cảnh`). Chỉ dùng cho chương cao trào / mở Arc / kết truyện:
  - Khi bật, engine chạy vòng lặp từng `sceneBeat` trong `chapter_blueprints` và lưu kết quả từng cảnh vào `factory_jobs.stage_payload` (`scene_1_done`, `scene_2_done`, ...). Mỗi cảnh nhận: Beat của cảnh đó + 300 chữ cuối của cảnh vừa viết + mục từ Context Packer -> sau đó ghép hoàn chỉnh và chạy `ProseLinter` + `Summary`.
  - Nếu dừng giữa cảnh 2, lần sau chạy tiếp từ cảnh 3 không mất cảnh 1–2.
- **Thay đổi dữ liệu**:
  - `ALTER TABLE chapter_blueprints ADD COLUMN IF NOT EXISTS writing_mode TEXT NOT NULL DEFAULT 'standard';` (`'standard' | 'scene-by-scene'`).
- **Thay đổi API/UI**: Toggle `"Chương then chốt (Viết từng cảnh)"` trong Beat Sheet Editor; hiển thị tiến độ `Cảnh 2/3` trong Console job.
- **Ảnh hưởng số lượt gọi LLM**:
  - Chương thường (`standard`): **không đổi** (`economy` = 2–3 lượt, `studio-quality` = 3–4 lượt).
  - Chương then chốt 3 cảnh (`scene-by-scene`): `3 Writer (từng cảnh) + 1 Summary (+ 0–1 Critic)` = **4–5 lượt/chương** (tăng +2 lượt so với `economy`, chỉ áp dụng cho ~10–20% số chương then chốt để kiểm soát quota).
- **Rủi ro**: Viết rời từng cảnh có thể tạo chuyển cảnh hơi cứng; khắc phục bằng việc bơm 300 chữ cuối cảnh trước vào prompt cảnh sau và chạy 1 pass `ProseLinter` kiểm tra nối mạch.
- **Tiêu chí nghiệm thu**: Chương 3 cảnh dừng giả lập ở cảnh 2 khôi phục chạy tiếp đúng cảnh 3 và ghép thành 1 chương đủ `## 1, ## 2, ## 3`.
- **Kế hoạch test**: Integration test với stub provider chứng minh resumability ở mức từng cảnh.
- **Công sức**: **M**

#### Hạng mục 3.2: Kanban Tiến độ Chương & Lịch Xuất bản 14 Ngày Kéo thả (E)
- **Mô tả**:
  - Tại `/admin/studio/[slug]/plan`, bổ sung toggle chuyển giữa danh sách Beat Sheet và **Kanban 4 cột theo chương** (`Kế hoạch Beat` | `Đang viết / Lỗi` | `Chờ duyệt QA` | `Đã hẹn lịch / Đã đăng`).
  - Tại `/admin/studio/[slug]/settings` (hoặc `/admin/studio/schedule`), mở rộng lịch từ 7 ngày → 14 ngày, sửa lỗi input `datetime-local` bị cắt, cho phép kéo thả (hoặc bấm nút `Dời sang ngày sau / chọn slot trống`) cho cả chương đã hẹn và `job` đang chờ.
- **Thay đổi dữ liệu**: Không cần đổi schema (tận dụng `chapters.publish_at` và `factory_jobs.scheduled_publish_at`).
- **Thay đổi API/UI**: Mở rộng `PATCH /api/admin/factory/schedule` nhận thêm `jobId` (để đổi `scheduled_publish_at` cho job pending/qa_review).
- **Ảnh hưởng số lượt gọi LLM**: **0 lượt**.
- **Rủi ro**: Kéo thả trên mobile khó thao tác → bắt buộc có menu `"Chọn ngày/giờ"` bằng click song song với kéo thả HTML5 native (không cần cài thêm thư viện).
- **Tiêu chí nghiệm thu**: Kéo hoặc chọn dời chương sang slot ngày trống cập nhật đúng giờ VN `Asia/Ho_Chi_Minh` và kiểm tra trùng slot như cũ.
- **Kế hoạch test**: Unit test kiểm tra dời lịch cho `jobId` + Playwright test đổi slot lịch không bị cắt chữ.
- **Công sức**: **M**

#### Hạng mục 3.3: Console Job, Xem trước Prompt khi chạy, Capacity Planner, Preset & Checklist Finale (G)
- **Mô tả**:
  1. **Console Job & Xem trước Prompt**: Ngay tại nút `Viết ngay` / `Chạy Batch`, thêm nút `Xem trước Prompt & Token` (tính live từ Context Packer) và drawer **Console Job** xem từng `stage`, log từng bước gọi AI từ `ai_usage_logs` (`model`, `keyLabel`, `promptTokens`, `outputTokens`, `durationMs`, `statusCode`).
  2. **Capacity Planner tính từ log thật**: Tính từ 14 ngày `ai_usage_logs` của pool hiện tại: số lượt gọi trung bình/chương của từng truyện (ví dụ 2.8 lượt cho `economy`, 4.3 lượt cho `studio-quality`), số key active × ước lượng quota/ngày → báo dự kiến sản xuất được bao nhiêu chương/ngày trước khi chạm ngưỡng Free Tier.
  3. **Preset thể loại**: 5–6 preset sẵn khi mở Project Wizard (`Tiên hiệp / Huyền huyễn`, `Đô thị / Tâm lý`, `Trinh thám / Hồ sơ`, `Lịch sử / Gia tộc`, `Khoa huyễn`) tự điền `minWords..maxWords`, `structureTemplate`, `Style Pack` mẫu và danh sách sáo ngữ đặc thù.
  4. **Checklist Hoàn thành (Finale)**: Khi bấm `Chốt Hoàn thành`, mở modal kiểm tra tự động: (a) còn `qa_review` hoặc `pending` chưa xử lý không, (b) còn mục `open` trong `continuity_ledger` không, (c) đạt `plannedChapters` chưa → cho phép xác nhận chốt và khóa nút tạo chương mới trừ khi bấm `Mở lại Đang ra`.
  5. **Thông báo chờ duyệt toàn cục**: Badge đếm tổng số bản nháp `qa_review` trên thanh top Studio và trên Studio Map.
- **Thay đổi dữ liệu**: Không bắt buộc đổi schema (Preset là cấu hình code tĩnh trong `src/lib/studio-presets.ts`; Capacity Planner query trực tiếp từ `ai_usage_logs` & `ai_api_keys`).
- **Thay đổi API/UI**: Thêm `GET /api/admin/factory/capacity` và `GET /api/admin/factory/jobs/[id]/logs`.
- **Ảnh hưởng số lượt gọi LLM**: **0 lượt** (chỉ đọc telemetry và cấu hình).
- **Rủi ro**: Ước lượng RPD của Google Free Tier thay đổi theo từng model/chính sách Google; Capacity Planner cần ghi rõ là *"ước lượng dựa trên lịch sử 14 ngày & ngưỡng tham chiếu có thể cấu hình"*.
- **Tiêu chí nghiệm thu**: Mở Capacity Planner thấy đúng số lượt/chương thực tế từ `ai_usage_logs`; mở Finale Checklist thấy đủ cảnh báo khi còn job `qa_review` hoặc hook mở; chọn Preset điền đúng cấu hình trong Wizard.
- **Kế hoạch test**: Unit test công thức Capacity Planner + Finale Checklist; Playwright test Wizard Preset & Checklist modal.
- **Công sức**: **M**

---

### ĐỢT 4 — Học từ Chỉnh sửa, Phiên bản Prompt & Bộ Vàng Hồi quy (D)

#### Hạng mục 4.1: Lưu bản AI gốc, Ghi nhận Quyết định Con người & Đo Tỉ lệ Sửa (`edit_ratio`)
- **Mô tả**:
  1. Khi `submitJobResultDb` lưu bản nháp đầu tiên, giữ cố định bản gốc vào cột `initial_content` / `initial_title` trên `factory_job_drafts` (không bị ghi đè khi Polish hay Approve).
  2. Khi Admin duyệt, viết lại hoặc từ chối (`PATCH /api/admin/factory/jobs/[id]/draft`), tính tự động `edit_ratio` (tỉ lệ % ký tự/đoạn khác biệt giữa `initial_content` và bản duyệt cuối cùng), số vòng `polish_count`, và bắt buộc/gợi ý chọn `human_decision` (`approved_as_is` | `minor_manual_edit` | `major_rewrite` | `ai_polished` | `rejected`) + tag lý do (`sai xưng hô`, `sáo ngữ`, `lạc Beat Sheet`, `lệch độ dài`, `khác`).
  3. Hiển thị thống kê theo `prompt_version` & `model`: tỉ lệ "duyệt thẳng không cần sửa", `edit_ratio` trung bình, điểm QA/Linter trung bình.
- **Thay đổi dữ liệu** (chỉ thêm, tương thích ngược):
  - `ALTER TABLE factory_job_drafts ADD COLUMN IF NOT EXISTS initial_title TEXT;`
  - `ALTER TABLE factory_job_drafts ADD COLUMN IF NOT EXISTS initial_content JSONB;`
  - `ALTER TABLE factory_job_drafts ADD COLUMN IF NOT EXISTS prompt_version TEXT NOT NULL DEFAULT 'v1';`
  - `ALTER TABLE factory_job_drafts ADD COLUMN IF NOT EXISTS human_decision TEXT;`
  - `ALTER TABLE factory_job_drafts ADD COLUMN IF NOT EXISTS decision_reasons JSONB NOT NULL DEFAULT '[]'::jsonb;`
  - `ALTER TABLE factory_job_drafts ADD COLUMN IF NOT EXISTS edit_ratio REAL;`
- **Thay đổi API/UI**: Mở rộng `PATCH /api/admin/factory/jobs/[id]/draft` nhận `decisionReasons`; hiển thị widget 1-click chọn lý do khi bấm `Viết lại` / `Từ chối` hoặc khi `edit_ratio > 15%`.
- **Ảnh hưởng số lượt gọi LLM**: **0 lượt** (`edit_ratio` tính bằng thuật toán diff Levenshtein/line-overlap thuần TS trên server).
- **Rủi ro**: Lưu thêm `initial_content` làm tăng gấp đôi dung lượng text bản nháp (~8–15 KB/chương); có thể dọn `initial_content` cho các job đã hoàn thành >60 ngày sau khi đã ghi xong `edit_ratio`.
- **Tiêu chí nghiệm thu**: Sửa 20% đoạn văn rồi bấm `Duyệt` → DB lưu đúng `initial_content`, `edit_ratio ~0.20`, `human_decision = 'major_rewrite'` và hiện trong bảng Analytics.
- **Kế hoạch test**: Unit test `computeEditRatio()` thuần TS + integration test `approveFactoryDraftDb()` kiểm tra `initial_content` không bị ghi đè.
- **Công sức**: **M**

#### Hạng mục 4.2: Quản lý Phiên bản Prompt & Bộ Vàng Hồi quy (Golden Regression Suite)
- **Mô tả**:
  1. Định danh phiên bản prompt (`PROMPT_REGISTRY` trong `src/lib/prompt-versions.ts`, ví dụ `v1-legacy`, `v2-packer-stylepack`) kèm mô tả thay đổi.
  2. Xây dựng **Bộ Vàng Hồi quy** (chọn 3–5 chương mẫu từ các truyện thật đã có sẵn Bible + Beat Sheet + Chương N-1, ví dụ Ch. 21 `Huyền Sử Gia Tộc`, Ch. 30 `Tiểu Vô Hạn`, Ch. 100 `Bàn Long`).
  3. Màn hình `/admin/studio/regression` cho phép chọn 2 phiên bản (`v1` vs `v2`) hoặc chạy thử trên 1 chương vàng: chạy `ProseLinter` + hiển thị **so sánh cạnh nhau** (`v1` vs `v2`: số tokens prompt, số lượt LLM, điểm Linter, điểm Critic, và 2 cột văn bản cạnh nhau để Admin chấm tay).
- **Thay đổi dữ liệu** (chỉ thêm, tương thích ngược):
  - `CREATE TABLE IF NOT EXISTS studio_eval_runs (id SERIAL PRIMARY KEY, novel_slug TEXT NOT NULL, target_chapter INTEGER NOT NULL, prompt_version TEXT NOT NULL, model TEXT NOT NULL, prompt_tokens INTEGER NOT NULL DEFAULT 0, output_tokens INTEGER NOT NULL DEFAULT 0, linter_score INTEGER, critic_score INTEGER, output_preview JSONB NOT NULL DEFAULT '[]'::jsonb, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW());`
- **Thay đổi API/UI**: Route `/api/admin/factory/regression` (`GET` danh sách benchmark, `POST` chạy 1 case qua stub hoặc 1 key được chọn có giới hạn max 1–2 case/lượt để tránh đốt quota).
- **Ảnh hưởng số lượt gọi LLM**: **Không ảnh hưởng vận hành thường nhật (0 lượt/chương sản xuất)**. Khi Admin chủ động bấm chạy 1 case hồi quy so sánh 2 phiên bản với chế độ `economy`: tốn **2 × 2 = 4 lượt** (hoặc `2 × 3 = 6 lượt` nếu bật Critic) cho mỗi chương benchmark được chọn.
- **Rủi ro**: Nếu chạy hàng loạt nhiều chương vàng cùng lúc sẽ tốn quota Free Tier → bắt buộc chạy từng case một (1 chương/request) và hỗ trợ chạy với stub/dry-run để kiểm tra Prompt Packer & token count trước với **0 lượt LLM**.
- **Tiêu chí nghiệm thu**: So sánh được cùng Chương 100 `Bàn Long` giữa `v1` (70.4K chars) và `v2` (Context Packer) ở chế độ dry-run (`0` LLM calls) và chế độ live 1 case với bảng số liệu token + Linter + văn bản đặt cạnh nhau.
- **Kế hoạch test**: Unit test lưu/đọc `studio_eval_runs`; integration test dry-run `v1` vs `v2` xác minh giảm ≥ 50% estimated tokens trên `Bàn Long` Ch. 100.
- **Công sức**: **M**

---

## 3. Tóm tắt Tổng ngân sách Đề xuất & Điểm dừng An toàn

- **Tất cả migration DB** ở Đợt 1–4 đều tuân thủ quy tắc chỉ thêm (`IF NOT EXISTS`, default/nullable), tương thích ngược hoàn toàn với worker `scripts/auto-zai.mjs` và `/api/cron/factory`.
- **Sau Đợt 1**, người dùng đã thoát khỏi toàn bộ lỗi chặn (4.4 MB payload, Dark mode mờ chữ, mất state khi F5, stale closure Wizard, mất `criticReport`, dừng mất kết quả trung gian).
- **Sau Đợt 2**, chất lượng văn xuôi & trải nghiệm biên tập đạt chuẩn Studio thực thụ (ngữ cảnh gọn -60% token, ma trận xưng hô, Style Pack, Linter 0-token highlight đúng đoạn, Workbench 3 khung + Diff + Mobile duyệt nhanh).

