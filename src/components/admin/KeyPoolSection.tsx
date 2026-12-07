"use client";

import { useEffect, useState } from "react";
import {
  Check,
  KeyRound,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Trash2,
  Zap,
} from "lucide-react";
import type { AiApiKeySummary, AiKeyTier, AiUsageLogEntry } from "@/types/novel";

interface KeyPoolSectionProps {
  dbConnected: boolean;
  onNotice: (msg: string) => void;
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
  const [todayPt, setTodayPt] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testingId, setTestingId] = useState<number | null>(null);

  const [bulkMode, setBulkMode] = useState(false);
  const [label, setLabel] = useState("");
  const [accountHint, setAccountHint] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [tier, setTier] = useState<AiKeyTier>("free");
  const [priority, setPriority] = useState(100);
  const [bulkText, setBulkText] = useState("");

  const loadPool = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/factory/keys");
      if (!res.ok) return;
      const data = (await res.json()) as {
        keys?: AiApiKeySummary[];
        recentLogs?: AiUsageLogEntry[];
        todayPt?: string;
      };
      setKeys(data.keys ?? []);
      setRecentLogs(data.recentLogs ?? []);
      setTodayPt(data.todayPt ?? "");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let active = true;
    fetch("/api/admin/factory/keys")
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          data: {
            keys?: AiApiKeySummary[];
            recentLogs?: AiUsageLogEntry[];
            todayPt?: string;
          } | null
        ) => {
          if (!active || !data) return;
          setKeys(data.keys ?? []);
          setRecentLogs(data.recentLogs ?? []);
          setTodayPt(data.todayPt ?? "");
        }
      )
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleAddKeys = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dbConnected) {
      onNotice("Cần kết nối PostgreSQL để lưu API Key vào Pool.");
      return;
    }
    setSaving(true);
    try {
      const payload = bulkMode
        ? { provider: "gemini", bulkText, tier }
        : { provider: "gemini", label, accountHint, apiKey, tier, priority };

      const res = await fetch("/api/admin/factory/keys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        addedCount?: number;
        skippedDuplicates?: number;
      };
      if (!res.ok || !data.ok) {
        onNotice(data.error || "Không thể thêm API key.");
        return;
      }
      setLabel("");
      setAccountHint("");
      setApiKey("");
      setBulkText("");
      await loadPool();
      onPoolChanged?.();
      onNotice(
        `Đã thêm ${data.addedCount ?? 0} key mới${data.skippedDuplicates ? ` (bỏ qua ${data.skippedDuplicates} key trùng)` : ""}.`
      );
    } finally {
      setSaving(false);
    }
  };

  const handleTestKey = async (id: number) => {
    setTestingId(id);
    try {
      const res = await fetch(`/api/admin/factory/keys/${id}/test`, {
        method: "POST",
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        label?: string;
        model?: string;
        latencyMs?: number;
        error?: string;
      };
      await loadPool();
      onPoolChanged?.();
      if (res.ok && data.ok) {
        onNotice(
          `Key "${data.label}" hoạt động tốt (${data.model}, ${data.latencyMs}ms).`
        );
      } else {
        onNotice(data.error || `Test key "${data.label ?? id}" thất bại.`);
      }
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
      const res = await fetch("/api/admin/factory/keys", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, ...patch }),
      });
      if (res.ok) {
        await loadPool();
        onPoolChanged?.();
        onNotice(
          patch.clearCooldown
            ? "Đã xóa cooldown / reset trạng thái key."
            : "Đã cập nhật trạng thái key."
        );
      }
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteKey = async (id: number, keyLabel: string) => {
    setSaving(true);
    try {
      const res = await fetch("/api/admin/factory/keys", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      });
      if (res.ok) {
        await loadPool();
        onPoolChanged?.();
        onNotice(`Đã xóa key "${keyLabel}".`);
      }
    } finally {
      setSaving(false);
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
                        onClick={() => void handleDeleteKey(k.id!, k.label)}
                        className="rounded border border-hairline p-1.5 text-muted hover:text-ink cursor-pointer"
                        title="Xóa key"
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
    </div>
  );
}
