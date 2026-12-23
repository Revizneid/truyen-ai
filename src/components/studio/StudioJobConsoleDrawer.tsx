"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { RefreshCw, Terminal, X } from "lucide-react";
import { apiFetch, formatApiErrorMessage } from "@/lib/api-fetch";
import { useModalAccessibility } from "@/components/admin/ConfirmDialog";
import type { FactoryJobConsoleData } from "@/lib/factory-repo";

const STAGE_STEPS = [
  { id: "queued", label: "Hàng đợi" },
  { id: "outline_done", label: "Dàn ý" },
  { id: "draft_done", label: "Bản thảo" },
  { id: "length_checked", label: "Độ dài" },
  { id: "summary_done", label: "Tóm tắt" },
  { id: "critic_done", label: "Critic" },
] as const;

export function StudioJobConsoleDrawer({
  jobId,
  onClose,
}: {
  jobId: number | null;
  onClose: () => void;
}) {
  const drawerRef = useRef<HTMLDivElement>(null);
  const [data, setData] = useState<FactoryJobConsoleData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [autoPoll, setAutoPoll] = useState(true);

  useModalAccessibility(jobId !== null, onClose, drawerRef);

  const loadLogs = useCallback(async () => {
    if (jobId === null) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<FactoryJobConsoleData & { ok: boolean }>(
        `/api/admin/factory/jobs/${jobId}/logs`
      );
      setData(res);
    } catch (err) {
      setError(formatApiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [jobId]);

  useEffect(() => {
    if (jobId === null) return;
    let cancelled = false;
    apiFetch<FactoryJobConsoleData & { ok: boolean }>(
      `/api/admin/factory/jobs/${jobId}/logs`
    )
      .then((res) => {
        if (!cancelled) {
          setData(res);
          setError(null);
        }
      })
      .catch((err) => {
        if (!cancelled) setError(formatApiErrorMessage(err));
      });
    return () => {
      cancelled = true;
    };
  }, [jobId]);

  useEffect(() => {
    if (jobId === null || !autoPoll || data?.job.status !== "running") return;
    const timer = window.setInterval(() => {
      void loadLogs();
    }, 5000);
    return () => window.clearInterval(timer);
  }, [jobId, autoPoll, data?.job.status, loadLogs]);

  if (jobId === null) return null;

  const currentStageIdx = STAGE_STEPS.findIndex((s) => s.id === data?.job.stage);

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/50"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={drawerRef}
        role="dialog"
        aria-modal="true"
        aria-label={`Console job #${jobId}`}
        tabIndex={-1}
        className="flex h-full w-full max-w-2xl flex-col border-l border-hairline bg-page text-xs shadow-2xl focus:outline-none"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline px-4 py-3">
          <div className="flex items-center gap-2">
            <Terminal className="h-4 w-4 text-ink" />
            <h3 className="font-serif text-base font-semibold text-ink">
              Console Job #{jobId}
              {data ? ` · Chương ${data.job.targetChapter}` : ""}
            </h3>
          </div>
          <div className="flex items-center gap-2">
            {data?.job.status === "running" && (
              <label className="inline-flex items-center gap-1.5 text-[11px] text-muted cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoPoll}
                  onChange={(e) => setAutoPoll(e.target.checked)}
                />
                <span>Tự làm mới 5s</span>
              </label>
            )}
            <button
              type="button"
              disabled={loading}
              onClick={() => void loadLogs()}
              className="inline-flex items-center gap-1 rounded border border-hairline bg-elevated px-2.5 py-1 text-ink hover:bg-surface disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`h-3 w-3 ${loading ? "animate-spin" : ""}`} />
              <span>Làm mới</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Đóng Console"
              className="rounded border border-hairline p-1 text-muted hover:text-ink cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          {error ? (
            <p className="rounded border border-red-400/50 bg-red-500/10 p-3 text-red-700 dark:text-red-300">
              {error}
            </p>
          ) : !data || data.job.id !== jobId ? (
            <p className="py-8 text-center text-muted">Đang tải log job...</p>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <div className="rounded border border-hairline bg-elevated/60 p-2.5">
                  <span className="block text-[10px] text-muted">Trạng thái</span>
                  <strong className="font-mono text-ink">{data.job.status}</strong>
                </div>
                <div className="rounded border border-hairline bg-elevated/60 p-2.5">
                  <span className="block text-[10px] text-muted">Runner / Prompt</span>
                  <strong className="font-mono text-ink">
                    {data.job.runner} • {data.job.promptVersion}
                  </strong>
                </div>
                <div className="rounded border border-hairline bg-elevated/60 p-2.5">
                  <span className="block text-[10px] text-muted">Số lần thử</span>
                  <strong className="font-mono text-ink">{data.job.attempts}</strong>
                </div>
                <div className="rounded border border-hairline bg-elevated/60 p-2.5">
                  <span className="block text-[10px] text-muted">Số chữ bản thảo</span>
                  <strong className="font-mono text-ink">
                    {data.stageSummary.wordCount > 0
                      ? data.stageSummary.wordCount.toLocaleString("vi-VN")
                      : "—"}
                  </strong>
                </div>
              </div>

              {/* Stage Progress */}
              <div className="space-y-2 rounded-lg border border-hairline bg-elevated/40 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium text-ink">Tiến độ stage (Resumable)</span>
                  {data.stageSummary.writingMode === "scene-by-scene" && (
                    <span className="rounded border border-sky-500/40 bg-sky-500/10 px-2 py-0.5 font-mono text-[10px] text-sky-800 dark:text-sky-300">
                      Từng cảnh: {data.stageSummary.completedScenes}/
                      {data.stageSummary.totalScenes || "?"}
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {STAGE_STEPS.map((step, idx) => {
                    const done = currentStageIdx >= idx;
                    return (
                      <span
                        key={step.id}
                        className={`rounded border px-2 py-1 font-mono text-[10px] ${
                          done
                            ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-800 dark:text-emerald-300"
                            : "border-hairline bg-page text-muted"
                        }`}
                      >
                        {idx + 1}. {step.label}
                      </span>
                    );
                  })}
                </div>
                {data.job.lastError && (
                  <p className="rounded border border-red-400/40 bg-red-500/10 px-2.5 py-1.5 text-[11px] text-red-700 dark:text-red-300">
                    Lỗi gần nhất: {data.job.lastError}
                  </p>
                )}
              </div>

              {/* Usage Logs Table */}
              <div className="space-y-2">
                <h4 className="font-medium text-ink">
                  Nhật ký gọi AI ({data.logs.length})
                </h4>
                {data.logs.length === 0 ? (
                  <p className="rounded border border-hairline bg-elevated/40 p-4 text-center text-muted">
                    Chưa có log API nào cho job này (nếu chạy bằng Z.ai Web local thì không ghi `ai_usage_logs`).
                  </p>
                ) : (
                  <div className="overflow-x-auto rounded border border-hairline bg-page">
                    <table className="w-full min-w-[540px] text-left text-[11px]">
                      <thead className="border-b border-hairline bg-surface text-muted">
                        <tr>
                          <th className="px-2.5 py-2 font-medium">Giờ</th>
                          <th className="px-2.5 py-2 font-medium">Bước</th>
                          <th className="px-2.5 py-2 font-medium">Model / Key</th>
                          <th className="px-2.5 py-2 font-medium">HTTP</th>
                          <th className="px-2.5 py-2 font-medium">Token (in/out)</th>
                          <th className="px-2.5 py-2 font-medium">Latency</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-hairline">
                        {data.logs.map((log) => (
                          <tr key={log.id} className="align-top">
                            <td className="px-2.5 py-2 font-mono text-[10px] text-muted">
                              {log.createdAt
                                ? new Date(log.createdAt).toLocaleTimeString("vi-VN", {
                                    timeZone: "Asia/Ho_Chi_Minh",
                                    hour: "2-digit",
                                    minute: "2-digit",
                                    second: "2-digit",
                                  })
                                : "—"}
                            </td>
                            <td className="px-2.5 py-2 font-mono text-ink">
                              {log.taskType}
                            </td>
                            <td className="px-2.5 py-2">
                              <span className="block font-mono text-ink">{log.model}</span>
                              <span className="block text-[10px] text-muted">
                                {log.keyLabel} • {log.promptVersion}
                              </span>
                              {log.errorMessage && (
                                <span className="mt-1 block text-[10px] text-red-700 dark:text-red-300">
                                  {log.errorMessage}
                                </span>
                              )}
                            </td>
                            <td className="px-2.5 py-2 font-mono">
                              <span
                                className={
                                  log.statusCode >= 200 && log.statusCode < 300
                                    ? "text-emerald-700 dark:text-emerald-300"
                                    : "text-red-700 dark:text-red-300"
                                }
                              >
                                {log.statusCode}
                              </span>
                            </td>
                            <td className="px-2.5 py-2 font-mono text-muted">
                              {log.promptTokens.toLocaleString("vi-VN")} /{" "}
                              {log.outputTokens.toLocaleString("vi-VN")}
                            </td>
                            <td className="px-2.5 py-2 font-mono text-muted">
                              {log.durationMs.toLocaleString("vi-VN")}ms
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

