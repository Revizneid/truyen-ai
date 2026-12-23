"use client";

import { AlertTriangle, CheckCircle2, RotateCcw } from "lucide-react";
import { ConfirmDialog } from "@/components/admin/ConfirmDialog";
import { DECISION_REASON_TAGS } from "@/lib/draft-feedback";
import type { PostApproveSuggestions } from "@/types/novel";

export type WorkbenchAction =
  | "approve_schedule"
  | "approve_now"
  | "rewrite"
  | "reject";

export function formatDecisionToastMessage(
  action: WorkbenchAction,
  hints?: PostApproveSuggestions
): string {
  if (action === "rewrite") return "Đã đưa job về hàng đợi viết lại.";
  if (action === "reject") return "Đã từ chối bản nháp.";
  const arcNote =
    hints?.completedArcTitles && hints.completedArcTitles.length > 0
      ? ` Hoàn thành Arc: ${hints.completedArcTitles.join(", ")}.`
      : "";
  const hookNote =
    hints?.suggestedHooks && hints.suggestedHooks.length > 0
      ? ` Mở Bible để cập nhật Sổ cái (${hints.suggestedHooks.length} sự kiện mới).`
      : "";
  return action === "approve_now"
    ? `Đã duyệt và đăng ngay!${arcNote}${hookNote}`
    : `Đã duyệt và hẹn giờ!${arcNote}${hookNote}`;
}

const CONFIRM_COPY: Record<
  WorkbenchAction,
  {
    title: string;
    description: string;
    label: string;
    tone: "default" | "warning" | "danger";
  }
> = {
  approve_schedule: {
    title: "Duyệt & Hẹn giờ xuất bản?",
    description:
      "Chương sẽ được lưu vào truyện theo lịch hẹn giờ và xóa bản tự lưu cục bộ.",
    label: "Duyệt & Hẹn giờ",
    tone: "default",
  },
  approve_now: {
    title: "Duyệt & Đăng ngay công khai?",
    description:
      "Chương sẽ hiển thị ngay cho độc giả và xóa bản tự lưu cục bộ.",
    label: "Đăng ngay",
    tone: "warning",
  },
  rewrite: {
    title: "Yêu cầu AI viết lại chương này?",
    description:
      "Job sẽ quay lại hàng đợi viết lại từ đầu và xóa kết quả trung gian cũ.",
    label: "Viết lại",
    tone: "warning",
  },
  reject: {
    title: "Từ chối bản nháp này?",
    description: "Job sẽ chuyển sang trạng thái lỗi/từ chối.",
    label: "Từ chối",
    tone: "danger",
  },
};

export function WorkbenchActionBar({
  busy,
  confirmAction,
  selectedReasons = [],
  estimatedEditRatio = null,
  onToggleReason,
  onRequestAction,
  onCancelConfirm,
  onConfirmDecision,
}: {
  busy: boolean;
  confirmAction: WorkbenchAction | null;
  selectedReasons?: string[];
  estimatedEditRatio?: number | null;
  onToggleReason?: (reason: string) => void;
  onRequestAction: (action: WorkbenchAction) => void;
  onCancelConfirm: () => void;
  onConfirmDecision: () => void;
}) {
  const showReasons =
    confirmAction === "rewrite" ||
    confirmAction === "reject" ||
    ((confirmAction === "approve_schedule" || confirmAction === "approve_now") &&
      estimatedEditRatio !== null &&
      estimatedEditRatio > 0.15);

  const editPct =
    estimatedEditRatio !== null ? Math.round(estimatedEditRatio * 100) : 0;
  return (
    <>
      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-hairline bg-elevated/95 px-3 py-2.5 backdrop-blur lg:hidden">
        <div className="mx-auto grid max-w-md grid-cols-4 gap-1.5 text-[11px]">
          <button
            type="button"
            disabled={busy}
            onClick={() => onRequestAction("approve_schedule")}
            className="inline-flex items-center justify-center gap-1 rounded bg-accent px-2 py-2 font-medium text-accent-contrast cursor-pointer"
          >
            <CheckCircle2 className="h-3 w-3 shrink-0" />
            <span className="truncate">Hẹn giờ</span>
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => onRequestAction("approve_now")}
            className="inline-flex items-center justify-center gap-1 rounded border border-emerald-600/40 bg-emerald-600/10 px-2 py-2 font-medium text-emerald-800 dark:text-emerald-300 cursor-pointer"
          >
            <span className="truncate">Đăng ngay</span>
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => onRequestAction("rewrite")}
            className="inline-flex items-center justify-center gap-1 rounded border border-amber-500/40 px-2 py-2 text-amber-800 dark:text-amber-300 cursor-pointer"
          >
            <RotateCcw className="h-3 w-3 shrink-0" />
            <span className="truncate">Viết lại</span>
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => onRequestAction("reject")}
            className="inline-flex items-center justify-center gap-1 rounded border border-red-300 px-2 py-2 text-red-700 dark:border-red-700 dark:text-red-300 cursor-pointer"
          >
            <AlertTriangle className="h-3 w-3 shrink-0" />
            <span className="truncate">Từ chối</span>
          </button>
        </div>
      </div>

      {showReasons && onToggleReason && (
        <div
          role="region"
          aria-label="Chọn lý do phản hồi"
          className="fixed inset-x-4 bottom-20 z-[60] mx-auto max-w-md rounded-lg border border-hairline bg-page p-3 text-xs shadow-xl"
        >
          <p className="mb-2 font-medium text-ink">
            {confirmAction === "approve_schedule" || confirmAction === "approve_now"
              ? `Bạn đã sửa ~${editPct}% bản AI gốc — gắn tag lý do (tùy chọn):`
              : "Chọn nhanh lý do để cải thiện prompt (tùy chọn):"}
          </p>
          <div className="flex flex-wrap gap-1.5">
            {DECISION_REASON_TAGS.map((tag) => {
              const active = selectedReasons.includes(tag);
              return (
                <button
                  key={tag}
                  type="button"
                  onClick={() => onToggleReason(tag)}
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
        title={confirmAction ? CONFIRM_COPY[confirmAction].title : ""}
        description={confirmAction ? CONFIRM_COPY[confirmAction].description : ""}
        confirmLabel={confirmAction ? CONFIRM_COPY[confirmAction].label : "Xác nhận"}
        tone={confirmAction ? CONFIRM_COPY[confirmAction].tone : "default"}
        busy={busy}
        onCancel={onCancelConfirm}
        onConfirm={onConfirmDecision}
      />
    </>
  );
}

