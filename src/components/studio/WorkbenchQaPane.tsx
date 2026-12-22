"use client";

import {
  AlertTriangle,
  CheckCircle2,
  RotateCcw,
  ShieldAlert,
  Sparkles,
} from "lucide-react";
import type { ContinuityCriticReport, LintIssue } from "@/types/novel";

const POLISH_PRESETS = [
  "Sửa xưng hô & tên riêng cho nhất quán với Story Bible",
  "Giảm sáo ngữ AI và rút gọn lời giải thích thừa",
  "Tăng chiều sâu đối thoại và giữ đoạn kết giàu dư âm",
] as const;

export function WorkbenchQaPane({
  qaScore,
  softWarnings,
  lintIssues,
  criticReport,
  polishInstruction,
  busy,
  onPolishInstructionChange,
  onJumpToParagraph,
  onRunCritic,
  onRunPolish,
  onRequestAction,
}: {
  qaScore: number | null;
  softWarnings: string[];
  lintIssues: LintIssue[];
  criticReport: ContinuityCriticReport | null;
  polishInstruction: string;
  busy: boolean;
  onPolishInstructionChange: (value: string) => void;
  onJumpToParagraph: (paragraphIndex: number) => void;
  onRunCritic: () => void;
  onRunPolish: () => void;
  onRequestAction: (
    action: "approve_schedule" | "approve_now" | "rewrite" | "reject"
  ) => void;
}) {
  return (
    <aside className="space-y-4 text-xs">
      {/* QA Summary Card */}
      <section className="rounded-lg border border-hairline bg-elevated/60 p-3.5">
        <div className="flex items-center justify-between gap-2">
          <span className="font-medium text-ink">Điểm QA kỹ thuật</span>
          <span className="rounded border border-hairline bg-page px-2 py-0.5 font-mono font-semibold text-ink">
            {qaScore ?? "—"}/100
          </span>
        </div>
        {softWarnings.length > 0 && (
          <ul className="mt-2 list-disc space-y-1 pl-4 text-[11px] text-amber-800 dark:text-amber-300">
            {softWarnings.map((w, idx) => (
              <li key={idx}>{w}</li>
            ))}
          </ul>
        )}
      </section>

      {/* Prose Linter (0 tokens) */}
      <section className="rounded-lg border border-hairline bg-elevated/60 p-3.5">
        <div className="mb-2 flex items-center justify-between">
          <span className="font-medium text-ink">
            Prose Linter ({lintIssues.length})
          </span>
          <span className="font-mono text-[10px] text-muted">0 token</span>
        </div>
        {lintIssues.length === 0 ? (
          <p className="text-[11px] text-muted">
            Không phát hiện lỗi lặp cụm, sai dấu tên hoặc sáo ngữ.
          </p>
        ) : (
          <ul className="max-h-48 space-y-1.5 overflow-y-auto text-[11px]">
            {lintIssues.map((issue, idx) => (
              <li key={idx}>
                <button
                  type="button"
                  onClick={() => onJumpToParagraph(issue.paragraphIndex)}
                  className="w-full rounded border border-hairline bg-page p-2 text-left hover:border-ink cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-mono text-[10px] font-medium text-amber-700 dark:text-amber-300">
                      [Đoạn {issue.paragraphIndex + 1}] {issue.ruleId}
                    </span>
                    <span className="text-[10px] text-muted underline">Nhảy tới</span>
                  </div>
                  <p className="mt-0.5 text-ink">{issue.message}</p>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* AI Continuity Critic */}
      <section className="space-y-2 rounded-lg border border-hairline bg-elevated/60 p-3.5">
        <div className="flex items-center justify-between gap-2">
          <span className="font-medium text-ink">
            AI Critic {criticReport ? `(${criticReport.overallScore}/100)` : ""}
          </span>
          <button
            type="button"
            disabled={busy}
            onClick={onRunCritic}
            className="inline-flex items-center gap-1 rounded border border-hairline bg-page px-2.5 py-1 text-[11px] font-medium text-ink hover:bg-surface disabled:opacity-50 cursor-pointer"
          >
            <ShieldAlert className="h-3.5 w-3.5" />
            <span>{criticReport ? "Chấm lại" : "Chấm Critic"}</span>
          </button>
        </div>

        {!criticReport ? (
          <p className="text-[11px] text-muted">
            Chưa có báo cáo Critic cho bản nháp này.
          </p>
        ) : (
          <div className="space-y-2 text-[11px]">
            <p className="text-muted">{criticReport.summary}</p>
            {criticReport.issues.length > 0 && (
              <ul className="max-h-44 space-y-1.5 overflow-y-auto">
                {criticReport.issues.map((issue, idx) => {
                  const paraZeroBased =
                    typeof issue.paragraphIndex === "number" && issue.paragraphIndex > 0
                      ? issue.paragraphIndex - 1
                      : null;
                  return (
                    <li key={idx}>
                      <button
                        type="button"
                        onClick={() => {
                          if (paraZeroBased !== null) onJumpToParagraph(paraZeroBased);
                        }}
                        className="w-full rounded border border-hairline bg-page p-2 text-left hover:border-ink cursor-pointer"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-mono text-[10px] text-amber-700 dark:text-amber-300">
                            {paraZeroBased !== null ? `[Đoạn ${paraZeroBased + 1}] ` : ""}
                            {issue.category} ({issue.severity})
                          </span>
                          {paraZeroBased !== null && (
                            <span className="text-[10px] text-muted underline">Nhảy tới</span>
                          )}
                        </div>
                        <p className="mt-0.5 text-ink">{issue.message}</p>
                        {issue.suggestion && (
                          <p className="mt-0.5 text-muted">Gợi ý: {issue.suggestion}</p>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
            {criticReport.issues.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  onPolishInstructionChange(
                    criticReport.issues
                      .slice(0, 3)
                      .map((i) => i.suggestion || i.message)
                      .join("; ")
                  )
                }
                className="text-[11px] font-medium text-ink underline cursor-pointer"
              >
                Nạp gợi ý Critic vào khung Polish
              </button>
            )}
          </div>
        )}
      </section>

      {/* Targeted Polish */}
      <section className="space-y-2 rounded-lg border border-hairline bg-elevated/60 p-3.5">
        <label htmlFor="workbench-polish-input" className="block font-medium text-ink">
          Biên tập theo chỉ dẫn (Polish AI)
        </label>
        <div className="flex flex-wrap gap-1">
          {POLISH_PRESETS.map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => onPolishInstructionChange(preset)}
              className="rounded border border-hairline bg-page px-2 py-0.5 text-[10px] text-muted hover:text-ink cursor-pointer"
            >
              {preset.slice(0, 26)}...
            </button>
          ))}
        </div>
        <textarea
          id="workbench-polish-input"
          rows={3}
          value={polishInstruction}
          onChange={(e) => onPolishInstructionChange(e.target.value)}
          placeholder="Nhập chỉ dẫn chỉnh sửa cụ thể..."
          className="w-full rounded border border-hairline bg-page p-2 text-xs text-ink"
        />
        <button
          type="button"
          disabled={busy}
          onClick={onRunPolish}
          className="inline-flex w-full items-center justify-center gap-1.5 rounded border border-hairline bg-page px-3 py-1.5 font-medium text-ink hover:bg-surface disabled:opacity-50 cursor-pointer"
        >
          <Sparkles className="h-3.5 w-3.5" />
          <span>Chạy Polish AI</span>
        </button>
      </section>

      {/* Desktop Action Buttons (hidden on mobile where sticky bottom bar handles actions) */}
      <section className="hidden space-y-2 rounded-lg border border-hairline bg-elevated/60 p-3.5 lg:block">
        <button
          type="button"
          disabled={busy}
          onClick={() => onRequestAction("approve_schedule")}
          className="inline-flex w-full items-center justify-center gap-1.5 rounded bg-accent px-3 py-2 font-medium text-accent-contrast hover:opacity-90 disabled:opacity-50 cursor-pointer"
        >
          <CheckCircle2 className="h-3.5 w-3.5" />
          <span>Duyệt & Hẹn giờ</span>
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => onRequestAction("approve_now")}
          className="inline-flex w-full items-center justify-center gap-1.5 rounded border border-emerald-600/40 bg-emerald-600/10 px-3 py-2 font-medium text-emerald-800 hover:bg-emerald-600/20 disabled:opacity-50 dark:text-emerald-300 cursor-pointer"
        >
          <CheckCircle2 className="h-3.5 w-3.5" />
          <span>Duyệt & Đăng ngay</span>
        </button>
        <div className="grid grid-cols-2 gap-2 pt-1">
          <button
            type="button"
            disabled={busy}
            onClick={() => onRequestAction("rewrite")}
            className="inline-flex items-center justify-center gap-1 rounded border border-amber-500/40 px-2.5 py-1.5 text-amber-800 hover:bg-amber-500/10 dark:text-amber-300 cursor-pointer"
          >
            <RotateCcw className="h-3 w-3" />
            <span>Viết lại</span>
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => onRequestAction("reject")}
            className="inline-flex items-center justify-center gap-1 rounded border border-red-300 px-2.5 py-1.5 text-red-700 hover:bg-red-50 dark:border-red-700 dark:text-red-300 dark:hover:bg-red-950/40 cursor-pointer"
          >
            <AlertTriangle className="h-3 w-3" />
            <span>Từ chối</span>
          </button>
        </div>
      </section>
    </aside>
  );
}

