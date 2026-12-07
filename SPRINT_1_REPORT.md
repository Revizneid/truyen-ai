# Báo cáo Hoàn thành Sprint 1: Multi-Account Gemini Key Pool & Bảo mật

**Ngày báo cáo**: 2026-12-07  
**Kế hoạch tham chiếu**: [STORY_STUDIO_UPGRADE_PLAN.md](./STORY_STUDIO_UPGRADE_PLAN.md) (Sprint 1)  
**Trạng thái**: Đã triển khai xong source code, unit tests, lint và production build; sẵn sàng rà soát trước khi chuyển sang **Sprint 2 (Editorial QA Room & Batch Production)**

---

## 1. Mục tiêu Sprint 1 đã đạt được

1. **Hỗ trợ nhiều Gemini API Key từ các tài khoản Gmail / Google Cloud Project khác nhau** nhằm nhân tuyến tính hạn mức Free Tier (`RPM`, `TPM`, `RPD`) thay vì bị giới hạn bởi 1 key đơn lẻ.
2. **Lưu trữ & mã hóa khóa an toàn**: Bảo vệ API key bằng `AES-256-GCM` trong PostgreSQL, tuyệt đối không trả raw key về trình duyệt và không ghi key ra log.
3. **Bộ định tuyến thông minh 2 chiều (`Key × Model`)**: Ưu tiên xoay vòng qua tất cả các key khỏe trên cùng model (`gemini-3.5-flash-lite`) trước khi hạ sang model dự phòng, tự động xử lý `429` RPM cooldown (`65s`), `429` hết lượt ngày (tính theo mốc 00:00 giờ `America/Los_Angeles`), và `401/403` invalid key.
4. **Giao diện quản trị trực quan trên `/admin`**: Thêm tab **API Keys & Quota** cho phép thêm lẻ hoặc dán nhiều key cùng lúc, test key trực tiếp, bật/tắt, xóa cooldown và theo dõi nhật ký 25 lượt gọi gần nhất.

---

## 2. Danh sách Thành phần đã Triển khai

### 2.1. Bảo mật & Parsing (`src/lib/crypto-keys.ts`)
- `encryptApiKey()` / `decryptApiKey()`: Mã hóa/giải mã `AES-256-GCM` với IV ngẫu nhiên 12-byte và Auth Tag, dẫn xuất khóa từ `API_KEY_ENCRYPTION_SECRET` (fallback về `ADMIN_SESSION_SECRET` / `ADMIN_PASSWORD`).
- `fingerprintApiKey()` / `maskApiKey()`: Tạo SHA-256 fingerprint chống nhập trùng key và mask hiển thị dạng `AIza••••Wxyz`.
- `getPacificDateKey()`: Chuẩn hóa ngày `YYYY-MM-DD` theo múi giờ `America/Los_Angeles` khớp chu kỳ reset hạn mức ngày của Google.
- `parseEnvGeminiKeys()`: Hỗ trợ cấu hình bổ sung qua biến môi trường `GEMINI_API_KEYS` (JSON array hoặc danh sách phân tách theo dòng/dấu phẩy với định dạng `Tên | Key`) kết hợp và chống trùng với `GEMINI_API_KEY`.

### 2.2. Database Schema & Repository (`src/lib/db.ts`, `src/types/novel.ts`, `src/lib/key-pool-repo.ts`)
- Bổ sung vào `initSchemaAndSeed()` (dùng `CREATE TABLE IF NOT EXISTS`):
  - **`ai_api_keys`**: Lưu `provider`, `label`, `account_hint`, `encrypted_key`, `iv`, `auth_tag`, `key_fingerprint`, `key_preview`, `tier` (`free` | `paid`), `priority`, `enabled`, `status` (`active` | `cooldown` | `exhausted` | `invalid`), `cooldown_until`, `exhausted_models` (JSONB theo ngày PT), `requests_today`, `tokens_today`, `usage_date_pt`, `consecutive_errors`, `last_error`, `last_used_at`.
  - **`ai_usage_logs`**: Ghi nhận lịch sử gọi theo key, model, `task_type`, `novel_slug`, `job_id`, `status_code`, token đầu vào/ra và `duration_ms`.
- Bổ sung kiểu `AiApiKeySummary`, `AiUsageLogEntry`, `AiKeyTier`, `AiKeyStatus` trong `src/types/novel.ts`.
- Repository `src/lib/key-pool-repo.ts`:
  - `listApiKeysForAdminDb()`: Tổng hợp key từ PostgreSQL (chỉ trả metadata + `keyPreview`) và các key từ biến môi trường chưa trùng fingerprint.
  - `addApiKeysDb()`, `updateApiKeyDb()`, `deleteApiKeyDb()`, `getDecryptedApiKeyByIdDb()`.
  - `getCandidatePoolKeys()`: Tự động reset `requests_today`, `tokens_today` và `exhausted_models` khi bước sang ngày mới theo `America/Los_Angeles`, lọc bỏ key tắt / `invalid` / đang cooldown / đã hết lượt ngày trên model đang gọi, sắp xếp theo `(priority ASC, requests_today ASC, last_used_at ASC)`.
  - `recordKeySuccess()` & `recordKeyFailure()`: Cập nhật trạng thái DB (và trạng thái bộ nhớ tạm cho env key) sau mỗi lần gọi API.

### 2.3. Bộ định tuyến 2 chiều & Tích hợp Cloud (`src/lib/llm-provider.ts`, `src/lib/factory-cloud.ts`)
- **`KeyPoolGeminiProvider`**:
  - Thử lần lượt mọi key khả dụng trên model ưu tiên (`gemini-3.5-flash-lite` cho cả `writer` và `utility` mặc định) trước khi chuyển sang model dự phòng (`gemini-3.5-flash`, `gemini-3.6-flash`).
  - Ghi lại `getLastUsedModel()` và `getLastUsedKeyLabel()` để báo rõ key và model nào vừa thực thi.
