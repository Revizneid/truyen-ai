"use client";

import { useEffect, useState } from "react";
import {
  BarChart3,
  Check,
  KeyRound,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Zap,
} from "lucide-react";
import { apiFetch, formatApiErrorMessage } from "@/lib/api-fetch";
import { ConfirmDialog } from "@/components/admin/ConfirmDialog";
import type {
  AiApiKeySummary,
  AiKeyTier,
  AiUsageLogEntry,
  StudioWeeklyAnalytics,
} from "@/types/novel";

interface KeyPoolSectionProps {
  dbConnected: boolean;
  onNotice: (msg: string, kind?: "success" | "error") => void;
  onPoolChanged?: () => void;
}

const STATUS_BADGE: Record<AiApiKeySummary["status"], { label: string; cls: string }> = {
  active: {
    label: "Hoạt động",
    cls: "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  },
  cooldown: {
    label: "Đang nghỉ RPM",
    cls: "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300",
  },
  exhausted: {
    label: "Hết lượt ngày",
    cls: "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300",
  },
  invalid: {
    label: "Key lỗi",
    cls: "border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-300",
  },
};

export function KeyPoolSection({
  dbConnected,
  onNotice,
  onPoolChanged,
}: KeyPoolSectionProps) {
  const [keys, setKeys] = useState<AiApiKeySummary[]>([]);
  const [recentLogs, setRecentLogs] = useState<AiUsageLogEntry[]>([]);
  const [analytics, setAnalytics] = useState<StudioWeeklyAnalytics | null>(null);
  const [todayPt, setTodayPt] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [cleaningDb, setCleaningDb] = useState(false);
  const [testingId, setTestingId] = useState<number | null>(null);

  const [bulkMode, setBulkMode] = useState(false);
  const [label, setLabel] = useState("");
  const [accountHint, setAccountHint] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [tier, setTier] = useState<AiKeyTier>("free");
  const [priority, setPriority] = useState(100);
  const [bulkText, setBulkText] = useState("");
  const [pendingDeleteKey, setPendingDeleteKey] = useState<{
    id: number;
    label: string;
  } | null>(null);

  const loadPool = async () => {
    setLoading(true);
    try {
      const [data, aData] = await Promise.all([
        apiFetch<{
          keys?: AiApiKeySummary[];
          recentLogs?: AiUsageLogEntry[];
          todayPt?: string;
        }>("/api/admin/factory/keys"),
        apiFetch<{ analytics?: StudioWeeklyAnalytics }>(
          "/api/admin/factory/analytics?days=14"
        ),
      ]);
      setKeys(data.keys ?? []);
      setRecentLogs(data.recentLogs ?? []);
      setTodayPt(data.todayPt ?? "");
      if (aData.analytics) setAnalytics(aData.analytics);
    } catch (error) {
      onNotice(formatApiErrorMessage(error, "Bấm Làm mới để tải lại Pool."), "error");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let active = true;
    Promise.all([
      apiFetch<{
        keys?: AiApiKeySummary[];
        recentLogs?: AiUsageLogEntry[];
        todayPt?: string;
      }>("/api/admin/factory/keys"),
      apiFetch<{ analytics?: StudioWeeklyAnalytics }>(
        "/api/admin/factory/analytics?days=14"
      ),
    ])
      .then(([data, aData]) => {
        if (!active) return;
        setKeys(data.keys ?? []);
        setRecentLogs(data.recentLogs ?? []);
        setTodayPt(data.todayPt ?? "");
        if (aData.analytics) {
          setAnalytics(aData.analytics);
        }
      })
      .catch((error) => {
        if (active) {
          onNotice(formatApiErrorMessage(error, "Bấm Làm mới để tải lại Pool."), "error");
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleAddKeys = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dbConnected) {
      onNotice("Cần kết nối PostgreSQL để lưu API Key vào Pool.", "error");
      return;
    }
    setSaving(true);
    try {
      const payload = bulkMode
        ? { provider: "gemini", bulkText, tier }
        : { provider: "gemini", label, accountHint, apiKey, tier, priority };

      const data = await apiFetch<{
        addedCount?: number;
        skippedDuplicates?: number;
      }>("/api/admin/factory/keys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      setLabel("");
      setAccountHint("");
      setApiKey("");
      setBulkText("");
      await loadPool();
      onPoolChanged?.();
      onNotice(
        `Đã thêm ${data.addedCount ?? 0} key mới${data.skippedDuplicates ? ` (bỏ qua ${data.skippedDuplicates} key trùng)` : ""}.`,
        "success"
      );
    } catch (error) {
      onNotice(formatApiErrorMessage(error), "error");
    } finally {
      setSaving(false);
    }
  };

  const handleTestKey = async (id: number) => {
    setTestingId(id);
    try {
      const data = await apiFetch<{
        label?: string;
        model?: string;
        latencyMs?: number;
      }>(`/api/admin/factory/keys/${id}/test`, {
        method: "POST",
      });
      await loadPool();
      onPoolChanged?.();
      onNotice(
        `Key "${data.label}" hoạt động tốt (${data.model}, ${data.latencyMs}ms).`,
        "success"
      );
    } catch (error) {
      await loadPool().catch(() => {});
      onPoolChanged?.();
      onNotice(formatApiErrorMessage(error), "error");
    } finally {
      setTestingId(null);
    }
  };

  const handlePatchKey = async (
    id: number,
    patch: { enabled?: boolean; clearCooldown?: boolean }
  ) => {
    setSaving(true);
    try {
      await apiFetch("/api/admin/factory/keys", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, ...patch }),
      });
      await loadPool();
      onPoolChanged?.();
      onNotice(
        patch.clearCooldown
          ? "Đã xóa cooldown / reset trạng thái key."
          : "Đã cập nhật trạng thái key.",
        "success"
      );
    } catch (error) {
      onNotice(formatApiErrorMessage(error), "error");
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteKey = async (id: number, keyLabel: string) => {
    setSaving(true);
    try {
      await apiFetch("/api/admin/factory/keys", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      });
      setPendingDeleteKey(null);
      await loadPool();
      onPoolChanged?.();
      onNotice(`Đã xóa key "${keyLabel}".`, "success");
    } catch (error) {
      onNotice(formatApiErrorMessage(error), "error");
    } finally {
      setSaving(false);
    }
  };

  const handleRunMaintenance = async () => {
    if (!dbConnected) return;
    setCleaningDb(true);
    try {
      const data = await apiFetch<{
        recoveredLeases?: number;
        deletedUsageLogs?: number;
        compactedJobPrompts?: number;
      }>("/api/admin/factory/maintenance", {
        method: "POST",
      });
      await loadPool();
      onNotice(
        `Đã tối ưu DB: mở khóa ${data.recoveredLeases ?? 0} job treo, xóa ${data.deletedUsageLogs ?? 0} log >30 ngày, nén ${data.compactedJobPrompts ?? 0} prompt job cũ.`,
        "success"
      );
    } catch (error) {
      onNotice(formatApiErrorMessage(error), "error");
    } finally {
      setCleaningDb(false);
    }
  };

  const activeCount = keys.filter((k) => k.enabled && k.status !== "invalid").length;
  const totalRequestsToday = keys.reduce((acc, k) => acc + k.requestsToday, 0);

  return (
    <div className="space-y-6">
      {/* Pool Overview + Add Form */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Add Key Form */}
        <form
          onSubmit={handleAddKeys}
          className="space-y-3 rounded-lg border border-hairline bg-elevated/50 p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-3">
            <div className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-ink" />
              <h3 className="font-serif text-base font-semibold text-ink">
                Thêm Gemini API Key (Đa tài khoản)
              </h3>
            </div>
            <button
              type="button"
              onClick={() => setBulkMode((v) => !v)}
              className="rounded border border-hairline bg-page px-2.5 py-1 text-[11px] text-ink hover:bg-surface cursor-pointer"
            >
              {bulkMode ? "Nhập từng key" : "Dán nhiều key"}
            </button>
          </div>

          <p className="text-[11px] leading-relaxed text-muted">
            Mỗi tài khoản Gmail / Google Cloud Project riêng có hạn mức Free Tier độc lập. Key
            được mã hóa <strong className="text-ink">AES-256-GCM</strong> trước khi lưu DB và
            không bao giờ gửi lại trình duyệt.
          </p>

          {bulkMode ? (
            <div>
              <label className="mb-1 block text-muted">
                Mỗi dòng 1 key theo mẫu: <code>Tên tài khoản | AIza... | free</code>
              </label>
              <textarea
                rows={4}
                value={bulkText}
                onChange={(e) => setBulkText(e.target.value)}
                placeholder={"Gmail 1 - Project A | AIzaSy... | free\nGmail 2 - Project B | AIzaSy... | free"}
                className="w-full rounded-md border border-hairline bg-page px-3 py-2 font-mono text-[11px] text-ink"
              />
            </div>
          ) : (
            <div className="space-y-2.5">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-muted">Tên gợi nhớ</label>
                  <input
                    type="text"
                    required
                    value={label}
                    onChange={(e) => setLabel(e.target.value)}
                    placeholder="Ví dụ: Gmail 2 - Studio"
                    className="w-full rounded-md border border-hairline bg-page px-3 py-1.5 text-ink"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-muted">Tài khoản / Project (tuỳ chọn)</label>
                  <input
                    type="text"
                    value={accountHint}
                    onChange={(e) => setAccountHint(e.target.value)}
                    placeholder="user2@gmail.com"
                    className="w-full rounded-md border border-hairline bg-page px-3 py-1.5 text-ink"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-muted">Gemini API Key</label>
                <input
                  type="password"
                  required
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  placeholder="AIzaSy..."
                  className="w-full rounded-md border border-hairline bg-page px-3 py-1.5 font-mono text-ink"
                />
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-muted">Gói tài khoản</label>
              <select
                value={tier}
                onChange={(e) => setTier(e.target.value as AiKeyTier)}
                className="w-full rounded-md border border-hairline bg-page px-2.5 py-1.5 text-ink"
              >
                <option value="free">Free Tier</option>
                <option value="paid">Paid / Billing</option>
              </select>
            </div>
            {!bulkMode && (
              <div>
                <label className="mb-1 block text-muted">Độ ưu tiên (nhỏ chạy trước)</label>
                <input
                  type="number"
                  min={1}
                  max={9999}
                  value={priority}
                  onChange={(e) => setPriority(Number(e.target.value))}
                  className="w-full rounded-md border border-hairline bg-page px-2.5 py-1.5 font-mono text-ink"
                />
              </div>
            )}
          </div>

          <button
            type="submit"
            disabled={saving || !dbConnected}
            className="inline-flex items-center gap-1.5 rounded-md bg-accent px-4 py-2 font-medium text-accent-contrast hover:opacity-85 disabled:opacity-50 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{saving ? "Đang lưu..." : "Lưu vào Pool"}</span>
          </button>
        </form>

        {/* Pool Summary & Recent Logs */}
        <section className="space-y-3 rounded-lg border border-hairline bg-elevated/50 p-5">
          <div className="flex items-center justify-between border-b border-hairline pb-3">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-ink" />
              <h3 className="font-serif text-base font-semibold text-ink">
                Trạng thái Pool & Nhật ký gần nhất
              </h3>
            </div>
            <button
              type="button"
              onClick={() => void loadPool()}
              className="inline-flex items-center gap-1 rounded border border-hairline bg-page px-2.5 py-1 text-[11px] text-ink hover:bg-surface cursor-pointer"
            >
              <RefreshCw className="h-3 w-3" />
              <span>Làm mới</span>
            </button>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div className="rounded border border-hairline bg-page p-2.5">
              <span className="block text-[10px] text-muted">Key khả dụng</span>
              <strong className="font-mono text-sm text-ink">
                {activeCount}/{keys.length}
              </strong>
            </div>
            <div className="rounded border border-hairline bg-page p-2.5">
              <span className="block text-[10px] text-muted">Lượt hôm nay (PT)</span>
              <strong className="font-mono text-sm text-ink">{totalRequestsToday}</strong>
            </div>
            <div className="rounded border border-hairline bg-page p-2.5">
              <span className="block text-[10px] text-muted">Chu kỳ ngày (PT)</span>
              <strong className="font-mono text-xs text-ink">{todayPt || "-"}</strong>
            </div>
          </div>

          {recentLogs.length === 0 ? (
            <p className="py-6 text-center text-muted">
              Chưa có nhật ký gọi Gemini từ DB Key Pool.
            </p>
          ) : (
            <ul className="max-h-56 divide-y divide-hairline overflow-y-auto rounded border border-hairline bg-page">
              {recentLogs.map((log) => (
                <li key={log.id} className="flex items-center justify-between gap-2 px-3 py-2 text-[11px]">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`rounded px-1.5 py-0.2 font-mono text-[10px] ${
                          log.statusCode === 200
                            ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                            : "bg-red-500/15 text-red-700 dark:text-red-300"
                        }`}
                      >
                        {log.statusCode}
                      </span>
                      <span className="font-medium text-ink">{log.keyLabel}</span>
                      <span className="font-mono text-muted">{log.model}</span>
                      <span className="rounded border border-hairline px-1 text-[10px] text-muted">
                        {log.taskType}
                      </span>
                    </div>
                    {log.errorMessage && (
                      <p className="truncate text-[10px] text-red-600 dark:text-red-400">
                        {log.errorMessage}
                      </p>
                    )}
                  </div>
                  <div className="shrink-0 text-right font-mono text-[10px] text-muted">
                    <div>{log.durationMs}ms</div>
                    {log.outputTokens > 0 && <div>{log.outputTokens} tok</div>}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* Key Table */}
      <section className="rounded-lg border border-hairline bg-elevated/50 p-5">
        <h3 className="mb-3 font-serif text-base font-semibold text-ink">
          Danh sách API Key trong Pool ({keys.length})
        </h3>
        {loading ? (
          <p className="py-6 text-center text-muted">Đang tải danh sách API key...</p>
        ) : keys.length === 0 ? (
          <p className="py-6 text-center text-muted">
            Chưa có API key nào. Thêm key ở biểu mẫu trên hoặc cấu hình GEMINI_API_KEY / GEMINI_API_KEYS.
          </p>
        ) : (
          <ul className="divide-y divide-hairline rounded border border-hairline bg-page">
            {keys.map((k, idx) => {
              const badge = STATUS_BADGE[k.status];
              const exhaustedList = Object.keys(k.exhaustedModels);
              return (
                <li
                  key={k.id ?? `env-${idx}-${k.keyPreview}`}
                  className="flex flex-col justify-between gap-3 p-3.5 sm:flex-row sm:items-center"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-serif text-sm font-semibold text-ink">
                        {k.label}
                      </span>
                      <code className="rounded border border-hairline bg-surface px-1.5 py-0.5 font-mono text-[10px] text-muted">
                        {k.keyPreview}
                      </code>
                      <span className={`rounded border px-2 py-0.5 font-mono text-[10px] ${badge.cls}`}>
                        {k.enabled ? badge.label : "Đã tắt"}
                      </span>
                      <span className="rounded border border-hairline px-1.5 py-0.5 font-mono text-[10px] text-muted">
                        {k.source === "db" ? "DB Mã hóa" : "Env"} · {k.tier} · P{k.priority}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-[11px] text-muted">
                      {k.accountHint && <span>Tài khoản: {k.accountHint}</span>}
                      <span>Hôm nay: {k.requestsToday} lượt / {k.tokensToday.toLocaleString("vi-VN")} tok</span>
                      {exhaustedList.length > 0 && (
                        <span className="text-amber-700 dark:text-amber-400">
                          Hết ngày: {exhaustedList.join(", ")}
                        </span>
                      )}
                    </div>
                    {k.lastError && (
                      <p className="text-[10px] text-red-600 dark:text-red-400">
                        Lỗi gần nhất: {k.lastError}
                      </p>
                    )}
                  </div>

                  {k.id !== null && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        disabled={testingId === k.id}
                        onClick={() => void handleTestKey(k.id!)}
                        className="inline-flex items-center gap-1 rounded border border-hairline px-2.5 py-1 text-[11px] text-ink hover:bg-surface disabled:opacity-50 cursor-pointer"
                      >
                        <Zap className="h-3 w-3" />
                        <span>{testingId === k.id ? "Đang test..." : "Test Key"}</span>
                      </button>
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => void handlePatchKey(k.id!, { enabled: !k.enabled })}
                        className="inline-flex items-center gap-1 rounded border border-hairline px-2 py-1 text-[11px] text-muted hover:text-ink cursor-pointer"
                      >
                        <Check className="h-3 w-3" />
                        <span>{k.enabled ? "Tắt" : "Bật"}</span>
                      </button>
                      {(k.status !== "active" || exhaustedList.length > 0) && (
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => void handlePatchKey(k.id!, { clearCooldown: true })}
                          className="inline-flex items-center gap-1 rounded border border-hairline px-2 py-1 text-[11px] text-ink hover:bg-surface cursor-pointer"
                        >
                          <RotateCcw className="h-3 w-3" />
                          <span>Reset</span>
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() =>
                          setPendingDeleteKey({ id: k.id!, label: k.label })
                        }
                        className="rounded border border-hairline p-1.5 text-muted hover:text-ink cursor-pointer"
                        title="Xóa key"
                        aria-label={`Xóa key ${k.label}`}
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* Weekly Analytics & DB Maintenance */}
      <section className="space-y-4 rounded-lg border border-hairline bg-elevated/50 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-3">
          <div className="flex items-center gap-2">
            <BarChart3 className="h-4 w-4 text-ink" />
            <div>
              <h3 className="font-serif text-base font-semibold text-ink">
                Thống kê Sản lượng & Chi phí (14 ngày)
              </h3>
              <p className="text-[11px] text-muted">
                Theo dõi số chương hoàn tất, lượng token, độ trễ và dọn dẹp log cho quy mô 100+ chương.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={!dbConnected || cleaningDb}
            onClick={() => void handleRunMaintenance()}
            className="inline-flex items-center gap-1.5 rounded border border-hairline bg-page px-3 py-1.5 text-xs font-medium text-ink hover:bg-surface disabled:opacity-50 cursor-pointer"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>{cleaningDb ? "Đang dọn dẹp..." : "Dọn dẹp & Tối ưu DB"}</span>
          </button>
        </div>

        {!analytics ? (
          <p className="py-4 text-xs text-muted">
            {loading ? "Đang tải dữ liệu thống kê..." : "Chưa có dữ liệu thống kê."}
          </p>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded border border-hairline bg-page p-3">
                <p className="text-[10px] uppercase tracking-wider text-muted">Chương hoàn tất</p>
                <p className="mt-1 font-serif text-lg font-semibold text-ink">
                  {analytics.totals.totalChapters} ch.
                </p>
                <p className="text-[10px] text-muted">
                  QA TB: {analytics.totals.avgQaScore !== null ? `${analytics.totals.avgQaScore}/100` : "-"}
                </p>
              </div>
              <div className="rounded border border-hairline bg-page p-3">
                <p className="text-[10px] uppercase tracking-wider text-muted">Lượt gọi & Tỉ lệ đạt</p>
                <p className="mt-1 font-serif text-lg font-semibold text-ink">
                  {analytics.totals.totalRequests} req
                </p>
                <p className="text-[10px] text-muted">
                  OK: {analytics.totals.successRate}% · {analytics.totals.avgLatencyMs}ms TB
                </p>
              </div>
              <div className="rounded border border-hairline bg-page p-3">
                <p className="text-[10px] uppercase tracking-wider text-muted">Tổng Tokens (In / Out)</p>
                <p className="mt-1 font-mono text-sm font-semibold text-ink">
                  {(
                    analytics.totals.totalPromptTokens + analytics.totals.totalOutputTokens
                  ).toLocaleString("vi-VN")}
                </p>
                <p className="text-[10px] text-muted">
                  {analytics.totals.totalPromptTokens.toLocaleString("vi-VN")} /{" "}
                  {analytics.totals.totalOutputTokens.toLocaleString("vi-VN")}
                </p>
              </div>
              <div className="rounded border border-hairline bg-page p-3">
                <p className="text-[10px] uppercase tracking-wider text-muted">Chi phí & Tiết kiệm Free</p>
                <p className="mt-1 font-mono text-sm font-semibold text-ink">
                  ${analytics.totals.totalEstimatedUsd.toFixed(4)}
                </p>
                <p className="text-[10px] text-emerald-700 dark:text-emerald-300">
                  Tiết kiệm: ~${analytics.totals.totalFreeTierSavedUsd.toFixed(4)}
                </p>
              </div>
            </div>

            {/* 14-day Daily Bar Strip */}
            <div className="rounded border border-hairline bg-page p-3">
              <p className="mb-2 text-[11px] font-medium text-ink">
                Biểu đồ lượt gọi & chương hoàn tất 14 ngày gần nhất (giờ VN)
              </p>
              <div className="flex h-24 items-end gap-1.5">
                {(() => {
                  const maxReq = Math.max(
                    1,
                    ...analytics.daily.map((d) => Math.max(d.requests, d.chaptersCompleted * 3))
                  );
                  return analytics.daily.map((day) => {
                    const reqHeight = Math.max(
                      day.requests > 0 ? 8 : 2,
                      Math.round((day.requests / maxReq) * 100)
                    );
                    return (
                      <div
                        key={day.date}
                        className="flex flex-1 flex-col items-center justify-end gap-1"
                        title={`${day.date}: ${day.requests} req, ${day.chaptersCompleted} chương, ${(day.promptTokens + day.outputTokens).toLocaleString("vi-VN")} tok`}
                      >
                        <div className="flex w-full items-end justify-center gap-0.5 h-16">
                          <div
                            className="w-full rounded-t bg-accent/80 transition-all"
                            style={{ height: `${reqHeight}%` }}
                          />
                        </div>
                        <span className="font-mono text-[9px] text-muted">
                          {day.date.slice(5)}
                        </span>
                      </div>
                    );
                  });
                })()}
              </div>
            </div>

            {(analytics.byModel.length > 0 || analytics.byNovel.length > 0) && (
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <div className="rounded border border-hairline bg-page p-3">
                  <p className="mb-2 text-[11px] font-semibold text-ink">Theo Model</p>
                  <ul className="space-y-1.5 text-[11px]">
                    {analytics.byModel.map((m) => (
                      <li key={m.model} className="flex items-center justify-between gap-2">
                        <span className="font-mono text-ink">{m.model}</span>
                        <span className="font-mono text-muted">
                          {m.requests} req · {(m.promptTokens + m.outputTokens).toLocaleString("vi-VN")} tok · {m.avgLatencyMs}ms
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
                <div className="rounded border border-hairline bg-page p-3">
                  <p className="mb-2 text-[11px] font-semibold text-ink">Theo Truyện</p>
                  <ul className="space-y-1.5 text-[11px]">
                    {analytics.byNovel.map((n) => (
                      <li key={n.novelSlug} className="flex items-center justify-between gap-2">
                        <span className="font-medium text-ink">{n.novelSlug}</span>
                        <span className="font-mono text-muted">
                          {n.chaptersCompleted} ch. · {n.totalTokens.toLocaleString("vi-VN")} tok
                          {n.avgQaScore !== null ? ` · QA ${n.avgQaScore}` : ""}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      <ConfirmDialog
        open={Boolean(pendingDeleteKey)}
        title="Xóa Gemini API Key khỏi Pool?"
        description={
          pendingDeleteKey
            ? `Key "${pendingDeleteKey.label}" sẽ bị xóa vĩnh viễn khỏi Pool và không thể hoàn tác.`
            : ""
        }
        confirmLabel="Xóa key"
        busy={saving}
        onCancel={() => setPendingDeleteKey(null)}
        onConfirm={() => {
          if (pendingDeleteKey) {
            void handleDeleteKey(pendingDeleteKey.id, pendingDeleteKey.label);
          }
        }}
      />
    </div>
  );
}
