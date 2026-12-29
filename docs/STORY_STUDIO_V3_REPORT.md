# Báo cáo Tổng thể: Reference Pattern Corpus & Story Studio v3

> **Phạm vi hoàn thành:** Nâng cấp toàn diện chất lượng sáng tác của **Mộc Văn Studio** (Kiểm soát nhịp truyện, Chiều sâu nhân vật, Tuyến mạch chính–phụ, Kho mẫu tham khảo và Project Wizard v3), kèm sửa lỗi cập nhật trạng thái QA, chuẩn hóa văn phong độc giả và tính năng tải truyện công khai.

---

## 1. Kiến trúc Tổng thể Đã Triển khai

```mermaid
flowchart LR
  C["Kho Mẫu Cấu Trúc (/admin/studio/corpus)"] -->|"Chọn tối đa 4 Pattern Cards"| W["Project Wizard v3"]
  W -->|"Sinh Story Bible + Arc Roadmap"| B["Bible & Tuyến mạch (/bible)"]
  B -->|"Tâm lý NV + Plot Threads"| P["Kế hoạch & Pacing Waveform (/plan)"]
  P -->|"Beat Sheet + Tension + Role"| CP["Context Packer"]
  CP -->|"Ngữ cảnh cô đọng"| WR["Writer AI (Prose chuẩn Việt)"]
  WR -->|"Bản nháp"| QA["QA & Continuity Auditor"]
  QA -->|"Duyệt & Xuất bản"| PUB["Trang đọc & Tải (.html/.txt/.md)"]
```

---

## 2. Chi tiết 4 Giai đoạn Nâng cấp Story Studio v3

### Giai đoạn 1: Database Tham khảo Mẫu (`Reference Pattern Corpus`)
- **Cơ chế Distill-and-Discard:** Không lưu nguyên văn dài có bản quyền trong database; chỉ chưng cất thành **Pattern Cards** cấu trúc thuộc 5 nhóm: `pacing_pattern`, `beat_template`, `character_archetype`, `world_motif`, `style_fingerprint`.
- **3 nguồn làm giàu dữ liệu:**
  1. **Tìm Top truyện & Review (AI):** Sử dụng LLM API hiện có để tổng hợp tác phẩm tiêu biểu theo thể loại và phân tích review độc giả về nhịp, nhân vật, văn phong, sau đó chưng cất thành Pattern Cards.
  2. **Nạp từ File (`.txt`/`.md`), Dán văn bản hoặc URL công khai.**
  3. **Bộ mẫu Built-in khởi tạo sẵn** (`BUILTIN_CORPUS_SEEDS` cho Tiên hiệp, Đô thị, Trinh thám, Lịch sử).
- **Thành phần chính:**
  - Schema: `reference_works`, `reference_patterns`, `story_bibles.reference_pattern_ids` ([`src/lib/db.ts`](../src/lib/db.ts))
  - Logic & Prompt: [`src/lib/reference-corpus.ts`](../src/lib/reference-corpus.ts), [`src/lib/reference-repo.ts`](../src/lib/reference-repo.ts)
  - API & UI: [`src/app/api/admin/factory/corpus/route.ts`](../src/app/api/admin/factory/corpus/route.ts), [`src/app/admin/studio/corpus/page.tsx`](../src/app/admin/studio/corpus/page.tsx), [`src/components/studio/StudioCorpusClient.tsx`](../src/components/studio/StudioCorpusClient.tsx)

### Giai đoạn 2: Chiều sâu Nhân vật & Tuyến mạch Chính–Phụ
- **Hồ sơ Tâm lý Nhân vật (`StructuredEntity`):** Mở rộng thêm `desire` (Mục tiêu), `flaw` (Điểm yếu/Chấp niệm), `secret` (Bí mật), `relationships` (Quan hệ & xung đột) tại [`src/types/novel.ts`](../src/types/novel.ts) và [`src/components/studio/StudioEntitiesCard.tsx`](../src/components/studio/StudioEntitiesCard.tsx).
- **Quản lý Tuyến mạch (`PlotThread`):** Hỗ trợ phân loại `main`, `subplot`, `character_arc`, `mystery` với các trạng thái `planted` → `active` → `climax` → `resolved` / `parked` tại [`src/components/studio/StudioPlotThreadsCard.tsx`](../src/components/studio/StudioPlotThreadsCard.tsx) và [`src/components/studio/StudioBibleWorkspace.tsx`](../src/components/studio/StudioBibleWorkspace.tsx).
- **Context Packer ([`src/lib/context-packer.ts`](../src/lib/context-packer.ts)):** Chỉ bơm tâm lý của đúng nhân vật tham gia cảnh và ưu tiên các tuyến mạch gắn với chương hiện tại.

