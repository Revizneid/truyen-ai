# Báo cáo Hoàn thiện Giai đoạn 5: Manga Studio — Local GPU Worker (ComfyUI), Flatten Export & Full-Color Mode

> **Ngày hoàn thành:** 2026-12-29  
> **Trạng thái:** Đã triển khai hoàn chỉnh và kiểm chứng kỹ thuật (`test`, `lint`, `build` đều pass).  
> **Tài liệu kế hoạch gốc:** [`docs/MANGA_STUDIO_PLAN.md`](./MANGA_STUDIO_PLAN.md)

---

## 1. Tổng quan Hạng mục Đã Triển khai

Giai đoạn 5 hoàn thiện 3 tính năng mở rộng cho sản xuất quy mô lớn và đa dạng phong cách:

1. **Local GPU ComfyUI Worker (`scripts/auto-manga.mjs`):** Poll job từ Vercel Control Plane bằng `FACTORY_WORKER_TOKEN`, chạy ComfyUI local (`http://127.0.0.1:8188`), upload ảnh sạch lên Vercel Blob / Cloudflare R2.
2. **Canvas Flatten Export (`src/lib/manga-export.ts`):** Gộp toàn bộ ảnh các khung tranh + bong bóng thoại tiếng Việt (lời thoại, suy nghĩ, dẫn truyện, SFX) thành 1 file PNG cuộn dọc duy nhất để tải về hoặc chia sẻ.
3. **Mở khóa Full-Color Mode (`color_mode = "full_color"`):** Hỗ trợ cả **Manga Đen Trắng** lẫn **Full-Color Webtoon / Manhwa** kèm bộ preset prompt chuyên biệt.

---

## 2. Chi tiết Các Thành phần Đã Xây dựng

### 2.1. Worker APIs & `scripts/auto-manga.mjs`
- **Repository (`src/lib/manga-repo.ts`):**
  - `claimPendingMangaPanelDb()`: Claim nguyên tử 1 khung `pending` bằng `FOR UPDATE OF p SKIP LOCKED`, chuyển `image_status = 'generating'`.
  - `getMangaPanelWithEpisodeDb()` & `refreshMangaEpisodeGenerationStatusDb()`: Cập nhật trạng thái tổng hợp của tập (`generating` → `qa_review` / `failed`).
- **Worker Routes (xác thực `isWorkerAuthenticated(req)` qua `FACTORY_WORKER_TOKEN`):**
  - [`src/app/api/worker/manga/claim/route.ts`](../src/app/api/worker/manga/claim/route.ts)
  - [`src/app/api/worker/manga/panels/[panelId]/submit/route.ts`](../src/app/api/worker/manga/panels/[panelId]/submit/route.ts) (nhận `multipart/form-data` hoặc `imageBase64`, upload lên `mediaStorage`)
  - [`src/app/api/worker/manga/panels/[panelId]/fail/route.ts`](../src/app/api/worker/manga/panels/[panelId]/fail/route.ts)
- **CLI Worker ([`scripts/auto-manga.mjs`](../scripts/auto-manga.mjs) & `package.json` `auto:manga`):**
  - Chạy `npm.cmd run auto:manga -- --watch` (hỗ trợ `--novel=`, `--comfy=`, `--checkpoint=`, `--workflow=` cho file workflow ComfyUI tùy chỉnh).

### 2.2. Flatten Export (HTML5 Canvas)
- [`src/lib/manga-export.ts`](../src/lib/manga-export.ts):
  - `wrapVietnameseText()` & `computeCanvasDimensions()` (helper thuần có unit test).
  - `exportEpisodeAsStitchedPng()`: Tải ảnh từng khung, vẽ viền khung và render bong bóng thoại tiếng Việt trực tiếp lên Canvas 2D, xuất ra file `.png` gộp.
- Tích hợp nút **`Xuất PNG gộp`** ngay trên thanh công cụ của [`MangaStoryboardEditor.tsx`](../src/components/studio/MangaStoryboardEditor.tsx).

### 2.3. Mở khóa Full-Color Webtoon / Manhwa
- Bổ sung `FULL_COLOR_ART_STYLE_PRESETS` trong [`src/types/manga.ts`](../src/types/manga.ts) (*Webtoon Hiện đại*, *Manhwa Huyền huyễn*, *Anime Điện ảnh*).
- Mở khóa lựa chọn `Full-Color Webtoon / Manhwa` và tự động đổi danh sách Preset theo `colorMode` tại [`StudioMangaWorkspace.tsx`](../src/components/studio/StudioMangaWorkspace.tsx).

---

## 3. Kiểm chứng Kỹ thuật

- **Unit Tests ([`tests/manga.test.ts`](../tests/manga.test.ts) + toàn bộ suite):**
  - `npm.cmd test`: **145/145 tests pass** (**38 suites**, 0 fail).
- **Lint:**
  - `npm.cmd run lint`: **0 lỗi, 0 cảnh báo**.
- **Production Build & TypeScript:**
  - `npm.cmd run build`: Next.js 16.4.6 (Turbopack) biên dịch thành công, xác nhận 3 worker routes `/api/worker/manga/{claim,panels/[panelId]/submit,panels/[panelId]/fail}` hoạt động hợp lệ.

