# Báo cáo Hiện trạng & Phương án Tổng thể: Nhà máy Sáng tác & Đăng truyện Tự động Mộc Văn

**Ngày cập nhật**: 2026-12-02  
**Production URL**: https://mocvan.vercel.app  
**Trang Quản trị / Nhà máy AI**: https://mocvan.vercel.app/admin  
**Repository**: https://github.com/Revizneid/truyen-ai (nhánh `main`)  

---

## 1. Báo cáo Hiện trạng Hệ thống (Đã hoàn thành Sprint 1–3)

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

## 3. Lịch sử triển khai Sprint 2 & Sprint 3

Các hạng mục dưới đây là kế hoạch đã được triển khai, giữ lại để theo dõi phạm vi và quyết định kỹ thuật:

### Sprint 2 — Worker hàng đợi & QA (đã triển khai)
- Chế độ `npm.cmd run auto:zai -- --watch` poll và claim job qua worker API bằng `FACTORY_WORKER_TOKEN`.
- Job đi qua lease, heartbeat, submit, retry hạ tầng và phát hành lại khi hết lease.
- Kết quả QA được nộp qua API; server tạo draft/chương/tóm tắt trong transaction.

### Sprint 3 — Cloud Cron & Duyệt QA 1-click (đã triển khai)
- `/api/cron/factory` hỗ trợ provider Z.ai API / Gemini API và chạy theo cron Vercel.
- Trang quản trị hỗ trợ duyệt, viết lại và từ chối bản nháp QA 1-click.
- Lịch xuất bản 7 ngày dùng giờ Việt Nam và trường `publishAt` thống nhất.

---

## A. Trạng thái Sprint 2–3 đã triển khai

