# Kế hoạch Nâng cấp: AI Story Studio & Hệ thống Đa API Key Gemini (Multi-Account Pool)

**Ngày lập kế hoạch**: 2026-12-07  
**Phạm vi**: `d:\Projects\TruyenAI` (Next.js 16 App Router, React 19, TypeScript, Neon PostgreSQL, Vercel)  
**Trạng thái**: Bản đề xuất thiết kế để soát xét trước khi triển khai

---

## 1. Bối cảnh & Mục tiêu Nâng cấp

Hệ thống **Nhà máy AI** hiện tại đã có nền tảng vững chắc: schema PostgreSQL (`story_bibles`, `chapter_summaries`, `factory_pipelines`, `factory_jobs`, `factory_job_drafts`), ngữ cảnh 4 tầng cho Cloud AI, quy trình 2 bước (Outline Planner → Writer + chỉnh độ dài), auto-fallback model (`gemini-3.5-flash-lite` → `3.5-flash` → `3.6-flash`), worker Chrome Z.ai Web và cron Vercel.

Tuy nhiên, để vận hành ở quy mô **sản xuất trọn vẹn nhiều bộ truyện dài kỳ trên tài nguyên Gemini Free Tier**, hệ thống đang gặp 2 nút thắt lớn:

1. **Chưa là một Studio sản xuất khép kín từ 0 → Hoàn thành**:
   - Chưa có quy trình khởi tạo truyện mới từ ý tưởng gốc (Premise → Đề cương tổng → Lộ trình Arc → Hồ sơ nhân vật/thế giới → Chương 1 → Chương cuối).
   - Chưa có kế hoạch chi tiết theo từng **Arc** và kịch bản **Beat Sheet** từng chương trước khi viết, dễ bị lặp mô-típ khi viết dài (30–100+ chương).
   - Khâu biên tập mới dừng ở **Viết lại từ đầu** hoặc sửa tay; chưa có **Sửa theo chỉ dẫn biên tập viên (Targeted Revision)** và **Kiểm tra mâu thuẫn lore/nhân vật (Continuity Critic)**.
   - Chưa có **Batch Studio Runner** và cơ chế tự chốt Arc kết để đưa truyện sang trạng thái `Hoàn thành`.

2. **Chỉ dùng 1 `GEMINI_API_KEY` đơn lẻ**:
   - Google áp dụng hạn mức Free Tier (`RPM`, `TPM`, `RPD`) **theo từng Project / Tài khoản Google**.
   - Với 1 key Free duy nhất, việc đồng bộ trí nhớ hàng chục chương hoặc sản xuất liên tiếp nhiều chương dễ chạm ngưỡng `HTTP 429`.
   - Khi có nhiều tài khoản Gmail/Google Cloud Project khác nhau, hệ thống chưa có nơi lưu trữ an toàn, chưa có bộ xoay vòng key thông minh theo quota thực tế và chưa có giao diện quản trị key pool.

**Mục tiêu bản nâng cấp**:
- **Mục tiêu 1**: Nâng cấp Nhà máy AI thành **Mộc Văn Story Studio** hoàn chỉnh chu trình: *Ý tưởng → Kiến tạo Thế giới & Arc → Lập Beat Sheet → Viết & Kiểm soát Nhất quán → Biên tập Tinh chỉnh → Xuất bản & Đóng bộ truyện*.
- **Mục tiêu 2**: Xây dựng **Multi-Account Gemini Key Pool** bảo mật (mã hóa AES-256-GCM trong PostgreSQL + fallback biến môi trường), xoay vòng đa tài khoản thông minh để nhân tuyến tính hạn mức Free Tier và tự động chuyển key không gián đoạn khi gặp `429 / 401 / 403 / 503`.

---

## 2. Phần I — Giải pháp Đa API Key Gemini từ nhiều Tài khoản (`Gemini Key Pool`)

