# Báo cáo Hoàn thiện Giai đoạn 3: Manga Studio — Pipeline Sinh ảnh Đen trắng & Manga Workbench

> **Ngày hoàn thành:** 2026-12-29  
> **Trạng thái:** Đã triển khai hoàn chỉnh và kiểm chứng kỹ thuật (`test`, `lint`, `build` đều pass).  
> **Tài liệu kế hoạch gốc:** [`docs/MANGA_STUDIO_PLAN.md`](./MANGA_STUDIO_PLAN.md)

---

## 1. Tổng quan Hạng mục Đã Triển khai

Giai đoạn 3 hoàn thiện luồng sản xuất ảnh Manga đen trắng sạch (không chữ) từ Storyboard, lưu trữ lên Vercel Blob / Cloudflare R2 và biên tập bong bóng thoại tiếng Việt trực quan bằng SVG/HTML Overlay:

```mermaid
flowchart LR
  SB["Storyboard Panel"] -->|"buildMangaPanelImagePrompt()"| VCP["Visual Context Packer (Style + Char Sheets)"]
  VCP -->|"GeminiMangaImageProvider (Key Pool)"| IMG["Clean Monochrome Artwork"]
  IMG -->|"mediaStorage.uploadImage()"| STR["Vercel Blob / Cloudflare R2"]
  STR -->|"imageUrl"| WB["MangaBubbleOverlay (SVG/HTML Drag & Drop)"]
  WB -->|"POST /publish"| PUB["Published Episode"]
```

---

## 2. Chi tiết Các Thành phần Đã Xây dựng

### 2.1. Visual Context Packer (`src/lib/manga-context.ts`)
- **`buildMangaPanelImagePrompt()`:** Ghép 4 lớp prompt:
  1. **Style Anchor:** Cố định nét mực đen trắng (`monochrome black and white manga panel, crisp black ink lineart, screentone halftone shading, NO color`) theo `artStylePrompt` của truyện.
  2. **Camera & Composition:** Ánh xạ `cameraAngle` sang mô tả góc máy tiếng Anh (`mapCameraAngleToPrompt()`).
  3. **Character Visual Anchors:** Chỉ bơm `appearancePrompt` + `outfitPrompt` của đúng các nhân vật có mặt trong `panel.characterIds`.
  4. **No-Text Guard:** Ép model chỉ sinh ảnh sạch, không vẽ chữ, bong bóng thoại hay watermark.
- **`collectCharacterReferenceUrls()`:** Thu thập tối đa 3 ảnh tham chiếu (`referenceImageUrl`) của nhân vật xuất hiện trong khung để gửi kèm multimodal cho model vẽ.

### 2.2. Hybrid Image Provider (`src/lib/manga-image-provider.ts`)
- **`GeminiMangaImageProvider`:**
  - Tái sử dụng `getCandidatePoolKeys("gemini", model)` từ `key-pool-repo.ts` (và fallback sang `GEMINI_API_KEY`) để xoay vòng key khi gặp lỗi quota/auth.
  - Gửi kèm ảnh tham chiếu nhân vật dạng `inlineData` (nếu có) cùng `responseModalities: ["IMAGE"]`.
  - Ghi nhận telemetry đầy đủ vào `ai_usage_logs` (`taskType = "manga_panel"`) qua `recordKeySuccess` / `recordKeyFailure` / `recordAiUsageLogDb`.

### 2.3. API Sinh ảnh & Xuất bản
- [`src/app/api/admin/manga/episodes/[id]/generate/route.ts`](../src/app/api/admin/manga/episodes/[id]/generate/route.ts):
  - Hỗ trợ vẽ lại **1 khung đơn lẻ** (`panelId`) hoặc chạy **batch an toàn theo giới hạn Vercel** (`batchSize`, trả về `remainingPending` để UI lặp tiếp kèm progress live).
  - Tự động upload ảnh lên `Vercel Blob` (ưu tiên) hoặc `Cloudflare R2`, cập nhật `manga_panels` (`image_url`, `storage_provider`, `image_status`, `error_message`) và trạng thái tập (`generating` → `qa_review` / `failed`).
- [`src/app/api/admin/manga/episodes/[id]/publish/route.ts`](../src/app/api/admin/manga/episodes/[id]/publish/route.ts):
  - Chuyển trạng thái tập Manga giữa `storyboard_draft`, `qa_review` và `published` (kèm `publishAt`).

### 2.4. SVG Bubble Overlay & Manga Workbench
- **Interactive Bubble Canvas ([`MangaBubbleOverlay.tsx`](../src/components/studio/MangaBubbleOverlay.tsx)):**
  - Render 4 loại bong bóng: `speech` (kèm đuôi SVG 6 hướng), `thought` (viền đứt khúc), `narration` (hộp vuông dẫn truyện), `sfx` (chữ tượng thanh nghiêng viền trắng).
  - Hỗ trợ **kéo thả vị trí `(x, y)` bằng con trỏ** trực tiếp trên khung tranh theo tỷ lệ phần trăm `%` (tương thích mọi kích thước màn hình).
- **Nâng cấp [`MangaStoryboardEditor.tsx`](../src/components/studio/MangaStoryboardEditor.tsx):**
  - Chuyển đổi qua lại giữa chế độ **`Storyboard`** và **`Workbench`**.
  - Nút **Sinh ảnh Đen trắng** (chạy tuần tự từng khung có progress `done/total`), nút **Vẽ lại** riêng từng khung, bộ chỉnh bong bóng đang chọn (`type`, `tailDirection`, `text`, `w`, `h`, `fontSize`) và nút **Xuất bản**.

---

## 3. Kiểm chứng Kỹ thuật

- **Unit Tests ([`tests/manga.test.ts`](../tests/manga.test.ts) + toàn bộ suite):**
  - `npm.cmd test`: **140/140 tests pass** (**36 suites**, 0 fail).
- **Lint:**
  - `npm.cmd run lint`: **0 lỗi, 0 cảnh báo**.
- **Production Build & TypeScript:**
  - `npm.cmd run build`: Next.js 16.4.6 (Turbopack) biên dịch thành công, xác nhận các route `/api/admin/manga/episodes/[id]/generate` và `/api/admin/manga/episodes/[id]/publish` hợp lệ.

---

## 4. Bước Tiếp theo (Giai đoạn 4)
Khi bạn sẵn sàng, Giai đoạn 4 sẽ triển khai **Public Manga Reader (`/truyen/[slug]/manga/[episode]`)** (hỗ trợ cả chế độ cuộn dọc Webtoon & đọc theo trang Manga) và gắn nút chuyển đổi **"Bản Truyện chữ" ↔ "Bản Manga"** trên trang chi tiết truyện.

