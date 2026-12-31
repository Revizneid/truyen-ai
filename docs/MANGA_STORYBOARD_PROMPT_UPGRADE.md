# Nghiên cứu & Giải pháp Nâng cấp Chất lượng Storyboard & Prompt Sinh ảnh Manga

> **Ngày lập:** 2026-12-31  
> **Vấn đề cần giải quyết:** (1) Ảnh sinh ra bị thiên về "chân dung nhân vật" thay vì dựng cảnh theo cốt truyện; (2) Storyboard chưa thể hiện rõ mạch truyện từ từng đoạn chương sang từng khung; (3) Prompt chi tiết chưa tối ưu cho model vẽ (đặc biệt là `AnythingV5` / SD 1.5 và Flux).

---

## 1. Tại sao hiện tại Khung ảnh chỉ ra "Tạo hình Nhân vật" & Prompt chưa khớp cảnh?

Qua rà soát code hiện tại tại [`src/lib/manga-context.ts`](../src/lib/manga-context.ts) và [`src/lib/manga-adapter.ts`](../src/lib/manga-adapter.ts), có **3 nguyên nhân gốc rễ**:

### 1.1. Lỗi tràn giới hạn 77 Token của CLIP (SD 1.5 / `AnythingV5`)
Hiện tại `buildMangaPanelImagePrompt()` đang ghép theo thứ tự:
`[Style & Color Lock (~25 tokens)] → [Full Character Appearance + Outfit (~45–70 tokens)] → [Ref Directive] → [Framing] → [Scene & Action]`
- Với **SD 1.5 (`AnythingV5`)**, bộ mã hóa CLIP chỉ đọc tối đa **77 token đầu tiên**. Khi đưa toàn bộ mô tả ngoại hình + quần áo của 1–2 nhân vật lên trước `Scene & Action`, phần hành động & bối cảnh của câu chuyện bị đẩy ra sau token 77 (bị cắt bỏ hoặc trọng số gần như bằng 0). Kết quả là AI chỉ vẽ mỗi chân dung nhân vật đứng im.
- Với các model anime huấn luyện trên Danbooru (`AnythingV5`), mô tả văn xuôi dài dòng kèm tên tiếng Việt (`[Tuệ Minh: ...]`) càng làm model bị "Portrait Bias" (luôn đóng khung cận/trung cảnh vào mặt nhân vật).

### 1.2. Storyboard Adapter đi thẳng 1 bước từ Văn xuôi → JSON Panel
Hiện tại `buildMangaStoryboardPrompt()` ép LLM đọc tới 24.000 ký tự truyện chữ và nhảy thẳng ra mảng JSON khung tranh trong 1 lượt. Khi làm gộp như vậy:
- LLM hay tóm tắt chung chung ("nhân vật A nói chuyện với B") thay vì **đạo diễn hình ảnh** (chia nhịp: *Thiết lập bối cảnh → Hành động → Phản ứng biểu cảm → Cận cảnh vật chứng/tay/mắt → Cao trào*).
- Trên **Storyboard Editor**, mỗi panel chưa lưu trường `storyBeat` (đoạn/tình tiết gốc của chương đang chuyển thể), nên người biên tập khó đối chiếu xem khung #K đang kể đoạn nào của chương.

### 1.3. Chưa tách Prompt theo kiến trúc Model (`SD 1.5 / Danbooru` vs `Flux / Gemini`)
- `Flux` và `Gemini` hiểu tốt câu tiếng Anh tự nhiên mô tả quan hệ không gian.
- `AnythingV5` (SD 1.5) lại hiểu tốt nhất **tag ngắn gọn theo thứ tự ưu tiên**: `[Framing & Composition] → [Action & Environment] → [Concise Character Tags] → [Style Tags]`, đồng thời hỗ trợ trọng số `(tag:1.1)` và **Negative Prompt** chuẩn (`close-up portrait` bị đẩy vào negative khi đang vẽ `wide shot`).

---

## 2. Nghiên cứu Repo & Kỹ thuật Chuẩn từ Cộng đồng GitHub

