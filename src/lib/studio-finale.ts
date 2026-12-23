import type { ContinuityLedgerItem, FactoryJob } from "../types/novel.ts";

export type FinaleCheckStatus = "ok" | "warning" | "blocker";

export interface FinaleCheckItem {
  id: "pending_jobs" | "qa_review_jobs" | "open_hooks" | "planned_progress";
  label: string;
  status: FinaleCheckStatus;
  detail: string;
  actionHref?: string;
  actionLabel?: string;
}

export interface FinaleChecklistReport {
  novelSlug: string;
  ready: boolean;
  blockers: number;
  warnings: number;
  counts: {
    chaptersCount: number;
    plannedChapters: number;
    qaReviewCount: number;
    pendingOrRunningCount: number;
    openHooksCount: number;
  };
  items: FinaleCheckItem[];
}

export function evaluateFinaleChecklist(input: {
  novelSlug: string;
  chaptersCount: number;
  plannedChapters: number;
  jobs: Array<Pick<FactoryJob, "status">>;
  continuityLedger: ContinuityLedgerItem[];
}): FinaleChecklistReport {
  const slugEnc = encodeURIComponent(input.novelSlug);
  const qaReviewCount = input.jobs.filter((j) => j.status === "qa_review").length;
  const pendingOrRunningCount = input.jobs.filter(
    (j) => j.status === "pending" || j.status === "running"
  ).length;
  const openHooks = input.continuityLedger.filter((item) => item.status === "open");
  const openHooksCount = openHooks.length;
  const chaptersCount = Math.max(0, Math.floor(input.chaptersCount || 0));
  const plannedChapters = Math.max(0, Math.floor(input.plannedChapters || 0));

  const items: FinaleCheckItem[] = [];

  if (qaReviewCount > 0) {
    items.push({
      id: "qa_review_jobs",
      label: `Bản nháp chờ duyệt QA (${qaReviewCount})`,
      status: "blocker",
      detail: `Còn ${qaReviewCount} chương đang ở trạng thái qa_review chưa được duyệt, viết lại hoặc từ chối.`,
      actionHref: `/admin/studio/${slugEnc}/queue?status=qa_review`,
      actionLabel: "Mở hàng đợi QA",
    });
  } else {
    items.push({
      id: "qa_review_jobs",
      label: "Bản nháp chờ duyệt QA",
      status: "ok",
      detail: "Không còn bản nháp QA nào chưa xử lý.",
    });
  }

  if (pendingOrRunningCount > 0) {
    items.push({
      id: "pending_jobs",
      label: `Job đang chờ / đang chạy (${pendingOrRunningCount})`,
      status: "blocker",
      detail: `Còn ${pendingOrRunningCount} job ở trạng thái pending hoặc running. Nên hoàn tất hoặc xóa trước khi chốt.`,
      actionHref: `/admin/studio/${slugEnc}/queue?status=pending`,
      actionLabel: "Xem hàng đợi",
    });
  } else {
    items.push({
      id: "pending_jobs",
      label: "Job đang chờ / đang chạy",
      status: "ok",
      detail: "Hàng đợi sản xuất đã sạch.",
    });
  }

  if (openHooksCount > 0) {
    const sample = openHooks
      .slice(0, 3)
      .map((h) => h.title)
      .join(", ");
    items.push({
      id: "open_hooks",
      label: `Sổ cái nhất quán còn mục mở (${openHooksCount})`,
      status: "warning",
      detail: `Các nút thắt/mục chưa đánh dấu resolved: ${sample}${openHooksCount > 3 ? "…" : ""}.`,
      actionHref: `/admin/studio/${slugEnc}/bible`,
      actionLabel: "Mở Sổ cái Bible",
    });
  } else {
    items.push({
      id: "open_hooks",
      label: "Sổ cái nhất quán (Hooks / Vật chứng)",
      status: "ok",
      detail: "Tất cả mục trong sổ cái đã được giải quyết (hoặc chưa có mục mở).",
    });
  }

  if (plannedChapters > 0 && chaptersCount < plannedChapters) {
    const missing = plannedChapters - chaptersCount;
    items.push({
      id: "planned_progress",
      label: `Tiến độ chương dự kiến (${chaptersCount}/${plannedChapters})`,
      status: "warning",
      detail: `Truyện còn thiếu ${missing} chương so với mục tiêu ban đầu.`,
    });
  } else {
    items.push({
      id: "planned_progress",
      label:
        plannedChapters > 0
          ? `Tiến độ chương dự kiến (${chaptersCount}/${plannedChapters})`
          : `Số chương hiện có (${chaptersCount})`,
      status: "ok",
      detail:
        plannedChapters > 0
          ? "Đã đạt hoặc vượt số chương dự kiến."
          : "Chưa giới hạn số chương mục tiêu.",
    });
  }

  const blockers = items.filter((i) => i.status === "blocker").length;
  const warnings = items.filter((i) => i.status === "warning").length;

  return {
    novelSlug: input.novelSlug,
    ready: blockers === 0 && warnings === 0,
    blockers,
    warnings,
    counts: {
      chaptersCount,
      plannedChapters,
      qaReviewCount,
      pendingOrRunningCount,
      openHooksCount,
    },
    items,
  };
}

