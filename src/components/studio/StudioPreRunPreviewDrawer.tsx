"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AlertTriangle, Eye, RefreshCw, X } from "lucide-react";
import { apiFetch, formatApiErrorMessage } from "@/lib/api-fetch";
import { useModalAccessibility } from "@/components/admin/ConfirmDialog";
import type { ContextBlockPreview } from "@/types/novel";

interface ContextPreviewResponse {
  targetChapter: number;
  runner: "local" | "cloud";
  estimatedTokens: number;
  blocks: ContextBlockPreview[];
  promptPreview: string;
  structureGuide: string;
  cleanSummaryCount: number;
  totalChapters: number;
  missingChapters: number[];
  corruptedChapters: number[];
}

export function StudioPreRunPreviewDrawer({
  open,
  novelSlug,
  onClose,
}: {
  open: boolean;
  novelSlug: string;
  onClose: () => void;
}) {
  const drawerRef = useRef<HTMLDivElement>(null);
  const [data, setData] = useState<ContextPreviewResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showRaw, setShowRaw] = useState(false);

  useModalAccessibility(open, onClose, drawerRef);

  const loadPreview = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<ContextPreviewResponse>(
        `/api/admin/factory/context-preview?novelSlug=${encodeURIComponent(novelSlug)}`
      );
      setData(res);
    } catch (err) {
      setError(formatApiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    apiFetch<ContextPreviewResponse>(
      `/api/admin/factory/context-preview?novelSlug=${encodeURIComponent(novelSlug)}`
    )
      .then((res) => {
        if (!cancelled) {
          setData(res);
          setError(null);
        }
      })
      .catch((err) => {
        if (!cancelled) setError(formatApiErrorMessage(err));
      });
    return () => {
      cancelled = true;
    };
  }, [open, novelSlug]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/50"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={drawerRef}
        role="dialog"
        aria-modal="true"
        aria-label="Xem trước Prompt và Token trước khi chạy"
        tabIndex={-1}
        className="flex h-full w-full max-w-2xl flex-col border-l border-hairline bg-page text-xs shadow-2xl focus:outline-none"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline px-4 py-3">
          <div className="flex items-center gap-2">
            <Eye className="h-4 w-4 text-ink" />
            <h3 className="font-serif text-base font-semibold text-ink">
              Xem trước Prompt & Token
              {data ? ` · Chương ${data.targetChapter}` : ""}
            </h3>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={loading}
              onClick={() => void loadPreview()}
              className="inline-flex items-center gap-1 rounded border border-hairline bg-elevated px-2.5 py-1 text-ink hover:bg-surface disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`h-3 w-3 ${loading ? "animate-spin" : ""}`} />
              <span>Làm mới</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Đóng xem trước"
              className="rounded border border-hairline p-1 text-muted hover:text-ink cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          {error ? (
            <p className="rounded border border-red-400/50 bg-red-500/10 p-3 text-red-700 dark:text-red-300">
              {error}
            </p>
          ) : loading && !data ? (
            <p className="py-8 text-center text-muted">Đang tính Context Packer...</p>
          ) : !data ? (
            <p className="py-8 text-center text-muted">Đang tính Context Packer...</p>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-hairline bg-elevated/60 p-3">
                <div className="space-y-0.5">
                  <span className="text-[11px] text-muted">Ước lượng đầu vào (Context Packer)</span>
                  <div className="flex flex-wrap items-baseline gap-2">
                    <strong className="font-mono text-lg text-ink">
                      ~{data.estimatedTokens.toLocaleString("vi-VN")} tokens
                    </strong>
                    <span className="text-[11px] text-muted">
                      ({data.promptPreview.length.toLocaleString("vi-VN")} ký tự · runner {data.runner})
                    </span>
                  </div>
                </div>
                <Link
                  href={`/admin/studio/${encodeURIComponent(novelSlug)}/bible`}
                  onClick={onClose}
                  className="rounded border border-hairline bg-page px-3 py-1.5 font-medium text-ink hover:bg-surface"
                >
                  Ghim / Bỏ mục trong Bible →
                </Link>
              </div>

              {(data.missingChapters.length > 0 || data.corruptedChapters.length > 0) && (
                <div className="flex items-start gap-2 rounded border border-amber-500/40 bg-amber-500/10 p-3 text-[11px] text-amber-900 dark:text-amber-200">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <div className="space-y-0.5">
                    {data.missingChapters.length > 0 && (
                      <p>
                        Thiếu tóm tắt cho {data.missingChapters.length} chương:{" "}
                        {data.missingChapters.slice(0, 8).join(", ")}
                        {data.missingChapters.length > 8 ? "…" : ""}
                      </p>
                    )}
                    {data.corruptedChapters.length > 0 && (
                      <p>
                        Có {data.corruptedChapters.length} tóm tắt JSON lỗi:{" "}
                        {data.corruptedChapters.slice(0, 8).join(", ")}
                      </p>
                    )}
                  </div>
                </div>
              )}

              <div className="space-y-2">
                <h4 className="font-medium text-ink">
                  Các khối ngữ cảnh ({data.blocks.length})
                </h4>
                <ul className="space-y-1.5">
                  {data.blocks.map((block) => (
                    <li
                      key={block.id}
                      className={`rounded border px-3 py-2 ${
                        block.excluded
                          ? "border-hairline bg-surface/40 opacity-60 line-through"
                          : block.pinned
                            ? "border-amber-500/50 bg-amber-500/5"
                            : "border-hairline bg-page"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-ink">
                          {block.title}
                          {block.pinned && (
                            <span className="ml-1.5 rounded bg-amber-500/20 px-1.5 py-0.5 font-mono text-[9px] text-amber-800 dark:text-amber-300">
                              Ghim
                            </span>
                          )}
                          {block.excluded && (
                            <span className="ml-1.5 rounded bg-surface px-1.5 py-0.5 font-mono text-[9px] text-muted">
                              Đã bỏ
                            </span>
                          )}
                        </span>
                        <span className="shrink-0 font-mono text-[10px] text-muted">
                          ~{block.estTokens.toLocaleString("vi-VN")} tok
                        </span>
                      </div>
                      <p className="mt-0.5 line-clamp-2 text-[11px] text-muted">
                        {block.preview}
                      </p>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="space-y-2 border-t border-hairline pt-3">
                <button
                  type="button"
                  onClick={() => setShowRaw((v) => !v)}
                  className="rounded border border-hairline bg-elevated px-3 py-1.5 text-ink hover:bg-surface cursor-pointer"
                >
                  {showRaw ? "Ẩn toàn văn Prompt" : "Hiện toàn văn Prompt"}
                </button>
                {showRaw && (
                  <pre className="max-h-96 overflow-auto whitespace-pre-wrap rounded border border-hairline bg-surface p-3 font-mono text-[11px] text-ink">
                    {data.promptPreview}
                  </pre>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

