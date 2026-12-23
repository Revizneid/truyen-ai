"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AlertTriangle, CheckCircle2, Flag, X, XCircle } from "lucide-react";
import { apiFetch, formatApiErrorMessage } from "@/lib/api-fetch";
import { useModalAccessibility } from "@/components/admin/ConfirmDialog";
import type { FinaleChecklistReport } from "@/lib/studio-finale";

export function StudioFinaleChecklistModal({
  open,
  novelSlug,
  novelTitle,
  busy,
  onClose,
  onConfirm,
}: {
  open: boolean;
  novelSlug: string;
  novelTitle: string;
  busy: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const modalRef = useRef<HTMLDivElement>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [checklist, setChecklist] = useState<FinaleChecklistReport | null>(null);

  useModalAccessibility(open, () => {
    if (!busy) onClose();
  }, modalRef);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    apiFetch<{ checklist?: FinaleChecklistReport }>(
      `/api/admin/factory/finale?novelSlug=${encodeURIComponent(novelSlug)}`
    )
      .then((data) => {
        if (!cancelled) {
          setChecklist(data.checklist ?? null);
          setError(null);
        }
      })
      .catch((err) => {
        if (!cancelled) setError(formatApiErrorMessage(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, novelSlug]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        aria-label="Checklist chốt Hoàn thành truyện"
        tabIndex={-1}
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-lg border border-hairline bg-page p-5 text-xs shadow-xl focus:outline-none"
      >
        <div className="mb-4 flex items-start justify-between gap-2 border-b border-hairline pb-3">
          <div>
            <h3 className="inline-flex items-center gap-1.5 font-serif text-base font-semibold text-ink">
              <Flag className="h-4 w-4" />
              <span>Checklist Chốt Hoàn thành</span>
            </h3>
            <p className="mt-0.5 text-[11px] text-muted">{novelTitle}</p>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            aria-label="Đóng"
            className="rounded border border-hairline p-1 text-muted hover:text-ink cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {loading ? (
          <p className="py-6 text-center text-muted">Đang kiểm tra trạng thái bộ truyện...</p>
        ) : error ? (
          <p className="rounded border border-red-400/50 bg-red-500/10 p-3 text-red-700 dark:text-red-300">
            {error}
          </p>
        ) : checklist ? (
          <div className="space-y-3">
            <ul className="space-y-2">
              {checklist.items.map((item) => (
                <li
                  key={item.id}
                  className="rounded-md border border-hairline bg-elevated/60 p-3"
                >
                  <div className="flex items-start gap-2">
                    {item.status === "ok" ? (
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                    ) : item.status === "blocker" ? (
                      <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
                    ) : (
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                    )}
                    <div className="min-w-0 flex-1 space-y-1">
                      <p className="font-medium text-ink">{item.label}</p>
                      <p className="text-[11px] text-muted">{item.detail}</p>
                      {item.actionHref && item.actionLabel && (
                        <Link
                          href={item.actionHref}
                          onClick={onClose}
                          className="inline-block pt-0.5 text-[11px] font-medium underline underline-offset-2 text-ink hover:opacity-80"
                        >
                          {item.actionLabel} →
                        </Link>
                      )}
                    </div>
                  </div>
                </li>
              ))}
            </ul>

            {checklist.blockers > 0 && (
              <div className="rounded border border-amber-500/40 bg-amber-500/10 p-2.5 text-[11px] text-amber-900 dark:text-amber-200">
                Vẫn còn {checklist.blockers} mục quan trọng chưa đóng. Nếu chốt Hoàn thành ngay, các nút tạo chương mới sẽ tạm khóa cho tới khi bạn bấm &ldquo;Mở lại Đang ra&rdquo;.
              </div>
            )}
          </div>
        ) : null}

        <div className="mt-5 flex flex-wrap justify-end gap-2 border-t border-hairline pt-3">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="rounded border border-hairline bg-page px-3 py-1.5 font-medium text-ink hover:bg-surface disabled:opacity-50 cursor-pointer"
          >
            Hủy
          </button>
          <button
            type="button"
            disabled={busy || loading}
            onClick={onConfirm}
            className="rounded bg-accent px-3.5 py-1.5 font-medium text-accent-contrast hover:opacity-90 disabled:opacity-50 cursor-pointer"
          >
            {busy
              ? "Đang cập nhật..."
              : checklist && checklist.blockers > 0
                ? "Vẫn chốt Hoàn thành"
                : "Xác nhận Hoàn thành"}
          </button>
        </div>
      </div>
    </div>
  );
}