### 2.1. Nguyên lý Tận dụng Free Tier Đa tài khoản
- Hạn mức Free Tier của Gemini API được Google tính **độc lập theo từng Google Cloud Project** (thường mỗi tài khoản Gmail tạo được Project tách biệt).
- Nếu bạn có $N$ tài khoản Google (mỗi tài khoản 1 Project & 1 API Key riêng), tổng hạn mức ngày ($\text{RPD}$) và tốc độ phút ($\text{RPM}$) tăng gấp $N$ lần khi hệ thống biết phân tải và xoay vòng đúng cách.
- Lưu ý quan trọng: Chu kỳ reset hạn mức ngày (`RPD`) của Google tính theo **00:00 giờ Pacific Time (`America/Los_Angeles`)**, không phải 00:00 giờ Việt Nam. Bộ đếm và xóa cờ hết quota ngày trong code phải tính theo múi giờ `America/Los_Angeles`.

### 2.2. Nguồn lưu trữ Key (Hybrid: Biến môi trường + Database mã hóa)
Hỗ trợ song song 2 nguồn để vừa tiện cấu hình nhanh trên Vercel, vừa quản lý trực quan ngay trên `/admin`:

1. **Biến môi trường (tương thích ngược & bootstrap)**:
   - Giữ nguyên `GEMINI_API_KEY` (1 key).
   - Bổ sung `GEMINI_API_KEYS` (danh sách nhiều key ngăn cách bằng dấu phẩy hoặc JSON array gồm `{ label, key }`).
2. **PostgreSQL mã hóa AES-256-GCM (quản lý trực tiếp trên `/admin`)**:
   - Bảng mới `ai_api_keys` lưu key đã mã hóa, **không bao giờ lưu plaintext** và **không bao giờ trả raw key về trình duyệt**.
   - **Cơ chế mã hóa (`src/lib/crypto-keys.ts`)**:
     - Dùng `AES-256-GCM` với khóa dẫn xuất `scrypt` từ biến môi trường chuyên biệt `API_KEY_ENCRYPTION_SECRET` (khuyên dùng tách biệt khỏi `ADMIN_PASSWORD` để việc đổi mật khẩu đăng nhập Admin không làm mất khả năng giải mã pool key; fallback tạm về `ADMIN_SESSION_SECRET` ở môi trường dev).
     - Lưu kèm `key_fingerprint` (HMAC-SHA256 hoặc SHA-256 của key đã chuẩn hóa) để chống nhập trùng cùng 1 key giữa các tài khoản, và `key_preview` (ví dụ `AIza••••9xKp`) để Admin nhận diện.

### 2.3. Thiết kế Schema cho Key Pool & Usage Tracking

```sql
CREATE TABLE IF NOT EXISTS ai_api_keys (
  id SERIAL PRIMARY KEY,
  provider TEXT NOT NULL DEFAULT 'gemini',        -- 'gemini' | 'zai-api'
  label TEXT NOT NULL,                             -- Tên gợi nhớ: "Gmail 1 - Project A"
  account_hint TEXT NOT NULL DEFAULT '',           -- Email/ghi chú tài khoản (không bắt buộc)
  encrypted_key TEXT NOT NULL,                     -- Ciphertext base64
  iv TEXT NOT NULL,                                -- 12-byte IV base64
  auth_tag TEXT NOT NULL,                          -- GCM auth tag base64
  key_fingerprint TEXT NOT NULL UNIQUE,            -- Chống thêm trùng key
  key_preview TEXT NOT NULL,                       -- VD: AIza••••3f9A
  tier TEXT NOT NULL DEFAULT 'free',               -- 'free' | 'paid'
  priority INTEGER NOT NULL DEFAULT 100,           -- Số nhỏ ưu tiên hơn hoặc ngược lại (quy ước rõ)
  enabled BOOLEAN NOT NULL DEFAULT true,
  status TEXT NOT NULL DEFAULT 'active',           -- 'active' | 'cooldown' | 'exhausted' | 'invalid'
  cooldown_until TIMESTAMPTZ,                      -- Hết phạt RPM tạm thời
  exhausted_models JSONB NOT NULL DEFAULT '{}'::jsonb, -- { "gemini-3.6-flash": "2026-12-07" } theo ngày PT
  requests_today INTEGER NOT NULL DEFAULT 0,
  tokens_today INTEGER NOT NULL DEFAULT 0,
  usage_date_pt TEXT NOT NULL DEFAULT '',          -- YYYY-MM-DD theo America/Los_Angeles
  consecutive_errors INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  last_used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS ai_usage_logs (
  id BIGSERIAL PRIMARY KEY,
  key_id INTEGER REFERENCES ai_api_keys(id) ON DELETE SET NULL,
  key_label TEXT NOT NULL,
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  task_type TEXT NOT NULL,                         -- 'wizard' | 'arc_plan' | 'outline' | 'writer' | 'revise' | 'critic' | 'summary' | 'bible_sync'
  novel_slug TEXT,
  job_id INTEGER,
  status_code INTEGER NOT NULL,
  prompt_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  duration_ms INTEGER NOT NULL DEFAULT 0,
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

### 2.4. Thuật toán Định tuyến 2 Chiều (`KeyPoolRouter`: Key × Model)

Thay vì khóa cứng 1 key và chỉ fallback model, `KeyPoolRouter` điều phối theo thứ tự ưu tiên bảo vệ hạn mức Free Tier:

```text
Yêu cầu tác vụ (role: 'writer' | 'utility', model ưu tiên)
  │
  ▼
