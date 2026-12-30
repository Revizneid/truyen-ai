# Phương án Nâng cấp: Master Character Reference Sheet, Nhất quán Tạo hình & Sửa lỗi Ảnh Màu

> **Trạng thái:** Phương án kỹ thuật chờ duyệt (Research & Proposal)  
> **Ngày lập:** 2026-12-30  
> **Phạm vi:** Giải quyết triệt để 3 vấn đề: (1) Tạo Character Reference Sheet đa góc + đa biểu cảm + trang phục/phụ kiện; (2) Nâng cấp Prompt & quy trình khóa nhất quán nhân vật; (3) Sửa triệt để lỗi bật chế độ màu (`full_color`) nhưng vẫn sinh ảnh trắng đen.

---

## 1. Phân tích Nguyên nhân Gốc rễ (Từ Codebase & Nghiên cứu Repo)

### 1.1. Tại sao bật chế độ Màu (`full_color`) vẫn ra ảnh Trắng đen?
Qua rà soát [`src/lib/manga-context.ts`](../src/lib/manga-context.ts), [`src/lib/manga-characters.ts`](../src/lib/manga-characters.ts), [`src/lib/manga-image-provider.ts`](../src/lib/manga-image-provider.ts) và [`src/components/studio/StudioMangaWorkspace.tsx`](../src/components/studio/StudioMangaWorkspace.tsx), có **3 lỗi chồng chéo**:
1. **Xung đột thứ tự từ khóa trong Prompt:** Trong `buildMangaPanelImagePrompt()` và `buildCharacterSheetImagePrompt()`, `config.artStylePrompt` được đặt **trước** `colorDirective`. Khi người dùng đổi `colorMode` từ `monochrome` → `full_color` nhưng `artStylePrompt` vẫn giữ chuỗi mặc định `"monochrome japanese manga style, crisp black ink lineart, screentone halftone shading..."`, model Flux/Gemini đọc thấy `"monochrome"` ngay 10 token đầu tiên nên vẫn vẽ trắng đen.
2. **UI không tự đồng bộ Preset khi đổi `colorMode`:** Trên `StudioMangaWorkspace.tsx`, khi chuyển dropdown **Chế độ màu** sang `Full-Color Webtoon / Manhwa`, ô `Art Style Prompt` không tự động chuyển sang preset màu tương ứng.
3. **Fallback `8007` hardcode trắng đen:** Nhánh retry khi gặp lỗi `8007` trong `CloudflareWorkersAiImageProvider` đang hardcode chuỗi `"monochrome japanese manga..."` bất kể `colorMode`.

### 1.2. Tại sao ảnh nhân vật chỉ có 1 góc mặt và chưa nhất quán giữa các khung?
Qua đối chiếu với kỹ thuật từ các repo mã nguồn mở (`konka0812/novel-to-manga-skill`, `Yutarop/comic-generator`) và ảnh mẫu **Character Reference Sheet** bạn cung cấp:
1. **Prompt tạo hình hiện tại quá hẹp:** `buildCharacterSheetImagePrompt()` chỉ yêu cầu `"head and shoulders clearly visible, front three-quarter view"`, nên không tạo được **Turnaround đa góc + lưới biểu cảm + tách lớp trang phục/phụ kiện**.
2. **Thiếu quy tắc Verbatim Descriptor:** Mô tả nhân vật hiện tại chưa ép độ chi tiết khóa cứng (tuổi, vóc dáng, cấu trúc mặt, màu mắt, kiểu/màu tóc, dấu ấn riêng, chất liệu & màu trang phục, phụ kiện đặc trưng).
3. **Storyboard Adapter tự biến tấu trang phục:** `manga-adapter.ts` chưa được nhắc khóa trang phục mặc định của nhân vật từ Character Sheet, nên các khung sau dễ bị đổi áo/kiểu tóc.

---

## 2. Phương án Kỹ thuật Chi tiết

### Hạng mục 1: Master Character Reference Sheet (Đa góc, Biểu cảm & Trang phục/Phụ kiện)
1. **Nâng cấp `buildCharacterSheetImagePrompt()` (`src/lib/manga-characters.ts`):**
   - Hỗ trợ cấu trúc **3 tầng** tương tự ảnh mẫu *Mara Velez*:
     - **Hàng trên (Turnaround):** `4 full-body views side by side at the same scale on a clean neutral light-gray/white background (front view, three-quarter view, side profile, back view)`.
     - **Hàng giữa (Face Studies & Expressions):** `close-up front face and 3/4 face portrait + horizontal grid of 6 distinct facial expressions (neutral, smiling, angry, surprised, sad, focused)`.
     - **Hàng dưới (Wardrobe & Accessories):** `isolated outfit pieces and key signature accessories laid out cleanly`.
   - Áp dụng `stripConflictingColorTerms()` để sheet tuân thủ đúng `monochrome` hoặc `full_color`.
   - Sinh ở tỷ lệ widescreen **`16:9`** (đối với Gemini / Pollinations / ComfyUI) và hiển thị thumbnail tỉ lệ `16:9` kèm **Modal phóng to xem chi tiết** trên `StudioMangaWorkspace.tsx`.