| Repo / Giải pháp | Kỹ thuật cốt lõi nên áp dụng |
| :--- | :--- |
| **[lhfer/codex-novel-to-comic-studio](https://github.com/lhfer/codex-novel-to-comic-studio)** | **Pipeline 2 bước cho Storyboard:** Bước 1 trích xuất *Scene Breakdown* (các cảnh/nhịp truyện từ chương chữ), Bước 2 mới viết *Shot-by-Shot Director Brief* (góc máy, bố cục tiền cảnh/hậu cảnh, hành động, lời thoại). |
| **[AbdelrahmanMostafa12/comic_book_project](https://github.com/AbdelrahmanMostafa12/comic_book_project)** | Ép schema mỗi panel phải tách riêng 3 trường: `shot_type`, `character_actions`, `environment_details` trước khi lắp thành prompt vẽ. |
| **[victorhuangwq/story-to-manga](https://github.com/victorhuangwq/story-to-manga)** | Chia chương thành các đoạn cảnh (scene chunks) rõ ràng để đảm bảo 100% tình tiết chương được chuyển thể, không bị bỏ sót giữa chương. |
| **Kỹ thuật cân bằng SD 1.5 (Character vs Scene Weight)** | **Đảo thứ tự ưu tiên:** Đưa `[Camera & Composition] + [Action & Environment]` lên **đầu prompt**, sau đó mới đến `[Character Compact Tags (trọng số 0.9–1.0)]` và `[Style Tags]` — giúp AI dựng xong sân khấu và hành động trước khi đặt nhân vật vào cảnh. |

---

## 3. Phương án Triển khai Đề xuất (4 Điểm Nâng cấp Trực tiếp)

### Nâng cấp 1: Pipeline Storyboard 2 Giai đoạn (Dựng Story trước, Tạo Prompt sau)
Trong [`src/lib/manga-adapter.ts`](../src/lib/manga-adapter.ts) và [`src/app/api/admin/manga/episodes/route.ts`](../src/app/api/admin/manga/episodes/route.ts):
1. **Bước 1 — Narrative Scene Breakdown (LLM Utility):** Đọc toàn bộ chương chữ → chia thành `N` tình tiết/cảnh nối tiếp nhau (`storyBeat`: cảnh nào, ở đâu, ai làm gì, cao trào gì).
2. **Bước 2 — Visual Director & Prompt Builder (LLM Writer):** Từ danh sách `storyBeat` đó, dựng từng khung tranh với đủ:
   - `storyBeat`: Tóm tắt tình tiết tiếng Việt của khung (hiển thị ngay trên thẻ Khung trong **Storyboard Editor** để bạn đối chiếu mạch truyện).
   - `sceneAction`: Hành động + tương tác vật thể/bối cảnh (tiếng Anh ngắn gọn).
   - `environment`: Bối cảnh không gian, ánh sáng, thời tiết (tiếng Anh ngắn gọn).
   - `visualPrompt`: Tự động tổng hợp chuẩn xác từ `sceneAction + environment`, không bị chung chung.
   - Quy tắc đa dạng góc máy (cấm 3 khung liên tiếp trùng góc `medium`, bắt buộc xen kẽ `wide_establishing`, `close_up`, `over_the_shoulder`, `low_angle`).

### Nâng cấp 2: Tái cấu trúc Prompt Sinh ảnh Chống tràn 77 Token (`src/lib/manga-context.ts`)
Đảo lại thứ tự dựng prompt theo chuẩn **Composition-First**:
1. **Vị trí 1 (Token 1–20): Framing & Action + Environment**  
   Ví dụ: `wide establishing shot, ancient palace courtyard at night, heavy rain, glowing lanterns, 2characters facing each other`
2. **Vị trí 2 (Token 21–50): Compact Character Visual Tags (đã rút gọn bỏ tên tiếng Việt, giữ đặc điểm nhận diện cốt lõi: tóc, mắt, màu áo)**  
   Ví dụ: `young emperor in black-and-gold dragon robe, young woman in dark cloak`
3. **Vị trí 3 (Token 51–70): Style & Color Lock ngắn gọn**  
   - Monochrome: `monochrome manga, black ink lineart, screentone, no text`
   - Full-color: `full-color webtoon, vibrant colors, cel shading, no text`

### Nâng cấp 3: Tối ưu Negative Prompt Động cho `auto-manga.mjs` (SD 1.5 / `AnythingV5`)
- Khi `cameraAngle` là `wide_establishing` hoặc `layoutType` là `wide`/`full`, tự động thêm `close-up, headshot, portrait, cropped` vào **Negative Prompt** của ComfyUI để ép `AnythingV5` không được tự ý phóng to thành ảnh chân dung.
- Hỗ trợ chuyển đổi nhanh chế độ prompt ngắn (`compactTags` cho `SD 1.5 / AnythingV5`) vs prompt đầy đủ (cho `Flux / Gemini`).

### Nâng cấp 4: Nâng cấp Giao diện Storyboard Editor (`MangaStoryboardEditor.tsx`)
- Hiển thị **`Mạch truyện (Story Beat)`** ngay đầu mỗi thẻ Khung để bạn đọc lướt toàn tập như một kịch bản phân cảnh thực thụ.
- Thêm nút **"Tạo lại Prompt từ Story Beat"** cho từng khung (khi bạn sửa nội dung `Story Beat` hoặc đổi góc máy, AI/helper tự viết lại `visualPrompt` khớp với cảnh đó).