- ✅ Worker local `--watch` claim atomically, lease/heartbeat, submit, retry hạ tầng và phát hành lại job treo.
- ✅ **Sprint 1 (Multi-Key Gemini Pool)**: Hỗ trợ nhiều API key từ các tài khoản Gmail khác nhau (`ai_api_keys`, `ai_usage_logs`), mã hóa `AES-256-GCM`, bộ định tuyến 2 chiều `Key × Model` (tự chuyển key khác khi gặp `429/401/403` và reset quota ngày theo Pacific Time) và tab quản lý **API Keys & Quota** trên `/admin`.
- ✅ **Sprint 2 (Editorial QA Room & Batch Production)**: Chế độ sản xuất `productionMode` (`economy` 2 bước tiết kiệm Free Tier vs `studio-quality` 3–4 bước có Dàn ý + Soát độ dài), API chỉnh sửa bản nháp có chủ đích (`PATCH /api/admin/factory/jobs/[id]/polish`) kèm `revisionHistory` khôi phục bản cũ, giao diện **Split-View Phòng Biên tập QA** (đoạn kết Chương N-1, đếm chữ live, QA scorecard, Duyệt & Hẹn giờ / Duyệt & Đăng ngay) và **Batch Production Runner** chạy tuần tự 1–10 chương ngay trên `/admin`.
- ✅ **Sprint 3 (Project Wizard & Arc/Beat Sheet Planner)**: Bổ sung bảng `story_arcs` và `chapter_blueprints`, cột `planned_chapters` & `structure_template` trên `factory_pipelines`, API `/api/admin/factory/wizard`, `/api/admin/factory/arcs`, `/api/admin/factory/blueprints`, giao diện **Tạo Truyện Studio Mới (Project Wizard)** + tab **Arc & Beat Sheet** lập kịch bản phân cảnh 1–5 chương/lượt và tự động bơm Beat Sheet + Arc vào prompt của Writer (`claimFactoryJobDb`, `enqueueFactoryJobsDb`, `getFactoryContextPreviewDb`).
- ✅ **Sprint 4 (Continuity Critic, Lore Glossary, Finale & Export)**: Bổ sung `lore_glossary` trên `story_bibles` & `enable_critic` trên `factory_pipelines`, module `src/lib/factory-critic.ts`, API `POST /api/admin/factory/jobs/[id]/critic` (chấm 5 tiêu chí + trỏ đoạn văn + nạp gợi ý 1-click vào Targeted Polish), `POST /api/admin/factory/finale` (cảnh báo kết truyện & chuyển `Hoàn thành` 1-click), và `GET /api/admin/factory/export` xuất trọn bộ Markdown / JSON.
- ✅ **Sprint 5 (Scale 100+ chương, Gemini Context Caching, Analytics & Cron Maintenance)**: Tự động nén timeline chương cũ khi truyện vượt 30 chương trong `buildFactoryPrompt()`, tùy chọn `enableContextCache` gọi Gemini `cachedContents` REST API (tái sử dụng cache handle theo key/model và fallback an toàn khi chưa đủ token), API thống kê sản lượng/chi phí 14 ngày (`GET /api/admin/factory/analytics`) kèm biểu đồ & bảng trên `/admin`, cùng dọn dẹp log >30 ngày + nén `prompt_used` cũ tại `/api/cron/factory` và `POST /api/admin/factory/maintenance`.
- ✅ Provider interface cloud Z.ai API/Gemini (`GEMINI_MODEL=gemini-3.5-flash-lite`, `GEMINI_UTILITY_MODEL`, `systemInstruction`, `thinkingConfig`, auto-fallback 404/429/503), cron 1 lần/ngày và route `/api/admin/factory/run` chạy 2 bước (Outline Planner → Writer + chỉnh độ dài) từ `/admin`.
- ✅ Liên tục mạch truyện đa nguồn AI (`zai-web` ↔ `zai-api` ↔ `gemini`): ngữ cảnh 4 tầng (Master Bible + Timeline `1→N-1` + 6 tóm tắt chi tiết + nguyên văn 2 chương liền trước + nhận diện cấu trúc phân cảnh), lọc/sửa tóm tắt JSON lỗi, đồng bộ toàn bộ `1→N` (`/api/admin/factory/sync-memory`) và xem trước ngữ cảnh (`/api/admin/factory/context-preview`).
- ✅ QA tổng hợp trong một transaction, bản nháp riêng, duyệt/viết lại/từ chối 1-click.
- ✅ Lịch 7 ngày theo giờ Việt Nam; thay đổi chương hẹn giờ qua route admin và kiểm tra trùng slot/quá khứ.
- ✅ `autoPublish=false` là mặc định. Chương đạt QA và không auto publish đi vào `qa_review`.
- ✅ Trường hẹn giờ hiện hành là `publishAt` trong model và `publish_at` trong database. Không dùng tên `scheduledPublishAt` cho Chapter.
- ✅ Huyền Sử Gia Tộc (`vox-famiglia`) được khởi tạo Story Bible tối thiểu và pipeline `zai-web` an toàn.
- ✅ Pipeline mặc định: giờ xuất bản 20:00, `autoPublish=false`, QA duyệt thủ công.
- ✅ **Studio V2 Chặng 1B (Stage, Telemetry, Prose Linter 0-token & Prompt v1.1)**:
  - **Quan hệ `status` (thô) vs `stage` (mịn)** trên `factory_jobs`:
    - `status`: `pending` | `running` | `qa_review` | `completed` | `failed` (vòng đời hàng đợi & duyệt QA hiển thị cho người vận hành/cron).
    - `stage`: `queued` → `outline_done` → `draft_done` → `length_checked` → `summary_done` → `critic_done` (điểm khôi phục chi tiết lưu kèm kết quả trung gian trong `stage_payload` JSONB và `prompt_version`). Khi lỗi ở bước sau (ví dụ `summary`), `status` quay về `pending` để retry nhưng `stage` giữ `length_checked` giúp lần chạy lại đi thẳng vào bước dở. Khi Admin bấm **Viết lại** (`rewriteFactoryDraftDb`) hoặc `prompt_version` đổi, `stage` reset về `queued` và `stage_payload` bị vô hiệu; hàm bảo trì `pruneOldStudioTelemetryDb` dọn `stage_payload` sau `STAGE_PAYLOAD_RETENTION_DAYS` (mặc định 30 ngày).
  - **Telemetry đa nguồn**: Tách `task_type` rõ ràng (`outline`, `writer`, `word_count`, `summary`, `critic`, `polish`, `sync_memory`) kèm `prompt_version`; cả `KeyPoolGeminiProvider`, Gemini env (`key_id = NULL`), và `ZaiLlmProvider` đều ghi `ai_usage_logs`.
  - **Prose Linter (`src/lib/prose-linter.ts`)**: Chạy 0 token trên tiếng Việt NFC (lặp cụm ≥ 5 từ xuất hiện ≥ 3 lần, lặp đầu đoạn, sai/lệch tên theo Lore Glossary/Nhân vật, sáo ngữ AI mặc định + danh sách theo truyện, tắt từng rule theo `factory_pipelines.lint_config`), lưu `lintIssues` vào `factory_job_drafts.qa_json`.
  - **Prompt v1.1 quick wins**: Outline không chèn nguyên văn 2 chương trước, hiệu chỉnh mục tiêu chữ trong prompt (+15% bù viết thiếu), và dải dung sai độ dài ±10% cấu hình được (`FACTORY_WORD_TOLERANCE_RATIO`).
