# Báo cáo Hoàn thiện Giai đoạn 2: Manga Studio — Chapter-to-Storyboard Adapter & Storyboard Editor

> **Ngày hoàn thành:** 2026-12-29  
> **Trạng thái:** Đã triển khai hoàn chỉnh và kiểm chứng kỹ thuật (`test`, `lint`, `build` đều pass).  
> **Tài liệu kế hoạch gốc:** [`docs/MANGA_STUDIO_PLAN.md`](./MANGA_STUDIO_PLAN.md)

---

## 1. Tổng quan Hạng mục Đã Triển khai

Giai đoạn 2 hoàn thiện cầu nối từ **Truyện chữ + Beat Sheet + Character Visual Sheets** sang **Kịch bản phân khung Manga (Storyboard)** có thể biên tập chi tiết trước khi bước vào giai đoạn sinh ảnh (Giai đoạn 3):

```mermaid
flowchart LR
  CH["Chương truyện chữ (1–3 chương) + Beat Sheet"] -->|"buildMangaStoryboardPrompt()"| LLM["Writer LLM / Nháp 0-token"]
  LLM -->|"parseMangaStoryboardOutput()"| DB["manga_episodes + manga_panels"]
  DB -->|"Chỉnh sửa, tách/gộp, đảo thứ tự"| ED["MangaStoryboardEditor (/manga/[episodeId])"]
  ED -->|"PATCH /api/admin/manga/episodes/[id]"| DB
```

---

## 2. Chi tiết Các Thành phần Đã Xây dựng

### 2.1. Storyboard Adapter (`src/lib/manga-adapter.ts`)
- **`buildMangaStoryboardPrompt()`:** Đóng gói văn bản chương truyện chữ (tối đa 3 chương/tập), Beat Sheet (`chapterRole`, `tensionScore`, `sceneBeats`) và danh sách `Character Visual Sheets` thành prompt phân khung `12–24` panels. Yêu cầu `visualPrompt` viết bằng tiếng Anh (tuyệt đối không chứa chữ/bong bóng thoại) và `bubbles` viết bằng tiếng Việt súc tích.
- **`parseMangaStoryboardOutput()`:** Làm sạch markdown fence, chuẩn hóa `layoutType` (`full` | `wide` | `half` | `tall` | `splash`), `cameraAngle`, `aspectRatio`, lọc `characterIds` hợp lệ và clamp tọa độ bong bóng thoại (`x`, `y`, `w`, `h`).
- **`buildFallbackStoryboard()`:** Chế độ tạo nháp **0-token** chia đoạn văn thành các khung cơ bản khi chưa gọi LLM.

### 2.2. Mở rộng Repository (`src/lib/manga-repo.ts`)
- `getMangaEpisodeWithPanelsDb()`: Lấy chi tiết tập Manga kèm danh sách `manga_panels` sắp theo `panel_order`.
- `createMangaEpisodeWithPanelsDb()`: Tạo tập Manga mới + toàn bộ `manga_panels` trong một transaction (`sql.begin`), tự động tăng `episode_number`.
- `saveMangaStoryboardDb()`: Lưu nguyên tử toàn bộ thay đổi từ Storyboard Editor (cập nhật tiêu đề, thêm/xóa/tách/đảo thứ tự khung, giữ nguyên `image_url`/`image_status` của các khung đã có).
- `deleteMangaEpisodeDb()`: Xóa tập Manga (cascade xóa panels).

### 2.3. API Quản trị Episodes
- [`src/app/api/admin/manga/episodes/route.ts`](../src/app/api/admin/manga/episodes/route.ts):
  - `GET`: Danh sách tập Manga theo `novelSlug`.
  - `POST`: Chuyển thể khoảng chương (`chapterFrom..chapterTo`, giới hạn tối đa 3 chương/lần) bằng LLM qua `resolveCloudProviderWithPool` (`taskType: "manga_storyboard"`) hoặc chế độ `useLlm: false` (0-token).
  - `DELETE`: Xóa tập Manga.
- [`src/app/api/admin/manga/episodes/[id]/route.ts`](../src/app/api/admin/manga/episodes/[id]/route.ts):
  - `GET`: Lấy tập + panels.
  - `PATCH`: Lưu Storyboard đã chỉnh sửa.

### 2.4. Giao diện Storyboard Editor & Tích hợp Workspace
- **Workspace ([`StudioMangaWorkspace.tsx`](../src/components/studio/StudioMangaWorkspace.tsx)):** Bổ sung form chọn khoảng chương (`Từ chương` → `Đến chương`), `Số khung mục tiêu`, nút **Chuyển thể AI** / **Nháp 0-token**, và danh sách tập Manga kèm nút **Mở Storyboard Editor**.
- **Storyboard Editor ([`/admin/studio/[slug]/manga/[episodeId]`](../src/app/admin/studio/[slug]/manga/[episodeId]/page.tsx) & [`MangaStoryboardEditor.tsx`](../src/components/studio/MangaStoryboardEditor.tsx)):**
  - **Cột trái:** Hiển thị truyện chữ gốc của các chương nguồn + danh sách Character Visual Sheets để đối chiếu.
  - **Cột phải:** Biên tập từng khung tranh (Lên/Xuống, Tách đôi khung, Chèn khung mới, Xóa khung, chọn `layoutType`, `cameraAngle`, `aspectRatio`, sửa `visualPrompt` tiếng Anh, gắn thẻ nhân vật `characterIds`, thêm/sửa/xóa bong bóng thoại `speech`/`thought`/`narration`/`sfx` tiếng Việt).
  - Tích hợp `loadStudioMangaEpisodeData()` trong [`src/lib/studio-server.ts`](../src/lib/studio-server.ts) với `requireAdminSession()`.

---

## 3. Kiểm chứng Kỹ thuật

- **Unit Tests ([`tests/manga.test.ts`](../tests/manga.test.ts) + toàn bộ suite):**
  - `npm.cmd test`: **138/138 tests pass** (**35 suites**, 0 fail).
- **Lint:**
  - `npm.cmd run lint`: **0 lỗi, 0 cảnh báo**.
- **Production Build & TypeScript:**
  - `npm.cmd run build`: Next.js 16.4.6 (Turbopack) biên dịch thành công, xác nhận các route `/admin/studio/[slug]/manga/[episodeId]` và `/api/admin/manga/episodes(/[id])` hợp lệ.

---

## 4. Bước Tiếp theo (Giai đoạn 3)
Khi bạn sẵn sàng, Giai đoạn 3 sẽ triển khai **Pipeline Sinh ảnh Đen trắng & Manga Workbench (SVG Bubble Overlay Editor)** — cho phép sinh ảnh từng khung hoặc toàn tập lên Vercel Blob / Cloudflare R2 và kéo-thả bong bóng thoại trực quan trên ảnh.

