# Kiểm định UX/UI Mộc Văn Studio (Nhà máy AI)

**Ngày kiểm định**: 2026-12-14  
**Phạm vi**: Khu vực quản trị `/admin` và các module Studio trong `src/components/`  
**Môi trường chạy thử**: Next.js 16.4.6 production build (`next start` local), Chrome headless qua `playwright-core`, provider giả (stub local `Z.ai API`), dữ liệu trên nhánh Neon chính (đã dọn sạch dữ liệu thử nghiệm tạm thời sau khi chụp).  
**Thư mục ảnh chụp (đã gitignore)**: `.audit-screenshots/`

---

## 1. Kiểm kê màn hình, tab và component

Toàn bộ khu vực quản trị và Nhà máy AI hiện nằm dồn trong một route duy nhất `/admin` (`src/app/admin/page.tsx:1-55`).

| Component / File | Số dòng | Số `useState` | Các hook khác | Trách nhiệm đang gánh | Trạng thái trên URL? | Đánh giá kiến trúc |
|---|---:|---:|---|---|---:|---|
| [AdminClient.tsx](file:///d:/Projects/TruyenAI/src/components/AdminClient.tsx) | 1,448 | 22 | `0 useEffect`, `6 useMemo`, `1 useRef` | Header, KPI thư viện, 4 tab chính (`novels`, `genres`, `analytics`, `factory`), quản lý chương, xuất/nhập JSON, đổi mật khẩu, gọi 4 modal | **Không** (`activeTab`, `selectedSlug` chỉ nằm trong state) | **Quá lớn & trộn trách nhiệm** |
| [FactoryPanel.tsx](file:///d:/Projects/TruyenAI/src/components/admin/FactoryPanel.tsx) | 2,836 | 60 | `1 useEffect`, `9 useMemo`, `1 useRef` | Header chọn truyện, 3 thẻ nguồn AI, runner viết 1 chương / Batch, banners cảnh báo, 5 sub-tab (`jobs`, `planner`, `memory`, `keys`, `settings`), Split-View Phòng Biên tập QA, Targeted Polish, AI Critic, Story Bible form, Context Preview, Summaries CRUD, Cài đặt Pipeline, Lịch 7 ngày | **Không** (`selectedSlug`, `activeTab`, `expandedJobId` đều mất khi F5) | **Quá lớn nghiêm trọng (God Component)** |
| [StudioPlannerSection.tsx](file:///d:/Projects/TruyenAI/src/components/admin/StudioPlannerSection.tsx) | 1,399 | 45 *(19 ở Wizard + 26 ở Planner)* | `1 useEffect`, `1 useMemo` | Chứa 2 component lớn: `ProjectWizardModal` (dòng 42–483) + `StudioPlannerSection` (dòng 510–1398: Progress bar, Finale, Export MD/JSON, Arcs CRUD, Beat Sheet batch AI, Scene Beats editor) | **Không** (`expandedChapter`, `editingArcId`, `wizardOpen` không nằm trên URL) | **Quá lớn & trộn 2 màn hình** |
| [KeyPoolSection.tsx](file:///d:/Projects/TruyenAI/src/components/admin/KeyPoolSection.tsx) | 722 | 15 | `1 useEffect` | Quản lý Multi-Key Gemini Pool (thêm đơn/hàng loạt, Test Key, bật/tắt, xóa), nhật ký gọi gần nhất, thống kê 14 ngày (`analytics`) & nút dọn DB (`maintenance`) | **Không** (`bulkMode` không trên URL) | **Trộn 2 trách nhiệm** (Quản trị Key + Analytics/DB Maintenance) |
| [AdminModals.tsx](file:///d:/Projects/TruyenAI/src/components/admin/AdminModals.tsx) | 821 | 25 | `2 useEffect`, `5 useMemo`, `1 useRef` | `NovelEditorModal`, `ChapterEditorModal` (có autosave `localStorage`), `BulkImportModal`, `RevisionsModal` | Không (modal cục bộ) | Tạm ổn cho CRUD cơ bản, tách biệt khỏi Studio |
| [AdminLoginClient.tsx](file:///d:/Projects/TruyenAI/src/components/AdminLoginClient.tsx) | 101 | 3 | — | Form đăng nhập `/admin/login` | — | Gọn |

**Tổng cộng khu vực Studio/Admin**: **7,327 dòng code UI** và **170 biến `useState`**, tất cả render phía client dưới một URL duy nhất `/admin`.

---

## 2. Kiểm định 4 luồng chính (kèm số thao tác & điểm nghẽn)

### Luồng (a): Tạo truyện mới từ ý tưởng (`Project Wizard`)
- **Ảnh tham chiếu**: [flow-a-01-wizard-empty.png](file:///d:/Projects/TruyenAI/.audit-screenshots/flow-a-01-wizard-empty.png), [flow-a-02-wizard-generated.png](file:///d:/Projects/TruyenAI/.audit-screenshots/flow-a-02-wizard-generated.png), [flow-a-03-wizard-created.png](file:///d:/Projects/TruyenAI/.audit-screenshots/flow-a-03-wizard-created.png)
- **Số thao tác tối thiểu**: **7–11 thao tác** (Mở tab `Nhà máy AI` [1] → bấm `+ Tạo Truyện Studio Mới` [2] → nhập ý tưởng cốt lõi [3] + tuỳ chỉnh thể loại/nhân vật/giọng văn/số chương/phân cảnh/chọn AI [4–8] → bấm `1. AI Lập Đề Án (Bible + Arcs)` [9] → rà soát đề án → bấm `2. Tạo Dự Án Studio` [10]).
- **Vấn đề phát hiện**:
  1. **Lỗi stale closure ghi đè form (`Chặn` / `Quan trọng`)**: Tại [FactoryPanel.tsx:2827-2831](file:///d:/Projects/TruyenAI/src/components/admin/FactoryPanel.tsx#L2827-L2831), khi `ProjectWizardModal` gọi `onCreated(createdNovel)`, hàm này gọi `setSelectedSlug(createdNovel.slug)` rồi gọi ngay `loadFactory()`. Bên trong `loadFactory()` ([FactoryPanel.tsx:309](file:///d:/Projects/TruyenAI/src/components/admin/FactoryPanel.tsx#L309)), `syncFormForNovel(selectedSlug, ...)` vẫn đọc `selectedSlug` cũ trước khi re-render! Kết quả quan sát trực tiếp ở [flow-a-03-wizard-created.png](file:///d:/Projects/TruyenAI/.audit-screenshots/flow-a-03-wizard-created.png) và [flow-d-02-finale-completed.png](file:///d:/Projects/TruyenAI/.audit-screenshots/flow-d-02-finale-completed.png): truyện mới tạo với `30` chương dự kiến lại bị hiển thị nhầm `0 / 100 chương` (lấy từ `ban-long-ngoc-lan-khi-dao` vừa xem trước đó).
  2. **Ép provider ngầm khi lưu**: Dropdown `AI lập đề án` chỉ dùng cho bước `generate`, còn khi `create` ([StudioPlannerSection.tsx:176](file:///d:/Projects/TruyenAI/src/components/admin/StudioPlannerSection.tsx#L176)), pipeline tự chuyển `zai-web` thành `gemini` mà không báo trước; người dùng muốn dùng `Z.ai API` phải ra ngoài chọn lại thẻ ở `Bước 1`.
  3. **Thuật ngữ khó hiểu**: Ô `Phân cảnh chuẩn` điền sẵn `## 1, ## 2, ## 3` ([StudioPlannerSection.tsx:62](file:///d:/Projects/TruyenAI/src/components/admin/StudioPlannerSection.tsx#L62)) nhưng không có tooltip hay chú thích cho người dùng không biết Markdown.
  4. **Modal không đóng bằng phím `Esc`**: Đã kiểm tra thực tế với Playwright (`wizardClosedOnEsc === false`).

### Luồng (b): Lập Beat Sheet
- **Ảnh tham chiếu**: [03-factory-planner-100ch-1440-light.png](file:///d:/Projects/TruyenAI/.audit-screenshots/03-factory-planner-100ch-1440-light.png), [flow-b-01-beatsheet-generated.png](file:///d:/Projects/TruyenAI/.audit-screenshots/flow-b-01-beatsheet-generated.png), [flow-b-02-beatsheet-editing.png](file:///d:/Projects/TruyenAI/.audit-screenshots/flow-b-02-beatsheet-editing.png)
- **Số thao tác tối thiểu**: **4 thao tác** để sinh AI (`Arc & Beat Sheet` [1] → chỉnh `Từ Ch.` [2] + số chương `1..5` [3] → `Lập Beat Sheet bằng AI` [4]), cộng thêm **3 thao tác/chương** để mở sửa và lưu (`Xem / Sửa Beat Sheet` → sửa → `Lưu Beat Sheet Chương N`).
- **Vấn đề phát hiện**:
  1. **Thao tác thừa khi sửa nhiều chương**: Mỗi chương mở/lưu độc lập (`handleSaveBlueprint` ở [StudioPlannerSection.tsx:746](file:///d:/Projects/TruyenAI/src/components/admin/StudioPlannerSection.tsx#L746)), bấm `Lưu` tự đóng accordion (`setExpandedChapter(null)` dòng 768). Nếu muốn chỉnh 5 chương liên tiếp phải bấm mở/lưu 10 lần.
  2. **Nút `+ Thêm tay` không tự mở editor**: Tạo xong blueprint mới ở cuối danh sách nhưng không cuộn tới hay mở `expandedChapter`, người dùng phải tự tìm dòng cuối để bấm `Xem / Sửa` ([StudioPlannerSection.tsx:790-820](file:///d:/Projects/TruyenAI/src/components/admin/StudioPlannerSection.tsx#L790-L820)).
  3. **Xóa không xác nhận**: Nút `Xoá` Arc và nút thùng rác xóa Beat Sheet / xóa từng cảnh ([StudioPlannerSection.tsx:970, 1209, 1339](file:///d:/Projects/TruyenAI/src/components/admin/StudioPlannerSection.tsx#L970)) gọi `DELETE` ngay lập tức, không có xác nhận hay hoàn tác.
  4. **Không có ảo hóa cho danh sách dài**: Trên `Bàn Long` (100 chương), `/api/admin/factory/blueprints` tải một lượt **163,740 bytes** và render toàn bộ 100 thẻ DOM cùng lúc.

### Luồng (c): Sản xuất một chương rồi duyệt hoặc sửa theo chỉ dẫn
- **Ảnh tham chiếu**: [flow-c-01-produced-qa-review.png](file:///d:/Projects/TruyenAI/.audit-screenshots/flow-c-01-produced-qa-review.png), [flow-c-02-splitview-qa-critic.png](file:///d:/Projects/TruyenAI/.audit-screenshots/flow-c-02-splitview-qa-critic.png), [flow-c-03-targeted-polish-revision.png](file:///d:/Projects/TruyenAI/.audit-screenshots/flow-c-03-targeted-polish-revision.png), [flow-c-04-approved-scheduled.png](file:///d:/Projects/TruyenAI/.audit-screenshots/flow-c-04-approved-scheduled.png)
- **Số thao tác tối thiểu**: **6 thao tác** (`Viết ngay 1 chương` [1] → `Xem & duyệt QA` [2] → `Kiểm tra nhất quán (AI Critic)` [3] → `Nạp vào Sửa AI` [4] → `Sửa theo chỉ dẫn` [5] → `Duyệt & Hẹn giờ` / `Duyệt & Đăng ngay` [6]).
- **Vấn đề phát hiện**:
  1. **Dữ liệu số chương không đồng bộ sau khi duyệt (`Quan trọng`)**: Sau khi bấm `Duyệt & Hẹn giờ` cho Chương 1 (`flow-c-04`), selector vẫn hiển thị `Nhật Ký Kiểm Định Studio (0 ch.)` và `Chương mới nhất: 0` (thấy rõ ở [flow-d-02-finale-completed.png](file:///d:/Projects/TruyenAI/.audit-screenshots/flow-d-02-finale-completed.png)) vì `handleDraftAction` ([FactoryPanel.tsx:1083](file:///d:/Projects/TruyenAI/src/components/admin/FactoryPanel.tsx#L1083)) chỉ gọi `loadFactory()`, không cập nhật `novels` ở `AdminClient`.
  2. **Không có Diff và không đánh số đoạn trong editor**: AI Critic trả về `[Đoạn 15]` ([flow-c-02-splitview-qa-critic.png](file:///d:/Projects/TruyenAI/.audit-screenshots/flow-c-02-splitview-qa-critic.png)), nhưng ô `Nội dung` là một `<textarea>` phẳng không có số thứ tự đoạn nên biên tập viên không biết đoạn 15 nằm ở đâu. Tương tự, sau khi chạy `Sửa theo chỉ dẫn` ([flow-c-03-targeted-polish-revision.png](file:///d:/Projects/TruyenAI/.audit-screenshots/flow-c-03-targeted-polish-revision.png)), không có chế độ so sánh diff trước/sau giữa bản nháp mới và `Bản trước #1` trong `Lịch sử chỉnh sửa`.
  3. **Khung hiển thị quá chật ở desktop 1440px**: Toàn bộ `/admin` bị khóa ở `max-w-4xl` (`896px`) ([AdminClient.tsx:630](file:///d:/Projects/TruyenAI/src/components/AdminClient.tsx#L630)). Khi mở Split-View QA bên trong hàng đợi (`lg:col-span-4` + `lg:col-span-8`), cột trái chỉ rộng ~260px làm badge `82/100 · Cần sửa` gãy 2 dòng, còn phần chrome phía trên chiếm ~800px chiều dọc khiến người dùng phải cuộn hết một màn hình mới thấy editor.
  4. **Mất báo cáo Critic sau khi Polish/Approve**: Khi bấm `Sửa theo chỉ dẫn` hoặc `Duyệt`, backend ghi đè `qa_json` mà không giữ trường `criticReport` ([factory-repo.ts:1424, 1714](file:///d:/Projects/TruyenAI/src/lib/factory-repo.ts#L1424)), nên khung `AI Continuity Critic` biến mất hoàn toàn trong [flow-c-03-targeted-polish-revision.png](file:///d:/Projects/TruyenAI/.audit-screenshots/flow-c-03-targeted-polish-revision.png).
  5. **Ngõ cụt của Batch Runner khi `autoPublish=false`**: Trong [FactoryPanel.tsx:669-675](file:///d:/Projects/TruyenAI/src/components/admin/FactoryPanel.tsx#L669-L675), nếu `autoPublish=false` (mặc định an toàn), `Batch: 3` viết xong đúng **1 chương** vào `qa_review` rồi dừng ngay và khóa luôn cả nút `Viết ngay` lẫn `Chạy Batch` (`qaReviewJobs.length > 0` tại dòng 1368, 1402). Người dùng không thể viết dồn 3 bản nháp rồi duyệt một lượt.
  6. **Mất bản sửa tay nếu bấm nhầm `Ẩn chi tiết` hoặc reload**: `handleToggleDraft` ([FactoryPanel.tsx:981-987](file:///d:/Projects/TruyenAI/src/components/admin/FactoryPanel.tsx#L981-L987)) xóa `setDraftEditor(null)` ngay không hỏi nếu đã sửa tay, và không có autosave.

### Luồng (d): Lên lịch và chốt hoàn thành
- **Ảnh tham chiếu**: [flow-d-01-schedule-7days.png](file:///d:/Projects/TruyenAI/.audit-screenshots/flow-d-01-schedule-7days.png), [flow-d-02-finale-completed.png](file:///d:/Projects/TruyenAI/.audit-screenshots/flow-d-02-finale-completed.png)
- **Số thao tác tối thiểu**: **4–5 thao tác** (`Cài đặt & Lịch đăng` [1] → chỉnh giờ / `Lưu cài đặt` hoặc đổi `datetime-local` + `Đổi` [2] → chuyển sang `Arc & Beat Sheet` [3] → bấm `Chốt Hoàn thành` [4] → `Export .md`/`.json` [5]).
- **Vấn đề phát hiện**:
  1. **Ô chọn giờ trong lịch 7 ngày bị cắt cụt**: Trên card `Thứ 2, 14/12` ([flow-d-01-schedule-7days.png](file:///d:/Projects/TruyenAI/.audit-screenshots/flow-d-01-schedule-7days.png)), `<input type="datetime-local">` hiển thị `2026-12-1...`, che mất hoàn toàn phần ngày và giờ `HH:mm`. Chỉ chỉnh được `entry.kind === "chapter"`, không chỉnh được giờ dự kiến của `job` và không kéo thả được.
  2. **Chia tách màn hình vô lý**: `Lịch xuất bản 7 ngày` nằm tận tab `Cài đặt & Lịch đăng` trong `FactoryPanel`, còn nút `Chốt Hoàn thành` và `Export` lại nằm ở tab `Arc & Beat Sheet` trong `StudioPlannerSection`.
  3. **Thiếu checklist hoàn thành & khóa sản xuất**: Bấm `Chốt Hoàn thành` ([StudioPlannerSection.tsx:596-619](file:///d:/Projects/TruyenAI/src/components/admin/StudioPlannerSection.tsx#L596-L619)) đổi trạng thái ngay lập tức không hỏi xác nhận, không cảnh báo nếu còn bản nháp `qa_review` hoặc `pending` (trong thực nghiệm đã chạy tiếp được Chương 2 ngay sau khi chốt `Hoàn thành`), và khi chưa đủ `plannedChapters` vẫn cho chốt mà không cảnh báo.

---

## 3. Kiểm định Trạng thái, An toàn Thao tác và Thông báo Lỗi

| Hạng mục | Hiện trạng xác minh từ code & chạy thử | Bằng chứng |
|---|---|---|
| **Loading state** | Có loading ở `FactoryPanel` và `KeyPoolSection`; tuy nhiên khi vừa mở tab `API Keys & Quota`, bảng Pool & Analytics vẫn kịp hiển thị chữ `Đang tải...` sau 600ms do tải nối tiếp sau khi mount tab. `StudioPlannerSection` khi đổi truyện chỉ quay icon nhỏ trên nút `Làm mới`, không có skeleton/overlay cho danh sách Arc/Beat Sheet. | [05-factory-keys-analytics-1440-light.png](file:///d:/Projects/TruyenAI/.audit-screenshots/05-factory-keys-analytics-1440-light.png), [StudioPlannerSection.tsx:890](file:///d:/Projects/TruyenAI/src/components/admin/StudioPlannerSection.tsx#L890) |
| **Empty state** | Có thông báo trống rõ ràng ở Queue, Arc, Beat Sheet, Summary, Keys, Schedule. | [02-factory-jobs-1440-light.png](file:///d:/Projects/TruyenAI/.audit-screenshots/02-factory-jobs-1440-light.png) |
| **Error & Success feedback** | `FactoryPanel` có `actionError` banner đỏ + nút `Đóng` ([FactoryPanel.tsx:1482-1495](file:///d:/Projects/TruyenAI/src/components/admin/FactoryPanel.tsx#L1482-L1495)). Tuy nhiên **toast thành công/lỗi chung `notice` nằm trên cùng trang và tự tắt sau 3.5 giây** ([AdminClient.tsx:162-167](file:///d:/Projects/TruyenAI/src/components/AdminClient.tsx#L162-L167)): khi người dùng cuộn xuống Split-View QA hoặc Lịch 7 ngày, toast nằm ngoài khung nhìn; lỗi 500 hoặc lỗi mạng ở các hàm `handleRetryJob`, `handleDeleteJob`, `handleDeleteArc`, `handleDeleteBlueprint`, `handlePatchKey`, `handleDeleteKey` bị nuốt im lặng (không `if (!res.ok)` báo lỗi). | [AdminClient.tsx:162-167](file:///d:/Projects/TruyenAI/src/components/AdminClient.tsx#L162-L167), [FactoryPanel.tsx:855-872](file:///d:/Projects/TruyenAI/src/components/admin/FactoryPanel.tsx#L855-L872) |
| **Thông báo lỗi có nêu hành động tiếp theo?** | Một số lỗi nghiệp vụ (409 từ `/api/admin/factory/run`) nêu khá rõ (`"Hãy duyệt hoặc xử lý trước"`). Ngược lại, lỗi parse JSON ở Wizard/Beat Sheet/Critic và lỗi DB 500 chỉ báo `"Vui lòng thử lại"` hoặc `"Database error"`, không nói rõ key/model nào vừa trả lỗi gì hay cần kiểm tra gì. | [studio-repo.ts:233](file:///d:/Projects/TruyenAI/src/lib/studio-repo.ts#L233), [blueprints/route.ts:188](file:///d:/Projects/TruyenAI/src/app/api/admin/factory/blueprints/route.ts#L188) |
| **Thao tác phá hủy (Xác nhận & Hoàn tác)** | `AdminClient` có xác nhận 2 bước cho xóa truyện/chương/reset. Toàn bộ Studio (`Xóa job`, `Từ chối` nháp QA, `Viết lại` nháp QA, `Xoá` Arc, `Xoá` Beat Sheet, `Xóa` cảnh, `Xóa key`) **đều xóa/ghi đè trực tiếp không có hộp thoại xác nhận và không có hoàn tác** (trừ `Targeted Polish` lưu tối đa 5 bản `revisionHistory`). | [FactoryPanel.tsx:1786, 2174, 2182](file:///d:/Projects/TruyenAI/src/components/admin/FactoryPanel.tsx#L1786), [KeyPoolSection.tsx:560](file:///d:/Projects/TruyenAI/src/components/admin/KeyPoolSection.tsx#L560) |
| **Autosave bản thảo** | `ChapterEditorModal` có autosave `localStorage` ([AdminModals.tsx:332-392](file:///d:/Projects/TruyenAI/src/components/admin/AdminModals.tsx#L332-L392)), nhưng **Phòng Biên tập QA, Story Bible, Beat Sheet và Project Wizard hoàn toàn không có autosave**. | Kết quả `rg localStorage` trên `src/components/admin` |
| **Phím tắt** | **0 phím tắt** (`Esc` không đóng modal, `Ctrl+S` không lưu). | Kiểm chứng Playwright `wizardClosedOnEsc === false` |
| **Mất trạng thái khi reload (F5)** | **Mất 100% trạng thái điều hướng và dữ liệu đang soạn**: F5 quay về tab `Truyện` đầu tiên (`afterReloadHasFactory === 0`). | Kiểm chứng Playwright `page.reload()` |

---

## 4. Responsive (1440px & 390px) và Theme (Sáng & Tối)

- **Ảnh tham chiếu**:
  - Desktop 1440px Dark QA: [resp-1440-dark-qa-review.png](file:///d:/Projects/TruyenAI/.audit-screenshots/resp-1440-dark-qa-review.png)
  - Mobile 390px Light Header/QA/Planner/Keys: [resp-390-light-factory-header.png](file:///d:/Projects/TruyenAI/.audit-screenshots/resp-390-light-factory-header.png), [resp-390-light-qa-review.png](file:///d:/Projects/TruyenAI/.audit-screenshots/resp-390-light-qa-review.png), [resp-390-light-planner.png](file:///d:/Projects/TruyenAI/.audit-screenshots/resp-390-light-planner.png), [resp-390-light-keys.png](file:///d:/Projects/TruyenAI/.audit-screenshots/resp-390-light-keys.png)
  - Mobile 390px Dark QA: [resp-390-dark-qa-review.png](file:///d:/Projects/TruyenAI/.audit-screenshots/resp-390-dark-qa-review.png)

### Phát hiện nghiêm trọng về Dark Mode
1. **Tailwind v4 `dark:` không khớp với `html[data-theme="dark"]`**: [globals.css](file:///d:/Projects/TruyenAI/src/app/globals.css#L1-L36) dùng `html[data-theme="dark"]` để đổi CSS variables nhưng **không khai báo `@custom-variant dark`**. Theo mặc định của Tailwind v4, mọi utility `dark:text-amber-300`, `dark:text-emerald-300`, `dark:text-red-400`, `dark:text-red-300` chỉ kích hoạt theo `prefers-color-scheme` của hệ điều hành chứ không kích hoạt khi bấm nút `Sáng / Giấy / Tối` trên web! Quan sát trực tiếp ở [resp-1440-dark-qa-review.png](file:///d:/Projects/TruyenAI/.audit-screenshots/resp-1440-dark-qa-review.png): badge `Chờ duyệt QA`, nhãn `1.864 chữ`, `✓ Không có lỗi QA cứng`, cảnh báo vàng và điểm Critic `82/100 · Cần sửa` đều giữ màu tối (`text-amber-800`, `text-emerald-700`, `text-amber-700`) trên nền tối `#1c1c1a` → **độ tương phản rất kém**.
2. **Nút `Từ chối` thiếu class `dark:`**: Tại [FactoryPanel.tsx:2183](file:///d:/Projects/TruyenAI/src/components/admin/FactoryPanel.tsx#L2183), nút `Từ chối` dùng cứng `border-red-300 text-red-700`, tạo chữ đỏ sẫm chìm hẳn vào nền tối ở cả 1440px và 390px Dark.

### Phát hiện về Mobile 390px
- **Không tràn ngang** (`scrollWidth === 390`, `overflow === false`), nhưng nhiều lỗi bố cục & thao tác:
  1. **Navbar gãy 2 dòng**: Tại [resp-390-light-factory-header.png](file:///d:/Projects/TruyenAI/.audit-screenshots/resp-390-light-factory-header.png), chữ `Mộc Văn`, `Thư viện`, `Tủ sách`, `Quản trị` đều bị bẻ xuống 2 dòng vì [SiteHeader.tsx:21-33](file:///d:/Projects/TruyenAI/src/components/SiteHeader.tsx#L21-L33) dồn logo + 4 item trên 390px.
  2. **Đè dòng tiêu đề `Bước 1`**: Tại [FactoryPanel.tsx:1281-1288](file:///d:/Projects/TruyenAI/src/components/admin/FactoryPanel.tsx#L1281-L1288), `flex items-center justify-between` thiếu `flex-wrap` khiến `"Bước 1 · Chọn nguồn AI cho truyện này"` và dòng mô tả `"Cloud AI nạp đủ Story Bible..."` ép vào 2 cột hẹp sát nhau trên 390px ([resp-390-light-factory-header.png](file:///d:/Projects/TruyenAI/.audit-screenshots/resp-390-light-factory-header.png)).
  3. **Màn duyệt chương trên điện thoại gần như không thực dụng**: Ở [resp-390-light-qa-review.png](file:///d:/Projects/TruyenAI/.audit-screenshots/resp-390-light-qa-review.png), trang dài dằng dặc theo chiều dọc: để tới được nội dung chương và nút `Duyệt & Hẹn giờ` / `Duyệt & Đăng ngay`, biên tập viên phải cuộn qua ~750px phần đầu trang + ~700px 4 thẻ ngữ cảnh cột trái (Beat Sheet, Mạch kết, Kiểm tra QA, AI Critic). Chưa có thanh action dính đáy/đầu màn hình và chưa có tab/accordion thu gọn trên mobile.

---

## 5. Hiệu năng và Khả năng truy cập (Accessibility)

### Hiệu năng tải & bundle
- **Kích thước chunk `/admin`** (đo thực tế qua Playwright từ bản `next build`):
  - Tổng tải tĩnh ban đầu: **19 requests = 1,060,944 bytes (~1.01 MiB uncompressed)** gồm `01t2i9pe5vz2-.js` (229,318 B), `30hqzoxxfk0az.js` (180,731 B), và chunk Studio **`2nv4-0-0bic1u.js` (177,750 B)** chứa toàn bộ `FactoryPanel` + `StudioPlannerSection` + `KeyPoolSection` (vì không có `next/dynamic` hoặc tách route).
- **Over-fetching dữ liệu cực lớn (`Chặn`)**:
  - Mỗi lần gọi `GET /api/admin/factory` trả về **4,399,172 – 4,400,339 bytes (~4.40 MB JSON)** vì [getFactoryOverviewFromStore](file:///d:/Projects/TruyenAI/src/lib/factory-repo.ts#L130-L216) select `SELECT *` toàn bộ 60 `factory_jobs` **kèm nguyên trường `prompt_used`** (~3.19 MB trong DB) cùng toàn bộ `story_bibles`, `factory_pipelines` và 164 `chapter_summaries` của **tất cả** các truyện.
  - `FactoryPanel` gọi lại `loadFactory()` sau hầu hết mọi hành động (`wizard`, `pipeline`, `run`, `critic`, `polish`, `draft approve`). Trong riêng phiên kiểm thử 4 luồng, trình duyệt đã phải tải **>43 MB JSON** chỉ từ endpoint `/api/admin/factory`!
  - Ngoài ra, SSR `/admin` ([AdminContent](file:///d:/Projects/TruyenAI/src/app/admin/page.tsx#L25)) nạp toàn bộ 9 truyện kèm toàn văn 176 chương (**1,454 kB** trong DB) vào RSC payload ngay cả khi người dùng chỉ vào `Nhà máy AI`.
  - `/api/admin/factory/blueprints?novelSlug=ban-long-ngoc-lan-khi-dao` tải **163,740 bytes** (toàn bộ 100 Beat Sheets).
- **Ảo hóa danh sách**: Không có ảo hóa ở bất kỳ danh sách dài nào (100 chương, 100 Beat Sheets, 100 summaries, 60 jobs).

### Kiểm tra truy cập thủ công (A11y)
- **Nhãn form (`htmlFor` / `aria-label`)**:
  - Đo thực tế bằng DOM script trên Split-View QA: **8 / 11 (72.7%) input/textarea/select không liên kết `<label for>` hay `aria-label`** (bao gồm ô `Targeted Polish`, `Tiêu đề`, `Nội dung`, `Tóm tắt`, `Key Events`, `Character States`, `Ghi chú`, `input[type=file]`).
  - Tìm kiếm toàn file `FactoryPanel.tsx` (2,836 dòng): chỉ có duy nhất **1** `htmlFor="factory-novel"` và **2** `aria-label`; `StudioPlannerSection.tsx` và `KeyPoolSection.tsx` có **0** `htmlFor` cho ô nhập liệu.
- **Focus & Bàn phím**:
  - Nhiều input trong `FactoryPanel`, `StudioPlannerSection` và `KeyPoolSection` thiếu class focus rõ (`focus:border-ink focus:outline-none`), và không có focus trap / `Esc` cho `ProjectWizardModal` ([StudioPlannerSection.tsx:202](file:///d:/Projects/TruyenAI/src/components/admin/StudioPlannerSection.tsx#L202)).
- **Tương phản**:
  - Chế độ Sáng nhìn chung sạch và dễ đọc; ngoại trừ chữ `text-muted` (`#78716c`) cỡ `10px` trên nền `#f4f2ec` hơi mảnh.
  - Chế độ Tối bị lỗi tương phản nặng ở các nhãn màu trạng thái và nút `Từ chối` như đã nêu ở Mục 4.

*(Ghi chú: Trong phiên Playwright chạy tất cả luồng, console có ghi nhận 10 lần thông báo lỗi 500 trên resource ngoài danh sách `/_next/static` & `/api/admin/`, trong khi kiểm tra riêng khi mở `/admin` và tab `Nhà máy AI` ghi nhận `HTTP>=400: []`; nguyên nhân phát sinh 10 lỗi 500 trong luồng dài chưa tái lập riêng lẻ nên ghi nhận là **CHƯA XÁC MINH** nguồn gốc chính xác của 10 request 500 này.)*

---

## 6. Bảng tổng hợp vấn đề theo mức độ nghiêm trọng

| Mức độ | Vấn đề | Tác động thực tế | Bằng chứng |
|---|---|---|---|
| **Chặn** | `GET /api/admin/factory` tải ~4.40 MB/lần (lấy cả `promptUsed` của 60 job & tất cả truyện) và gọi lại sau mọi thao tác | Nghẽn băng thông, chậm phản hồi, >43 MB JSON chỉ trong 1 phiên ngắn; sẽ phình nặng khi có nhiều truyện dài | `apiPayloads` trong Playwright run; [factory-repo.ts:205](file:///d:/Projects/TruyenAI/src/lib/factory-repo.ts#L205) |
| **Chặn** | Dark mode (`data-theme="dark"`) không kích hoạt utility `dark:*` của Tailwind v4 + nút `Từ chối` thiếu `dark:` | Các badge QA, cảnh báo, nút `Từ chối` bị chữ tối trên nền tối, gần như không đọc được | [resp-1440-dark-qa-review.png](file:///d:/Projects/TruyenAI/.audit-screenshots/resp-1440-dark-qa-review.png); [globals.css:1-36](file:///d:/Projects/TruyenAI/src/app/globals.css#L1-L36); [FactoryPanel.tsx:2183](file:///d:/Projects/TruyenAI/src/components/admin/FactoryPanel.tsx#L2183) |
| **Chặn** | Stale closure trong `onCreated` + `loadFactory()` ghi đè form của truyện mới bằng thông số truyện cũ | Tạo truyện 30 chương xong hiển thị nhầm `0 / 100 chương` và Bible của truyện khác | [flow-d-02-finale-completed.png](file:///d:/Projects/TruyenAI/.audit-screenshots/flow-d-02-finale-completed.png); [FactoryPanel.tsx:309, 2827-2831](file:///d:/Projects/TruyenAI/src/components/admin/FactoryPanel.tsx#L2827-L2831) |
| **Quan trọng** | Trạng thái không nằm trên URL (`activeTab`, `selectedSlug`, `expandedJobId`) + không có autosave cho QA Draft / Bible / Beat Sheet | Bấm F5 mất sạch vị trí đang làm và mất bản sửa tay chưa lưu | Kiểm chứng `afterReloadHasFactory === 0`; [AdminClient.tsx:79-85](file:///d:/Projects/TruyenAI/src/components/AdminClient.tsx#L79-L85); [FactoryPanel.tsx:120-121, 981](file:///d:/Projects/TruyenAI/src/components/admin/FactoryPanel.tsx#L981) |
| **Quan trọng** | Duyệt QA xong không đồng bộ số chương về `AdminClient` | Header Studio vẫn báo `0 ch.` / `0%` sau khi đã duyệt Chương 1 | [flow-d-02-finale-completed.png](file:///d:/Projects/TruyenAI/.audit-screenshots/flow-d-02-finale-completed.png); [FactoryPanel.tsx:1083](file:///d:/Projects/TruyenAI/src/components/admin/FactoryPanel.tsx#L1083) |
| **Quan trọng** | `FactoryPanel.tsx` 2,836 dòng / 60 `useState` và nhốt toàn bộ vào `max-w-4xl` (896px) | Split-View QA bị chật ở 1440px, phải cuộn ~800px mới tới việc chính; khó bảo trì & không code-split (chunk 177.8 KB) | [flow-c-02-splitview-qa-critic.png](file:///d:/Projects/TruyenAI/.audit-screenshots/flow-c-02-splitview-qa-critic.png); [AdminClient.tsx:630](file:///d:/Projects/TruyenAI/src/components/AdminClient.tsx#L630) |
| **Quan trọng** | Thiếu xác nhận & hoàn tác cho 7 thao tác phá hủy (`Xóa job`, `Từ chối`, `Viết lại`, `Xoá Arc/Beat Sheet/Cảnh/Key`) + `Chốt Hoàn thành` | Bấm nhầm mất ngay dữ liệu / bản nháp AI mà không hồi phục được | [FactoryPanel.tsx:1786, 2174, 2182](file:///d:/Projects/TruyenAI/src/components/admin/FactoryPanel.tsx#L1786); [StudioPlannerSection.tsx:970, 1209](file:///d:/Projects/TruyenAI/src/components/admin/StudioPlannerSection.tsx#L970) |
| **Quan trọng** | Mobile 390px: navbar gãy 2 dòng, `Bước 1` đè chữ, duyệt chương phải cuộn ~1,450px mới tới nút Duyệt | Trải nghiệm duyệt nhanh trên điện thoại rất vất vả | [resp-390-light-factory-header.png](file:///d:/Projects/TruyenAI/.audit-screenshots/resp-390-light-factory-header.png); [resp-390-light-qa-review.png](file:///d:/Projects/TruyenAI/.audit-screenshots/resp-390-light-qa-review.png) |
| **Quan trọng** | Batch runner dừng ngay sau 1 chương nếu `autoPublish=false`, và khóa luôn `Viết ngay` khi có `qa_review` | Không sản xuất được theo lô nháp để biên tập viên duyệt tập trung | [FactoryPanel.tsx:669-675, 1368, 1402](file:///d:/Projects/TruyenAI/src/components/admin/FactoryPanel.tsx#L669-L675) |
| **Quan trọng** | Ô nội dung QA không đánh số đoạn (`[Đoạn 15]` của Critic) và không có diff cho `Targeted Polish` / `Lịch sử chỉnh sửa` | Biên tập viên phải đếm đoạn bằng mắt và không biết AI vừa sửa chính xác chỗ nào | [flow-c-02-splitview-qa-critic.png](file:///d:/Projects/TruyenAI/.audit-screenshots/flow-c-02-splitview-qa-critic.png); [flow-c-03-targeted-polish-revision.png](file:///d:/Projects/TruyenAI/.audit-screenshots/flow-c-03-targeted-polish-revision.png) |
| **Quan trọng** | 8/11 input trong Split-View QA thiếu `<label for>` / `aria-label`; thiếu focus ring và `Esc` đóng modal | Khó dùng cho bàn phím & screen reader | Kiểm chứng DOM Playwright & `rg` trên `src/components/admin` |
| **Nên có** | Ô `datetime-local` trong Lịch 7 ngày bị cắt cụt `2026-12-1...`; không đổi được giờ của `job`; không kéo thả | Không nhìn thấy giờ đang chỉnh trong thẻ lịch | [flow-d-01-schedule-7days.png](file:///d:/Projects/TruyenAI/.audit-screenshots/flow-d-01-schedule-7days.png) |
| **Nên có** | Toast `notice` trên cùng trang tự tắt sau 3.5s; một số handler (`handleDeleteJob`, `handleRetryJob`, `handleDeleteArc`...) không báo lỗi khi HTTP != 200 | Người dùng ở dưới trang không thấy phản hồi hoặc lỗi bị nuốt | [AdminClient.tsx:162-167](file:///d:/Projects/TruyenAI/src/components/AdminClient.tsx#L162-L167) |
| **Nên có** | Danh sách dài (100 chương, 100 Beat Sheet, 100 tóm tắt) chưa ảo hóa/phân trang | Tốn DOM node & render chậm khi bộ truyện lên 200–500 chương | [StudioPlannerSection.tsx:1168](file:///d:/Projects/TruyenAI/src/components/admin/StudioPlannerSection.tsx#L1168) |

