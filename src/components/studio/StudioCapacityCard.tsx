"use client";

import { useCallback, useEffect, useState } from "react";
import { Gauge, RefreshCw } from "lucide-react";
import { apiFetch, formatApiErrorMessage } from "@/lib/api-fetch";
import type { StudioCapacityReport } from "@/lib/studio-capacity";

export function StudioCapacityCard({
  dbConnected,
  onNotice,
}: {
  dbConnected: boolean;
  onNotice: (msg: string, kind?: "success" | "error") => void;
}) {
  const [rpdPerKey, setRpdPerKey] = useState(20);
  const [days, setDays] = useState(14);
  const [loading, setLoading] = useState(false);
  const [report, setReport] = useState<StudioCapacityReport | null>(null);

  const loadCapacity = useCallback(
    async (targetDays = days, targetRpd = rpdPerKey) => {
      if (!dbConnected) return;
      setLoading(true);
      try {
        const data = await apiFetch<StudioCapacityReport>(
          `/api/admin/factory/capacity?days=${targetDays}&rpdPerKey=${targetRpd}`
        );
        setReport(data);
      } catch (error) {
        onNotice(formatApiErrorMessage(error), "error");
      } finally {
        setLoading(false);
      }
    },
    [dbConnected, days, rpdPerKey, onNotice]
  );

  useEffect(() => {
    if (!dbConnected) return;
    let cancelled = false;
    apiFetch<StudioCapacityReport>(
      `/api/admin/factory/capacity?days=14&rpdPerKey=20`
    )
      .then((data) => {
        if (!cancelled) setReport(data);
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
          <Gauge className="h-4 w-4 text-ink" />
          <div>
            <h2 className="font-serif text-base font-semibold text-ink">
              Capacity Planner (Ước lượng năng lực sản xuất)
            </h2>
            <p className="text-[11px] text-muted">
              Tính từ lịch sử `ai_usage_logs` thật và số key Gemini đang hoạt động.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1.5 text-[11px] text-muted">
            <span>Cửa sổ:</span>
            <select
              value={days}
              onChange={(e) => {
                const nextDays = Number(e.target.value) || 14;
                setDays(nextDays);
                void loadCapacity(nextDays, rpdPerKey);
              }}
              className="rounded border border-hairline bg-page px-2 py-1 text-ink"
            >
              <option value={7}>7 ngày</option>
              <option value={14}>14 ngày</option>
              <option value={30}>30 ngày</option>
            </select>
          </label>
          <label className="flex items-center gap-1.5 text-[11px] text-muted">
            <span>Ngưỡng RPD/key:</span>
            <input
              type="number"
              min={1}
              max={10000}
              value={rpdPerKey}
              onChange={(e) => setRpdPerKey(Math.max(1, Number(e.target.value) || 20))}
              className="w-16 rounded border border-hairline bg-page px-2 py-1 text-center font-mono text-ink"
            />
          </label>
          <button
            type="button"
            disabled={loading || !dbConnected}
            onClick={() => void loadCapacity(days, rpdPerKey)}
            className="inline-flex items-center gap-1 rounded border border-hairline bg-page px-2.5 py-1 text-ink hover:bg-surface disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`h-3 w-3 ${loading ? "animate-spin" : ""}`} />
            <span>Tính lại</span>
          </button>
        </div>
      </div>

      {!dbConnected ? (
        <p className="text-muted">Chưa kết nối database để đọc dữ liệu telemetry.</p>
      ) : !report ? (
        <p className="py-4 text-center text-muted">
          {loading ? "Đang tính toán năng lực..." : "Chưa có dữ liệu năng lực."}
        </p>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded border border-hairline bg-page p-3">
              <span className="block text-[11px] text-muted">Key Gemini hoạt động</span>
              <strong className="mt-1 block font-mono text-base text-ink">
                {report.activeKeys}/{report.totalKeys}
              </strong>
            </div>
            <div className="rounded border border-hairline bg-page p-3">
              <span className="block text-[11px] text-muted">Ngân sách req/ngày</span>
              <strong className="mt-1 block font-mono text-base text-ink">
                {report.dailyRequestBudget.toLocaleString("vi-VN")}
              </strong>
            </div>
            <div className="rounded border border-hairline bg-page p-3">
              <span className="block text-[11px] text-muted">TB lượt gọi / chương</span>
              <strong className="mt-1 block font-mono text-base text-ink">
                {report.overallAvgCallsPerChapter}
              </strong>
            </div>
            <div className="rounded border border-hairline bg-page p-3">
              <span className="block text-[11px] text-muted">Ước tính chương / ngày</span>
              <strong className="mt-1 block font-mono text-base text-emerald-700 dark:text-emerald-300">
                ~{report.estimatedTotalChaptersPerDay} chương
              </strong>
            </div>
          </div>

          {report.byNovel.length > 0 && (
            <div className="overflow-x-auto rounded border border-hairline bg-page">
              <table className="w-full min-w-[560px] text-left text-[11px]">
                <thead className="border-b border-hairline bg-surface text-muted">
                  <tr>
                    <th className="px-3 py-2 font-medium">Truyện</th>
                    <th className="px-3 py-2 font-medium">Chế độ</th>
                    <th className="px-3 py-2 font-medium">Mẫu ({report.days}d)</th>
                    <th className="px-3 py-2 font-medium">TB lượt / ch.</th>
                    <th className="px-3 py-2 font-medium">TB token / ch.</th>
                    <th className="px-3 py-2 font-medium">Công suất riêng</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-hairline">
                  {report.byNovel.map((row) => (
                    <tr key={row.novelSlug}>
                      <td className="px-3 py-2 font-medium text-ink">{row.title}</td>
                      <td className="px-3 py-2 text-muted">
                        {row.productionMode === "studio-quality"
                          ? "Studio Quality"
                          : "Economy"}
                      </td>
                      <td className="px-3 py-2 font-mono text-muted">
                        {row.source === "measured"
                          ? `${row.sampleChapters} ch. (${row.sampleRequests} req)`
                          : "Chưa đủ mẫu"}
                      </td>
                      <td className="px-3 py-2 font-mono text-ink">
                        {row.avgCallsPerChapter}
                        {row.source === "estimated" ? "*" : ""}
                      </td>
                      <td className="px-3 py-2 font-mono text-muted">
                        {row.avgTokensPerChapter > 0
                          ? row.avgTokensPerChapter.toLocaleString("vi-VN")
                          : "—"}
                      </td>
                      <td className="px-3 py-2 font-mono text-ink">
                        ~{row.estimatedChaptersPerDay} ch./ngày
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <p className="text-[11px] text-muted">{report.disclaimer}</p>
        </div>
      )}
    </section>
  );
}