- **`resolveCloudProviderWithPool()` & `getCloudProviderStatusAsync()`**:
  - Tích hợp vào `src/lib/factory-cloud.ts`, `src/app/api/admin/factory/route.ts`, `src/app/api/admin/factory/run/route.ts` và `src/app/api/cron/factory/route.ts`.
  - Ngay cả khi chưa đặt `GEMINI_API_KEY` trong Vercel Env, chỉ cần thêm key vào DB Pool qua `/admin` là hệ thống đã sẵn sàng chạy Gemini Cloud.

### 2.4. API Routes & Giao diện Admin (`src/app/api/admin/factory/keys/**`, `src/components/admin/KeyPoolSection.tsx`, `src/components/admin/FactoryPanel.tsx`)
- `GET / POST / PATCH / DELETE /api/admin/factory/keys`: Quản trị danh sách key (thêm 1 key hoặc dán hàng loạt, bật/tắt, xóa cooldown, xóa key; tất cả yêu cầu `isAdminAuthenticated()`).
- `POST /api/admin/factory/keys/[id]/test`: Giải mã server-side, gửi test nhẹ tới Gemini (`gemini-3.5-flash-lite`), cập nhật trạng thái và trả về độ trễ (`ms`) mà không lộ key.
- Tab **API Keys & Quota** trong `FactoryPanel` (`src/components/admin/KeyPoolSection.tsx`) hiển thị số key khả dụng, lượt dùng trong ngày PT, biểu mẫu nhập đơn/hàng loạt, bảng thao tác từng key và bảng 25 log gần nhất.
- Thẻ `Gemini API` trên đầu `FactoryPanel` hiển thị số lượng key khả dụng (`Sẵn sàng (gemini-3.5-flash-lite · N key)`), đồng thời thông báo sau khi chạy `Viết ngay` hoặc `Đồng bộ` có kèm tên key vừa dùng.

---

## 3. Kết quả Kiểm thử & Kiểm chứng

| Hạng mục kiểm tra | Kết quả | Chi tiết quan sát thực tế |
|---|---|---|
| `npm.cmd test` | **Pass 56/56** | 13 suites pass (`auth.test.ts`, `crypto-keys.test.ts`, `factory.test.ts`, `llm-provider.test.ts`, `novels.test.ts`); `tests/factory-integration.test.ts` ở trạng thái `# SKIP` khi không truyền `TEST_DATABASE_URL`. |
| `npm.cmd run lint` | **Pass (0 lỗi)** | ESLint không còn lỗi hay cảnh báo (đã xử lý triệt để `react-hooks/set-state-in-effect` trong `KeyPoolSection.tsx`). |
| `npm.cmd run build` | **Pass (59/59 trang)** | Turbopack compile + TypeScript check thành công, bao gồm route mới `/api/admin/factory/keys` và `/api/admin/factory/keys/[id]/test`. |
| `node --env-file=.env.local --test tests/factory-integration.test.ts` | **Fail kết nối (`28P01`)** | 11/11 case trên nhánh Neon thử báo `password authentication failed for user 'neondb_owner'` (`TEST_DATABASE_URL` trong `.env.local` đang dùng mật khẩu cũ/hết hạn). Production DB không bị ảnh hưởng. |

### Unit Test mới đã bổ sung
- [tests/crypto-keys.test.ts](file:///d:/Projects/TruyenAI/tests/crypto-keys.test.ts): Kiểm tra mã hóa/giải mã AES-256-GCM, từ chối authTag bị sửa, fingerprint, masking, mốc ngày `America/Los_Angeles` và parse `GEMINI_API_KEYS`.
- [tests/llm-provider.test.ts](file:///d:/Projects/TruyenAI/tests/llm-provider.test.ts): Kiểm tra `KeyPoolGeminiProvider` xoay vòng qua 3 tài khoản (`429` daily quota → `401` invalid key → `200` thành công) trên cùng model `gemini-3.5-flash-lite` trước khi hạ model.
- [tests/factory-integration.test.ts](file:///d:/Projects/TruyenAI/tests/factory-integration.test.ts): Bổ sung test case cho `ai_api_keys` (mã hóa, chống trùng fingerprint, đánh dấu hết lượt ngày và chuyển sang key kế tiếp) — sẵn sàng chạy ngay khi cập nhật lại `TEST_DATABASE_URL` hợp lệ.

---

## 4. Việc cần làm trước khi sang Sprint 2 & Deploy Production

1. **Cập nhật `TEST_DATABASE_URL` (khuyến nghị)**: Lấy connection string nhánh Neon test mới và chạy lại:
   ```powershell
   node --env-file=.env.local --test tests/factory-integration.test.ts
   ```
   để xác nhận migration `ai_api_keys` / `ai_usage_logs` trên Neon branch thử trước khi deploy Production.
2. **Thiết lập `API_KEY_ENCRYPTION_SECRET` trên Vercel (Production & Preview)**: Tạo chuỗi bí mật ngẫu nhiên cố định (32+ ký tự) để việc đổi `ADMIN_PASSWORD` trong tương lai không làm thay đổi khóa giải mã các API key đã lưu trong DB.
3. **Commit & Push lên `main`**: Deploy lên Vercel, sau đó vào `/admin` → **Nhà máy AI** → tab **API Keys & Quota** để thêm các Gemini API key từ các tài khoản Gmail khác nhau và bấm **Test Key** xác nhận.
4. **Sẵn sàng bước sang Sprint 2**: Nâng cấp **Editorial QA Room** (`Targeted Polish` sửa theo chỉ dẫn, Split View, và Batch Production UI).

