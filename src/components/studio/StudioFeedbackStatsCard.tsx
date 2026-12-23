"use client";

import { useEffect, useState } from "react";
import { BarChart3, RefreshCw } from "lucide-react";
import { apiFetch, formatApiErrorMessage } from "@/lib/api-fetch";
import type { PromptQualityStat } from "@/types/novel";

interface FeedbackStatsResponse {
  days: number;
  byPromptModel: PromptQualityStat[];
  topReasons: Array<{ reason: string; count: number }>;
}

export function StudioFeedbackStatsCard({
  dbConnected,
  onNotice,
}: {
  dbConnected: boolean;
  onNotice: (msg: string, kind?: "success" | "error") => void;
}) {
  const [days, setDays] = useState(30);
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<FeedbackStatsResponse | null>(null);

  const loadStats = async (targetDays = days) => {
    if (!dbConnected) return;
    setLoading(true);
    try {
      const res = await apiFetch<FeedbackStatsResponse>(
        `/api/admin/factory/feedback-stats?days=${targetDays}`
      );
      setData(res);
    } catch (error) {
      onNotice(formatApiErrorMessage(error), "error");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!dbConnected) return;
    let cancelled = false;
    apiFetch<FeedbackStatsResponse>(`/api/admin/factory/feedback-stats?days=30`)
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch((error) => {
        if (!cancelled) onNotice(formatApiErrorMessage(error), "error");
      });
    return () => {
      cancelled = true;
    };
  }, [dbConnected, onNotice]);

  return (
    <section className="mb-6 rounded-lg border border-hairline bg-elevated/60 p-4 sm:p-5 text-xs">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-hairline pb-3">
        <div className="flex items-center gap-2">
          <BarChart3 className="h-4 w-4 text-ink" />
          <div>
            <h2 className="font-serif text-base font-semibold text-ink">
              Hiệu quả Chất lượng theo Phiên bản Prompt & Model
            </h2>
            <p className="text-[11px] text-muted">
              Tổng hợp từ quyết định biên tập viên, tỉ lệ sửa tay (edit_ratio) và lý do từ chối / viết lại.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <select
            value={days}
            onChange={(e) => {
              const next = Number(e.target.value) || 30;
              setDays(next);
              void loadStats(next);
            }}
            className="rounded border border-hairline bg-page px-2 py-1 text-ink"
          >
            <option value={14}>14 ngày</option>
            <option value={30}>30 ngày</option>
            <option value={90}>90 ngày</option>
          </select>
          <button
            type="button"
            disabled={loading || !dbConnected}
            onClick={() => void loadStats(days)}
            className="inline-flex items-center gap-1 rounded border border-hairline bg-page px-2.5 py-1 text-ink hover:bg-surface disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`h-3 w-3 ${loading ? "animate-spin" : ""}`} />
            <span>Làm mới</span>
          </button>
        </div>
      </div>

      {!dbConnected ? (
        <p className="text-muted">Chưa kết nối database.</p>
      ) : !data ? (
        <p className="py-4 text-center text-muted">Đang tải số liệu phản hồi...</p>
      ) : data.byPromptModel.length === 0 ? (
        <p className="py-4 text-center text-muted">
          Chưa có bản nháp nào được ghi nhận quyết định trong {data.days} ngày qua. Duyệt/Viết lại/Từ chối bản nháp mới để bắt đầu thu thập số liệu.
        </p>
      ) : (
        <div className="space-y-4">
          <div className="overflow-x-auto rounded border border-hairline bg-page">
            <table className="w-full min-w-[600px] text-left text-[11px]">
              <thead className="border-b border-hairline bg-surface text-muted">
                <tr>
                  <th className="px-3 py-2 font-medium">Prompt</th>
                  <th className="px-3 py-2 font-medium">Model Writer</th>
                  <th className="px-3 py-2 font-medium">Mẫu</th>
                  <th className="px-3 py-2 font-medium">Duyệt thẳng</th>
                  <th className="px-3 py-2 font-medium">Edit Ratio TB</th>
                  <th className="px-3 py-2 font-medium">Polish TB</th>
                  <th className="px-3 py-2 font-medium">QA TB</th>
                  <th className="px-3 py-2 font-medium">Viết lại / Từ chối</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-hairline">
                {data.byPromptModel.map((row) => (
                  <tr key={`${row.promptVersion}-${row.model}`}>
                    <td className="px-3 py-2 font-mono font-medium text-ink">
                      {row.promptVersion}
                    </td>
                    <td className="px-3 py-2 font-mono text-muted">{row.model}</td>
                    <td className="px-3 py-2 font-mono text-ink">{row.totalReviewed}</td>
                    <td className="px-3 py-2 font-mono text-emerald-700 dark:text-emerald-300">
                      {row.approvedAsIsRate}% ({row.approvedAsIsCount}/{row.approvedCount})
                    </td>
                    <td className="px-3 py-2 font-mono text-ink">
                      {row.avgEditRatio !== null
                        ? `${(row.avgEditRatio * 100).toFixed(1)}%`
                        : "—"}
                    </td>
                    <td className="px-3 py-2 font-mono text-muted">
                      {row.avgPolishCount}
                    </td>
                    <td className="px-3 py-2 font-mono text-ink">
                      {row.avgQaScore !== null ? `${row.avgQaScore}/100` : "—"}
                    </td>
                    <td className="px-3 py-2 font-mono text-muted">
                      {row.rewriteCount} / {row.rejectedCount}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {data.topReasons.length > 0 && (
            <div className="space-y-1.5">
              <span className="text-[11px] font-medium text-ink">
                Phân bố lý do sửa / viết lại / từ chối:
              </span>
              <div className="flex flex-wrap gap-1.5">
                {data.topReasons.map((item) => (
                  <span
                    key={item.reason}
                    className="rounded border border-hairline bg-page px-2.5 py-1 text-[11px] text-ink"
                  >
                    {item.reason}{" "}
                    <strong className="font-mono text-muted">({item.count})</strong>
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

