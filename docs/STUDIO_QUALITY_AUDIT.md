# Kiểm định Chất lượng Đầu ra Mộc Văn Studio (Nhà máy AI)

**Ngày kiểm định**: 2026-12-14  
**Phương pháp**: Phân tích tĩnh mã nguồn (`src/lib/factory.ts`, `factory-cloud.ts`, `factory-critic.ts`, `factory-repo.ts`, `studio.ts`, `studio-repo.ts`, `llm-provider.ts`, `key-pool-repo.ts`), đối chiếu số liệu thật từ 704 dòng `ai_usage_logs` + 145 `factory_jobs` trên nhánh Neon chính, và chạy thử end-to-end với provider giả (stub local `Z.ai API`, không gọi API LLM thật).  
**Ước lượng token**: Dùng đúng hệ số quy đổi của codebase tại [factory-repo.ts:1009](file:///d:/Projects/TruyenAI/src/lib/factory-repo.ts#L1009) (`Math.ceil(chars / 3.2)` cho tiếng Việt).

---

## 1. Phân tích Gói Prompt Thật (Từng tầng, Kích thước, Trùng lặp)

### 1.1. Bảng bóc tách từng tầng từ gói prompt thực tế

Số liệu đo trực tiếp trên các job thực tế trong DB (`factory_jobs.prompt_used`) do `buildContinuityPromptForChapter()` + `buildFactoryPrompt()` ([factory.ts:105-278](file:///d:/Projects/TruyenAI/src/lib/factory.ts#L105-L278), [factory-repo.ts:316-405](file:///d:/Projects/TruyenAI/src/lib/factory-repo.ts#L316-L405)) dựng lên:

| Tầng trong Prompt | Ch. 3 (`anh-den-pho-cu`, Job #148) | Ch. 10 (`vo-ngon-kiem-pho`, Job #145) | Ch. 21 (`vox-famiglia`, Job #4) | Ch. 30 (`tieu-vo-han`, Job #35) | **Ch. 100 (`ban-long-ngoc-lan-khi-dao`, Job #138)** | Tỉ lệ tại Ch. 100 |
|---|---:|---:|---:|---:|---:|---:|
| `[Mở đầu & Mục tiêu chữ]` | 170 ch (~54 tok) | 173 ch (~55 tok) | 173 ch (~55 tok) | 168 ch (~53 tok) | **184 ch (~58 tok)** | 0.26% |
| `## Văn phong & Giọng kể` | 240 ch (~75 tok) | 153 ch (~48 tok) | 317 ch (~100 tok) | 221 ch (~70 tok) | **297 ch (~93 tok)** | 0.42% |
| `## Quy cách cấu trúc chương` | 210 ch (~66 tok) | 210 ch (~66 tok) | 179 ch (~56 tok) | 227 ch (~71 tok) | **227 ch (~71 tok)** | 0.32% |
| `## Bối cảnh & Quy tắc thế giới` | 306 ch (~96 tok) | 309 ch (~97 tok) | 682 ch (~214 tok) | 331 ch (~104 tok) | **402 ch (~126 tok)** | 0.57% |
| `## Lore Glossary` *(nếu có)* | 0 ch | 0 ch | 0 ch | 0 ch | **0 ch** *(cả 5 Bible đều rỗng)* | 0.00% |
| `## Nhân vật chính & Quan hệ` | 272 ch (~85 tok) | 501 ch (~157 tok) | 980 ch (~307 tok) | 184 ch (~58 tok) | **285 ch (~90 tok)** | 0.40% |
| `## Arc hiện tại` | 207 ch (~65 tok) | 154 ch (~49 tok) | 277 ch (~87 tok) | 130 ch (~41 tok) | **111 ch (~35 tok)** | 0.16% |
| `## Mạch cốt truyện tổng thể` | 386 ch (~121 tok) | 368 ch (~115 tok) | 641 ch (~201 tok) | 300 ch (~94 tok) | **199 ch (~63 tok)** | 0.28% |
| `## Dòng thời gian các chương trước đó` | *(chưa có)* | 1,186 ch (~371 tok) | 7,292 ch (~2,279 tok) | 10,525 ch (~3,290 tok) | **45,491 ch (~14,216 tok)** | **64.61%** |
| `## Tóm tắt & Trí nhớ 6 chương gần nhất` | 1,342 ch (~420 tok) | 4,461 ch (~1,395 tok) | 4,471 ch (~1,398 tok) | 4,172 ch (~1,304 tok) | **4,669 ch (~1,460 tok)** | 6.63% |
| `## Nguyên văn 2 chương gần nhất` *(tổng các cảnh)* | 17,703 ch (~5,535 tok) | 18,230 ch (~5,698 tok) | 22,380 ch (~6,995 tok) | 16,404 ch (~5,129 tok) | **16,459 ch (~5,145 tok)** | **23.38%** |
| `## Hồ sơ Arc & Beat Sheet dẫn hướng` | 1,105 ch (~346 tok) | 1,225 ch (~383 tok) | *(không có)* | 1,338 ch (~419 tok) | **1,623 ch (~508 tok)** | 2.31% |
| `## Yêu cầu định dạng & liên tục` | 428 ch (~134 tok) | 429 ch (~135 tok) | 429 ch (~135 tok) | 429 ch (~135 tok) | **430 ch (~135 tok)** | 0.61% |
| **TỔNG GÓI PROMPT WRITER** | **22,397 ch (~7,000 tok)** | **27,425 ch (~8,571 tok)** | **37,845 ch (~11,827 tok)** | **34,459 ch (~10,769 tok)** | **70,407 ch (~22,003 tok)** | **100%** |

*(Ngoài ra, trong lượt chạy stub local cho `Nhật Ký Kiểm Định Studio` ở Chương 2 với 1 chương trước: `outline` nhận `2,615 → 11,720 chars` + `systemInstruction` 134 chars; `writer` nhận `2,111 → 11,033 chars` + `systemInstruction` 326 chars; `summary` nhận `8,877 chars`; `critic` nhận `10,340 → 12,856 chars`; `polish` nhận `9,375 chars`.)*

### 1.2. Tầng chiếm ngân sách lớn nhất, phần dư thừa & trùng lặp

1. **Tầng ngốn ngân sách lớn nhất tại truyện dài**: `## Dòng thời gian các chương trước đó` chiếm **45,491 ký tự (~14,216 tokens = 64.61% toàn prompt)** ở Chương 100 của `Bàn Long`. Nguyên nhân tại [factory.ts:183-204](file:///d:/Projects/TruyenAI/src/lib/factory.ts#L183-L204): hệ thống giữ `detailedWindow = 30` (30 chương gần đó kèm đầy đủ `summary` + `keyEvents`) VÀ vẫn chèn toàn bộ `archivedOlder` (63 chương đầu, mỗi chương tối đa 140 ký tự) theo kiểu tuyến tính `O(N)` — khi lên 200–300 chương, tầng này sẽ vượt >100,000 ký tự mà phần lớn sự kiện ở Chương 5 không còn liên quan đến cảnh đang viết ở Chương 100.
2. **Nhân đôi chi phí ngữ cảnh trong `studio-quality`**: Tại [factory-cloud.ts:97-126](file:///d:/Projects/TruyenAI/src/lib/factory-cloud.ts#L97-L126), bước 1 (`Outline Planner`) gửi **nguyên vẹn `job.promptUsed`** (70,407 chars) cho `utilityProvider` kèm 2 nguyên văn chương trước (16,459 chars — không cần thiết cho việc lập dàn ý!), rồi bước 2 (`Writer`) lại gửi **nguyên vẹn `job.promptUsed`** thêm một lần nữa! Vì `enable_context_cache` đang là `false` trên cả 5/5 pipeline trong DB, mỗi chương `studio-quality` của `Bàn Long` tốn tối thiểu **2 × 70,407 = 140,814 chars (~44,000 prompt tokens)** chỉ riêng cho 2 bước đầu.
3. **Trùng lặp thông tin giữa các tầng**:
   - `## Arc hiện tại` (từ Story Bible) và `### Arc X` trong `## Hồ sơ Arc & Beat Sheet dẫn hướng` mô tả trùng mục tiêu Arc hiện tại.
   - `## Quy cách cấu trúc chương` nói về `## 1`, `## 2`, `## 3` trùng lặp với phần cuối của `## Văn phong & Giọng kể` (vì Wizard tự nhúng quy cách phân cảnh vào `styleGuide` ở [studio.ts:77](file:///d:/Projects/TruyenAI/src/lib/studio.ts#L77)) và `## Yêu cầu định dạng`.
   - Khi chạy với `recentFullChapters` (2 chương cuối ~16.5K chars), `## Tóm tắt & Trí nhớ 6 chương gần nhất` vẫn bao gồm luôn tóm tắt của chính 2 chương vừa in nguyên văn ngay bên dưới.
4. **Xung đột cấp heading Markdown trong prompt**: Khi bóc tách `prompt_used` của `Bàn Long`, `Vô Ngôn`, `Ánh Đèn`, `Tiểu Vô Hạn` và `Huyền Sử Gia Tộc`, các chương cũ chứa heading phân cảnh `## 2`, `## 3` nằm trần trong `## Nguyên văn các chương gần nhất` ([factory.ts:245](file:///d:/Projects/TruyenAI/src/lib/factory.ts#L245)) nên bị ngang cấp `##` với các tầng cấu trúc của prompt (`## Văn phong`, `## Dòng thời gian`...).

---

## 2. Nguồn sự thật cho tính nhất quán

- **Xưng hô & Quan hệ nhân vật**: Lưu **hoàn toàn dạng văn bản tự do** trong `story_bibles.characters` (`TEXT`, hiện chỉ dài 156–980 ký tự trên 5 truyện thật) và ghi chú tự do `chapter_blueprints.continuity_notes` (`TEXT`). **Không có** bảng hay cấu trúc JSON thực thể nhân vật, và **không có** ma trận xưng hô (`Nhân vật A → Nhân vật B: gọi là / xưng là`).
- **Kho sự kiện, ngòi nổ (hooks) & trạng thái nhân vật**:
  - Ngoài 2 cột văn bản tự do `chapter_summaries.key_events` (`TEXT`) và `character_states` (`TEXT`), cộng thêm `chapter_blueprints.must_include_hooks` (`TEXT`), **không có bất kỳ sổ cái (ledger) có cấu trúc nào** theo dõi trạng thái mở/đóng của nút thắt cốt truyện, lời hứa, vật phẩm hay vị trí nhân vật theo thời gian.
  - `story_bibles.lore_glossary` có cột trong DB từ Sprint 4 nhưng **đang trống (= 0 ký tự) ở cả 5/5 Story Bible thực tế** (và `createNovelFromWizardDb` ở [studio-repo.ts:327-339](file:///d:/Projects/TruyenAI/src/lib/studio-repo.ts#L327-L339) thậm chí không sinh hay nhận `loreGlossary`).
- **Kiểm tra cập nhật sau mỗi chương duyệt**:
  - Khi duyệt chương tại `approveFactoryDraftDb` ([factory-repo.ts:1450-1472](file:///d:/Projects/TruyenAI/src/lib/factory-repo.ts#L1450-L1472)), code chỉ upsert `chapter_summaries` và đặt `chapter_blueprints.status = 'approved'`.
  - **Không có** kiểm tra hay cập nhật tự động `story_bibles` (`characters`, `worldRules`, `loreGlossary`, `currentArc`), **không có** tự động chuyển trạng thái `story_arcs` (`active → completed`) khi hết chương cuối của Arc, và **không có** kiểm tra xem `must_include_hooks` trong Beat Sheet đã được thực hiện hay bị quên.

---

## 3. Ràng buộc văn phong: Code kiểm gì vs LLM chấm gì?

| Nhóm kiểm tra | Phần do **Code** kiểm ([factory.ts:695-767](file:///d:/Projects/TruyenAI/src/lib/factory.ts#L695-L767)) | Phần do **LLM Critic** chấm ([factory-critic.ts:25-97](file:///d:/Projects/TruyenAI/src/lib/factory-critic.ts#L25-L97)) | Đang thiếu hoàn toàn |
|---|---|---|---|
| **Định dạng & Độ dài** | Tiêu đề `# Chương N: ...`, khớp số chương, không rỗng, không cụt câu cuối (`isLikelyTruncated`), `minWords..maxWords`, độ dài tóm tắt 150–250 ký tự NFC | `structure` (đúng phân cảnh dự kiến) | Kiểm chuẩn xác từng cảnh theo `sceneBeats.targetWords` |
| **Nhất quán nội dung** | Trùng >180 ký tự đầu của `previousEnding` / `recentSummaries` | `character_name`, `world_rule`, `beat_sheet` *(chỉ đọc tối đa 60 đoạn đầu: `paragraphs.slice(0, 60)`)* | Kiểm tra tên nhân vật/thuật ngữ sai chính tả bằng regex từ điển từ `Lore Glossary`; kiểm tra hết toàn chương nếu >60 đoạn |
| **Văn phong & Sáo ngữ** | Lặp 2 câu **đứng liền kề** giống nhau (`fragments[i] === fragments[i-1]`); phát hiện không phải tiếng Việt; cắt vài mẫu câu chào/kết chatbot (`cleanGeneratedProse`) | `style` (lặp cấu trúc câu, khẩu khí AI sáo rỗng, lời thừa giải thích) | **Không có danh sách sáo ngữ cấm** (cliché/banned list), **không có đoạn văn mẫu (style exemplars)** theo truyện/thể loại, **không kiểm nhịp độ câu/tỉ lệ đối thoại/lặp cụm từ cách đoạn** bằng code |

**Ghi nhận thực tế từ DB**: `enable_critic` đang tắt ở 3/5 pipeline (`vox-famiglia`, `ban-long`, `anh-den-pho-cu`); chỉ có `10` lượt gọi `critic` trong `ai_usage_logs` (6 ở `tieu-vo-han`, 4 ở `vo-ngon-kiem-pho`), và **0/145** bản nháp còn giữ `criticReport` trong `factory_job_drafts.qa_json` vì bug tại [factory-repo.ts:1424, 1714](file:///d:/Projects/TruyenAI/src/lib/factory-repo.ts#L1424) xóa mất `criticReport` mỗi khi Polish hoặc Duyệt!

---

## 4. Telemetry (Ghi nhận vận hành & học từ chỉnh sửa)

| Thông tin cần theo dõi | Trạng thái hiện tại trong code & DB | Bằng chứng |
|---|---|---|
| **Model, token, thời gian (`duration_ms`), status HTTP** | **Có một phần**: bảng `ai_usage_logs` (704 dòng) lưu `key_id`, `key_label`, `provider`, `model`, `task_type`, `novel_slug`, `job_id`, `status_code`, `prompt_tokens`, `output_tokens`, `duration_ms`, `error_message`. **Hạn chế**: (1) Chỉ ghi qua `KeyPoolGeminiProvider` ([key-pool-repo.ts:543, 626](file:///d:/Projects/TruyenAI/src/lib/key-pool-repo.ts#L543)), còn `ZaiLlmProvider` và `GeminiLlmProvider` từ env **không ghi log**; (2) Trong `runSingleCloudFactoryJob`, cả Outline, Word-count revision và Summary đều dùng chung `taskType = "utility"` ([factory-cloud.ts:81](file:///d:/Projects/TruyenAI/src/lib/factory-cloud.ts#L81)), không tách được token từng công đoạn. | `usageByTask` trong DB (`utility`: 448 calls, `writer`: 184 calls) |
| **Phiên bản prompt (`prompt_version` / hash)** | **Không lưu**. Chỉ lưu nguyên văn `prompt_used` (và sau 30 ngày hàm bảo trì nén thành `[archived N chars]`). | Schema `factory_jobs`, `ai_usage_logs` ([db.ts:145, 276](file:///d:/Projects/TruyenAI/src/lib/db.ts#L145)) |
| **Quyết định của con người** (duyệt ngay / sửa nhiều / trả lại / lý do) | **Không lưu có cấu trúc**. Chỉ ghi chuỗi mô tả chung chung vào `qa_notes` / `last_error` (ví dụ `"Admin duyệt QA 1-click."`). | [factory-repo.ts:1461](file:///d:/Projects/TruyenAI/src/lib/factory-repo.ts#L1461) |
| **Tỉ lệ khác nhau giữa bản AI và bản được duyệt** | **Không đo**. Hơn nữa, `approveFactoryDraftDb` ([factory-repo.ts:1422](file:///d:/Projects/TruyenAI/src/lib/factory-repo.ts#L1422)) **ghi đè** `title`, `content`, `summary` đã sửa tay lên `factory_job_drafts` nên mất luôn bản AI gốc (chỉ có bản trước khi Polish nếu từng chạy Targeted Polish). | [factory-repo.ts:1421-1434](file:///d:/Projects/TruyenAI/src/lib/factory-repo.ts#L1421-L1434) |

---

## 5. Số lượt gọi LLM thật mỗi chương (Code & Thực tế vs Kế hoạch)

Kế hoạch tại [STORY_STUDIO_UPGRADE_PLAN.md:188-192](file:///d:/Projects/TruyenAI/STORY_STUDIO_UPGRADE_PLAN.md#L188-L192) giả định: `economy` = **2 lượt/chương** (hoặc 2–3 nếu tính phân bổ), `studio-quality` = **3–4 lượt/chương**.

### Phân tích từ code (`src/lib/factory-cloud.ts` + `studio-repo.ts`) & đối chiếu DB thật

| Chế độ / Kịch bản | Số lượt theo code / chương | Số liệu đo thực tế từ `ai_usage_logs` | Chênh lệch so với kế hoạch "2–3 lượt/chương" |
|---|---:|---|---|
| **`economy`** (đạt `min..maxWords`, `critic=false`) | **2 lượt** (`Writer` + `Summary`) *(+0.2 nếu chia đều Beat Sheet 5 ch./1 lượt)* | `anh-den-pho-cu` (3 ch.): **2.00 calls/job**; cộng Beat Sheet + Sync Memory = **3.67 calls/chương** | Đúng khi chỉ tính job sinh chương, vượt lên ~3.7 nếu tính cả Beat Sheet & Sync |
| **`economy` + `enableCritic=true`** (hoặc lệch độ dài) | **3–4 lượt** (`Writer` + `[WordCount 0–1]` + `Summary` + `Critic`) | `vo-ngon-kiem-pho` (10 ch.): **2.50 calls/job**, cộng tổng toàn bộ = **3.30 calls/chương**. `tieu-vo-han` (30 ch.): **2.77 calls/job**, cộng tổng = **3.00 calls/chương** | Vượt nhẹ mức 2 lượt của `economy` |
| **`studio-quality`** (`critic=false`) | **3–4 lượt** (`Outline` + `Writer` + `[WordCount 0–1]` + `Summary`) *(+0.2 Beat Sheet)* | **`ban-long-ngoc-lan-khi-dao` (100 ch.)**: **4.11 calls/job** (`411 logs / 100 jobs`: 100% chạy `Outline + Writer + WordCount + Summary` + 1 lỗi 503); cộng 23 lượt Beat Sheet = **4.34 calls/chương** | **Vượt đáng kể** (4.34 vs 2–3 lượt) vì `avg_words = 1,859` gần ngưỡng dưới nên kích hoạt bước `WordCount` rất thường xuyên |
| **`studio-quality` + `enableCritic=true`** | **4–5 lượt** *(+0.2 Beat Sheet)* | Chưa có truyện chạy kết hợp cả 2 trong DB *(nếu cộng thêm 1 vòng Targeted Polish + Re-Summary = **6–7 lượt/chương**)* | Cao hơn kế hoạch 1.5–2.5× |

*(Lưu ý thêm: nếu xảy ra `429`/`503` khi xoay key trong `KeyPoolGeminiProvider`, mỗi lần thử key thất bại cũng tạo 1 bản ghi trong `ai_usage_logs` và tiêu tốn RPM của pool.)*

---

## 6. Khả năng chạy tiếp (Resumability) khi dừng giữa chừng

- **Kết quả kiểm tra [runSingleCloudFactoryJob](file:///d:/Projects/TruyenAI/src/lib/factory-cloud.ts#L49-L256)**: **KHÔNG THỂ CHẠY TIẾP TỪ KẾT QUẢ TRUNG GIAN.**
- Toàn bộ kết quả trung gian — `outline` (dòng 96), `rawChapter` / `chapterText` (dòng 129), `revisedRaw` (dòng 167) — chỉ tồn tại trong biến cục bộ trên RAM của serverless function.
- DB (`factory_job_drafts` và `factory_jobs`) chỉ được ghi **một lần duy nhất ở cuối bước 4** (`submitJobResultDb`, dòng 208).
- Nếu tác vụ bị lỗi ở bước 3 hoặc bước 4 (ví dụ: timeout 300s Vercel, `RATE_LIMITED`, hoặc `Gemini truncated JSON output` ở bước Summary), khối `catch` (dòng 240) gọi `failFactoryJobInfraDb` trả job về `pending` (với backoff) và **vứt bỏ toàn bộ dàn ý + bản thảo đã tốn token viết ở bước 1–3**. Lần thử lại sau phải đốt lại toàn bộ token từ bước 1.

---

## 7. Đối chiếu 5 Trụ cột Chất lượng Studio

| Trụ cột | Mức hiện tại (1–5) | Đã có gì | Đang thiếu gì |
|---|---:|---|---|
| **1. Ngữ cảnh đúng và gọn** | **2.5 / 5** | Context 4 tầng (Bible + Timeline + 6 summary + 2 chương nguyên văn + Beat Sheet), nén sơ chương >30, có tùy chọn Gemini Context Cache | Tại Ch. 100 vẫn phình tới **70.4K chars** (Timeline chiếm 64.6%); Bible toàn văn tự do; `loreGlossary` rỗng 5/5; `studio-quality` gửi trùng toàn bộ 70.4K chars 2 lần; `enableContextCache` tắt mặc định; chưa chọn lọc thực thể theo cảnh |
| **2. Kế hoạch cảnh** | **3.0 / 5** | Đã có `story_arcs` và `chapter_blueprints` (3 cảnh + `targetWords` + `mustIncludeHooks` + `continuityNotes`) bơm thẳng vào Writer | Viết một mạch cả chương trong 1 call thay vì viết/kiểm theo từng cảnh cho chương then chốt; không có bảng kiểm hook đã giải quyết; `Outline Planner` gửi lại nguyên context thừa 2 chương nguyên văn |
| **3. Ràng buộc văn phong** | **1.5 / 5** | `evaluateChapterQuality` check độ dài, cụt câu, lặp 2 câu liền kề; `styleGuide` văn bản tự do | **Không có** Style Pack (đoạn mẫu chuẩn theo thể loại/giọng nhân vật), **không có** danh sách sáo ngữ cấm, **không có** Prose Linter bằng code (lặp cụm từ cách đoạn, lặp đầu câu, tỉ lệ thoại, sai từ điển tên riêng/thuật ngữ) |
| **4. Đánh giá và biên tập** | **2.5 / 5** | Split-View QA, `AI Continuity Critic` (5 tiêu chí + `paragraphIndex`), `Targeted Polish` 1-click kèm 5 `revisionHistory` | Critic chỉ đọc 60 đoạn, tắt mặc định, và **bị xóa mất khỏi DB** khi Polish/Approve; editor không đánh số đoạn và không có diff theo đoạn; không có chế độ đọc thử như độc giả; không có resumability theo `stage` |
| **5. Học từ chỉnh sửa** | **1.0 / 5** | `ai_usage_logs` ghi token/latency cho Gemini Key Pool; `revisionHistory` lưu tối đa 5 nháp trước khi Polish | Không log `ZaiLlmProvider`, không phân tách `task_type` cho `outline`/`word_count`/`summary`, không gắn `prompt_version`, không lưu bản AI gốc trước khi sửa tay, không đo tỉ lệ sửa của người biên tập và không có bộ kiểm thử vàng hồi quy |

