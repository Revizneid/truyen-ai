# Báo cáo Hoàn thiện Giai đoạn 1: Manga Studio — Hạ tầng Lưu trữ Song song, Schema DB & Visual Bible

> **Ngày hoàn thành:** 2026-12-29  
> **Trạng thái:** Đã triển khai hoàn chỉnh và kiểm chứng kỹ thuật (`test`, `lint`, `build` đều pass).  
> **Tài liệu kế hoạch gốc:** [`docs/MANGA_STUDIO_PLAN.md`](./MANGA_STUDIO_PLAN.md)

---

## 1. Tổng quan Hạng mục Đã Triển khai

Giai đoạn 1 đặt nền móng dữ liệu, lưu trữ ảnh đa nhà cung cấp và quản lý tạo hình nhân vật cho nhánh **Manga Studio** (mặc định **Manga đen trắng / Monochrome**, sẵn sàng mở rộng Full-color ở giai đoạn sau):

```mermaid
flowchart LR
  SB["Story Bible (structuredEntities)"] -->|"Trích xuất AI / 0-token"| CS["Character Visual Sheets"]
  CS -->|"Upload ảnh mẫu"| MS["MediaStorageProvider"]
  MS -->|"Ưu tiên (auto)"| VB["Vercel Blob (@vercel/blob)"]
  MS -->|"Song song / Fallback"| R2["Cloudflare R2 (@aws-sdk/client-s3)"]
  CFG["Manga Config (Monochrome / Presets)"] --> DB["Neon PostgreSQL (manga_*)"]
  CS --> DB
```

---

## 2. Chi tiết Các Thành phần Đã Xây dựng

### 2.1. Thư viện & Kiểu dữ liệu
- **Dependencies bổ sung (`package.json`):** `@vercel/blob`, `@aws-sdk/client-s3`.
- **Types (`src/types/manga.ts`):** Định nghĩa `MangaConfig`, `MangaCharacterSheet`, `MangaEpisode`, `MangaPanel`, `MangaBubble`, `MediaStorageHealth`, cùng 3 preset nét vẽ đen trắng (`MANGA_ART_STYLE_PRESETS`: Seinen Chi tiết, Shonen Hành động, Cổ phong Thủy mặc).

### 2.2. Hạ tầng Lưu trữ Ảnh Song song (`src/lib/media-storage.ts`)
- Hỗ trợ chạy song song **Vercel Blob** (`BLOB_READ_WRITE_TOKEN`) và **Cloudflare R2** (`R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`, `R2_PUBLIC_URL`).
- Chế độ `auto` **ưu tiên Vercel Blob** làm mặc định và tự động fallback sang Cloudflare R2 nếu Vercel Blob chưa cấu hình hoặc upload lỗi (trừ khi đặt `MEDIA_STORAGE_FALLBACK=none`).
- Cho phép cấu hình `storage_provider` riêng cho từng bộ truyện (`auto` | `vercel-blob` | `cloudflare-r2`).
- Có sẵn hàm `sanitizeMediaKey()`, `buildMangaMediaKey()`, `getMediaStorageHealth()` và `createMediaStorageService()` hỗ trợ inject driver mock để unit test.

### 2.3. Schema Database & Repository
- **Migration additive (`src/lib/db.ts`):** Bổ sung 4 bảng `IF NOT EXISTS` trong `ensureSchema()`:
  - `manga_configs`: Cấu hình phong cách nét vẽ, chế độ màu (`monochrome` / `full_color`), định dạng đọc (`manga_page` / `webtoon_scroll`), image provider, storage provider.
  - `manga_character_sheets`: Hồ sơ tạo hình nhân vật (`entity_id`, `appearance_prompt`, `outfit_prompt`, `reference_image_url`, `seed`), khóa duy nhất `(novel_slug, entity_id)`.
  - `manga_episodes`: Tập Manga chuyển thể từ khoảng chương truyện chữ (`source_chapter_from..to`), trạng thái & `publish_at`.
  - `manga_panels`: Từng khung tranh (`panel_order`, `layout_type`, `camera_angle`, `visual_prompt`, `character_ids`, `image_url`, `bubbles_json`).