1. Lấy danh sách Key khả dụng:
   - enabled = true AND status <> 'invalid'
   - cooldown_until IS NULL OR cooldown_until <= NOW()
   - Reset bộ đếm nếu usage_date_pt < todayPT (America/Los_Angeles)
   - Lọc bỏ key đã đánh dấu model mục tiêu trong exhausted_models[model] === todayPT
  │
  ▼
2. Sắp xếp Key theo: (priority ASC, requests_today ASC, last_used_at ASC NULLS FIRST)
   → Dàn đều tải qua các tài khoản Gmail khác nhau, tránh dồn 1 key chạm RPM.
  │
  ├── Gặp HTTP 200:
  │     Cộng requests_today +1, tokens_today, reset consecutive_errors = 0, ghi ai_usage_logs.
  │
  ├── Gặp HTTP 429 (RPM / TPM ngắn hạn):
  │     Đặt cooldown_until = NOW() + 65 seconds cho Key hiện tại → thử NGAY Key tiếp theo trên cùng Model!
  │
  ├── Gặp HTTP 429 (RPD hết quota ngày: free_tier_requests / PerDay / limit: 0):
  │     Ghi exhausted_models[model] = todayPT cho Key hiện tại → thử NGAY Key tiếp theo trên cùng Model!
  │     Chỉ khi TẤT CẢ Key đều hết model hiện tại mới hạ xuống model dự phòng (3.5-flash-lite → 3.5-flash → 3.6-flash).
  │
  ├── Gặp HTTP 401 / 403 (API key hỏng / bị thu hồi):
  │     Đánh dấu key status = 'invalid', lưu last_error → thử NGAY Key tiếp theo!
  │
  └── Gặp HTTP 404 / 503:
        Thử model dự phòng hoặc key dự phòng.
```

### 2.5. Quản trị Pool trên `/admin` (Tab `API Keys & Quota`)
- **Thêm nhanh hàng loạt**: Cho phép nhập 1 key hoặc dán nhiều dòng theo mẫu `Tên tài khoản | AIza... | free`.
- **Kiểm tra sức khỏe 1-click (`Test Key`)**: Gửi prompt tối thiểu (`OK`) tới `gemini-3.5-flash-lite` và `gemini-3.5-flash`, hiển thị thời gian phản hồi (`ms`) và model chạy được.
- **Bảng giám sát Pool**:
  - Tổng công suất khả dụng (ví dụ: `5 key Active · Đã dùng 28 lượt hôm nay (giờ PT)`).
  - Trạng thái từng key: `Hoạt động`, `Đang nghỉ (45s)`, `Hết 3.6-flash hôm nay`, `Key lỗi`.
  - Nút bật/tắt, xóa cooldown, đặt lại priority hoặc xóa key.

---

## 3. Phần II — Nâng cấp thành Nhà máy Studio Sản xuất Truyện Hoàn thiện

### 3.1. Tổng quan Kiến trúc Studio 5 Công đoạn

```text
[1. Project Wizard]     → Ý tưởng gốc + Thể loại + Số chương dự kiến
        │                 → AI sinh: Novel + Master Story Bible + Lộ trình Arc
        ▼
[2. Arc & Beat Planner] → Chia bộ truyện thành các Arc (10–20 ch./Arc)
        │                 → Lập Beat Sheet (kịch bản cảnh) trước 5–10 chương
        ▼