- ✅ **Studio V2 Chặng 1C–1D & Dọn dẹp `FactoryPanel.tsx`**:
  - Tách route `/admin/studio` (Studio Map + thẻ "Việc nên làm tiếp" thuần trong `src/lib/studio-map.ts`), `/admin/studio/[slug]/{plan,queue,bible,settings}`, `/admin/studio/keys` và `/admin/studio/[slug]/workbench/[jobId]`.
  - Mọi page/layout `/admin/studio/**` và `src/lib/studio-server.ts` kiểm tra `requireAdminSession()` ở phía server; `/admin` chỉ tải metadata nhẹ (`listAllNovelsMetaFromStore`) và trỏ sang `/admin/studio` (chuyển hướng `?tab=factory`).
  - **Chapter Workbench cơ bản**: layout `max-w-7xl` 3 khung (Ngữ cảnh | Bản thảo theo đoạn hoặc văn bản thô + đếm chữ live | QA, Prose Linter 0-token, AI Critic, Targeted Polish & xác nhận hành động); autosave `localStorage` khóa theo `jobId` + `serverUpdatedAt` và phát hiện xung đột server mới hơn; giao diện mobile 390px dùng 3 tab và thanh hành động cố định dưới đáy.
  - Bổ sung parity từ giao diện cũ sang Studio mới (`StudioScheduleCard` đổi giờ xuất bản 7 ngày qua `PATCH /api/admin/factory/schedule`, copy lệnh `auto:zai`, nút `Trả về hàng đợi` cho job `running`, `StudioJobPromptBox` xem prompt và cảnh báo lệch runner), và đã **xóa `src/components/admin/FactoryPanel.tsx`**.
- ✅ **Studio V2 Đợt 2 (2A–2C — Ngữ cảnh tinh gọn, Style Pack & Workbench Nâng cao)**:
  - **Context Packer `v2.0` (`src/lib/context-packer.ts`)**: Thực thể có cấu trúc, Ma trận xưng hô, Sổ cái nhất quán, Style Pack (`exemplars`, `bannedPhrases`, `characterVoices`), gom tóm tắt theo `story_arcs` + cửa sổ trượt 8 chương gần nhất, chọn lọc thực thể/xưng hô theo Beat Sheet, công tắc `recentChaptersMode` (`auto` | `keep-1` | `keep-2`), và hạ cấp heading `## N` trong trích đoạn tránh xung đột prompt.
  - **Giao diện Bible Cấu trúc (`/admin/studio/[slug]/bible`)**: `StudioEntitiesCard` (có tách nhanh 0-token từ văn bản cũ), `StudioLedgerCard`, `StudioStylePackCard`, `StudioContextPackerCard` hỗ trợ xem ước lượng token từng khối và `Ghim` / `Bỏ` lưu trực tiếp vào `chapter_blueprints`. Tự động chốt `story_arcs.status = 'completed'` và gợi ý cập nhật sổ cái khi duyệt chương (`approveFactoryDraftDb`).
  - **Chapter Workbench Nâng cao (`/admin/studio/[slug]/workbench/[jobId]`)**: Đánh dấu lỗi `ProseLinter` & `AI Critic` trực tiếp trên từng thẻ đoạn kèm nút nạp gợi ý sang Polish AI, chế độ **So sánh Diff** theo đoạn & theo từ (`src/lib/workbench-diff.ts`, `WorkbenchDiffView.tsx`), và chế độ **Đọc thử** (`WorkbenchReaderPreview.tsx`, chọn font Lora/Inter và theme Sáng/Giấy/Tối).
