"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  CheckCircle2,
  Edit3,
  ExternalLink,
  History,
  ShieldCheck,
  Sparkles,
  XCircle,
} from "lucide-react";
import { apiFetch, formatApiErrorMessage } from "@/lib/api-fetch";
import { ConfirmDialog } from "@/components/admin/ConfirmDialog";
import { StudioAuditFixDrawer } from "@/components/studio/StudioAuditFixDrawer";
import { StudioEditorialLetterCard } from "@/components/studio/StudioEditorialLetterCard";
import { useStudioToast } from "@/components/studio/StudioToastProvider";
import {
  AUDIT_CATEGORY_LABELS,
  AUDIT_LENS_META,
  DEFAULT_STALE_HOOK_GAP,
  MAX_DEEP_AUDIT_CHAPTERS,
  MAX_SEAM_ATTACHMENT_CHAPTERS,
} from "@/lib/continuity-auditor";
import type {
  AuditIssueStatus,
  AuditLens,
  CriticSeverity,
  EditorialProposal,
  FactoryProvider,
  StoryArc,
  StoryAuditIssue,
  StoryAuditRun,
} from "@/types/novel";

const SEVERITY_BADGE: Record<CriticSeverity, { label: string; cls: string }> = {
  high: {
    label: "Cao",
    cls: "border-red-500/40 bg-red-500/15 text-red-800 dark:text-red-300",
  },
  medium: {
    label: "Trung bình",
    cls: "border-amber-500/40 bg-amber-500/15 text-amber-800 dark:text-amber-300",
  },
  low: {
    label: "Thấp",
    cls: "border-sky-500/40 bg-sky-500/10 text-sky-800 dark:text-sky-300",
  },
};

