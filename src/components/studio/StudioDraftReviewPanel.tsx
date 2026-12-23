"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Eye,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  X,
} from "lucide-react";
import { apiFetch, formatApiErrorMessage } from "@/lib/api-fetch";
import { countVietnameseWords } from "@/lib/factory";
import { DECISION_REASON_TAGS } from "@/lib/draft-feedback";
import { ConfirmDialog } from "@/components/admin/ConfirmDialog";
import { useStudioToast } from "@/components/studio/StudioToastProvider";
import type {
  ContinuityCriticReport,
  FactoryProvider,
  LintIssue,
} from "@/types/novel";

interface DraftResponse {
  draft: {
    jobId: number;
    title: string;
    content: string[];
    summary: string;
    qaJson: Record<string, unknown>;
  } | null;
  context?: {
    targetChapter: number;
    status: string;
    previousEnding: string;
    minWords: number;
    maxWords: number;
  };
}

export function StudioDraftReviewPanel({
  novelSlug,
  jobId,
  preferredProvider,
  onClose,
  onUpdated,
}: {
  novelSlug: string;
  jobId: number;
  preferredProvider: FactoryProvider;
  onClose: () => void;
  onUpdated: () => void;
}) {
  const { showNotice } = useStudioToast();
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const [targetChapter, setTargetChapter] = useState(0);
  const [title, setTitle] = useState("");
  const [textBody, setTextBody] = useState("");
  const [summary, setSummary] = useState("");
  const [keyEvents, setKeyEvents] = useState("");
  const [characterStates, setCharacterStates] = useState("");
  const [previousEnding, setPreviousEnding] = useState("");
  const [qaScore, setQaScore] = useState<number | null>(null);
  const [softWarnings, setSoftWarnings] = useState<string[]>([]);
  const [lintIssues, setLintIssues] = useState<LintIssue[]>([]);
  const [criticReport, setCriticReport] = useState<ContinuityCriticReport | null>(null);
  const [polishInstruction, setPolishInstruction] = useState("");
  const [promptPreview, setPromptPreview] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<"rewrite" | "reject" | null>(null);
  const [selectedReasons, setSelectedReasons] = useState<string[]>([]);

  useEffect(() => {
    let active = true;
    apiFetch<DraftResponse>(`/api/admin/factory/jobs/${jobId}/draft`, {
      nextAction: "Thử đóng và mở lại bản nháp.",
    })
      .then((data) => {
        if (!active || !data.draft) return;
        const qa = data.draft.qaJson ?? {};
        setTargetChapter(data.context?.targetChapter ?? 0);
        setTitle(data.draft.title);
        setTextBody(data.draft.content.join("\n\n"));
        setSummary(data.draft.summary);
        setKeyEvents(typeof qa.keyEvents === "string" ? qa.keyEvents : "");
        setCharacterStates(
          typeof qa.characterStates === "string" ? qa.characterStates : ""
        );
        setPreviousEnding(data.context?.previousEnding ?? "");
        setQaScore(typeof qa.score === "number" ? qa.score : null);
        setSoftWarnings(Array.isArray(qa.softWarnings) ? (qa.softWarnings as string[]) : []);
        setLintIssues(Array.isArray(qa.lintIssues) ? (qa.lintIssues as LintIssue[]) : []);
        setCriticReport(
          qa.criticReport && typeof qa.criticReport === "object"
            ? (qa.criticReport as ContinuityCriticReport)
            : null
        );
      })
      .catch((error) => {
        if (active) showNotice(formatApiErrorMessage(error), "error");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [jobId, showNotice]);

  const wordCount = countVietnameseWords(textBody);

  const handleLoadPrompt = async () => {
    if (promptPreview !== null) {
      setPromptPreview(null);
      return;
    }
    try {
      const res = await apiFetch<{ job?: { promptUsed?: string } }>(
        `/api/admin/factory/jobs/${jobId}`
      );
      setPromptPreview(res.job?.promptUsed || "(Trống)");
    } catch (error) {
      showNotice(formatApiErrorMessage(error), "error");
    }
  };

  const handleRunCritic = async () => {
    setBusy(true);
    try {
      const res = await apiFetch<{ report: ContinuityCriticReport }>(
        `/api/admin/factory/jobs/${jobId}/critic`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            provider: preferredProvider === "zai-api" ? "zai-api" : "gemini",
          }),
        }
      );
      setCriticReport(res.report);
      showNotice(`AI Critic hoàn tất: ${res.report.overallScore}/100.`);
    } catch (error) {
      showNotice(formatApiErrorMessage(error), "error");
    } finally {
      setBusy(false);
    }
  };

  const handlePolish = async () => {
    if (!polishInstruction.trim()) {
      showNotice("Vui lòng nhập chỉ dẫn biên tập cho AI.", "error");
      return;
    }
    setBusy(true);
    try {
      const paragraphs = textBody
        .split(/\n\s*\n/)
        .map((p) => p.trim())
        .filter(Boolean);
      const res = await apiFetch<{
        draft: {
          title: string;
          content: string[];
          summary: string;
          qaJson?: Record<string, unknown>;
        };
      }>(`/api/admin/factory/jobs/${jobId}/polish`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          instruction: polishInstruction.trim(),
          currentTitle: title,
          currentContent: paragraphs,
          provider: preferredProvider === "zai-api" ? "zai-api" : "gemini",
        }),
      });
      if (res.draft) {
        setTitle(res.draft.title);
        setTextBody(res.draft.content.join("\n\n"));
        setSummary(res.draft.summary);
        if (res.draft.qaJson) {
          if (typeof res.draft.qaJson.score === "number") setQaScore(res.draft.qaJson.score);
          if (Array.isArray(res.draft.qaJson.lintIssues)) {
            setLintIssues(res.draft.qaJson.lintIssues as LintIssue[]);
          }
        }
      }
      setPolishInstruction("");
      showNotice("Đã biên tập lại bản nháp và bảo toàn Critic Report.");
      onUpdated();
    } catch (error) {
      showNotice(formatApiErrorMessage(error), "error");
    } finally {
      setBusy(false);
    }
  };

  const handleDraftDecision = async (
    action: "approve" | "rewrite" | "reject",
    publishNow = false
  ) => {
    setBusy(true);
    try {
      const paragraphs = textBody
        .split(/\n\s*\n/)
        .map((p) => p.trim())
        .filter(Boolean);
      await apiFetch(`/api/admin/factory/jobs/${jobId}/draft`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          action === "approve"
            ? {
                action: "approve",
                title,
                content: paragraphs,
                summary,
                keyEvents,
                characterStates,
                decisionReasons: selectedReasons,
                publishNow,
              }
            : { action, decisionReasons: selectedReasons }
        ),
      });
      showNotice(
        action === "approve"
          ? publishNow
            ? "Đã duyệt và đăng ngay chương mới!"
            : "Đã duyệt và xếp lịch xuất bản!"
          : action === "rewrite"
            ? "Đã đưa job về hàng đợi viết lại."
            : "Đã từ chối bản nháp."
      );
      onClose();
      onUpdated();
    } catch (error) {
      showNotice(formatApiErrorMessage(error), "error");
    } finally {
      setBusy(false);
      setConfirmAction(null);
    }
  };

  if (loading) {
    return (
      <div className="rounded-lg border border-hairline bg-elevated/60 p-6 text-center text-xs text-muted">
        Đang tải bản nháp Chương #{jobId}...
      </div>
    );
  }

  return (
    <section className="space-y-4 rounded-lg border border-ink/30 bg-elevated p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-3">
        <div>
          <h3 className="font-serif text-base font-semibold text-ink">
            Rà soát bản nháp {targetChapter ? `Chương ${targetChapter}` : `Job #${jobId}`}
          </h3>
          <p className="text-[11px] text-muted">
            {wordCount.toLocaleString("vi-VN")} chữ • QA:{" "}
            <strong className="text-ink">{qaScore ?? "—"}/100</strong> • Linter:{" "}
            <strong className="text-ink">{lintIssues.length} lưu ý</strong>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <Link
            href={`/admin/studio/${encodeURIComponent(novelSlug)}/workbench/${jobId}`}
            className="inline-flex items-center gap-1 rounded bg-accent px-2.5 py-1 font-medium text-accent-contrast hover:opacity-90"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            <span>Mở Workbench 3 khung</span>
          </Link>
          <button
            type="button"
            onClick={() => void handleLoadPrompt()}
            className="inline-flex items-center gap-1 rounded border border-hairline bg-page px-2.5 py-1 text-ink hover:bg-surface cursor-pointer"
          >
            <Eye className="h-3.5 w-3.5" />
            <span>{promptPreview === null ? "Xem prompt" : "Ẩn prompt"}</span>
          </button>
          <button
            type="button"
            onClick={() => void handleRunCritic()}
            disabled={busy}
            className="inline-flex items-center gap-1 rounded border border-hairline bg-page px-2.5 py-1 text-ink hover:bg-surface disabled:opacity-50 cursor-pointer"
          >
            <ShieldAlert className="h-3.5 w-3.5" />
            <span>Chấm Critic</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng khung duyệt"
            className="rounded border border-hairline p-1 text-muted hover:text-ink cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {promptPreview !== null && (
        <pre className="max-h-48 overflow-y-auto whitespace-pre-wrap rounded border border-hairline bg-page p-3 font-mono text-[11px] text-muted">
          {promptPreview}
        </pre>
      )}

      {previousEnding && (
        <div className="rounded border border-hairline bg-page p-3 text-xs">
          <p className="mb-1 font-medium text-ink">Mạch kết chương liền trước:</p>
          <p className="whitespace-pre-line text-muted line-clamp-4">{previousEnding}</p>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="space-y-3 lg:col-span-2">
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Tiêu đề chương"
            className="w-full rounded border border-hairline bg-page px-3 py-2 font-serif text-sm font-semibold text-ink"
          />
          <textarea
            value={textBody}
            onChange={(e) => setTextBody(e.target.value)}
            rows={14}
            className="w-full rounded border border-hairline bg-page p-3 text-xs leading-relaxed text-ink"
          />
          <input
            type="text"
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            placeholder="Tóm tắt 160-240 ký tự"
            className="w-full rounded border border-hairline bg-page px-3 py-1.5 text-xs text-ink"
          />
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <input
              type="text"
              value={keyEvents}
              onChange={(e) => setKeyEvents(e.target.value)}
              placeholder="Sự kiện chính..."
              className="rounded border border-hairline bg-page px-3 py-1.5 text-xs text-ink"
            />
            <input
              type="text"
              value={characterStates}
              onChange={(e) => setCharacterStates(e.target.value)}
              placeholder="Trạng thái nhân vật..."
              className="rounded border border-hairline bg-page px-3 py-1.5 text-xs text-ink"
            />
          </div>
        </div>

        <div className="space-y-3 text-xs">
          {softWarnings.length > 0 && (
            <div className="rounded border border-amber-500/40 bg-amber-500/10 p-3 text-amber-900 dark:text-amber-300">
              <p className="mb-1 font-medium">Cảnh báo QA:</p>
              <ul className="list-disc space-y-0.5 pl-4 text-[11px]">
                {softWarnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </div>
          )}

          {lintIssues.length > 0 && (
            <div className="rounded border border-hairline bg-page p-3">
              <p className="mb-1.5 font-medium text-ink">
                Prose Linter (0 token • {lintIssues.length})
              </p>
              <ul className="max-h-36 space-y-1.5 overflow-y-auto text-[11px]">
                {lintIssues.map((issue, idx) => (
                  <li key={idx} className="rounded border border-hairline bg-surface/60 p-1.5">
                    <span className="font-mono text-[10px] text-amber-700 dark:text-amber-300">
                      [Đoạn {issue.paragraphIndex + 1} • {issue.ruleId}]
                    </span>{" "}
                    <span className="text-ink">{issue.message}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {criticReport && (
            <div className="rounded border border-hairline bg-page p-3">
              <div className="mb-1 flex items-center justify-between">
                <span className="font-medium text-ink">
                  AI Critic: {criticReport.overallScore}/100
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setPolishInstruction(
                      criticReport.issues
                        .slice(0, 3)
                        .map((i) => i.suggestion || i.message)
                        .join("; ")
                    )
                  }
                  className="text-[11px] text-accent underline cursor-pointer"
                >
                  Nạp gợi ý vào Polish
                </button>
              </div>
              <p className="text-[11px] text-muted">{criticReport.summary}</p>
            </div>
          )}

          <div className="space-y-2 rounded border border-hairline bg-page p-3">
            <label className="block font-medium text-ink">Biên tập theo chỉ dẫn (Polish AI)</label>
            <textarea
              rows={3}
              value={polishInstruction}
              onChange={(e) => setPolishInstruction(e.target.value)}
              placeholder="Ví dụ: Sửa xưng hô ở đoạn cuối..."
              className="w-full rounded border border-hairline bg-surface p-2 text-xs text-ink"
            />
            <button
              type="button"
              onClick={() => void handlePolish()}
              disabled={busy}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded border border-hairline bg-elevated px-3 py-1.5 font-medium text-ink hover:bg-surface disabled:opacity-50 cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>Chạy Polish AI</span>
            </button>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-hairline pt-3 text-xs">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleDraftDecision("approve", false)}
            className="inline-flex items-center gap-1.5 rounded bg-accent px-3.5 py-2 font-medium text-accent-contrast hover:opacity-90 disabled:opacity-50 cursor-pointer"
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            <span>Duyệt & Hẹn giờ</span>
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleDraftDecision("approve", true)}
            className="inline-flex items-center gap-1.5 rounded border border-emerald-600/40 bg-emerald-600/10 px-3 py-2 font-medium text-emerald-800 hover:bg-emerald-600/20 disabled:opacity-50 dark:text-emerald-300 cursor-pointer"
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            <span>Duyệt & Đăng ngay</span>
          </button>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => setConfirmAction("rewrite")}
            className="inline-flex items-center gap-1 rounded border border-amber-500/40 px-3 py-1.5 text-amber-800 hover:bg-amber-500/10 dark:text-amber-300 cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Viết lại</span>
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => setConfirmAction("reject")}
            className="inline-flex items-center gap-1 rounded border border-red-300 px-3 py-1.5 text-red-700 hover:bg-red-50 dark:border-red-700 dark:text-red-300 dark:hover:bg-red-950/40 cursor-pointer"
          >
            <AlertTriangle className="h-3.5 w-3.5" />
            <span>Từ chối</span>
          </button>
        </div>
      </div>

      {confirmAction !== null && (
        <div
          role="region"
          aria-label="Chọn lý do"
          className="fixed inset-x-4 bottom-20 z-[60] mx-auto max-w-md rounded-lg border border-hairline bg-page p-3 text-xs shadow-xl"
        >
          <p className="mb-2 font-medium text-ink">
            Chọn nhanh lý do {confirmAction === "rewrite" ? "viết lại" : "từ chối"} (tùy chọn):
          </p>
          <div className="flex flex-wrap gap-1.5">
            {DECISION_REASON_TAGS.map((tag) => {
              const active = selectedReasons.includes(tag);
              return (
                <button
                  key={tag}
                  type="button"
                  onClick={() =>
                    setSelectedReasons((prev) =>
                      prev.includes(tag) ? prev.filter((r) => r !== tag) : [...prev, tag]
                    )
                  }
                  className={`rounded border px-2 py-1 text-[11px] cursor-pointer ${
                    active
                      ? "border-accent bg-accent text-accent-contrast"
                      : "border-hairline bg-surface text-ink hover:bg-elevated"
                  }`}
                >
                  {tag}
                </button>
              );
            })}
          </div>
        </div>
      )}

      <ConfirmDialog
        open={confirmAction !== null}
        title={confirmAction === "rewrite" ? "Yêu cầu AI viết lại chương này?" : "Từ chối bản nháp này?"}
        description={
          confirmAction === "rewrite"
            ? "Job sẽ quay lại hàng đợi để viết lại từ đầu và xóa kết quả trung gian cũ."
            : "Job sẽ đánh dấu thất bại và bỏ qua bản nháp hiện tại."
        }
        confirmLabel={confirmAction === "rewrite" ? "Xác nhận viết lại" : "Từ chối"}
        tone={confirmAction === "reject" ? "danger" : "warning"}
        busy={busy}
        onCancel={() => setConfirmAction(null)}
        onConfirm={() => {
          if (confirmAction) void handleDraftDecision(confirmAction, false);
        }}
      />
    </section>
  );
}