- ✅ **Studio V2 Đợt 3 (3A–3D — Scene-by-Scene Engine, Kanban, Lịch 14 ngày & Công cụ Vận hành)**:
  - **Scene-by-Scene Engine (`writing_mode` trên `chapter_blueprints`)**: Hỗ trợ viết từng cảnh cho chương then chốt có checkpoint từng cảnh trong `factory_jobs.stage_payload` (resume bỏ qua cảnh đã sinh), tách riêng `taskType = "scene_writer"` trong `ai_usage_logs`, bơm ~300 chữ cuối cảnh trước (`extractTrailingWords`, `buildSceneDraftPrompt`), fallback về `standard` khi blueprint có `< 2` cảnh, và toggle ngay trên Beat Sheet Editor.
  - **Kanban 4 cột & Lịch xuất bản 14 ngày kéo thả**: `StudioChapterKanban` (`src/lib/studio-kanban.ts`) ngay trong `/admin/studio/[slug]/plan` (`?view=kanban`); mở rộng `getFactoryScheduleDb()` + `GET/PATCH /api/admin/factory/schedule` hỗ trợ `days=7|14` và dời lịch cả `jobId`; `StudioScheduleCard` mặc định 14 ngày có toggle `7 | 14 ngày`, input `datetime-local` full-width, kéo thả HTML5 native và nút dời nhanh (`+1 ngày`, `Slot trống`).
  - **Công cụ vận hành & Điều phối (G)**: Badge `qaPendingTotal` toàn cục trên `StudioShellHeader`; 6 **Preset thể loại** (`src/lib/studio-presets.ts`) tự điền Wizard và lưu `bannedPhrases` vào `style_pack`; **Finale Checklist** (`GET /api/admin/factory/finale`, `src/lib/studio-finale.ts`, `StudioFinaleChecklistModal`) kèm khóa nút tạo chương ở Queue khi truyện đã `Hoàn thành`; **Capacity Planner** (`GET /api/admin/factory/capacity`, `src/lib/studio-capacity.ts`, `StudioCapacityCard`) mặc định `rpdPerKey = 20` chỉnh được trên UI; **Console Job** (`GET /api/admin/factory/jobs/[id]/logs`, `StudioJobConsoleDrawer`) và **Xem trước Prompt & Token** (`StudioPreRunPreviewDrawer`) ngay trên thanh sản xuất Queue.
- ✅ **Studio V2 Đợt 4 (4A–4C — Vòng phản hồi Biên tập viên & Bộ Vàng Hồi quy)**:
  - **Bản AI gốc, `edit_ratio` & Quyết định người (`src/lib/draft-feedback.ts`)**: Thêm cột additive trên `factory_job_drafts` (`initial_title`, `initial_content`, `prompt_version`, `human_decision`, `decision_reasons`, `edit_ratio`, `polish_count`). `submitJobResultDb` giữ cố định bản AI đầu tiên (chỉ đặt lại sau cờ `awaitingFreshInitial` khi bấm `Viết lại`); `applyPolishedDraftDb` tăng `polish_count`; `pruneOldStudioTelemetryDb` dọn `initial_content`/`initial_title` sau `INITIAL_DRAFT_RETENTION_DAYS` (mặc định 60 ngày) nhưng giữ vĩnh viễn số liệu thống kê.
  - **UI Lý do & Bảng hiệu quả Prompt**: `WorkbenchActionBar` & `StudioDraftReviewPanel` gắn chip chọn nhanh `DECISION_REASON_TAGS` (nhắc nhẹ khi `edit_ratio > 15%`); `WorkbenchDiffView` thêm mốc `"Bản AI gốc ban đầu"`; `StudioFeedbackStatsCard` (`GET /api/admin/factory/feedback-stats`) hiển thị hiệu quả theo `promptVersion × model` và phân bố lý do tại `/admin/studio/keys`.
  - **Prompt Registry & Bộ Vàng Hồi quy (`/admin/studio/regression`)**: `PROMPT_REGISTRY` (`v1-legacy` vs `v2.0`) trong `src/lib/prompt-versions.ts`, helper `src/lib/studio-regression.ts`, bảng `studio_eval_runs`, repository `src/lib/regression-repo.ts` và route `/api/admin/factory/regression`. Hỗ trợ **dry-run (0 lượt LLM)** đo giảm token trên chương thật và **live 1-case (2 lượt LLM, bỏ Summary, `task_type = "regression"`)** có checkbox tùy chọn AI Critic (+2 lượt).
