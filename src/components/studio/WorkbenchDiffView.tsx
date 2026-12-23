"use client";

import { useMemo, useState } from "react";
import { diffChapterParagraphs } from "@/lib/workbench-diff";
import type { DraftRevisionSnapshot } from "@/types/novel";

export function WorkbenchDiffView({
  currentParagraphs,
  serverParagraphs,
  initialParagraphs = null,
  revisionHistory,
}: {
  currentParagraphs: string[];
  serverParagraphs: string[];
  initialParagraphs?: string[] | null;
  revisionHistory: DraftRevisionSnapshot[];
}) {
  const [selectedSource, setSelectedSource] = useState<string>(
    initialParagraphs && initialParagraphs.length > 0 ? "initial" : "server"
  );
  const [onlyChanged, setOnlyChanged] = useState(false);

  const baseParagraphs = useMemo(() => {
    if (selectedSource === "initial" && initialParagraphs && initialParagraphs.length > 0) {
      return initialParagraphs;
    }
    if (selectedSource === "server") return serverParagraphs;
    const revIdx = Number(selectedSource.replace("rev-", ""));
    return revisionHistory[revIdx]?.content ?? serverParagraphs;
  }, [selectedSource, initialParagraphs, serverParagraphs, revisionHistory]);

  const diff = useMemo(
    () => diffChapterParagraphs(baseParagraphs, currentParagraphs),
    [baseParagraphs, currentParagraphs]
  );

  const visibleEntries = onlyChanged
    ? diff.entries.filter((e) => e.kind !== "unchanged")
    : diff.entries;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-hairline bg-elevated/50 p-3">
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="workbench-diff-base" className="text-[11px] font-medium text-ink">
            So sánh với:
          </label>
          <select
            id="workbench-diff-base"
            value={selectedSource}
            onChange={(e) => setSelectedSource(e.target.value)}
            className="rounded border border-hairline bg-page px-2 py-1 text-[11px] text-ink"
          >
            {initialParagraphs && initialParagraphs.length > 0 && (
              <option value="initial">Bản AI gốc ban đầu</option>
            )}
            <option value="server">Bản đang lưu trên server</option>
            {revisionHistory.map((rev, idx) => (
              <option key={`${rev.savedAt}-${idx}`} value={`rev-${idx}`}>
                Trước Polish #{idx + 1} ({rev.wordCount} chữ)
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-[11px]">
          <span className="font-mono text-muted">
            {diff.stats.modified} sửa · +{diff.stats.added} thêm · -{diff.stats.removed} xóa
          </span>
          <label className="inline-flex items-center gap-1.5 text-ink cursor-pointer">
            <input
              type="checkbox"
              checked={onlyChanged}
              onChange={(e) => setOnlyChanged(e.target.checked)}
            />
            <span>Chỉ hiện đoạn đổi</span>
          </label>
        </div>
      </div>

      {visibleEntries.length === 0 ? (
        <p className="rounded-lg border border-hairline bg-page py-8 text-center text-xs text-muted">
          Không có khác biệt nào so với mốc đang chọn.
        </p>
      ) : (
        <div className="space-y-2">
          {visibleEntries.map((entry, idx) => (
            <div
              key={`${entry.kind}-${idx}`}
              className={`rounded-lg border p-3 text-sm leading-relaxed ${
                entry.kind === "added"
                  ? "border-emerald-500/40 bg-emerald-500/10 text-ink"
                  : entry.kind === "removed"
                    ? "border-red-500/40 bg-red-500/10 text-red-900 dark:text-red-200"
                    : entry.kind === "modified"
                      ? "border-amber-500/40 bg-amber-500/5 text-ink"
                      : "border-hairline bg-page text-muted"
              }`}
            >
              <div className="mb-1 flex items-center justify-between font-mono text-[10px]">
                <span>
                  {entry.kind === "modified"
                    ? `Đoạn ${entry.currentNumber} (đã sửa từ Đoạn ${entry.baseNumber})`
                    : entry.kind === "added"
                      ? `+ Đoạn mới ${entry.currentNumber}`
                      : entry.kind === "removed"
                        ? `- Đã xóa (Đoạn ${entry.baseNumber})`
                        : `Đoạn ${entry.currentNumber} (giữ nguyên)`}
                </span>
              </div>

              {entry.kind === "modified" && entry.segments ? (
                <p className="whitespace-pre-wrap">
                  {entry.segments.map((seg, sIdx) =>
                    seg.type === "add" ? (
                      <ins
                        key={sIdx}
                        className="rounded bg-emerald-500/25 px-0.5 text-emerald-950 no-underline dark:text-emerald-200"
                      >
                        {seg.text}
                      </ins>
                    ) : seg.type === "remove" ? (
                      <del
                        key={sIdx}
                        className="rounded bg-red-500/20 px-0.5 text-red-800 dark:text-red-300"
                      >
                        {seg.text}
                      </del>
                    ) : (
                      <span key={sIdx}>{seg.text}</span>
                    )
                  )}
                </p>
              ) : (
                <p className="whitespace-pre-wrap">
                  {entry.kind === "removed" ? entry.baseText : entry.currentText}
                </p>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