[3. Production Engine]  → Chạy từng chương hoặc Batch Queue (xoay vòng Multi-Key)
        │                 → Ngữ cảnh 4 tầng + Beat Sheet + chế độ Tiết kiệm / Cao cấp
        ▼
[4. Editorial QA Room]  → QA Kỹ thuật (chữ, cụt câu, lặp) + AI Continuity Critic
        │                 → Sửa theo chỉ dẫn (Targeted Polish) + Revision lịch sử
        ▼
[5. Release & Finale]   → Rải lịch xuất bản 20:00 VN + Theo dõi tiến độ Arc
                          → Tự viết Chương Kết & chuyển Novel sang 'Hoàn thành'
```

### 3.2. Chi tiết từng Công đoạn Studio

#### Công đoạn 1: Khởi tạo Dự án Truyện (`Project Wizard`)
- **Mục tiêu**: Tạo một bộ truyện mới hoàn chỉnh từ con số 0 ngay trong Nhà máy AI (không phải sang tab `Truyện` tạo thủ công rồi quay lại điền tay Story Bible).
- **Đầu vào**:
  - Tên truyện (hoặc để AI gợi ý 3 tên), thể loại, độ dài dự kiến (ví dụ 30 / 50 / 80 chương), số chữ mục tiêu/chương (`minWords..maxWords`), cấu trúc phân cảnh mong muốn (ví dụ `## 1`, `## 2`, `## 3`).
  - Ý tưởng cốt lõi (3–10 dòng), nhân vật hạt nhân, tông giọng văn.
- **Đầu ra AI tạo nháp cho Admin duyệt**:
  - `Synopsis` hấp dẫn để hiển thị công khai.
  - `Master Story Bible` đầy đủ 5 phần (`worldRules`, `characters`, `styleGuide`, `plotOutline`, `currentArc`).
  - `Arc Roadmap` toàn bộ bộ truyện (ví dụ 3–5 Arc từ Khởi đầu → Cao trào → Kết thúc).
  - Bấm **Tạo Dự án Studio** → ghi đồng thời vào `novels`, `story_bibles`, `factory_pipelines`, và `story_arcs`.

#### Công đoạn 2: Hoạch định Arc & Kịch bản Chương (`Arc & Beat Sheet Planner`)
- **Tại sao cần**: Khi AI viết liên tục 30–50 chương chỉ dựa vào tóm tắt quá khứ, mạch truyện dễ bị trôi lan man hoặc quên nút thắt đã đặt ở Chương 3. Beat Sheet đóng vai trò "đường ray" cho tương lai.
- **Schema mở rộng**:
  - `story_arcs`: `id`, `novel_slug`, `arc_index`, `title`, `start_chapter`, `end_chapter`, `goal`, `key_conflicts`, `resolution_target`, `status` (`planned` | `active` | `completed`).
  - `chapter_blueprints`: `id`, `novel_slug`, `chapter_number`, `arc_id`, `working_title`, `scene_beats` (JSONB: 3–4 cảnh + mục tiêu chữ), `must_include_hooks`, `continuity_notes`, `status` (`planned` | `drafted` | `approved`).
- **Vận hành**:
  - Bấm **Lập Beat Sheet 5 chương tiếp theo** → chỉ tốn **1–2 request utility** (`gemini-3.5-flash-lite`) để sinh kịch bản cho Chương `N+1 .. N+5`.
  - Admin có thể sửa trực tiếp kịch bản Chương 22, 23 trước khi AI viết văn xuôi, tránh viết xong phải vứt bỏ cả chương.

#### Công đoạn 3: Động cơ Sản xuất Đa chế độ (`Production Engine`)
- **2 Chế độ cân bằng Chất lượng vs Quota Free Tier**:
  1. **Chế độ Chuẩn Free Tier (`economy`, 2 calls/chương)**:
     - Đã có **Beat Sheet** ở bước trước nên bỏ qua bước Outline Planner riêng; chạy thẳng **Writer** (với ngữ cảnh 4 tầng + Beat Sheet) → **Summary/Memory JSON** (chỉ gọi Revision khi thực sự lệch khung `minWords..maxWords`).
     - Tiêu tốn chỉ **2–3 requests/chương** → với 5 tài khoản Free Tier (`gemini-3.5-flash-lite`), mỗi ngày sản xuất thoải mái hàng chục chương.
  2. **Chế độ Cao cấp (`studio-quality`, 3–4 calls/chương)**:
     - **Outline Planner** → **Writer** → **Length Discipline (nếu lệch)** → **AI Continuity Critic** → **Structured Summary**.