- ✅ **Story Continuity Auditor (Rà soát Toàn diện Mạch truyện & Logic 2 tầng)**:
  - **Tầng 1 (0-token, `src/lib/continuity-auditor.ts`)**: Quét xuyên suốt các chương đã đăng phát hiện nhân vật `deceased`/`inactive` tái xuất ngoài hồi ức, lệch xưng hô theo `pronounMatrix`, hook/vật chứng `open` quá ngưỡng (`DEFAULT_STALE_HOOK_GAP = 15`), thiếu/lỗi JSON `chapter_summaries`, sai dấu/hoa thường Glossary/Entities và lỗi cấu trúc dải chương.
  - **Tầng 2 (1 lượt LLM / dải ≤ 45 chương, `task_type = "audit"`)**: Đóng gói gọn timeline `chapter_summaries`, `structuredEntities`, `pronounMatrix`, `continuityLedger`, `story_arcs` (tùy chọn kèm trích đoạn nối mạch `Ch.N ↔ Ch.N+1` khi dải ≤ 10 chương); lưu báo cáo vào bảng `story_audit_runs` kèm trạng thái xử lý từng issue (`open` / `resolved` / `dismissed`).
  - **Giao diện & Nâng cấp Critic**: Tab thứ 5 **`Rà soát Logic`** (`/admin/studio/[slug]/audit`, `StudioAuditWorkspace.tsx`, `GET/POST/PATCH /api/admin/factory/audit`), đồng thời bơm `structuredEntities`, `pronounMatrix`, và `open` `continuityLedger` vào `buildContinuityCriticPrompt()` cho vòng duyệt `qa_review`.
  - **Sửa lỗi Logic Thủ công & AI Hỗ trợ (`StudioAuditFixDrawer.tsx`, `/api/admin/factory/audit/fix`)**: Từ mỗi issue (kể cả lỗi liên chương `Ch.7 ↔ Ch.8`), bấm `Sửa Ch.X (AI/Tay)` để tự động định vị/highlight đoạn văn liên quan (`findRelevantParagraphIndices()`), sửa tay từng đoạn hoặc nhờ AI đề xuất **surgical replacements JSON** (`buildAuditFixPrompt`, `parseAuditFixOutput`, 1 lượt LLM `task_type = "audit"`), xem Diff theo từ trước khi áp dụng, lưu qua `upsertChapterDb()` (tự động sao lưu bản cũ vào `chapter_revisions`) và tùy chọn tự đánh dấu issue `resolved`.
  - **Biên tập viên Nhà xuất bản (`Editorial Letter` & 3 Góc độ biên tập)**: Mở rộng `story_audit_runs` thêm `lens` (`full_editor` | `continuity` | `developmental`) và `editorial_json`. Sinh **Thư Biên Tập** gồm `verdict`, chấm điểm **6 trục** (`logic`, `pacing`, `character`, `stakes`, `prose`, `retention`), `strengths`, `readerDropRisks`, `proposals` cấp cao, và `rationale` + `2–3 phương án sửa (options)` cho từng issue (`StudioEditorialLetterCard.tsx`). Click phương án hoặc đề xuất mở thẳng `StudioAuditFixDrawer` kèm preset chiến lược sửa.

Các mục QA retry/cloud cron/local watch đã có source và test; migration database Production đã chuẩn hóa additive `IF NOT EXISTS` (không phá tương thích ngược).

