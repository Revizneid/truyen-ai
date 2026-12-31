# Phương án Nâng cấp Quy trình 3 Cửa Duyệt & Liền mạch Khung tranh Manga

> **Trạng thái:** Phương án kỹ thuật chờ duyệt  
> **Ngày lập:** 2026-12-31  
> **Mục tiêu:** Tách quy trình sản xuất thành **3 bước có người duyệt (3-Gate Human-in-the-Loop)** và áp dụng kỹ thuật **Panel-to-Panel Continuity** để các khung tranh nối tiếp nhau mượt mà trước khi tốn tài nguyên sinh ảnh.

---

## 1. Nghiên cứu Kỹ thuật & Repo Nền tảng

| Nguồn / Kỹ thuật | Giải pháp áp dụng vào Mộc Văn Manga Studio |
| :--- | :--- |
| **[zzVictorz/manye-storyboard-kit](https://github.com/zzVictorz/manye-storyboard-kit)** | **Tách State & 0-Token Linter:** Tách riêng *Fixed Character Traits* (trong Character Sheet) khỏi *Scene State* (`location`, `lighting`, `props`, `pose` thay đổi theo từng khung), và chạy **Storyboard Linter 0-token** kiểm tra tính liền mạch trước khi sinh ảnh. |
| **Scott McCloud (6 kiểu chuyển khung)** | Gắn nhãn chuyển cảnh cho từng nhịp (`action-to-action`, `subject-to-subject`, `moment-to-moment`, `aspect-to-aspect`, `scene-to-scene`) để ép AI giữ nguyên bối cảnh/ánh sáng nếu không phải `scene-to-scene`. |
| **Cấu trúc *Kishotenketsu* (起承転結) & *Nem* (ネーム)** | Chia tập thành 4 hồi nhịp (*Mở cảnh → Phát triển → Bước ngoặt → Dư âm*) giúp mạch truyện tự nhiên, tránh các khung bị rời rạc hoặc nhảy cóc. |

---

## 2. Quy trình 3 Cửa Duyệt (3-Gate Workflow)

```mermaid
flowchart LR
  CH["Chương truyện chữ"] -->|"Bước 1: Tạo Mạch truyện"| G1["Cửa 1: Story Beats Editor (Thêm/Sửa/Xóa/Đảo thứ tự)"]
  G1 -->|"Duyệt OK -> Bước 2"| PR["AI Visual Director (Đọc cả chuỗi Beats K-1 -> K -> K+1)"]
  PR -->|"0-token Continuity Linter"| G2["Cửa 2: Duyệt & Chỉnh Prompt + Góc máy + Lời thoại"]
  G2 -->|"Duyệt OK -> Bước 3"| IMG["Sinh ảnh (Cloud / ComfyUI Worker)"]
```

### Cửa 1: Dựng & Duyệt Mạch truyện (`beats_draft`)
- Khi bấm **Tạo Tập Manga (Bước 1: Mạch truyện)** tại `/admin/studio/[slug]/manga`, hệ thống **chỉ chạy LLM Bước 1** để sinh danh sách **Story Beats** (chưa sinh `visualPrompt` ảnh).
- Mỗi khung lưu thêm metadata mạch truyện:
  - `storyBeat`: Tình tiết cụ thể (1–2 câu tiếng Việt).
  - `transitionType`: Kiểu chuyển tiếp từ khung trước (`scene-to-scene` | `action-to-action` | `subject-to-subject` | `moment-to-moment` | `aspect-to-aspect`).
  - `sceneLocation`: Bối cảnh & ánh sáng (ví dụ: `"Thư phòng hoàng cung ban đêm, ánh nến vàng, ngoài trời mưa"`).
  - `bubblesJson`: Lời thoại / dẫn truyện dự kiến.
- **Thao tác của Biên tập viên:** Xem toàn bộ mạch truyện theo thứ tự, chỉnh sửa câu chữ, đổi `sceneLocation`, xóa khung thừa, chèn/tách khung thiếu, đảo thứ tự cho đến khi mạch truyện liền lạc.

### Cửa 2: Sinh & Duyệt Prompt Ảnh (`storyboard_draft`)
- Khi mạch truyện đã đạt, bấm nút **"Tạo Prompt Khung ảnh (Từ Mạch truyện đã duyệt)"**:
  - Server gửi **toàn bộ chuỗi Beats đã duyệt** (kèm `transitionType` và `sceneLocation` của khung `K-1` và `K`) cho LLM Visual Director.
  - **Quy tắc khóa liền mạch:** Nếu khung `K` không phải `scene-to-scene`, LLM bắt buộc giữ nguyên `environment` / ánh sáng / vị trí tương đối từ khung `K-1` và mô tả tiếp diễn hành động (`Action-to-Action`) hoặc phản ứng (`Subject-to-Subject`).
  - Chạy **0-token Storyboard Linter (`lintMangaStoryboard`)** cảnh báo ngay trên UI nếu có:
    - 3+ khung liên tiếp trùng góc máy `medium`.
    - Khung thiếu `visualPrompt` hoặc `visualPrompt` quá dài (>35 từ dễ tràn 77 token SD 1.5).
    - Khung chuyển cảnh `action-to-action` nhưng bị đổi bối cảnh đột ngột.

### Cửa 3: Sinh Ảnh (`generating` → `qa_review` → `published`)
- Chỉ khi bạn duyệt xong Prompt ở Cửa 2 mới bấm **"Sinh ảnh Đen trắng / Màu"** (tránh tốn GPU/quota cho các khung bị sai mạch truyện).
- Nút **Sinh ảnh** sẽ hiển thị cảnh báo nhẹ nếu chưa tạo Prompt hoặc Linter còn lỗi nghiêm trọng.

---

## 3. Thay đổi Kỹ thuật Dự kiến
1. **Database & Types (`src/types/manga.ts`, `src/lib/db.ts`, `src/lib/manga-repo.ts`):**
   - Thêm trạng thái `beats_draft` vào `MangaEpisodeStatus`.
   - Thêm `transition_type` và `scene_location` trên `manga_panels` (`ALTER TABLE ... ADD COLUMN IF NOT EXISTS`).
2. **Adapter & Linter (`src/lib/manga-adapter.ts`, `src/lib/manga-linter.ts`):**
   - Nâng cấp `buildNarrativeBreakdownPrompt()` sinh `storyBeat`, `transitionType`, `sceneLocation`, `characterIds`, `bubbles` theo cấu trúc *Kishotenketsu* + *Scott McCloud*.
   - Thêm `buildBatchPromptsFromApprovedBeatsPrompt()` để sinh `visualPrompt` đồng bộ cho cả chuỗi Beats đã duyệt.
   - Thêm `lintMangaStoryboard()` (0-token) kiểm tra độ liền mạch & độ dài prompt trước khi vẽ.
3. **API & UI (`episodes/route.ts`, `episodes/[id]/generate-prompts/route.ts`, `MangaStoryboardEditor.tsx`):**
   - Thêm thanh **3 Bước (1. Mạch truyện → 2. Prompt ảnh → 3. Sinh ảnh)** trực quan trên đầu `MangaStoryboardEditor.tsx`, kèm thẻ cảnh báo Linter 0-token và bộ chỉnh `Kiểu chuyển cảnh` + `Bối cảnh chung` trên mỗi khung.