- **Batch Production Queue trên UI**:
  - Cho phép chọn `Sản xuất liên tiếp N chương (1..10)` ngay trên trình duyệt với thanh tiến độ thời gian thực: xử lý từng chương theo chuỗi (xong Chương 21 → tự trích summary → bơm ngữ cảnh mới nhất cho Chương 22), tự xoay key nếu 1 tài khoản gặp `429`.
  - Hỗ trợ chế độ **Chờ duyệt từng chương** (`autoPublish=false`) hoặc **Tự động đưa vào lịch xuất bản 20:00 VN** khi QA đạt ≥ 90 điểm và không có cảnh báo cứng.

#### Công đoạn 4: Phòng Biên tập & Kiểm soát Nhất quán (`Editorial QA Room`)
- **AI Continuity & Style Critic (`src/lib/factory-critic.ts`)**:
  - Ngoài bộ kiểm tra quy tắc cứng hiện tại (`evaluateChapterQuality`: số chữ, tiêu đề, cụt câu, lặp câu, độ dài tóm tắt), bổ sung 1 bước đánh giá nhẹ bằng key `utility` chấm 5 tiêu chí:
    1. Mâu thuẫn tên nhân vật / vai vế / xưng hô.
    2. Mâu thuẫn quy tắc thế giới (`worldRules`).
    3. Độ khớp với `Beat Sheet` và móc nối cuối chương trước.
    4. Đúng cấu trúc phân cảnh (`## 1`, `## 2`...).
    5. Dấu hiệu văn phong AI sáo rỗng / lặp cấu trúc câu.
  - Trả về danh sách `issues` có vị trí đoạn văn cụ thể trong `qa_json`.
- **Sửa có chỉ dẫn (`Targeted Rewrite / AI Polish`)**:
  - Thay vì chỉ có nút `Viết lại` (xóa sạch bản nháp cũ), thêm nút **Sửa theo chỉ dẫn** ngay trong trình duyệt bản nháp `qa_review`:
    - Ví dụ ghi chú: *"Giữ nguyên phần 1 và phần 2. Viết lại phần 3 cho căng thẳng hơn, sửa lỗi Lam gọi Kiên Định bằng 'anh' thành 'chú' và rút tổng độ dài xuống ~2.600 chữ."*
    - AI nhận `draft_content` hiện tại + `Story Bible` + `instruction` → trả về bản chỉnh sửa giữ nguyên phần tốt, đồng thời lưu bản cũ vào `draft_revisions` (hoặc lịch sử nháp) để có thể hoàn tác.
- **Giao diện Biên tập Song song (Split View)**:
  - Cột trái: Beat Sheet của chương + Đoạn kết chương liền trước + Kết quả QA & Continuity Critic.
  - Cột phải: Tiêu đề, nội dung chương (có đếm chữ live theo thời gian thực), Tóm tắt + `keyEvents` + `characterStates`, nút **Duyệt & Hẹn giờ** / **Duyệt & Đăng ngay**.

#### Công đoạn 5: Hoàn tất Bộ truyện & Xuất bản (`Release & Finale`)
- **Theo dõi Tiến độ Toàn bộ (`Novel Progress Bar`)**:
  - Thanh tiến độ chương (`20 / 50 chương · Arc 2/4`), tốc độ sản xuất tuần, lịch xuất bản 7–14 ngày tới, và phát hiện ngày bị trống lịch.
- **Tự động Kết thúc Truyện (`Finale Workflow`)**:
  - Khi tiến độ đạt đến `planned_chapters - 2`, Studio tự gắn nhãn `Chuẩn bị Kết truyện`, nhắc chốt toàn bộ các nút thắt còn mở trong `plotOutline` và `keyEvents`.
  - Khi chương cuối cùng (`target_chapter === planned_chapters`) được duyệt, Studio đề xuất 1-click **Chốt trạng thái Hoàn thành** (`novels.status = "Hoàn thành"`) và xuất gói lưu trữ (Markdown / JSON toàn bộ + Story Bible + Timeline).