### Giai đoạn 3: Kiểm soát Nhịp truyện & Pacing Waveform
- **Thuộc tính Nhịp trên từng Beat Sheet (`chapter_blueprints`):** Bổ sung `chapterRole` (`setup` | `escalation` | `twist` | `climax` | `aftermath`), `tensionScore` (`1–10`), `pacingMode` (`fast-action` | `balanced` | `slow-burn`), và `plotThreadIds`.
- **Phân tích Nhịp 0-token (`analyzePacingWaveform`):** Cảnh báo tự động khi có **4+ chương liên tiếp** căng thẳng `≥ 8/10` (bội thực cao trào), `≤ 3/10` (tụt nhịp kéo dài), hoặc tuyến truyện đang mở không xuất hiện trong 10 Beat Sheet gần nhất ([`src/lib/studio.ts`](../src/lib/studio.ts)).
- **Biểu đồ Pacing Waveform:** Hiển thị trực quan trên [`src/components/admin/StudioPlannerSection.tsx`](../src/components/admin/StudioPlannerSection.tsx), cho phép bấm vào từng cột chương để mở chỉnh Beat Sheet và điều chỉnh nhịp.

### Giai đoạn 4: Project Wizard v3 & Đồng bộ Continuity Auditor
- **Project Wizard v3:** Cho phép chọn tối đa 4 Pattern Cards từ Kho mẫu khi khởi tạo truyện mới; đề án và `reference_pattern_ids` được lưu trực tiếp vào `story_bibles` ([`src/lib/studio-repo.ts`](../src/lib/studio-repo.ts), [`src/app/api/admin/factory/wizard/route.ts`](../src/app/api/admin/factory/wizard/route.ts)).
- **Continuity Auditor ([`src/lib/continuity-auditor.ts`](../src/lib/continuity-auditor.ts)):** Bơm thêm `desire`, `flaw`, `secret`, `voiceNote` và `plotThreads` đang mở vào prompt rà soát để kiểm tra lệch tâm lý nhân vật (`character_ooc`) và mất cân bằng tuyến phụ (`subplot_imbalance`).

---

## 3. Các Cải tiến Kèm theo Trong Đợt
1. **Sửa lỗi cập nhật trạng thái QA ngay sau khi duyệt:** Đồng bộ state theo prop mới trong `StudioQueueWorkspace` & `StudioScheduleCard`, tắt cache khi fetch lại queue/schedule, và bổ sung `revalidatePath` cho layout/queue Studio trong `/api/admin/factory/jobs/[id]/draft`.
2. **Nâng cấp văn phong theo phản hồi độc giả:** Siết prompt Writer tránh từ hiện đại/tiếng Anh lạc quẻ, ưu tiên câu ngắn gọn và thay từ nối thừa (`rồi`, `và`, `sau đó`) bằng dấu phẩy; bổ sung 2 rule 0-token (`foreign-or-modern`, `long-connector-sentence`) trong [`src/lib/prose-linter.ts`](../src/lib/prose-linter.ts).
3. **Tải truyện công khai (`.html` / `.txt` / `.md`):** Hỗ trợ tải toàn bộ, từng chương, theo khoảng chương hoặc chọn nhiều chương qua [`/api/novels/[slug]/download`](../src/app/api/novels/[slug]/download/route.ts), lọc chặt qua `getVisibleChapters()` để không lộ chương nháp hay chương hẹn giờ.

---

## 4. Kiểm chứng Kỹ thuật
- `npm.cmd test`: toàn bộ unit test pass (`32` suites).
- `npm.cmd run lint`: `0` lỗi, `0` cảnh báo.
- `npm.cmd run build`: Next.js 16.4.6 Turbopack build & TypeScript check thành công.