- **Repository (`src/lib/manga-repo.ts`):** Cung cấp CRUD cho `manga_configs`, `manga_character_sheets`, `listMangaEpisodesDb()` và `loadMangaWorkspaceDataDb()`.

### 2.4. Trích xuất Visual Bible & API Quản trị
- **Helper thuần (`src/lib/manga-characters.ts`):**
  - `buildCharacterVisualExtractionPrompt()`: Đóng gói `structuredEntities` từ Story Bible sang prompt trích xuất `appearancePrompt` + `outfitPrompt` bằng tiếng Anh.
  - `parseCharacterVisualExtractionOutput()`: Parse JSON trả về từ LLM.
  - `buildFallbackCharacterVisuals()`: Tạo nhanh 0-token, tự lọc bỏ nhân vật `deceased`.
- **API Route Handlers (bảo vệ bởi `isAdminAuthenticated()`):**
  - [`src/app/api/admin/manga/storage/route.ts`](../src/app/api/admin/manga/storage/route.ts): `GET` kiểm tra trạng thái cấu hình Storage; `POST` hỗ trợ `action: "healthcheck"` (upload + xóa thử ảnh PNG 1×1) và upload ảnh mẫu `multipart/form-data` (giới hạn 10MB).
  - [`src/app/api/admin/manga/config/route.ts`](../src/app/api/admin/manga/config/route.ts): `GET` / `POST` cấu hình Manga theo truyện.
  - [`src/app/api/admin/manga/characters/route.ts`](../src/app/api/admin/manga/characters/route.ts): `GET`, `POST` (`action: "extract"` dùng LLM qua `resolveCloudProviderWithPool` hoặc `useLlm: false` 0-token; `action: "upsert"` thêm thủ công), `PATCH`, `DELETE`.

### 2.5. Giao diện Admin Manga Studio
- Thêm tab **`Manga Studio`** vào [`src/components/studio/StudioNovelTabs.tsx`](../src/components/studio/StudioNovelTabs.tsx).
- Server loader `loadStudioMangaWorkspaceData()` tại [`src/lib/studio-server.ts`](../src/lib/studio-server.ts) (kiểm tra `requireAdminSession()`).
- Trang [`/admin/studio/[slug]/manga`](../src/app/admin/studio/[slug]/manga/page.tsx) và [`StudioMangaWorkspace.tsx`](../src/components/studio/StudioMangaWorkspace.tsx) gồm 4 khu vực:
  1. **Hạ tầng Lưu trữ Ảnh:** Hiển thị trạng thái Vercel Blob & Cloudflare R2, nút **Kiểm tra Lưu trữ**.
  2. **Cấu hình Phong cách & Định dạng:** Preset nét vẽ đen trắng, chế độ màu, định dạng đọc, tùy chọn storage ưu tiên.
  3. **Character Visual Sheets:** Nút trích xuất từ Story Bible (AI / 0-token), chỉnh sửa prompt ngoại hình/trang phục, upload ảnh mẫu trực tiếp lên Blob/R2.
  4. **Danh sách Tập Manga:** Khung chờ sẵn sàng cho Giai đoạn 2 (Storyboard Adapter).

---

## 3. Kiểm chứng Kỹ thuật

- **Unit Tests (`tests/manga.test.ts` + toàn bộ suite):**
  - `npm.cmd test`: **135/135 tests pass** (**34 suites**, 0 fail).
- **Lint:**
  - `npm.cmd run lint`: **0 lỗi, 0 cảnh báo**.
- **Production Build & TypeScript:**
  - `npm.cmd run build`: Next.js 16.4.6 (Turbopack) biên dịch thành công, xác nhận các route `/admin/studio/[slug]/manga` và `/api/admin/manga/{storage,config,characters}` hoạt động hợp lệ.

---

## 4. Bước Tiếp theo (Giai đoạn 2)
Khi bạn sẵn sàng, Giai đoạn 2 sẽ triển khai **Chapter-to-Storyboard Adapter & Storyboard Editor** (chuyển thể 1 chương truyện chữ thành 12–24 panels tiếng Anh/Việt, chỉnh sửa/tách/gộp/đảo thứ tự khung trước khi sinh ảnh ở Giai đoạn 3).