---

## 4. Kiến trúc Module & Thay đổi Dữ liệu Đề xuất

### 4.1. Bảng Database Mới & Mở rộng (An toàn `IF NOT EXISTS`)
1. `ai_api_keys` & `ai_usage_logs` (Phần I — quản lý Multi-Key Pool & thống kê).
2. `story_arcs` & `chapter_blueprints` (Phần II — lộ trình Arc & Beat Sheet).
3. Mở rộng `factory_pipelines`:
   - `planned_chapters INTEGER NOT NULL DEFAULT 0` (0 = không giới hạn/chưa đặt mục tiêu hoàn thành).
   - `production_mode TEXT NOT NULL DEFAULT 'economy'` (`'economy'` | `'studio-quality'`).
   - `structure_template TEXT NOT NULL DEFAULT ''` (ví dụ: `## 1, ## 2, ## 3` để ép cố định nếu muốn).
   - `enable_critic BOOLEAN NOT NULL DEFAULT false`.
4. Mở rộng `story_bibles`:
   - `lore_glossary TEXT NOT NULL DEFAULT ''` (thuật ngữ, địa danh, tổ chức cố định — tách khỏi văn xuôi để AI tra cứu nhanh).

> **Quy tắc an toàn**: Toàn bộ migration phải được test trên **Neon branch thử** và chạy pass `tests/factory-integration.test.ts` (cùng test mới cho KeyPool/Encryption) trước khi áp dụng lên Production.

### 4.2. Các Module Mới & Nâng cấp trong `src/lib/` & `src/app/api/`
- `src/lib/crypto-keys.ts`: Thuần Node `crypto` (`AES-256-GCM` encrypt/decrypt, `fingerprintApiKey`, `maskApiKey`).
- `src/lib/key-pool-repo.ts`: CRUD `ai_api_keys`, chọn key theo quota/PT day reset, cập nhật `cooldown_until` & `exhausted_models`, ghi `ai_usage_logs`.
- `src/lib/llm-provider.ts`: Tích hợp `KeyPoolRouter` chạy qua `GeminiLlmProvider` / `ZaiLlmProvider` với fallback 2 chiều `Key × Model`.
- `src/lib/studio.ts`: Prompt builders & parsers thuần cho `Project Wizard`, `Arc Planner`, `Beat Sheet`, `Continuity Critic`, và `Targeted Polish` (dễ viết unit test thuần như `src/lib/factory.ts`).
- `src/lib/studio-repo.ts`: Repository cho `story_arcs`, `chapter_blueprints`, `getNovelStudioDashboardDb`.
- API Routes mới (tất cả yêu cầu `isAdminAuthenticated()`):
  - `GET / POST / PATCH / DELETE /api/admin/factory/keys` + `POST /api/admin/factory/keys/[id]/test`
  - `POST /api/admin/factory/wizard` (tạo truyện mới trọn bộ từ ý tưởng)
  - `GET / POST / PATCH /api/admin/factory/arcs` & `/api/admin/factory/blueprints`
  - `PATCH /api/admin/factory/jobs/[id]/polish` (sửa nháp theo chỉ dẫn biên tập viên)
  - `POST /api/admin/factory/jobs/[id]/critic` (chạy Continuity Critic cho bản nháp)
  - `GET /api/admin/factory/export?novelSlug=...&format=markdown|json`

### 4.3. Tổ chức lại Giao diện `/admin` → `Mộc Văn Studio`
Thay vì nhồi tất cả vào 1 bảng điều khiển, chia `FactoryPanel` (hoặc `StudioShell`) thành **5 workspace rõ ràng**:
1. **Tổng quan Studio**: Thanh tiến độ toàn bộ truyện (`20/50 ch.`), dự án mới (`Project Wizard`), Batch Run nhiều chương có kiểm soát.
2. **Kế hoạch Arc & Beat Sheet**: Lộ trình các Arc + kịch bản 5–10 chương sắp tới (sửa trước khi viết).
3. **Hàng đợi & Phòng Biên tập QA**: Split View, Continuity Critic, nút **Sửa theo chỉ dẫn**, duyệt 1-click.
4. **Hồ sơ & Trí nhớ (Bible / Lore / Summaries)**: Master Bible, Glossary, đồng bộ `1→N`, xem gói ngữ cảnh.
5. **Nguồn AI, Key Pool & Lịch đăng**: 3 thẻ nguồn AI + bảng quản lý **Multi-Key Gemini Pool** (thêm nhiều tài khoản, test key, xem quota theo ngày PT) + cài đặt lịch 20:00 VN.

