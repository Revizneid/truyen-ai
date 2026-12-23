"use client";

import {
  AlertTriangle,
  BookOpenCheck,
  CheckCircle2,
  Edit3,
  Lightbulb,
} from "lucide-react";
import { EDITORIAL_VERDICT_LABELS } from "@/lib/continuity-auditor";
import type {
  EditorialLetter,
  EditorialProposal,
  EditorialVerdict,
} from "@/types/novel";

const VERDICT_STYLE: Record<EditorialVerdict, string> = {
  publish_ready:
    "border-emerald-500/40 bg-emerald-500/15 text-emerald-800 dark:text-emerald-300",
  minor_revision:
    "border-sky-500/40 bg-sky-500/15 text-sky-800 dark:text-sky-300",
  major_revision:
    "border-amber-500/50 bg-amber-500/15 text-amber-800 dark:text-amber-300",
  structural_rewrite:
    "border-red-500/50 bg-red-500/15 text-red-800 dark:text-red-300",
};

const SCORECARD_AXES: Array<{
  key: keyof EditorialLetter["scorecard"];
  label: string;
}> = [
  { key: "logic", label: "Logic & Nhất quán" },
  { key: "pacing", label: "Nhịp độ & Cấu trúc" },
  { key: "character", label: "Nhân vật & Tâm lý" },
  { key: "stakes", label: "Xung đột & Sức ép" },
  { key: "prose", label: "Văn phong & Giọng kể" },
  { key: "retention", label: "Sức hút & Độc giả" },
];

const PRIORITY_STYLE: Record<EditorialProposal["priority"], { label: string; cls: string }> = {
  high: {
    label: "Ưu tiên cao",
    cls: "border-red-500/40 bg-red-500/15 text-red-800 dark:text-red-300",
  },
  medium: {
    label: "Nên sửa",
    cls: "border-amber-500/40 bg-amber-500/15 text-amber-800 dark:text-amber-300",
  },
  low: {
    label: "Gợi ý",
    cls: "border-sky-500/40 bg-sky-500/10 text-sky-800 dark:text-sky-300",
  },
};

function barColorClass(score: number): string {
  if (score >= 85) return "bg-emerald-500";
  if (score >= 70) return "bg-sky-500";
  if (score >= 55) return "bg-amber-500";
  return "bg-red-500";
}

export function StudioEditorialLetterCard({
  letter,
  onOpenProposalFix,
}: {
  letter: EditorialLetter;
  onOpenProposalFix: (proposal: EditorialProposal, chapterNumber: number) => void;
}) {
  return (
    <section className="space-y-4 rounded-lg border border-hairline bg-elevated/60 p-4 sm:p-5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-3">
        <div className="flex items-center gap-2">
          <BookOpenCheck className="h-4 w-4 text-ink" />
          <h3 className="font-serif text-base font-semibold text-ink">
            Thư Biên Tập Nhà Xuất Bản (Editorial Letter)
          </h3>
        </div>
        <span
          className={`rounded border px-2.5 py-1 font-medium text-[11px] ${VERDICT_STYLE[letter.verdict]}`}
        >
          Phán quyết: {EDITORIAL_VERDICT_LABELS[letter.verdict]}
        </span>
      </div>

      {/* Editorial Memo */}
      {letter.editorialMemo && (
        <blockquote className="rounded-md border-l-2 border-accent bg-page px-4 py-3 font-serif text-sm leading-relaxed text-ink">
          {letter.editorialMemo}
        </blockquote>
      )}

      {/* 6-Axis Scorecard */}
      <div className="grid grid-cols-1 gap-x-6 gap-y-2.5 sm:grid-cols-2 lg:grid-cols-3">
        {SCORECARD_AXES.map((axis) => {
          const val = letter.scorecard[axis.key] ?? 0;
          return (
            <div key={axis.key} className="space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-muted">{axis.label}</span>
                <span className="font-mono font-semibold text-ink">{val}/100</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-surface">
                <div
                  className={`h-full rounded-full transition-all ${barColorClass(val)}`}
                  style={{ width: `${Math.max(0, Math.min(100, val))}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>

      {/* Strengths vs Reader Drop Risks */}
      {(letter.strengths.length > 0 || letter.readerDropRisks.length > 0) && (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <div className="rounded-md border border-emerald-500/30 bg-emerald-500/5 p-3 space-y-1.5">
            <h4 className="inline-flex items-center gap-1.5 font-medium text-emerald-800 dark:text-emerald-300">
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>Điểm sáng cần giữ khi sửa</span>
            </h4>
            {letter.strengths.length === 0 ? (
              <p className="text-[11px] text-muted">Chưa ghi nhận.</p>
            ) : (
              <ul className="list-disc space-y-1 pl-4 text-[11px] text-ink">
                {letter.strengths.map((s, idx) => (
                  <li key={idx}>{s}</li>
                ))}
              </ul>
            )}
          </div>

          <div className="rounded-md border border-amber-500/35 bg-amber-500/5 p-3 space-y-1.5">
            <h4 className="inline-flex items-center gap-1.5 font-medium text-amber-800 dark:text-amber-300">
              <AlertTriangle className="h-3.5 w-3.5" />
              <span>Nguy cơ độc giả bỏ đọc</span>
            </h4>
            {letter.readerDropRisks.length === 0 ? (
              <p className="text-[11px] text-muted">Không phát hiện đoạn rủi ro rõ rệt.</p>
            ) : (
              <ul className="list-disc space-y-1 pl-4 text-[11px] text-ink">
                {letter.readerDropRisks.map((r, idx) => (
                  <li key={idx}>{r}</li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {/* High-level Proposals */}
      {letter.proposals.length > 0 && (
        <div className="space-y-2 border-t border-hairline pt-3">
          <h4 className="inline-flex items-center gap-1.5 font-serif text-sm font-semibold text-ink">
            <Lightbulb className="h-4 w-4" />
            <span>Đề xuất biên tập cấp cao ({letter.proposals.length})</span>
          </h4>
          <ul className="space-y-2">
            {letter.proposals.map((prop) => {
              const pr = PRIORITY_STYLE[prop.priority] ?? PRIORITY_STYLE.medium;
              return (
                <li
                  key={prop.id}
                  className="rounded-md border border-hairline bg-page p-3 space-y-1.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className={`rounded border px-1.5 py-0.5 font-mono text-[10px] ${pr.cls}`}>
                        {pr.label}
                      </span>
                      <span className="font-medium text-ink">{prop.title}</span>
                      {prop.chapterNumbers.length > 0 && (
                        <span className="rounded bg-elevated px-1.5 py-0.5 font-mono text-[10px] text-muted">
                          Ch.{prop.chapterNumbers.join(", ")}
                        </span>
                      )}
                    </div>
                    {prop.chapterNumbers.slice(0, 2).map((chNum) => (
                      <button
                        key={chNum}
                        type="button"
                        onClick={() => onOpenProposalFix(prop, chNum)}
                        className="inline-flex items-center gap-1 rounded border border-accent/40 bg-accent/10 px-2 py-0.5 text-[10px] font-medium text-ink hover:bg-accent/20 cursor-pointer"
                      >
                        <Edit3 className="h-3 w-3" />
                        <span>Thực hiện ở Ch.{chNum}</span>
                      </button>
                    ))}
                  </div>
                  {prop.rationale && (
                    <p className="text-[11px] text-muted">
                      <strong className="text-ink">Lý do:</strong> {prop.rationale}
                    </p>
                  )}
                  {prop.actionPlan && (
                    <p className="text-[11px] text-ink">
                      <strong>Kế hoạch sửa:</strong> {prop.actionPlan}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}

