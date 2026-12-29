# Kế hoạch Triển khai Chi tiết: Manga Studio (Chuyển thể Truyện chữ → Manga)

> **Trạng thái:** Bản đề xuất chờ duyệt (Draft for Review)  
> **Ngày lập:** 2026-12-29  
> **Phạm vi:** Mở rộng Mộc Văn Studio thêm nhánh **Manga Studio** — chuyển thể truyện chữ đã có thành **Manga đen trắng (Monochrome)** trước, sẵn sàng nâng cấp **Full-color** về sau; lưu trữ ảnh song song **Vercel Blob (ưu tiên)** và **Cloudflare R2**.

---

## 1. Các Quyết định Chốt trước (Baseline Decisions)

| Hạng mục | Quyết định | Lý do & Định hướng mở rộng |
| :--- | :--- | :--- |
| **Lưu trữ ảnh (Media Storage)** | **Song song Vercel Blob & Cloudflare R2**, ưu tiên **Vercel Blob** làm mặc định | Ứng dụng đang deploy trên Vercel nên `@vercel/blob` tích hợp gần như zero-config qua `BLOB_READ_WRITE_TOKEN`. Thiết kế lớp `MediaStorageProvider` để chuyển sang hoặc chạy fallback Cloudflare R2 (`@aws-sdk/client-s3`) khi dung lượng/băng thông tăng cao (R2 miễn phí egress). |
| **Phong cách hình ảnh MVP** | **Manga đen trắng (Monochrome)** trước, **Full-color** sau | Đen trắng (nét mực + halftone screentone) dễ giữ nhất quán ánh sáng/tông màu giữa các khung hơn full-color, giảm lỗi loang màu của AI. Schema có sẵn `color_mode: "monochrome" \| "full_color"` để mở khóa Full-color ở giai đoạn sau mà không đổi DB. |
| **Xử lý lời thoại tiếng Việt** | **Tách lớp (Clean Art + SVG/HTML Overlay)** | Model vẽ AI thường sai dấu tiếng Việt. AI **chỉ vẽ ảnh sạch không chữ**, còn bong bóng thoại, hộp dẫn truyện và SFX lưu dạng JSON tọa độ và render bằng SVG/HTML overlay — sửa chữ 0-token, nét chữ sắc trên mọi màn hình. |
| **Kiến trúc Sinh ảnh** | **Hybrid `MangaImageProvider`** | Giai đoạn đầu dùng **Gemini Image API** qua chính Key Pool (`ai_api_keys`) hiện có; giai đoạn mở rộng hỗ trợ thêm `comfyui-worker` (tương tự `scripts/auto-zai.mjs --watch`) để chạy Flux/SDXL + IP-Adapter khi cần chất lượng thương mại. |

---

## 2. Nghiên cứu Repo Open-Source trên GitHub để Tiết kiệm Tài nguyên

Qua khảo sát các dự án mã nguồn mở trên GitHub, thay vì xây dựng mọi thứ từ đầu, chúng ta nên **kế thừa trực tiếp các pattern kiến trúc và thư viện/kỹ thuật đã kiểm chứng**:

| Repo GitHub | Stack / Đặc điểm | Phần nên kế thừa cho Mộc Văn Manga Studio |
| :--- | :--- | :--- |
| **[konka0812/novel-to-manga-skill](https://github.com/konka0812/novel-to-manga-skill)** | Pipeline chuyển tiểu thuyết thành Manga có tính nhất quán | **Pattern 3 tầng:** (1) Tách *Character/Scene Design Sheets* làm neo trước khi vẽ, (2) Storyboard phân khung động, (3) Execution log có khả năng resume khi lỗi giữa chừng (khớp với cơ chế `stage_payload` của Mộc Văn). |
| **[BluePointDigital/mangagen](https://github.com/BluePointDigital/mangagen)** | Local-first AI Manga Studio (Express + Multi-provider) | Cách tổ chức **Asset Management** tách riêng Nhân vật / Bối cảnh, cơ chế điều khiển từng panel độc lập (regenerate 1 khung không ảnh hưởng khung khác) và xuất bản PDF/tập. |
| **[subhadip001/comic-creator](https://github.com/subhadip001/comic-creator)** | **Next.js, React, Tailwind CSS** | Rất gần stack hiện tại. Học hỏi cấu trúc state cho **Panel Layout + Speech Bubble Overlay** trên React mà không cần phụ thuộc backend nặng. |
| **[minhduytran/manga-canvas-kit](https://github.com/minhduytran/manga-canvas-kit)** | **TypeScript**, zero-dependency HTML5 Canvas | Tham khảo thuật toán vẽ **bong bóng thoại Manga** (đuôi nhọn, bong bóng suy nghĩ, bong bóng hét gai góc), **halftone screentone** và cắt/ghép panel khi cần export ảnh tĩnh (flatten). |
| **[sonnylazuardi/react-komik](https://github.com/sonnylazuardi/react-komik)** | React + Fabric.js | Ý tưởng UX kéo-thả, co giãn khung thoại và xoay đuôi bong bóng trực quan trên canvas. *(Lưu ý: Với Mộc Văn, ưu tiên SVG Overlay thuần React trước để nhẹ và tương thích SSR/Mobile; chỉ cân nhắc Canvas khi export ảnh gộp).* |
| **[Yutarop/comic-generator](https://github.com/Yutarop/comic-generator)** | Gemini Image workflow giữ nhất quán nhân vật | Kinh nghiệm cấu trúc prompt truyền **ảnh tham chiếu nhân vật (Reference Image)** vào Gemini multimodal để giữ khuôn mặt/trang phục qua nhiều trang. |

> **Kết luận tiết kiệm tài nguyên:** Không cần cài thêm framework nặng (như Electron hay Python server riêng ở giai đoạn MVP). Ta tận dụng 100% **Next.js 16 + Neon PostgreSQL + KeyPoolGeminiProvider** đang có, chỉ bổ sung `@vercel/blob` và `@aws-sdk/client-s3` (nhẹ, tree-shakeable) cho tầng lưu trữ.

---

## 3. Kiến trúc Tổng thể Manga Studio

```mermaid
flowchart LR
  SRC["Story Studio (Chapters + Story Bible + Beat Sheet)"] -->|"1. Adapter LLM"| SB["Storyboard JSON (Panels + Camera + Thoại Việt)"]
  SB -->|"2. Biên tập viên duyệt/sửa"| VCP["Visual Context Packer (Style + Char Sheets)"]
  VCP -->|"3. Image Queue"| IMP["MangaImageProvider (Gemini Image / ComfyUI Worker)"]
  IMP -->|"Upload Clean Art"| STR["MediaStorageProvider (Vercel Blob | Cloudflare R2)"]
  STR -->|"Image URL"| WB["Manga Workbench (SVG Bubble & SFX Overlay)"]
  WB -->|"QA & Publish"| PUB["Public Manga Reader (/truyen/[slug]/manga/[ep])"]
```

### 3.1. Lớp Lưu trữ Ảnh Song song (`src/lib/media-storage.ts`)
Thiết kế interface thống nhất hỗ trợ chạy song song 2 backend:
- **Interface:**
  - `uploadImage(key: string, buffer: Buffer, contentType: string): Promise<{ url: string; provider: "vercel-blob" | "cloudflare-r2"; key: string }>`
  - `deleteImage(urlOrKey: string): Promise<void>`
  - `getStorageHealth(): { activeProvider: string; vercelBlobConfigured: boolean; r2Configured: boolean }`
- **Cơ chế định tuyến & ưu tiên:**
  1. Đọc biến môi trường `MEDIA_STORAGE_PROVIDER` (`"vercel-blob"` | `"cloudflare-r2"` | `"auto"`, mặc định `"auto"`).
  2. Chế độ `"auto"` **ưu tiên `vercel-blob`** nếu có `BLOB_READ_WRITE_TOKEN`; nếu chưa có hoặc Vercel Blob chạm ngưỡng/lỗi quota (tùy chọn `MEDIA_STORAGE_FALLBACK=r2`), tự chuyển sang `cloudflare-r2`.
  3. Có thể cấu hình **override theo từng truyện** trong `manga_configs.storage_provider` nếu muốn chuyển riêng 1 bộ truyện dài sang R2 để tiết kiệm băng thông.
- **Quy ước đặt tên file (Key Convention):**
  - `manga/{slug}/characters/{entityId}-{hash}.png` (Character Reference Sheet)
  - `manga/{slug}/ep-{episodeNumber}/panel-{panelOrder}-{attempt}.png` (Clean Panel Artwork)

### 3.2. Lớp Sinh ảnh Đa nguồn (`src/lib/manga-image-provider.ts`)
- **Provider 1 — `gemini-image` (Mặc định MVP):**
  - Tái sử dụng `getCandidatePoolKeys()` và `recordAiUsageLogDb()` từ `src/lib/key-pool-repo.ts` để xoay vòng API key khi gặp `429/403` và thống kê chi phí theo `task_type = "manga_panel"` / `"manga_char_sheet"`.
  - Hỗ trợ truyền kèm **multimodal input** (ảnh Character Reference Sheet dưới dạng base64/inlineData) cùng prompt tiếng Anh để neo ngoại hình nhân vật.
- **Provider 2 — `comfyui-worker` (Giai đoạn mở rộng):**
  - Đưa job vào hàng đợi `manga_panels` với `image_status = "pending"`, để worker local (`scripts/auto-manga.mjs`) poll qua `FACTORY_WORKER_TOKEN`, sinh ảnh bằng Flux/SDXL + IP-Adapter và upload trực tiếp lên Blob/R2.

### 3.3. Chuẩn hóa Prompt Manga Đen Trắng (Monochrome Engine)
Mọi prompt gửi tới Image Provider đều đi qua **Visual Context Packer (`src/lib/manga-context.ts`)** gồm 4 lớp:
1. **Style Anchor (Cố định theo truyện):**  
   `monochrome japanese manga style, crisp black ink lineart, screentone halftone shading, high contrast black and white, dramatic lighting, clean artwork, NO text, NO speech bubbles, NO sound effects, NO watermark`
2. **Character Visual Anchors (Lọc theo `character_ids` của panel):**  
   Ghép `appearance_prompt` + `outfit_default` (hoặc trang phục theo cảnh) + ảnh tham chiếu.
3. **Camera & Composition:**  
   `wide establishing shot` / `medium shot` / `close-up` / `over-the-shoulder` / `low-angle dynamic shot` + tỷ lệ khung (`3:4`, `16:9`, `1:1`).
4. **Action & Environment:**  
   Mô tả hành động, biểu cảm và bối cảnh cụ thể của panel đó.

---

## 4. Thiết kế Database Schema (Additive trên `src/lib/db.ts`)

Tất cả bảng mới dùng `CREATE TABLE IF NOT EXISTS` để không ảnh hưởng dữ liệu Story Studio hiện tại:

### 4.1. `manga_configs` (Cấu hình nhánh Manga theo từng truyện)
- `novel_slug` (TEXT PRIMARY KEY, FK → `novels.slug`)
- `enabled` (BOOLEAN DEFAULT true)
- `color_mode` (TEXT DEFAULT `'monochrome'`) — `'monochrome' | 'full_color'`
- `reading_format` (TEXT DEFAULT `'manga_page'`) — `'manga_page' | 'webtoon_scroll'`
- `art_style_prompt` (TEXT) — Mô tả nét vẽ chủ đạo (Seinen, Shonen, Thủy mặc...)
- `image_provider` (TEXT DEFAULT `'gemini-image'`) — `'gemini-image' | 'comfyui-worker'`
- `storage_provider` (TEXT DEFAULT `'auto'`) — `'auto' | 'vercel-blob' | 'cloudflare-r2'`
- `default_panels_per_episode` (INTEGER DEFAULT 16)
- `updated_at` (TIMESTAMPTZ)

### 4.2. `manga_character_sheets` (Hồ sơ Tạo hình Nhân vật)
- `id` (SERIAL PRIMARY KEY)
- `novel_slug` (TEXT NOT NULL)
- `entity_id` (TEXT NOT NULL) — Khớp `StructuredEntity.id` trong `story_bibles`
- `character_name` (TEXT NOT NULL)
- `appearance_prompt` (TEXT NOT NULL) — Mô tả ngoại hình tiếng Anh (tóc, mắt, tuổi, vóc dáng, vết sẹo...)
- `outfit_prompt` (TEXT NOT NULL) — Trang phục mặc định
- `reference_image_url` (TEXT) — URL ảnh Character Sheet trên Blob/R2
- `seed` (INTEGER)
- `updated_at` (TIMESTAMPTZ)
- *Unique index:* `(novel_slug, entity_id)`

### 4.3. `manga_episodes` (Tập Manga chuyển thể)
- `id` (SERIAL PRIMARY KEY)
- `novel_slug` (TEXT NOT NULL)
- `episode_number` (INTEGER NOT NULL)
- `source_chapter_from` (INTEGER NOT NULL)
- `source_chapter_to` (INTEGER NOT NULL)
- `title` (TEXT NOT NULL)
- `status` (TEXT NOT NULL DEFAULT `'storyboard_draft'`) — `'storyboard_draft' | 'generating' | 'qa_review' | 'published' | 'failed'`
- `storyboard_json` (JSONB) — Lưu toàn bộ kịch bản phân khung thô để audit/reset
- `publish_at` (TIMESTAMPTZ)
- `created_at`, `updated_at` (TIMESTAMPTZ)
- *Unique index:* `(novel_slug, episode_number)`

### 4.4. `manga_panels` (Từng khung tranh & Lớp thoại)
- `id` (SERIAL PRIMARY KEY)
- `episode_id` (INTEGER NOT NULL, FK → `manga_episodes.id` ON DELETE CASCADE)
- `panel_order` (INTEGER NOT NULL)
- `layout_type` (TEXT DEFAULT `'half'`) — `'full' | 'wide' | 'half' | 'tall' | 'splash'`
- `camera_angle` (TEXT DEFAULT `'medium'`)
- `aspect_ratio` (TEXT DEFAULT `'3:4'`)
- `visual_prompt` (TEXT NOT NULL)
- `character_ids` (JSONB DEFAULT `'[]'`)
- `image_url` (TEXT)
- `storage_provider` (TEXT)
- `image_status` (TEXT DEFAULT `'pending'`) — `'pending' | 'generating' | 'done' | 'failed'`
- `error_message` (TEXT)
- `bubbles_json` (JSONB DEFAULT `'[]'`) — Mảng các object `{ id, type: 'speech'|'thought'|'narration'|'sfx', text, speaker, x, y, w, h, tailDirection, fontSize }`
- `updated_at` (TIMESTAMPTZ)

---

## 5. Giao diện & Trải nghiệm Người dùng (UI/UX)

### 5.1. Admin Studio (`/admin/studio/[slug]/manga`)
Thêm tab thứ 6 **`Manga Studio`** vào `StudioNovelTabs.tsx`:
1. **Panel Cấu hình & Storage Health:** Chọn nét vẽ (Preset: *Seinen chi tiết*, *Shonen hành động*, *Cổ phong Thủy mặc*), chế độ màu (*Đen trắng* / *Full-color [Sắp ra mắt]*), trạng thái kết nối Vercel Blob & Cloudflare R2.
2. **Character Visual Sheets:** Nút **"Trích xuất từ Story Bible"** (tự đọc `structuredEntities` → sinh `appearance_prompt` tiếng Anh bằng 1 lượt LLM) + nút **"Tạo ảnh Reference Sheet"** hoặc upload ảnh mẫu có sẵn.
3. **Danh sách Tập Manga:** Chọn Chương `N` (hoặc dải chương `N..M`) → bấm **"Chuyển thể Storyboard"** để tạo `manga_episodes`.

### 5.2. Manga Workbench (`/admin/studio/[slug]/manga/[episodeId]`)
Thiết kế 3 cột đồng bộ với Chapter Workbench hiện tại:
- **Cột Trái (Nguồn & Nhân vật):** Hiển thị nội dung chương chữ gốc (tô sáng đoạn tương ứng với panel đang chọn) + danh sách Character Sheets đang tham gia tập này.
- **Cột Giữa (Storyboard & Bubble Canvas):**
  - *Chế độ Storyboard (trước khi vẽ):* Danh sách thẻ Panel (kéo thả đổi thứ tự, tách/gộp/xóa panel, sửa `visual_prompt` và lời thoại).
  - *Chế độ Visual Editor (sau khi có ảnh):* Hiển thị các khung tranh theo layout trang Manga đen trắng, cho phép bấm vào từng bong bóng thoại để **kéo thả vị trí, đổi kích thước, sửa chữ tiếng Việt, đổi hướng đuôi bong bóng**.
- **Cột Phải (Điều khiển Panel & QA):**
  - Nút **"Sinh ảnh toàn tập"** (chạy tuần tự từng panel có progress bar & resume nếu lỗi).
  - Nút **"Vẽ lại Panel này"** (kèm ô sửa nhanh `visual_prompt` hoặc đổi `camera_angle`).
  - Nút **"Duyệt & Hẹn giờ"** / **"Xuất bản ngay"**.

### 5.3. Public Manga Reader (`/truyen/[slug]/manga/[episode]`)
- Giao diện đọc nền tối/giấy tối ưu cho Manga đen trắng (tôn độ tương phản nét mực).
- Hỗ trợ 2 chế độ xem: **Cuộn dọc liền mạch** (dễ đọc trên điện thoại) và **Đọc theo trang** (lật trang Manga).
- Tại `/truyen/[slug]`, hiển thị thêm tab hoặc nút chuyển đổi **"Bản Truyện chữ"** ↔ **"Bản Manga"** khi truyện có ít nhất 1 tập Manga đã `published`.

---

## 6. Kế hoạch Triển khai Chi tiết (5 Giai đoạn)

### Giai đoạn 1: Hạ tầng Lưu trữ Song song & Database + Visual Bible
- **Mục tiêu:** Sẵn sàng lưu ảnh lên Vercel Blob / R2 và quản lý được Character Visual Sheets từ Story Bible.
- **File dự kiến:**
  - `src/lib/media-storage.ts` (dual driver `vercel-blob` + `cloudflare-r2`, unit test mock).
  - `src/lib/db.ts` & `src/lib/manga-repo.ts` (schema 4 bảng `manga_*` + CRUD).
  - `src/types/manga.ts` (types cho Config, CharacterSheet, Episode, Panel, Bubble).
  - `src/app/api/admin/manga/config/route.ts`, `src/app/api/admin/manga/characters/route.ts`.
  - `src/app/admin/studio/[slug]/manga/page.tsx` + `StudioMangaWorkspace.tsx`.
- **Tiêu chí nghiệm thu:** Upload/xóa ảnh test thành công trên cả Vercel Blob và Cloudflare R2; trích xuất được Character Visual Sheets từ `structuredEntities` của 1 truyện thật trong Studio.

### Giai đoạn 2: Chapter-to-Storyboard Adapter & Storyboard Editor
- **Mục tiêu:** Biến 1 chương truyện chữ thành kịch bản 12–24 panels tiếng Anh/Việt chuẩn xác, chỉnh sửa được trước khi vẽ.
- **File dự kiến:**
  - `src/lib/manga-adapter.ts` (prompt chuyển thể văn xuôi → Storyboard JSON, tối ưu nhịp ngắt khung Manga, ánh xạ `character_ids`).
  - `src/app/api/admin/manga/episodes/route.ts` & `src/app/api/admin/manga/episodes/[id]/route.ts`.
  - `src/components/studio/MangaStoryboardEditor.tsx`.
- **Tiêu chí nghiệm thu:** Chọn Chương 1 của *Huyền Sử Gia Tộc*, sinh ra Storyboard gồm các panel có `visual_prompt`, `camera_angle`, `character_ids` và `bubbles_json` tiếng Việt; thêm/sửa/xóa/đảo thứ tự panel lưu DB ổn định.

### Giai đoạn 3: Pipeline Sinh ảnh Đen trắng & Manga Workbench (Bubble Editor)
- **Mục tiêu:** Sinh được ảnh Manga đen trắng sạch (không chữ) cho từng panel và kéo-thả bong bóng thoại tiếng Việt.
- **File dự kiến:**
  - `src/lib/manga-image-provider.ts` & `src/lib/manga-context.ts` (Visual Context Packer + Monochrome prompt builder + Gemini Image qua Key Pool).
  - `src/app/api/admin/manga/episodes/[id]/generate/route.ts` & `panels/[panelId]/route.ts` (sinh từng panel hoặc batch có checkpoint, lưu ảnh lên Vercel Blob/R2).
  - `src/app/admin/studio/[slug]/manga/[episodeId]/page.tsx` + `MangaWorkbenchClient.tsx` + `MangaBubbleOverlay.tsx` (SVG kéo-thả bóng thoại).
- **Tiêu chí nghiệm thu:** Sinh trọn vẹn 1 tập Manga đen trắng (~12–16 panels), ảnh lưu trên Vercel Blob, kéo thả và sửa chữ bong bóng thoại mượt mà, nút "Vẽ lại Panel này" hoạt động độc lập.

### Giai đoạn 4: Public Manga Reader & Đồng bộ Lịch Xuất bản
- **Mục tiêu:** Độc giả xem được tập Manga đã xuất bản trên web và chuyển đổi qua lại với bản truyện chữ.
- **File dự kiến:**
  - `src/app/truyen/[slug]/manga/[episode]/page.tsx` + `src/components/MangaReaderClient.tsx`.
  - Cập nhật `src/components/NovelDetailClient.tsx` (hiển thị danh sách tập Manga nếu có) và `src/lib/studio-repo.ts` / `StudioScheduleCard.tsx` (hỗ trợ hẹn giờ `manga_episodes.publish_at`).
- **Tiêu chí nghiệm thu:** Đọc mượt trên cả mobile (390px) và desktop, ảnh lazy-load, chữ bong bóng thoại không vỡ layout, tập chưa `published` hoặc hẹn giờ tương lai không lộ ra public.

### Giai đoạn 5: Tối ưu Consistency, Export & Local GPU Worker (Mở rộng)
- **Mục tiêu:** Nâng cấp độ nhất quán nét vẽ cho sản xuất hàng loạt và mở khóa chế độ Full-color.
- **Công việc:**
  - Xây dựng `scripts/auto-manga.mjs` kết nối **ComfyUI** (Flux / SDXL + IP-Adapter) poll job qua `FACTORY_WORKER_TOKEN`.
  - Bổ sung tính năng **Flatten Export** (dùng HTML5 Canvas / `manga-canvas-kit` gộp ảnh + bong bóng thoại thành 1 file ảnh/PDF để chia sẻ hoặc tải về).
  - Mở khóa `color_mode = "full_color"` với bộ prompt & preset màu riêng.

---

## 7. Biến Môi trường Bổ sung Dự kiến

```env
# Media Storage (Ưu tiên Vercel Blob, hỗ trợ song song Cloudflare R2)
MEDIA_STORAGE_PROVIDER=auto          # auto | vercel-blob | cloudflare-r2
MEDIA_STORAGE_FALLBACK=cloudflare-r2 # tùy chọn fallback khi Blob lỗi/đầy

# Vercel Blob
BLOB_READ_WRITE_TOKEN=vercel_blob_rw_...

# Cloudflare R2 (S3-compatible)
R2_ACCOUNT_ID=...
R2_ACCESS_KEY_ID=...
R2_SECRET_ACCESS_KEY=...
R2_BUCKET_NAME=mocvan-manga
R2_PUBLIC_URL=https://cdn.mocvan.example.com

# Manga Image Model
GEMINI_IMAGE_MODEL=gemini-nano-banana-3
```

---

## 8. Quy tắc Kiểm thử Khi Triển khai Từng Giai đoạn
- Mọi helper thuần (`media-storage` routing, `manga-adapter` JSON parser, `manga-context` prompt builder) đều phải có unit test trong `tests/manga.test.ts`.
- Sau mỗi giai đoạn, chạy đầy đủ:
  - `npm.cmd test`
  - `npm.cmd run lint`
  - `npm.cmd run build`