export function StudioAuditWorkspace({
  novelSlug,
  novelTitle,
  latestChapter,
  chaptersCount,
  arcs,
  provider,
  initialRuns,
  dbConnected,
}: {
  novelSlug: string;
  novelTitle: string;
  latestChapter: number;
  chaptersCount: number;
  arcs: StoryArc[];
  provider: FactoryProvider;
  initialRuns: StoryAuditRun[];
  dbConnected: boolean;
}) {
  const { showNotice } = useStudioToast();
  const safeMax = Math.max(1, latestChapter);

  const [runs, setRuns] = useState<StoryAuditRun[]>(initialRuns);
  const [selectedRunId, setSelectedRunId] = useState<number | null>(
    initialRuns[0]?.id ?? null
  );
  const [startChapter, setStartChapter] = useState(1);
  const [endChapter, setEndChapter] = useState(safeMax);
  const [scopeLabel, setScopeLabel] = useState("");
  const [staleHookGap, setStaleHookGap] = useState(DEFAULT_STALE_HOOK_GAP);
  const [lens, setLens] = useState<AuditLens>("full_editor");
  const [includeSeams, setIncludeSeams] = useState(true);
  const [busy, setBusy] = useState(false);
  const [confirmDeepOpen, setConfirmDeepOpen] = useState(false);
  const [fixTarget, setFixTarget] = useState<{
    runId: number;
    issue: StoryAuditIssue;
    chapterNumber: number;
    initialInstruction?: string;
  } | null>(null);

  // Filters
  const [severityFilter, setSeverityFilter] = useState<"all" | CriticSeverity>("all");
  const [sourceFilter, setSourceFilter] = useState<"all" | "static" | "llm">("all");
  const [statusFilter, setStatusFilter] = useState<"all" | AuditIssueStatus>("open");

  const activeRun = useMemo(
    () => runs.find((r) => r.id === selectedRunId) ?? runs[0] ?? null,
    [runs, selectedRunId]
  );

  const spanCount = Math.max(0, endChapter - startChapter + 1);
  const canDeepAudit = spanCount > 0 && spanCount <= MAX_DEEP_AUDIT_CHAPTERS;
  const canAttachSeams = spanCount >= 2 && spanCount <= MAX_SEAM_ATTACHMENT_CHAPTERS;

  const filteredIssues = useMemo(() => {
    if (!activeRun) return [];
    return activeRun.issues.filter((issue) => {
      if (severityFilter !== "all" && issue.severity !== severityFilter) return false;
      if (sourceFilter !== "all" && issue.source !== sourceFilter) return false;
      if (statusFilter !== "all" && issue.status !== statusFilter) return false;
      return true;
    });
  }, [activeRun, severityFilter, sourceFilter, statusFilter]);

  const applyRange = (start: number, end: number, label = "") => {
    const clampedStart = Math.max(1, Math.min(safeMax, start));
    const clampedEnd = Math.max(clampedStart, Math.min(safeMax, end));
    setStartChapter(clampedStart);
    setEndChapter(clampedEnd);
    setScopeLabel(label);
  };

  const handleRunAudit = async (mode: "static" | "deep") => {
    if (!dbConnected || chaptersCount === 0) return;
    setBusy(true);
    setConfirmDeepOpen(false);
    try {
      const res = await apiFetch<{ run: StoryAuditRun }>(
        "/api/admin/factory/audit",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            novelSlug,
            startChapter,
            endChapter,
            mode,
            lens: mode === "deep" ? lens : undefined,
            scopeLabel: scopeLabel || undefined,
            staleHookGap,
            includeSeams: mode === "deep" && canAttachSeams && includeSeams,
            provider: provider === "zai-api" ? "zai-api" : "gemini",
          }),
        }
      );
      setRuns((prev) => [res.run, ...prev.filter((r) => r.id !== res.run.id)]);
      setSelectedRunId(res.run.id);
      setStatusFilter("open");
      showNotice(
        mode === "static"
          ? `Quét nhanh hoàn tất (${res.run.issues.length} lưu ý, 0 lượt LLM).`
          : `Deep Audit hoàn tất (${res.run.overallScore ?? "—"}/100, ${res.run.issues.length} lưu ý).`
      );
    } catch (error) {
      showNotice(formatApiErrorMessage(error), "error");
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateIssueStatus = async (
    runId: number,
    issueId: string,
    status: AuditIssueStatus
  ) => {
    try {
      const res = await apiFetch<{ run: StoryAuditRun }>(
        "/api/admin/factory/audit",
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ runId, issueId, status }),
        }
      );
      setRuns((prev) => prev.map((r) => (r.id === res.run.id ? res.run : r)));
    } catch (error) {
      showNotice(formatApiErrorMessage(error), "error");
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-5 px-4 py-6 sm:px-6 text-xs">
      {/* Header & Controls */}
      <section className="space-y-4 rounded-lg border border-hairline bg-elevated/60 p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-hairline pb-3">
          <div>
            <h2 className="inline-flex items-center gap-2 font-serif text-base font-semibold text-ink">
              <ShieldCheck className="h-4 w-4" />
              <span>Story Continuity Auditor — {novelTitle}</span>
            </h2>
            <p className="mt-0.5 text-[11px] text-muted">
              Rà soát 2 tầng xuyên suốt các chương đã đăng ({chaptersCount} chương): quét nhanh bằng code (0 lượt LLM) và Deep Audit dòng thời gian bằng AI (1 lượt LLM / dải ≤ {MAX_DEEP_AUDIT_CHAPTERS} chương).
            </p>
          </div>
          <Link
            href={`/admin/studio/${encodeURIComponent(novelSlug)}/bible`}
            className="rounded border border-hairline bg-page px-3 py-1.5 font-medium text-ink hover:bg-surface"
          >
            Mở Story Bible & Sổ cái →
          </Link>
        </div>

        {/* Quick Arc / Scope Selectors */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-medium text-muted mr-1">Chọn nhanh:</span>
          <button
            type="button"
            onClick={() => applyRange(1, safeMax, `Toàn truyện (Ch.1–${safeMax})`)}
            className="rounded border border-hairline bg-page px-2.5 py-1 text-[11px] text-ink hover:bg-surface cursor-pointer"
          >
            Toàn truyện (Ch.1–{safeMax})
          </button>
          {arcs.map((arc) => (
            <button
              key={arc.id}
              type="button"
              onClick={() =>
                applyRange(
                  arc.startChapter,
                  arc.endChapter,
                  `Arc ${arc.arcIndex}: ${arc.title}`
                )
              }
              className="rounded border border-hairline bg-page px-2.5 py-1 text-[11px] text-ink hover:bg-surface cursor-pointer"
            >
              Arc {arc.arcIndex} (Ch.{arc.startChapter}–{Math.min(arc.endChapter, safeMax)})
            </button>
          ))}
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div>
            <label className="mb-1 block font-medium text-ink">Từ chương</label>
            <input
              type="number"
              min={1}
              max={safeMax}
              value={startChapter}
              onChange={(e) => {
                setStartChapter(Math.max(1, Number(e.target.value) || 1));
                setScopeLabel("");
              }}
              className="w-full rounded border border-hairline bg-page px-2.5 py-1.5 font-mono text-ink"
            />
          </div>
          <div>
            <label className="mb-1 block font-medium text-ink">Đến chương</label>
            <input
              type="number"
              min={startChapter}
              max={safeMax}
              value={endChapter}
              onChange={(e) => {
                setEndChapter(Math.max(startChapter, Number(e.target.value) || startChapter));
                setScopeLabel("");
              }}
              className="w-full rounded border border-hairline bg-page px-2.5 py-1.5 font-mono text-ink"
            />
          </div>
          <div>
            <label className="mb-1 block font-medium text-ink">Ngưỡng Hook bỏ ngỏ</label>
            <input
              type="number"
              min={3}
              max={100}
              value={staleHookGap}
              onChange={(e) =>
                setStaleHookGap(Math.max(3, Math.min(100, Number(e.target.value) || 15)))
              }
              className="w-full rounded border border-hairline bg-page px-2.5 py-1.5 font-mono text-ink"
            />
          </div>
          <div className="flex items-end pb-1.5">
            <label
              className={`inline-flex items-center gap-2 text-[11px] ${
                canAttachSeams ? "text-ink cursor-pointer" : "text-muted opacity-60"
              }`}
            >
              <input
                type="checkbox"
                disabled={!canAttachSeams}
                checked={canAttachSeams && includeSeams}
                onChange={(e) => setIncludeSeams(e.target.checked)}
              />
              <span>Đính kèm đoạn nối (≤{MAX_SEAM_ATTACHMENT_CHAPTERS} ch.)</span>
            </label>
          </div>
        </div>

        {/* Editorial Lens Selector */}
        <div className="space-y-1.5">
          <span className="block text-[11px] font-medium text-ink">
            Góc độ Biên tập viên AI (khi chạy Rà soát sâu):
          </span>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {(["full_editor", "continuity", "developmental"] as const).map((lensKey) => {
              const meta = AUDIT_LENS_META[lensKey];
              const active = lens === lensKey;
              return (
                <button
                  key={lensKey}
                  type="button"
                  onClick={() => setLens(lensKey)}
                  className={`rounded-md border px-3 py-2 text-left transition-colors cursor-pointer ${
                    active
                      ? "border-accent bg-accent/15 text-ink"
                      : "border-hairline bg-page text-ink hover:bg-surface"
                  }`}
                >
                  <span className="block text-[11px] font-semibold">{meta.shortLabel}</span>
                  <span className="mt-0.5 block text-[10px] text-muted">{meta.description}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 border-t border-hairline pt-3">
          <button
            type="button"
            disabled={busy || !dbConnected || chaptersCount === 0}
            onClick={() => void handleRunAudit("static")}
            className="inline-flex items-center gap-1.5 rounded bg-accent px-4 py-2 font-medium text-accent-contrast hover:opacity-90 disabled:opacity-50 cursor-pointer"
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            <span>{busy ? "Đang rà soát..." : "Quét nhanh bằng code (0 lượt LLM)"}</span>
          </button>
          <button
            type="button"
            disabled={busy || !dbConnected || chaptersCount === 0 || !canDeepAudit}
            onClick={() => setConfirmDeepOpen(true)}
            className="inline-flex items-center gap-1.5 rounded border border-hairline bg-page px-4 py-2 font-medium text-ink hover:bg-surface disabled:opacity-50 cursor-pointer"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>Rà soát sâu bằng AI (1 lượt LLM)</span>
          </button>
          {!canDeepAudit && (
            <span className="text-[11px] text-amber-700 dark:text-amber-300">
              Dải hiện tại ({spanCount} ch.) vượt quá giới hạn {MAX_DEEP_AUDIT_CHAPTERS} chương của Deep Audit — hãy chọn từng Arc hoặc thu hẹp dải.
            </span>
          )}
        </div>
      </section>

      {/* Editorial Letter Scorecard & Proposals */}
      {activeRun?.editorialLetter && (
        <StudioEditorialLetterCard
          letter={activeRun.editorialLetter}
          onOpenProposalFix={(proposal: EditorialProposal, chNum: number) => {
            const syntheticIssue: StoryAuditIssue = {
              id: proposal.id,
              source: "llm",
              category: "pacing_drag",
              severity: proposal.priority,
              chapterNumbers: proposal.chapterNumbers,
              evidence: proposal.rationale,
              message: proposal.title,
              rationale: proposal.rationale,
              suggestion: proposal.actionPlan,
              status: "open",
            };
            setFixTarget({
              runId: activeRun.id,
              issue: syntheticIssue,
              chapterNumber: chNum,
              initialInstruction: proposal.actionPlan,
            });
          }}
        />
      )}

      {/* Active Report + Issue Filters */}
      {activeRun ? (
        <section className="space-y-4 rounded-lg border border-hairline bg-elevated/60 p-4 sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-hairline pb-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-serif text-base font-semibold text-ink">
                  Báo cáo: {activeRun.scopeLabel}
                </h3>
                <span className="rounded border border-hairline bg-page px-2 py-0.5 font-mono text-[10px] text-muted">
                  {activeRun.mode === "deep" ? `AI Deep (${activeRun.model})` : "Code Static"}
                </span>
                {activeRun.overallScore !== null && (
                  <span className="rounded bg-accent px-2 py-0.5 font-mono text-[10px] font-semibold text-accent-contrast">
                    {activeRun.overallScore}/100
                  </span>
                )}
              </div>
              <p className="text-[11px] text-muted">{activeRun.summary}</p>
            </div>
            {activeRun.mode === "deep" && (
              <span className="font-mono text-[10px] text-muted">
                {activeRun.promptTokens.toLocaleString("vi-VN")} in /{" "}
                {activeRun.outputTokens.toLocaleString("vi-VN")} out tok
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Lọc theo mức độ"
              value={severityFilter}
              onChange={(e) => setSeverityFilter(e.target.value as "all" | CriticSeverity)}
              className="rounded border border-hairline bg-page px-2 py-1 text-[11px] text-ink"
            >
              <option value="all">Mọi mức độ</option>
              <option value="high">Cao</option>
              <option value="medium">Trung bình</option>
              <option value="low">Thấp</option>
            </select>
            <select
              aria-label="Lọc theo nguồn"
              value={sourceFilter}
              onChange={(e) => setSourceFilter(e.target.value as "all" | "static" | "llm")}
              className="rounded border border-hairline bg-page px-2 py-1 text-[11px] text-ink"
            >
              <option value="all">Mọi nguồn</option>
              <option value="llm">AI Deep Audit</option>
              <option value="static">Code 0-token</option>
            </select>
            <select
              aria-label="Lọc theo trạng thái"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as "all" | AuditIssueStatus)}
              className="rounded border border-hairline bg-page px-2 py-1 text-[11px] text-ink"
            >
              <option value="open">Đang mở ({activeRun.issues.filter((i) => i.status === "open").length})</option>
              <option value="resolved">Đã xử lý ({activeRun.issues.filter((i) => i.status === "resolved").length})</option>
              <option value="dismissed">Đã bỏ qua ({activeRun.issues.filter((i) => i.status === "dismissed").length})</option>
              <option value="all">Tất cả ({activeRun.issues.length})</option>
            </select>
          </div>

          {filteredIssues.length === 0 ? (
            <p className="rounded border border-hairline bg-page py-8 text-center text-muted">
              Không có lưu ý nào khớp bộ lọc hiện tại.
            </p>
          ) : (
            <ul className="space-y-2.5">
              {filteredIssues.map((issue) => {
                const sev = SEVERITY_BADGE[issue.severity];
                return (
                  <li
                    key={issue.id}
                    className={`rounded-lg border p-3.5 space-y-2 ${
                      issue.status === "open"
                        ? "border-hairline bg-page"
                        : "border-hairline bg-surface/50 opacity-70"
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className={`rounded border px-1.5 py-0.5 font-mono text-[10px] ${sev.cls}`}>
                          {sev.label}
                        </span>
                        <span className="rounded border border-hairline bg-surface px-1.5 py-0.5 text-[10px] text-ink">
                          {AUDIT_CATEGORY_LABELS[issue.category] ?? issue.category}
                        </span>
                        <span className="font-mono text-[10px] text-muted">
                          {issue.source === "llm" ? "AI" : "Code"}
                        </span>
                        {issue.chapterNumbers.length > 0 && (
                          <span className="rounded bg-elevated px-1.5 py-0.5 font-mono text-[10px] font-medium text-ink">
                            {issue.chapterNumbers.length === 2
                              ? `Ch.${issue.chapterNumbers[0]} ↔ Ch.${issue.chapterNumbers[1]}`
                              : `Ch.${issue.chapterNumbers.join(", ")}`}
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {issue.chapterNumbers.slice(0, 2).map((chNum) => (
                          <button
                            key={chNum}
                            type="button"
                            onClick={() =>
                              setFixTarget({
                                runId: activeRun.id,
                                issue,
                                chapterNumber: chNum,
                              })
                            }
                            className="inline-flex items-center gap-1 rounded border border-accent/40 bg-accent/10 px-2 py-0.5 text-[10px] font-medium text-ink hover:bg-accent/20 cursor-pointer"
                          >
                            <Edit3 className="h-3 w-3" />
                            <span>Sửa Ch.{chNum} (AI/Tay)</span>
                          </button>
                        ))}
                        {issue.chapterNumbers[0] && (
                          <Link
                            href={`/truyen/${encodeURIComponent(novelSlug)}/${issue.chapterNumbers[0]}`}
                            className="inline-flex items-center gap-1 rounded border border-hairline px-2 py-0.5 text-[10px] text-muted hover:text-ink"
                          >
                            <ExternalLink className="h-3 w-3" />
                            <span>Đọc Ch.{issue.chapterNumbers[0]}</span>
                          </Link>
                        )}
                        {issue.status !== "resolved" && (
                          <button
                            type="button"
                            onClick={() =>
                              void handleUpdateIssueStatus(activeRun.id, issue.id, "resolved")
                            }
                            className="inline-flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-[10px] text-emerald-800 dark:text-emerald-300 cursor-pointer"
                          >
                            <CheckCircle2 className="h-3 w-3" />
                            <span>Đã sửa</span>
                          </button>
                        )}
                        {issue.status !== "dismissed" && (
                          <button
                            type="button"
                            onClick={() =>
                              void handleUpdateIssueStatus(activeRun.id, issue.id, "dismissed")
                            }
                            className="inline-flex items-center gap-1 rounded border border-hairline px-2 py-0.5 text-[10px] text-muted hover:text-ink cursor-pointer"
                          >
                            <XCircle className="h-3 w-3" />
                            <span>Bỏ qua</span>
                          </button>
                        )}
                      </div>
                    </div>

                    <p className="font-medium text-ink">{issue.message}</p>
                    {issue.rationale && (
                      <p className="text-[11px] text-muted">
                        <strong className="text-ink">Phản biện biên tập:</strong> {issue.rationale}
                      </p>
                    )}
                    {issue.evidence && (
                      <p className="rounded bg-surface/70 px-2.5 py-1.5 font-serif text-[11px] italic text-muted">
                        &ldquo;{issue.evidence}&rdquo;
                      </p>
                    )}
                    {issue.suggestion && (
                      <p className="text-[11px] text-muted">
                        <strong className="text-ink">Đề xuất chính:</strong> {issue.suggestion}
                      </p>
                    )}
                    {issue.options && issue.options.length > 0 && issue.chapterNumbers[0] && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {issue.options.map((opt, idx) => (
                          <button
                            key={idx}
                            type="button"
                            onClick={() =>
                              setFixTarget({
                                runId: activeRun.id,
                                issue,
                                chapterNumber: issue.chapterNumbers[0],
                                initialInstruction: opt,
                              })
                            }
                            className="rounded border border-hairline bg-surface px-2.5 py-1 text-left text-[10px] text-ink hover:border-accent hover:bg-accent/10 cursor-pointer"
                          >
                            <strong className="font-mono">PA {idx + 1}:</strong> {opt}
                          </button>
                        ))}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      ) : (
        <section className="rounded-lg border border-hairline bg-elevated/40 py-10 text-center text-muted">
          Chưa có báo cáo rà soát nào. Hãy bấm <strong>Quét nhanh bằng code (0 lượt LLM)</strong> để kiểm tra ngay.
        </section>
      )}

      {/* Audit History */}
      {runs.length > 0 && (
        <section className="space-y-2.5 rounded-lg border border-hairline bg-elevated/50 p-4">
          <h3 className="inline-flex items-center gap-1.5 font-serif text-sm font-semibold text-ink">
            <History className="h-4 w-4" />
            <span>Lịch sử các lần rà soát ({runs.length})</span>
          </h3>
          <div className="overflow-x-auto rounded border border-hairline bg-page">
            <table className="w-full min-w-[540px] text-left text-[11px]">
              <thead className="border-b border-hairline bg-surface text-muted">
                <tr>
                  <th className="px-3 py-2 font-medium">Thời gian</th>
                  <th className="px-3 py-2 font-medium">Phạm vi</th>
                  <th className="px-3 py-2 font-medium">Chế độ</th>
                  <th className="px-3 py-2 font-medium">Điểm</th>
                  <th className="px-3 py-2 font-medium">Đang mở / Tổng</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-hairline">
                {runs.map((run) => {
                  const openCount = run.issues.filter((i) => i.status === "open").length;
                  const active = activeRun?.id === run.id;
                  return (
                    <tr
                      key={run.id}
                      onClick={() => setSelectedRunId(run.id)}
                      className={`cursor-pointer ${
                        active ? "bg-accent/10" : "hover:bg-surface/60"
                      }`}
                    >
                      <td className="px-3 py-2 font-mono text-[10px] text-muted">
                        {new Date(run.createdAt).toLocaleString("vi-VN", {
                          timeZone: "Asia/Ho_Chi_Minh",
                        })}
                      </td>
                      <td className="px-3 py-2 font-medium text-ink">{run.scopeLabel}</td>
                      <td className="px-3 py-2 font-mono text-muted">
                        {run.mode === "deep" ? `deep (${run.model})` : "static"}
                      </td>
                      <td className="px-3 py-2 font-mono text-ink">
                        {run.overallScore !== null ? `${run.overallScore}/100` : "—"}
                      </td>
                      <td className="px-3 py-2 font-mono text-muted">
                        {openCount} / {run.issues.length}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {fixTarget && (
        <StudioAuditFixDrawer
          key={`${fixTarget.runId}-${fixTarget.issue.id}-${fixTarget.chapterNumber}-${fixTarget.initialInstruction ?? ""}`}
          novelSlug={novelSlug}
          runId={fixTarget.runId}
          issue={fixTarget.issue}
          initialChapter={fixTarget.chapterNumber}
          initialInstruction={fixTarget.initialInstruction}
          provider={provider}
          onClose={() => setFixTarget(null)}
          onSaved={(updatedRun) => {
            if (updatedRun) {
              setRuns((prev) =>
                prev.map((r) => (r.id === updatedRun.id ? updatedRun : r))
              );
            }
          }}
        />
      )}

      <ConfirmDialog
        open={confirmDeepOpen}
        title={`Chạy ${AUDIT_LENS_META[lens].shortLabel}?`}
        description={`Thao tác này chạy 1 lượt quét code (0-token) + 1 lượt gọi AI (${AUDIT_LENS_META[lens].label}, task_type="audit") trên Chương ${startChapter}–${endChapter} (${spanCount} chương) và lập Thư Biên Tập + phương án chỉnh sửa.`}
        confirmLabel="Xác nhận chạy (1 lượt LLM)"
        tone="warning"
        busy={busy}
        onCancel={() => setConfirmDeepOpen(false)}
        onConfirm={() => void handleRunAudit("deep")}
      />
    </div>
  );
}