2. **Nâng cấp trích xuất `appearancePrompt` & `outfitPrompt`:**
   - Mở rộng thêm trường `accessories` / `wardrobeDetails` gộp vào `outfitPrompt` theo chuẩn **Verbatim 25–45 từ tiếng Anh** (màu mắt, kiểu tóc, vết sẹo/nốt ruồi, chất liệu & màu từng món đồ + phụ kiện đi kèm).

### Hạng mục 2: Nâng cấp Pipeline Prompt Khóa Nhất quán Nhân vật
Áp dụng 4 kỹ thuật đã kiểm chứng từ `novel-to-manga-skill` & `Yutarop/comic-generator`:
1. **Đưa Color Lock & Style Anchor lên vị trí Token 1–20:**
   - Thứ tự cố định: `[1. Color Lock] → [2. Art Style Anchor] → [3. Verbatim Character Anchors] → [4. Reference Sheet Directive] → [5. Camera & Composition] → [6. Scene & Action] → [7. Clean Artwork Guard]`.
2. **Khóa Verbatim trong Storyboard Adapter (`src/lib/manga-adapter.ts`):**
   - Bơm thêm `outfitPrompt` của từng nhân vật vào prompt của Storyboard LLM kèm quy tắc: *Không tự ý thay đổi kiểu tóc, màu mắt hay trang phục mặc định của nhân vật trong `visualPrompt` trừ khi kịch bản chương có cảnh thay đồ rõ ràng.*
3. **Truyền Reference Sheet Multimodal & Guard:**
   - Với `gemini-image` và `comfyui-worker`, tự động đính kèm ảnh `referenceImageUrl` (Master Sheet) của đúng nhân vật trong khung (`resolvePanelCharacters`) với chỉ thị bám sát cấu trúc khuôn mặt, kiểu tóc và trang phục trong sheet.
   - Với `cloudflare-workers-ai` (text-to-image Flux), dùng **Verbatim Character Lock** đặt ngay đầu prompt sau Color/Style Lock để tối đa độ bám dính token.

### Hạng mục 3: Sửa Triệt để Lỗi Ảnh Màu (`full_color`)
1. **Hàm lọc xung đột màu `resolveColorAndStylePrompt()` (`src/lib/manga-context.ts`):**
   - Nếu `colorMode === "full_color"`:
     - Loại bỏ tự động mọi từ khóa trắng đen còn sót trong `artStylePrompt` (`monochrome`, `black and white`, `screentone`, `halftone`, `no color`, `sumi-e`, `ink wash`, `grayscale`).
     - Đặt tiền tố **`full color webtoon illustration, vibrant rich colors, colored lighting, full-color digital painting`** lên vị trí đầu tiên của prompt.
   - Nếu `colorMode === "monochrome"`:
     - Loại bỏ các từ khóa màu (`full color`, `vibrant colors`, `colorful`, `cel shading color`) và đặt **`monochrome black and white manga, crisp black ink lineart, screentone halftone shading, NO color`**.
2. **Tự động đồng bộ Preset trên UI (`StudioMangaWorkspace.tsx`):**
   - Khi đổi dropdown `Chế độ màu` sang `full_color` (hoặc `monochrome`), nếu `artStylePrompt` hiện tại thuộc preset của chế độ cũ hoặc chứa từ khóa đối nghịch, UI tự động chuyển sang preset mặc định của chế độ mới và nhắc nhẹ bấm **Lưu cấu hình**.
3. **Sửa fallback `8007` (`src/lib/manga-image-provider.ts`):**
   - Truyền `colorMode` vào `MangaImageGenInput` để cả fallback prompt (khi gặp `8007`) cũng sinh đúng ảnh màu nếu đang ở chế độ `full_color`.

---

## 3. Danh sách File Dự kiến Thay đổi
1. `src/lib/manga-context.ts` — Thêm `stripConflictingColorTerms()`, `resolveColorAndStylePrompt()`, sắp xếp lại thứ tự trọng số prompt.
2. `src/lib/manga-characters.ts` — Nâng cấp `buildCharacterSheetImagePrompt()` thành Master Character Reference Sheet (Turnaround + Expressions + Wardrobe) và nâng cấp prompt trích xuất Verbatim.
3. `src/lib/manga-adapter.ts` — Bơm `outfitPrompt` và quy tắc giữ nguyên tạo hình vào Storyboard LLM.
4. `src/lib/manga-image-provider.ts` — Truyền `colorMode` vào `MangaImageGenInput` và sửa fallback prompt `8007`.
5. `src/app/api/admin/manga/characters/generate/route.ts` & `episodes/[id]/generate/route.ts` — Truyền `colorMode` (và `aspectRatio: "16:9"` cho Character Sheet).
6. `src/components/studio/StudioMangaWorkspace.tsx` — Tự động đổi `artStylePrompt` khi đổi `colorMode`, hiển thị ảnh Reference Sheet `16:9` kèm modal phóng to xem chi tiết.
7. `tests/manga.test.ts` — Bổ sung unit tests cho `resolveColorAndStylePrompt()`, `buildCharacterSheetImagePrompt()` (full sheet + full_color), và kiểm chứng không còn từ khóa `monochrome` khi `colorMode === "full_color"`.