---

## 5. Lộ trình Triển khai theo 5 Sprint

| Sprint | Trọng tâm | Hạng mục chính | Tiêu chí Nghiệm thu (Verify) |
|---|---|---|---|
| **Sprint 1** | **Multi-Key Gemini Pool & Bảo mật** | `crypto-keys.ts`, bảng `ai_api_keys` + `ai_usage_logs`, `KeyPoolRouter` xoay vòng đa tài khoản + reset theo giờ PT, UI quản lý + Test Key trên `/admin`, hỗ trợ `GEMINI_API_KEYS` | Unit test mã hóa/giải mã & xoay key `429/401/403`; test thật với ≥ 2 key từ 2 tài khoản Gmail chạy nối tiếp không lỗi quota |
| **Sprint 2** | **Phòng Biên tập & Batch Production** | `Targeted Polish` (sửa theo chỉ dẫn không viết lại từ đầu), Split View QA Editor, Batch Runner chạy nhiều chương tuần tự trên UI, chế độ `economy` vs `studio-quality` | Sửa thử Chương 21 theo chỉ dẫn giữ nguyên phần đạt; chạy batch 2 chương liên tiếp dùng pool nhiều key |
| **Sprint 3** | **Project Wizard & Arc/Beat Sheet** | `story_arcs`, `chapter_blueprints`, tạo truyện mới từ ý tưởng, lập Beat Sheet 5 chương/lượt, tự bơm Beat Sheet vào Writer | Tạo 1 truyện mẫu mới từ Wizard → sinh Arc + Beat Sheet 3 chương → viết thành công Chương 1 đúng cấu trúc |
| **Sprint 4** | **Continuity Critic & Hoàn thiện Truyện** | `Continuity Critic` kiểm tra mâu thuẫn lore/nhân vật, `lore_glossary`, luồng Chương Kết & chuyển `Hoàn thành`, Export Markdown/JSON | Critic phát hiện đúng lỗi cài cắm (sai tên/lệch quy tắc); xuất bản & export trọn bộ sạch đẹp |
| **Sprint 5** | **Tối ưu Quy mô lớn (100+ chương)** | Tùy chọn Gemini Context Caching cho bộ truyện rất dài, thống kê chi phí/sản lượng theo tuần, dọn dẹp & tối ưu cron | Build sạch, lint sạch, integration test pass trên Neon branch thử |

---

## 6. Rủi ro Kỹ thuật & Biện pháp Phòng ngừa

1. **Timeout Vercel Serverless (tránh lỗi 504 khi chạy nhiều bước)**:
   - Mỗi API request chỉ thực thi **tối đa 1 công đoạn hoặc 1 chương** (`maxDuration = 300`).
   - Tác vụ dài (đồng bộ `1→N`, chạy Batch 5 chương) điều phối từng nhịp từ Client Admin UI với tiến độ live và nút Dừng an toàn.
2. **Bảo mật Multi-Key trong Database**:
   - Bắt buộc mã hóa `AES-256-GCM` trước khi ghi PostgreSQL; API trả về chỉ có `keyPreview` (`AIza••••1234`), không có endpoint nào trả raw key.
   - Không ghi API key vào `console.log`, `error_log` hoặc `ai_usage_logs`.
3. **Trùng lặp hoặc Race Condition khi Cron & Admin dùng chung Pool**:
   - Đọc/cập nhật trạng thái key dùng truy vấn nguyên tử (`UPDATE ... RETURNING` hoặc transaction ngắn) và phân bổ đều theo `(requests_today ASC, last_used_at ASC)`.
4. **Di trú Database Production**:
   - Mọi thay đổi schema (`ai_api_keys`, `story_arcs`, `chapter_blueprints`...) chỉ chạy trên Production sau khi đã kiểm tra đầy đủ trên **Neon branch thử** và pass `npm test`, `npm run lint`, `npm run build`.

