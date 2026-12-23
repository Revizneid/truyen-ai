"use client";

import { useEffect, useMemo, useRef } from "react";
import {
  AlignLeft,
  BookOpen,
  FileCode2,
  GitCompare,
  Plus,
  RotateCcw,
  Trash2,
} from "lucide-react";
import { countVietnameseWords } from "@/lib/factory";
import {
  joinParagraphsToRawText,
  splitRawTextToParagraphs,
} from "@/lib/workbench-autosave";
import { WorkbenchDiffView } from "@/components/studio/WorkbenchDiffView";
import { WorkbenchReaderPreview } from "@/components/studio/WorkbenchReaderPreview";
import type {
  CriticIssue,
  DraftRevisionSnapshot,
  LintIssue,
} from "@/types/novel";

export type EditorViewMode = "paragraphs" | "raw" | "diff" | "reader";

export function WorkbenchEditorPane({
  title,
  paragraphs,
  serverParagraphs,
  initialParagraphs = null,
  revisionHistory,
  lintIssues,
  criticIssues,
  summary,
  keyEvents,
  characterStates,
  minWords,
  maxWords,
  mode,
  highlightedParagraphIndex,
  autosaveNote,
  conflictPrompt,
  onTitleChange,
  onParagraphsChange,
  onSummaryChange,
  onKeyEventsChange,
  onCharacterStatesChange,
  onModeChange,
  onLoadSuggestionToPolish,
  onResolveConflictKeepServer,
  onResolveConflictUseLocal,
  onResetToServer,
}: {
  title: string;
  paragraphs: string[];
  serverParagraphs: string[];
  initialParagraphs?: string[] | null;
  revisionHistory: DraftRevisionSnapshot[];
  lintIssues: LintIssue[];
  criticIssues: CriticIssue[];
  summary: string;
  keyEvents: string;
  characterStates: string;
  minWords: number;
  maxWords: number;
  mode: EditorViewMode;
  highlightedParagraphIndex: number | null;
  autosaveNote: string | null;
  conflictPrompt: string | null;
  onTitleChange: (value: string) => void;
  onParagraphsChange: (next: string[]) => void;
  onSummaryChange: (value: string) => void;
  onKeyEventsChange: (value: string) => void;
  onCharacterStatesChange: (value: string) => void;
  onModeChange: (next: EditorViewMode) => void;
  onLoadSuggestionToPolish: (instruction: string) => void;
  onResolveConflictKeepServer: () => void;
  onResolveConflictUseLocal: () => void;
  onResetToServer?: () => void;
}) {
  const paraRefs = useRef<Map<number, HTMLTextAreaElement>>(new Map());

  const issuesByParagraph = useMemo(() => {
    const map = new Map<
      number,
      Array<{
        source: "Linter" | "Critic";
        severity: string;
        message: string;
        suggestion?: string;
      }>
    >();
    const pushIssue = (
      idx: number,
      item: {
        source: "Linter" | "Critic";
        severity: string;
        message: string;
        suggestion?: string;
      }
    ) => {
      const list = map.get(idx) ?? [];
      list.push(item);
      map.set(idx, list);
    };
    for (const issue of lintIssues) {
      pushIssue(issue.paragraphIndex, {
        source: "Linter",
        severity: issue.severity,
        message: issue.message,
      });
    }
    for (const issue of criticIssues) {
      if (typeof issue.paragraphIndex === "number" && issue.paragraphIndex > 0) {
        pushIssue(issue.paragraphIndex - 1, {
          source: "Critic",
          severity: issue.severity,
          message: issue.message,
          suggestion: issue.suggestion,
        });
      }
    }
    return map;
  }, [lintIssues, criticIssues]);

  useEffect(() => {
    if (highlightedParagraphIndex === null) return;
    const el = paraRefs.current.get(highlightedParagraphIndex);
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    el.focus();
  }, [highlightedParagraphIndex, mode]);

  const rawBody = joinParagraphsToRawText(paragraphs);
  const liveWordCount = countVietnameseWords(rawBody);
  const inWordRange = liveWordCount >= minWords && liveWordCount <= maxWords;

  const updateParagraph = (index: number, nextValue: string) => {
    const next = [...paragraphs];
    next[index] = nextValue;
    onParagraphsChange(next);
  };

  const insertParagraphAfter = (index: number) => {
    const next = [...paragraphs];
    next.splice(index + 1, 0, "");
    onParagraphsChange(next);
  };

  const removeParagraph = (index: number) => {
    if (paragraphs.length <= 1) {
      onParagraphsChange([""]);
      return;
    }
    onParagraphsChange(paragraphs.filter((_, i) => i !== index));
  };

  return (
    <section className="space-y-3 text-xs">
      {/* Conflict Banner if server is newer than local autosave */}
      {conflictPrompt && (
        <div
          role="alert"
          className="flex flex-col justify-between gap-2 rounded-lg border border-amber-500/60 bg-amber-500/15 p-3 text-amber-900 dark:text-amber-200 sm:flex-row sm:items-center"
        >
          <p className="text-xs font-medium">{conflictPrompt}</p>
          <div className="flex shrink-0 gap-2">
            <button
              type="button"
              onClick={onResolveConflictKeepServer}
              className="rounded border border-hairline bg-page px-2.5 py-1 text-[11px] font-medium text-ink hover:bg-surface cursor-pointer"
            >
              Dùng bản Server
            </button>
            <button
              type="button"
              onClick={onResolveConflictUseLocal}
              className="rounded bg-accent px-2.5 py-1 text-[11px] font-medium text-accent-contrast hover:opacity-90 cursor-pointer"
            >
              Khôi phục bản máy
            </button>
          </div>
        </div>
      )}

      {/* Editor Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-hairline bg-elevated/60 px-3.5 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`rounded border px-2 py-0.5 font-mono text-[11px] font-medium ${
              inWordRange
                ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300"
                : "border-amber-500/50 bg-amber-500/10 text-amber-800 dark:text-amber-300"
            }`}
          >
            {liveWordCount.toLocaleString("vi-VN")} chữ (chuẩn {minWords}–{maxWords})
          </span>
          {autosaveNote && (
            <span className="inline-flex items-center gap-1.5 text-[11px] text-muted">
              <span>{autosaveNote}</span>
              {onResetToServer && (
                <button
                  type="button"
                  onClick={onResetToServer}
                  className="inline-flex items-center gap-0.5 underline hover:text-ink cursor-pointer"
                >
                  <RotateCcw className="h-2.5 w-2.5" />
                  <span>Về bản gốc server</span>
                </button>
              )}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1 rounded border border-hairline bg-page p-0.5 text-[11px]">
          <button
            type="button"
            onClick={() => onModeChange("paragraphs")}
            className={`inline-flex items-center gap-1 rounded px-2 py-1 font-medium cursor-pointer ${
              mode === "paragraphs"
                ? "bg-accent text-accent-contrast"
                : "text-muted hover:text-ink"
            }`}
          >
            <AlignLeft className="h-3 w-3" />
            <span>Theo đoạn ({paragraphs.length})</span>
          </button>
          <button
            type="button"
            onClick={() => onModeChange("raw")}
            className={`inline-flex items-center gap-1 rounded px-2 py-1 font-medium cursor-pointer ${
              mode === "raw"
                ? "bg-accent text-accent-contrast"
                : "text-muted hover:text-ink"
            }`}
          >
            <FileCode2 className="h-3 w-3" />
            <span>Văn bản thô</span>
          </button>
          <button
            type="button"
            onClick={() => onModeChange("diff")}
            className={`inline-flex items-center gap-1 rounded px-2 py-1 font-medium cursor-pointer ${
              mode === "diff"
                ? "bg-accent text-accent-contrast"
                : "text-muted hover:text-ink"
            }`}
          >
            <GitCompare className="h-3 w-3" />
            <span>So sánh Diff</span>
          </button>
          <button
            type="button"
            onClick={() => onModeChange("reader")}
            className={`inline-flex items-center gap-1 rounded px-2 py-1 font-medium cursor-pointer ${
              mode === "reader"
                ? "bg-accent text-accent-contrast"
                : "text-muted hover:text-ink"
            }`}
          >
            <BookOpen className="h-3 w-3" />
            <span>Đọc thử</span>
          </button>
        </div>
      </div>

      {/* Chapter Title */}
      <input
        type="text"
        aria-label="Tiêu đề chương"
        value={title}
        onChange={(e) => onTitleChange(e.target.value)}
        placeholder="# Chương N: Tiêu đề chương"
        className="w-full rounded-lg border border-hairline bg-page px-3.5 py-2.5 font-serif text-base font-semibold text-ink focus:border-ink focus:outline-none"
      />

      {/* Body Editor: Paragraph, Raw, Diff, or Reader Preview */}
      {mode === "paragraphs" ? (
        <div className="space-y-2.5">
          {paragraphs.map((para, idx) => {
            const isHighlighted = highlightedParagraphIndex === idx;
            const paraIssues = issuesByParagraph.get(idx) ?? [];
            const hasWarning = paraIssues.some(
              (item) => item.severity === "warning" || item.severity === "high" || item.source === "Critic"
            );
            const estimatedRows = Math.max(2, Math.min(8, Math.ceil(para.length / 78)));
            return (
              <div
                key={idx}
                className={`group rounded-lg border p-2.5 transition-colors ${
                  isHighlighted
                    ? "border-amber-500 bg-amber-500/10 ring-2 ring-amber-500/40"
                    : hasWarning
                      ? "border-amber-500/50 bg-amber-500/5"
                      : paraIssues.length > 0
                        ? "border-sky-500/40 bg-sky-500/5"
                        : "border-hairline bg-elevated/40"
                }`}
              >
                <div className="mb-1 flex items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-mono text-[10px] font-semibold text-muted">
                      Đoạn {idx + 1} • {countVietnameseWords(para)} chữ
                    </span>
                    {paraIssues.length > 0 && (
                      <span className="rounded bg-amber-500/20 px-1.5 py-0.5 font-mono text-[10px] text-amber-800 dark:text-amber-300">
                        {paraIssues.length} lưu ý
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1 opacity-75 group-hover:opacity-100">
                    <button
                      type="button"
                      onClick={() => insertParagraphAfter(idx)}
                      title="Chèn đoạn bên dưới"
                      className="rounded border border-hairline bg-page px-1.5 py-0.5 text-[10px] text-muted hover:text-ink cursor-pointer"
                    >
                      <Plus className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => removeParagraph(idx)}
                      title="Xóa đoạn"
                      className="rounded border border-hairline bg-page px-1.5 py-0.5 text-[10px] text-muted hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>
                <textarea
                  ref={(el) => {
                    if (el) paraRefs.current.set(idx, el);
                    else paraRefs.current.delete(idx);
                  }}
                  aria-label={`Đoạn ${idx + 1}`}
                  rows={estimatedRows}
                  value={para}
                  onChange={(e) => updateParagraph(idx, e.target.value)}
                  className="w-full resize-y rounded border border-transparent bg-page p-2 text-sm leading-relaxed text-ink focus:border-hairline focus:outline-none"
                />
                {paraIssues.length > 0 && (
                  <ul className="mt-1.5 space-y-1 border-t border-hairline/70 pt-1.5">
                    {paraIssues.map((issue, iIdx) => (
                      <li
                        key={iIdx}
                        className="flex flex-wrap items-center justify-between gap-2 text-[11px]"
                      >
                        <span className="text-amber-800 dark:text-amber-300">
                          <strong>[{issue.source}]</strong> {issue.message}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            onLoadSuggestionToPolish(
                              `Sửa Đoạn ${idx + 1}: ${issue.suggestion || issue.message}`
                            )
                          }
                          className="shrink-0 rounded border border-hairline bg-page px-1.5 py-0.5 text-[10px] font-medium text-ink hover:bg-surface cursor-pointer"
                        >
                          Nạp sửa AI
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
        </div>
      ) : mode === "raw" ? (
        <textarea
          aria-label="Văn bản thô toàn chương"
          rows={22}
          value={rawBody}
          onChange={(e) => onParagraphsChange(splitRawTextToParagraphs(e.target.value))}
          className="w-full rounded-lg border border-hairline bg-page p-3.5 text-sm leading-relaxed text-ink focus:border-ink focus:outline-none"
        />
      ) : mode === "diff" ? (
        <WorkbenchDiffView
          currentParagraphs={paragraphs}
          serverParagraphs={serverParagraphs}
          initialParagraphs={initialParagraphs}
          revisionHistory={revisionHistory}
        />
      ) : (
        <WorkbenchReaderPreview
          title={title}
          paragraphs={paragraphs}
          wordCount={liveWordCount}
        />
      )}

      {/* Summary & Memory Metadata */}
      <div className="space-y-2 rounded-lg border border-hairline bg-elevated/50 p-3.5">
        <p className="font-medium text-ink">Trí nhớ sau chương</p>
        <input
          type="text"
          aria-label="Tóm tắt chương"
          value={summary}
          onChange={(e) => onSummaryChange(e.target.value)}
          placeholder="Tóm tắt 160-240 ký tự..."
          className="w-full rounded border border-hairline bg-page px-3 py-1.5 text-xs text-ink"
        />
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <input
            type="text"
            aria-label="Sự kiện chính"
            value={keyEvents}
            onChange={(e) => onKeyEventsChange(e.target.value)}
            placeholder="Sự kiện / manh mối chính..."
            className="rounded border border-hairline bg-page px-3 py-1.5 text-xs text-ink"
          />
          <input
            type="text"
            aria-label="Trạng thái nhân vật"
            value={characterStates}
            onChange={(e) => onCharacterStatesChange(e.target.value)}
            placeholder="Trạng thái nhân vật cuối chương..."
            className="rounded border border-hairline bg-page px-3 py-1.5 text-xs text-ink"
          />
        </div>
      </div>
    </section>
  );
}

