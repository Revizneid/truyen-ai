"use client";

import { useEffect, useState } from "react";
import { FlaskConical, Play, RefreshCw, Sparkles } from "lucide-react";
import { apiFetch, formatApiErrorMessage } from "@/lib/api-fetch";
import { ConfirmDialog } from "@/components/admin/ConfirmDialog";
import { useStudioToast } from "@/components/studio/StudioToastProvider";
import type { EvalMetricComparison } from "@/lib/studio-regression";
import type { EvalBenchmarkSuggestion } from "@/lib/regression-repo";
import type { PromptVersionMeta } from "@/lib/prompt-versions";
import type { StudioEvalRun } from "@/types/novel";

interface RegressionGetResponse {
  promptVersions: PromptVersionMeta[];
  novels: Array<{ slug: string; title: string; latestChapter: number }>;
  suggestions: EvalBenchmarkSuggestion[];
  history: StudioEvalRun[];
}

export function StudioRegressionClient({ dbConnected }: { dbConnected: boolean }) {
  const { showNotice } = useStudioToast();
  const [promptVersions, setPromptVersions] = useState<PromptVersionMeta[]>([]);
  const [novels, setNovels] = useState<
    Array<{ slug: string; title: string; latestChapter: number }>
  >([]);
  const [suggestions, setSuggestions] = useState<EvalBenchmarkSuggestion[]>([]);
  const [history, setHistory] = useState<StudioEvalRun[]>([]);

  const [selectedSlug, setSelectedSlug] = useState("");
  const [targetChapter, setTargetChapter] = useState(1);
  const [baselineVersion, setBaselineVersion] = useState("v1-legacy");
  const [candidateVersion, setCandidateVersion] = useState("v2.0");
  const [runCritic, setRunCritic] = useState(false);

  const [busy, setBusy] = useState(false);
  const [confirmLiveOpen, setConfirmLiveOpen] = useState(false);
  const [latestRuns, setLatestRuns] = useState<StudioEvalRun[]>([]);
  const [comparison, setComparison] = useState<EvalMetricComparison | null>(null);

  const refreshData = async () => {
    if (!dbConnected) return;
    try {
      const data = await apiFetch<RegressionGetResponse>(
        "/api/admin/factory/regression"
      );
      setPromptVersions(data.promptVersions ?? []);
      setNovels(data.novels ?? []);
      setSuggestions(data.suggestions ?? []);
      setHistory(data.history ?? []);
      if (!selectedSlug && data.suggestions?.[0]) {
        setSelectedSlug(data.suggestions[0].novelSlug);
        setTargetChapter(data.suggestions[0].targetChapter);
      }
    } catch (error) {
      showNotice(formatApiErrorMessage(error), "error");
    }
  };

  useEffect(() => {
    if (!dbConnected) return;
    let cancelled = false;
    apiFetch<RegressionGetResponse>("/api/admin/factory/regression")
      .then((data) => {
        if (cancelled) return;
        setPromptVersions(data.promptVersions ?? []);
        setNovels(data.novels ?? []);
        setSuggestions(data.suggestions ?? []);
        setHistory(data.history ?? []);
        if (data.suggestions?.[0]) {
          setSelectedSlug(data.suggestions[0].novelSlug);
          setTargetChapter(data.suggestions[0].targetChapter);
        } else if (data.novels?.[0]) {
          setSelectedSlug(data.novels[0].slug);
          setTargetChapter(Math.max(1, data.novels[0].latestChapter + 1));
        }
      })
      .catch((error) => {
        if (!cancelled) showNotice(formatApiErrorMessage(error), "error");
      });
    return () => {
      cancelled = true;
    };
  }, [dbConnected, showNotice]);

  const executeEval = async (mode: "dry-run" | "live") => {
    if (!selectedSlug || targetChapter <= 0) {
      showNotice("Vui lòng chọn truyện và số chương benchmark.", "error");
      return;
    }
    setBusy(true);
    setConfirmLiveOpen(false);
    try {
      const res = await apiFetch<{
        runs: StudioEvalRun[];
        comparison: EvalMetricComparison | null;
      }>("/api/admin/factory/regression", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          novelSlug: selectedSlug,
          targetChapter,
          versions: [baselineVersion, candidateVersion],
          mode,
          runCritic: mode === "live" && runCritic,
        }),
      });
      setLatestRuns(res.runs ?? []);
      setComparison(res.comparison ?? null);
      showNotice(
        mode === "dry-run"
          ? "Đã chạy Dry-run so sánh prompt (0 lượt LLM)."
          : `Đã chạy Live eval ${res.runs?.length ?? 0} phiên bản.`
      );
      await refreshData();
    } catch (error) {
      showNotice(formatApiErrorMessage(error), "error");
    } finally {
      setBusy(false);
    }
  };

  const liveCallsEstimate = runCritic ? 4 : 2;

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6 text-xs">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="inline-flex items-center gap-2 font-serif text-xl font-semibold text-ink">
            <FlaskConical className="h-5 w-5" />
            <span>Bộ Vàng Hồi quy (Prompt Regression Suite)</span>
          </h1>
          <p className="mt-0.5 text-xs text-muted">
            So sánh cạnh nhau 2 phiên bản prompt trên cùng 1 chương mẫu thật. Mặc định chạy Dry-run 0 lượt LLM trước khi quyết định chạy Live.
          </p>
        </div>
        <button
          type="button"
          disabled={busy || !dbConnected}
          onClick={() => void refreshData()}
          className="inline-flex items-center gap-1 rounded border border-hairline bg-page px-3 py-1.5 text-ink hover:bg-surface cursor-pointer"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          <span>Làm mới</span>
        </button>
      </div>

      {/* Golden Suggestions */}
      {suggestions.length > 0 && (
        <section className="rounded-lg border border-hairline bg-elevated/50 p-4 space-y-2.5">
          <h2 className="font-serif text-sm font-semibold text-ink">
            Chương mẫu gợi ý từ dữ liệu thật
          </h2>
          <div className="flex flex-wrap gap-2">
            {suggestions.map((item) => {
              const active =
                selectedSlug === item.novelSlug &&
                targetChapter === item.targetChapter;
              return (
                <button
                  key={`${item.novelSlug}-${item.targetChapter}`}
                  type="button"
                  onClick={() => {
                    setSelectedSlug(item.novelSlug);
                    setTargetChapter(item.targetChapter);
                  }}
                  className={`rounded-md border px-3 py-2 text-left transition-colors cursor-pointer ${
                    active
                      ? "border-accent bg-accent/10 text-ink"
                      : "border-hairline bg-page text-ink hover:bg-surface"
                  }`}
                >
                  <span className="block font-medium">
                    {item.novelTitle} · Ch.{item.targetChapter}
                  </span>
                  <span className="block text-[10px] text-muted">{item.reason}</span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Control Form */}
      <section className="rounded-lg border border-hairline bg-elevated/60 p-4 space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
          <div className="sm:col-span-2">
            <label className="mb-1 block font-medium text-ink">Truyện mẫu</label>
            <select
              value={selectedSlug}
              onChange={(e) => {
                const nextSlug = e.target.value;
                setSelectedSlug(nextSlug);
                const found = novels.find((n) => n.slug === nextSlug);
                if (found) setTargetChapter(Math.max(1, found.latestChapter + 1));
              }}
              className="w-full rounded border border-hairline bg-page px-2.5 py-2 text-ink"
            >
              {novels.map((n) => (
                <option key={n.slug} value={n.slug}>
                  {n.title} ({n.latestChapter} ch.)
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block font-medium text-ink">Chương đích</label>
            <input
              type="number"
              min={1}
              value={targetChapter}
              onChange={(e) => setTargetChapter(Math.max(1, Number(e.target.value) || 1))}
              className="w-full rounded border border-hairline bg-page px-2.5 py-2 font-mono text-ink"
            />
          </div>
          <div className="flex items-end">
            <label className="inline-flex items-center gap-2 pb-2 text-muted cursor-pointer">
              <input
                type="checkbox"
                checked={runCritic}
                onChange={(e) => setRunCritic(e.target.checked)}
              />
              <span>Chấm kèm AI Critic (+2 lượt)</span>
            </label>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block font-medium text-ink">Phiên bản gốc (Baseline)</label>
            <select
              value={baselineVersion}
              onChange={(e) => setBaselineVersion(e.target.value)}
              className="w-full rounded border border-hairline bg-page px-2.5 py-2 text-ink"
            >
              {promptVersions.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block font-medium text-ink">Phiên bản đối chiếu (Candidate)</label>
            <select
              value={candidateVersion}
              onChange={(e) => setCandidateVersion(e.target.value)}
              className="w-full rounded border border-hairline bg-page px-2.5 py-2 text-ink"
            >
              {promptVersions.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 border-t border-hairline pt-3">
          <button
            type="button"
            disabled={busy || !dbConnected || !selectedSlug}
            onClick={() => void executeEval("dry-run")}
            className="inline-flex items-center gap-1.5 rounded bg-accent px-4 py-2 font-medium text-accent-contrast hover:opacity-90 disabled:opacity-50 cursor-pointer"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>{busy ? "Đang chạy..." : "Chạy Dry-run (0 lượt LLM)"}</span>
          </button>
          <button
            type="button"
            disabled={busy || !dbConnected || !selectedSlug}
            onClick={() => setConfirmLiveOpen(true)}
            className="inline-flex items-center gap-1.5 rounded border border-hairline bg-page px-4 py-2 font-medium text-ink hover:bg-surface disabled:opacity-50 cursor-pointer"
          >
            <Play className="h-3.5 w-3.5" />
            <span>Chạy Live 1 case ({liveCallsEstimate} lượt LLM)</span>
          </button>
        </div>
      </section>

      {/* Side-by-side Result */}
      {latestRuns.length > 0 && (
        <section className="space-y-4 rounded-lg border border-hairline bg-elevated/60 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-2.5">
            <h2 className="font-serif text-base font-semibold text-ink">
              Kết quả So sánh · {latestRuns[0].novelSlug} Ch.{latestRuns[0].targetChapter}
            </h2>
            {comparison && (
              <span
                className={`rounded border px-2.5 py-0.5 font-mono text-[11px] font-medium ${
                  comparison.tokenDeltaPct < 0
                    ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-800 dark:text-emerald-300"
                    : "border-amber-500/40 bg-amber-500/15 text-amber-800 dark:text-amber-300"
                }`}
              >
                Token đầu vào: {comparison.tokenDeltaPct > 0 ? "+" : ""}
                {comparison.tokenDeltaPct}% ({comparison.tokenDelta > 0 ? "+" : ""}
                {comparison.tokenDelta.toLocaleString("vi-VN")} tok)
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {latestRuns.map((run) => (
              <article
                key={run.id}
                className="space-y-3 rounded-lg border border-hairline bg-page p-3.5"
              >
                <div className="flex items-center justify-between border-b border-hairline pb-2">
                  <span className="font-mono text-sm font-semibold text-ink">
                    {run.promptVersion}
                  </span>
                  <span className="rounded bg-surface px-2 py-0.5 font-mono text-[10px] text-muted">
                    {run.mode} • {run.model}
                  </span>
                </div>
                <dl className="grid grid-cols-2 gap-2 text-[11px]">
                  <div className="rounded bg-surface/60 p-2">
                    <dt className="text-muted">Prompt tokens</dt>
                    <dd className="font-mono font-semibold text-ink">
                      {run.promptTokens.toLocaleString("vi-VN")} ({run.promptPreviewChars.toLocaleString("vi-VN")} ch.)
                    </dd>
                  </div>
                  <div className="rounded bg-surface/60 p-2">
                    <dt className="text-muted">Số lượt LLM / Output</dt>
                    <dd className="font-mono font-semibold text-ink">
                      {run.llmCalls} lượt • {run.outputTokens.toLocaleString("vi-VN")} tok
                    </dd>
                  </div>
                  <div className="rounded bg-surface/60 p-2">
                    <dt className="text-muted">Điểm Prose Linter</dt>
                    <dd className="font-mono font-semibold text-ink">
                      {run.linterScore !== null ? `${run.linterScore}/100 (${run.linterIssuesCount} lưu ý)` : "—"}
                    </dd>
                  </div>
                  <div className="rounded bg-surface/60 p-2">
                    <dt className="text-muted">Điểm AI Critic</dt>
                    <dd className="font-mono font-semibold text-ink">
                      {run.criticScore !== null ? `${run.criticScore}/100` : "—"}
                    </dd>
                  </div>
                </dl>

                {run.outputPreview.length > 0 && (
                  <div className="max-h-96 space-y-2 overflow-y-auto rounded border border-hairline bg-elevated/40 p-3 font-serif text-sm leading-relaxed text-ink">
                    {run.outputPreview.map((p, idx) => (
                      <p key={idx}>{p}</p>
                    ))}
                  </div>
                )}
                {run.notes && <p className="text-[11px] text-muted">{run.notes}</p>}
              </article>
            ))}
          </div>
        </section>
      )}

      {/* History */}
      <section className="space-y-2.5 rounded-lg border border-hairline bg-elevated/50 p-4">
        <h2 className="font-serif text-sm font-semibold text-ink">
          Lịch sử chạy hồi quy ({history.length})
        </h2>
        {history.length === 0 ? (
          <p className="py-4 text-center text-muted">Chưa có bản ghi nào.</p>
        ) : (
          <div className="overflow-x-auto rounded border border-hairline bg-page">
            <table className="w-full min-w-[600px] text-left text-[11px]">
              <thead className="border-b border-hairline bg-surface text-muted">
                <tr>
                  <th className="px-3 py-2 font-medium">Thời gian</th>
                  <th className="px-3 py-2 font-medium">Case</th>
                  <th className="px-3 py-2 font-medium">Prompt</th>
                  <th className="px-3 py-2 font-medium">Chế độ / Model</th>
                  <th className="px-3 py-2 font-medium">Tokens</th>
                  <th className="px-3 py-2 font-medium">Linter</th>
                  <th className="px-3 py-2 font-medium">Critic</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-hairline">
                {history.map((run) => (
                  <tr key={run.id}>
                    <td className="px-3 py-2 font-mono text-[10px] text-muted">
                      {new Date(run.createdAt).toLocaleString("vi-VN", {
                        timeZone: "Asia/Ho_Chi_Minh",
                      })}
                    </td>
                    <td className="px-3 py-2 text-ink">
                      {run.novelSlug} Ch.{run.targetChapter}
                    </td>
                    <td className="px-3 py-2 font-mono text-ink">{run.promptVersion}</td>
                    <td className="px-3 py-2 font-mono text-muted">
                      {run.mode} • {run.model}
                    </td>
                    <td className="px-3 py-2 font-mono text-ink">
                      {run.promptTokens.toLocaleString("vi-VN")}
                    </td>
                    <td className="px-3 py-2 font-mono text-ink">
                      {run.linterScore !== null ? `${run.linterScore}/100` : "—"}
                    </td>
                    <td className="px-3 py-2 font-mono text-ink">
                      {run.criticScore !== null ? `${run.criticScore}/100` : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <ConfirmDialog
        open={confirmLiveOpen}
        title="Chạy Live Regression Eval?"
        description={`Thao tác này sẽ gọi API AI thật (${liveCallsEstimate} lượt LLM, task_type="regression", bỏ qua Summary) để so sánh "${baselineVersion}" và "${candidateVersion}" trên ${selectedSlug} Chương ${targetChapter}.`}
        confirmLabel={`Xác nhận chạy (${liveCallsEstimate} lượt)`}
        tone="warning"
        busy={busy}
        onCancel={() => setConfirmLiveOpen(false)}
        onConfirm={() => void executeEval("live")}
      />
    </div>
  );
}

