"use client";

import { useState } from "react";
import { Ban, Eye, Layers, Pin, RefreshCw, RotateCcw } from "lucide-react";
import { apiFetch, formatApiErrorMessage } from "@/lib/api-fetch";
import { useStudioToast } from "@/components/studio/StudioToastProvider";
import type { ContextBlockPreview, RecentChaptersContextMode } from "@/types/novel";

interface ContextPreviewPayload {
  targetChapter: number;
  runner: "local" | "cloud";
  recentChaptersMode: RecentChaptersContextMode;
  promptPreview: string;
  estimatedTokens: number;
  blocks: ContextBlockPreview[];
  pinnedContextIds: string[];
  excludedContextIds: string[];
}

export function StudioContextPackerCard({
  novelSlug,
  dbConnected,
}: {
  novelSlug: string;
  dbConnected: boolean;
}) {
  const { showNotice } = useStudioToast();
  const [busy, setBusy] = useState(false);
  const [showRawPrompt, setShowRawPrompt] = useState(false);
  const [preview, setPreview] = useState<ContextPreviewPayload | null>(null);

  const loadPreview = async () => {
    if (!dbConnected) return;
    setBusy(true);
    try {
      const data = await apiFetch<ContextPreviewPayload>(
        `/api/admin/factory/context-preview?novelSlug=${encodeURIComponent(novelSlug)}`
      );
      setPreview(data);
    } catch (error) {
      showNotice(formatApiErrorMessage(error), "error");
    } finally {
      setBusy(false);
    }
  };

  const applySelection = async (nextPinned: string[], nextExcluded: string[]) => {
    if (!preview || !dbConnected) return;
    setBusy(true);
    try {
      const data = await apiFetch<ContextPreviewPayload>(
        "/api/admin/factory/context-preview",
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            novelSlug,
            chapterNumber: preview.targetChapter,
            pinnedContextIds: nextPinned,
            excludedContextIds: nextExcluded,
          }),
        }
      );
      setPreview(data);
      showNotice(
        `Đã cập nhật Context Packer Chương ${data.targetChapter}: ~${data.estimatedTokens.toLocaleString("vi-VN")} tokens.`
      );
    } catch (error) {
      showNotice(formatApiErrorMessage(error), "error");
    } finally {
      setBusy(false);
    }
  };

  const toggleBlock = (block: ContextBlockPreview, action: "pin" | "exclude" | "reset") => {
    if (!preview) return;
    const pinned = new Set(preview.pinnedContextIds);
    const excluded = new Set(preview.excludedContextIds);

    if (action === "pin") {
      excluded.delete(block.id);
      if (pinned.has(block.id)) pinned.delete(block.id);
      else pinned.add(block.id);
    } else if (action === "exclude") {
      pinned.delete(block.id);
      if (excluded.has(block.id)) excluded.delete(block.id);
      else excluded.add(block.id);
    } else {
      pinned.delete(block.id);
      excluded.delete(block.id);
    }
    void applySelection(Array.from(pinned), Array.from(excluded));
  };

  return (
    <section className="space-y-3 rounded-lg border border-hairline bg-elevated/60 p-4 sm:p-5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-3">
        <div className="flex items-center gap-2">
          <Layers className="h-4 w-4 text-ink" />
          <div>
            <h2 className="font-serif text-base font-semibold text-ink">
              Context Packer theo Beat Sheet
              {preview ? ` · Chương ${preview.targetChapter}` : ""}
            </h2>
            {preview && (
              <p className="text-[11px] text-muted">
                Tổng ước lượng:{" "}
                <strong className="font-mono text-ink">
                  ~{preview.estimatedTokens.toLocaleString("vi-VN")} tokens
                </strong>{" "}
                ({preview.promptPreview.length.toLocaleString("vi-VN")} ký tự) · Chế độ chương gần nhất:{" "}
                <span className="font-mono">{preview.recentChaptersMode}</span>
              </p>
            )}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {preview && (
            <button
              type="button"
              onClick={() => setShowRawPrompt((v) => !v)}
              className="inline-flex items-center gap-1 rounded border border-hairline bg-page px-2.5 py-1.5 font-medium text-ink hover:bg-surface cursor-pointer"
            >
              <Eye className="h-3.5 w-3.5" />
              <span>{showRawPrompt ? "Ẩn prompt thô" : "Xem prompt thô"}</span>
            </button>
          )}
          <button
            type="button"
            disabled={busy || !dbConnected}
            onClick={() => void loadPreview()}
            className="inline-flex items-center gap-1 rounded bg-accent px-3 py-1.5 font-medium text-accent-contrast hover:opacity-90 disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${busy ? "animate-spin" : ""}`} />
            <span>{preview ? "Tính lại Context" : "Kiểm tra & Ghim/Bỏ Context"}</span>
          </button>
        </div>
      </div>

      {!preview ? (
        <p className="text-[11px] text-muted">
          Bấm &quot;Kiểm tra &amp; Ghim/Bỏ Context&quot; để xem từng khối ngữ cảnh (Thực thể, Xưng hô, Sổ cái, Arc cũ, Beat Sheet), số token từng phần và tùy chọn Ghim hoặc Bỏ cho chương tiếp theo (0 token AI).
        </p>
      ) : (
        <div className="space-y-3">
          <ul className="divide-y divide-hairline rounded border border-hairline bg-page">
            {preview.blocks.map((block) => (
              <li
                key={block.id}
                className={`flex flex-col justify-between gap-2 p-2.5 sm:flex-row sm:items-center ${
                  block.excluded ? "opacity-55" : ""
                }`}
              >
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-medium text-ink">{block.title}</span>
                    <span className="rounded border border-hairline bg-surface px-1.5 py-0.5 font-mono text-[10px] text-muted">
                      ~{block.estTokens.toLocaleString("vi-VN")} tok
                    </span>
                    {block.pinned && (
                      <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] text-emerald-800 dark:text-emerald-300">
                        Đã ghim
                      </span>
                    )}
                    {block.excluded && (
                      <span className="rounded bg-red-500/15 px-1.5 py-0.5 font-mono text-[10px] text-red-700 dark:text-red-300">
                        Đang bỏ
                      </span>
                    )}
                  </div>
                  <p className="line-clamp-1 text-[11px] text-muted">{block.preview}</p>
                </div>

                {block.selectable && (
                  <div className="flex shrink-0 flex-wrap items-center gap-1">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => toggleBlock(block, "pin")}
                      className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[10px] font-medium cursor-pointer ${
                        block.pinned
                          ? "border-emerald-600/50 bg-emerald-500/15 text-emerald-800 dark:text-emerald-300"
                          : "border-hairline bg-surface text-ink hover:bg-elevated"
                      }`}
                    >
                      <Pin className="h-3 w-3" />
                      <span>{block.pinned ? "Bỏ ghim" : "Ghim"}</span>
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => toggleBlock(block, "exclude")}
                      className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[10px] font-medium cursor-pointer ${
                        block.excluded
                          ? "border-red-600/50 bg-red-500/15 text-red-700 dark:text-red-300"
                          : "border-hairline bg-surface text-muted hover:text-ink"
                      }`}
                    >
                      <Ban className="h-3 w-3" />
                      <span>{block.excluded ? "Bật lại" : "Bỏ"}</span>
                    </button>
                    {(block.pinned || block.excluded) && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => toggleBlock(block, "reset")}
                        title="Về mặc định tự động"
                        className="rounded border border-hairline bg-surface p-1 text-muted hover:text-ink cursor-pointer"
                      >
                        <RotateCcw className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>

          {showRawPrompt && (
            <pre className="max-h-72 overflow-y-auto whitespace-pre-wrap rounded border border-hairline bg-page p-3 font-mono text-[11px] text-muted">
              {preview.promptPreview}
            </pre>
          )}
        </div>
      )}
    </section>
  );
}

