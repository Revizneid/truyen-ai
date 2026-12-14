# Báo cáo Triển khai Sprint 5 — Tối ưu Quy mô 100+ chương, Context Caching, Thống kê & Bảo trì Cron

Ngày: 2026-12-14

## 1. Hạng mục đã triển khai

### 1.1. Tối ưu Ngữ cảnh Trường thiên (100+ chương) & Gemini Context Caching
- **Nén Timeline Chương Cũ ([src/lib/factory.ts](file:///d:/Projects/TruyenAI/src/lib/factory.ts))**:
  - `buildFactoryPrompt()` tự động giữ nguyên 30 tóm tắt gần nhất ở phần `earlierSummaries`, đồng thời nén các chương đầu vượt quá ngưỡng 30 chương thành dạng dòng đơn cô đọng (`<= 140` ký tự) để tránh phình prompt khi bộ truyện đạt 100+ chương.
- **Tùy chọn Gemini Context Caching (`enableContextCache`)**:
  - Thêm `enableContextCache?: boolean` trên `FactoryPipeline` ([src/types/novel.ts](file:///d:/Projects/TruyenAI/src/types/novel.ts)) và migration idempotent cột `enable_context_cache` trong [src/lib/db.ts](file:///d:/Projects/TruyenAI/src/lib/db.ts).
  - Bổ sung `createOrReuseGeminiContextCache()` và hỗ trợ `cachedContent` trong `GeminiLlmProvider` & `KeyPoolGeminiProvider` ([src/lib/llm-provider.ts](file:///d:/Projects/TruyenAI/src/lib/llm-provider.ts)):
    - Tái sử dụng cache handle theo `(apiKey, model, systemInstruction, prefixText)` khi phần ngữ cảnh tĩnh đạt ngưỡng `>= 6.000` ký tự.
    - Nếu cache handle hết hạn (`400`/`404`) hoặc key chưa hỗ trợ caching, tự động fallback an toàn sang gửi prompt đầy đủ mà không làm hỏng job.
  - `claimFactoryJobDb()` ([src/lib/factory-repo.ts](file:///d:/Projects/TruyenAI/src/lib/factory-repo.ts)) và `runSingleCloudFactoryJob()` ([src/lib/factory-cloud.ts](file:///d:/Projects/TruyenAI/src/lib/factory-cloud.ts)) tự tách ngữ cảnh tĩnh (Story Bible + Lore Glossary + Timeline) với phần động theo chương khi bật `enableContextCache`.

### 1.2. Thống kê Sản lượng, Token & Chi phí Theo Ngày/Tuần
- **[src/lib/studio-analytics.ts](file:///d:/Projects/TruyenAI/src/lib/studio-analytics.ts)**:
  - `estimateLlmCostUsd()` và `buildWeeklyStudioAnalytics()` tổng hợp 1–30 ngày (mặc định 14 ngày theo múi giờ Việt Nam): số chương hoàn tất, QA điểm trung bình, số lượt gọi API, tỉ lệ thành công, độ trễ trung bình, tổng tokens (in/out), ước tính chi phí trả phí (`paid`) vs mức tiết kiệm nhờ Free Tier (`free`), phân rã theo Model và theo Truyện.
- **[src/lib/factory-repo.ts](file:///d:/Projects/TruyenAI/src/lib/factory-repo.ts)** & **[src/app/api/admin/factory/analytics/route.ts](file:///d:/Projects/TruyenAI/src/app/api/admin/factory/analytics/route.ts)**:
  - Thêm index `ai_usage_logs_novel_created_idx` và API Admin `GET /api/admin/factory/analytics?days=14&novelSlug=...`.

### 1.3. Bảo trì Database & Tối ưu Cron Hằng ngày
- **`pruneOldStudioTelemetryDb()` ([src/lib/factory-repo.ts](file:///d:/Projects/TruyenAI/src/lib/factory-repo.ts))**:
  - Xóa bản ghi `ai_usage_logs` cũ hơn 30 ngày.
  - Nén trường `prompt_used` trên các `factory_jobs` đã `completed` quá 30 ngày thành `'(archived)'` để giảm dung lượng PostgreSQL mà vẫn giữ nguyên nội dung chương và lịch sử job.
- **`GET /api/cron/factory` ([src/app/api/cron/factory/route.ts](file:///d:/Projects/TruyenAI/src/app/api/cron/factory/route.ts))** & **`POST /api/admin/factory/maintenance` ([maintenance/route.ts](file:///d:/Projects/TruyenAI/src/app/api/admin/factory/maintenance/route.ts))**:
  - Tự động thu hồi lease hết hạn (`recoverExpiredFactoryLeasesDb`) và chạy `pruneOldStudioTelemetryDb` mỗi lần cron chạy (hoặc bấm tay trên Admin).

### 1.4. Giao diện Admin Studio ([KeyPoolSection.tsx](file:///d:/Projects/TruyenAI/src/components/admin/KeyPoolSection.tsx), [FactoryPanel.tsx](file:///d:/Projects/TruyenAI/src/components/admin/FactoryPanel.tsx))
- **Tab `API Keys & Quota`**: bổ sung panel **Thống kê Sản lượng & Chi phí (14 ngày)** (4 thẻ KPI, biểu đồ cột 14 ngày, bảng theo Model / theo Truyện) và nút **Dọn dẹp & Tối ưu DB**.
- **Tab `Cài đặt & Lịch đăng`**: thêm checkbox **Bật Gemini Context Caching cho bộ truyện dài (100+ chương)**.

---

## 2. Kết quả kiểm thử sau chỉnh sửa cuối

- **`npm.cmd test`**: **66/66** unit test qua **16 suites** pass (`fail 0`, bổ sung [tests/sprint5.test.ts](file:///d:/Projects/TruyenAI/tests/sprint5.test.ts)); riêng [tests/factory-integration.test.ts](file:///d:/Projects/TruyenAI/tests/factory-integration.test.ts) bị `# SKIP` do chưa có `TEST_DATABASE_URL` hợp lệ (không chạy trực tiếp lên DB Production theo quy tắc `AGENTS.md`).
- **`npm.cmd run lint`**: Đạt (0 lỗi).
- **`npm.cmd run build`**: Next.js 16.4.6 compile & typecheck thành công **66/66** route/trang gồm `/api/admin/factory/analytics` và `/api/admin/factory/maintenance`.
