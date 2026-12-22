"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ClipboardList,
  ListChecks,
  Plus,
  Settings2,
  Sparkles,
} from "lucide-react";
import { ProjectWizardModal } from "@/components/admin/StudioPlannerSection";
import { useStudioToast } from "@/components/studio/StudioToastProvider";
import {
  filterStudioCards,
  type StudioMapFilter,
  type StudioNextAction,
  type StudioNovelCardSummary,
} from "@/lib/studio-map";
import type { FactoryProvider } from "@/types/novel";

const PRIORITY_STYLE: Record<StudioNextAction["priority"], string> = {
  high: "border-amber-500/50 bg-amber-500/10 text-amber-800 dark:text-amber-300",
  medium: "border-sky-500/40 bg-sky-500/10 text-sky-800 dark:text-sky-300",
  low: "border-hairline bg-surface text-muted",
};

const PRIORITY_LABEL: Record<StudioNextAction["priority"], string> = {
  high: "Ưu tiên cao",
  medium: "Nên làm",
  low: "Gợi ý",
};

const PROVIDER_LABEL: Record<FactoryProvider, string> = {
  gemini: "Gemini Pool",
  "zai-api": "Z.ai API",
  "zai-web": "Z.ai Web",
};

export function StudioMapClient({
  cards,
  nextActions,
  totals,
  genres,
  dbConnected,
  initialFilter,
}: {
  cards: StudioNovelCardSummary[];
  nextActions: StudioNextAction[];
  totals: {
    totalNovels: number;
    ongoingNovels: number;
    totalQaReview: number;
    totalPending: number;
    totalFailed: number;
  };
  genres: string[];
  dbConnected: boolean;
  initialFilter: StudioMapFilter;
}) {
  const router = useRouter();
  const { showNotice } = useStudioToast();
  const [filter, setFilter] = useState<StudioMapFilter>(initialFilter);
  const [wizardOpen, setWizardOpen] = useState(false);

  const visibleCards = filterStudioCards(cards, filter);

  const handleFilterChange = (next: StudioMapFilter) => {
    setFilter(next);
    const params = new URLSearchParams(window.location.search);
    if (next === "all") params.delete("filter");
    else params.set("filter", next);
    const qs = params.toString();
    window.history.replaceState(null, "", qs ? `/admin/studio?${qs}` : "/admin/studio");
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6">
      {/* Top Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-serif text-xl font-semibold text-ink sm:text-2xl">
            Bản đồ Điều phối Studio
          </h1>
          <p className="mt-0.5 text-xs text-muted">
            {totals.ongoingNovels}/{totals.totalNovels} truyện đang ra •{" "}
            {totals.totalQaReview} nháp chờ duyệt • {totals.totalPending} job chờ •{" "}
            {totals.totalFailed} lỗi
          </p>
        </div>

        <button
          type="button"
          onClick={() => setWizardOpen(true)}
          disabled={!dbConnected}
          className="inline-flex items-center gap-1.5 rounded-md bg-accent px-3.5 py-2 text-xs font-medium text-accent-contrast hover:opacity-90 disabled:opacity-50 cursor-pointer"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>Tạo Truyện Studio Mới</span>
        </button>
      </div>

      {/* What to do next */}
      <section className="rounded-lg border border-hairline bg-elevated/70 p-4">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-ink" />
            <h2 className="font-serif text-base font-semibold text-ink">
              Việc nên làm tiếp ({nextActions.length})
            </h2>
          </div>
          <span className="text-[11px] text-muted">
            Tự tổng hợp từ hàng đợi QA, Beat Sheet & lịch đăng
          </span>
        </div>

        {nextActions.length === 0 ? (
          <div className="flex items-center gap-2 rounded-md border border-hairline bg-page px-3.5 py-3 text-xs text-muted">
            <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
            <span>Mọi bộ truyện đang ở trạng thái ổn định, chưa có việc tồn đọng.</span>
          </div>
        ) : (
          <ul className="space-y-2">
            {nextActions.slice(0, 8).map((action) => (
              <li
                key={action.id}
                className="flex flex-col justify-between gap-2 rounded-md border border-hairline bg-page px-3.5 py-2.5 text-xs sm:flex-row sm:items-center"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`rounded border px-1.5 py-0.5 font-mono text-[10px] ${PRIORITY_STYLE[action.priority]}`}
                    >
                      {PRIORITY_LABEL[action.priority]}
                    </span>
                    <span className="font-medium text-ink">{action.novelTitle}</span>
                    <span className="text-ink">— {action.title}</span>
                  </div>
                  <p className="text-[11px] text-muted">{action.detail}</p>
                </div>
                <Link
                  href={action.href}
                  className="inline-flex shrink-0 items-center gap-1 rounded-md border border-hairline bg-elevated px-3 py-1.5 text-xs font-medium text-ink hover:bg-surface"
                >
                  <span>{action.actionLabel}</span>
                  <ArrowRight className="h-3 w-3" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Novel Filter + Project Cards */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-serif text-base font-semibold text-ink">
            Các dự án Studio ({visibleCards.length})
          </h2>
          <div className="flex flex-wrap gap-1.5 text-xs">
            {(
              [
                ["all", `Tất cả (${cards.length})`],
                ["ongoing", `Đang ra (${totals.ongoingNovels})`],
                ["qa_pending", `Chờ duyệt QA (${cards.filter((c) => c.qaReviewCount > 0).length})`],
                ["completed", `Hoàn thành (${cards.filter((c) => c.status === "Hoàn thành").length})`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => handleFilterChange(key)}
                className={`rounded-md border px-2.5 py-1 font-medium cursor-pointer ${
                  filter === key
                    ? "border-ink bg-accent text-accent-contrast"
                    : "border-hairline bg-page text-muted hover:text-ink"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {visibleCards.length === 0 ? (
          <p className="rounded-lg border border-hairline bg-elevated/40 py-10 text-center text-xs text-muted">
            Không có truyện nào khớp bộ lọc hiện tại.
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {visibleCards.map((card) => {
              const progressPct =
                card.plannedChapters > 0
                  ? Math.min(100, Math.round((card.chaptersCount / card.plannedChapters) * 100))
                  : null;
              const slugEnc = encodeURIComponent(card.slug);

              return (
                <article
                  key={card.slug}
                  className="flex flex-col justify-between gap-3 rounded-lg border border-hairline bg-elevated/60 p-4"
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className="flex h-10 w-8 shrink-0 items-center justify-center rounded-sm border border-hairline font-serif text-xs font-semibold text-white"
                          style={{ backgroundColor: card.accentTone }}
                        >
                          {card.monogram}
                        </div>
                        <div className="min-w-0">
                          <h3 className="truncate font-serif text-base font-semibold text-ink">
                            {card.title}
                          </h3>
                          <p className="text-[11px] text-muted">
                            {card.genre} • {card.status} • {PROVIDER_LABEL[card.provider]} (
                            {card.productionMode === "studio-quality" ? "Studio" : "Tiết kiệm"})
                          </p>
                        </div>
                      </div>

                      {card.qaReviewCount > 0 && (
                        <Link
                          href={`/admin/studio/${slugEnc}/queue${card.openQaJobId ? `?job=${card.openQaJobId}` : ""}`}
                          className="inline-flex shrink-0 items-center gap-1 rounded border border-amber-500/50 bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] font-medium text-amber-800 dark:text-amber-300"
                        >
                          <AlertCircle className="h-3 w-3" />
                          <span>{card.qaReviewCount} chờ QA</span>
                        </Link>
                      )}
                    </div>

                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted">
                      <span>
                        Chương:{" "}
                        <strong className="text-ink">
                          {card.chaptersCount}
                          {card.plannedChapters > 0 ? `/${card.plannedChapters}` : ""}
                        </strong>
                        {progressPct !== null ? ` (${progressPct}%)` : ""}
                      </span>
                      <span>
                        Trí nhớ:{" "}
                        <strong className="text-ink">
                          {card.cleanSummaryCount}/{card.chaptersCount}
                        </strong>
                      </span>
                      <span>
                        Beat sắp tới: <strong className="text-ink">{card.plannedBlueprintsAhead}</strong>
                      </span>
                      <span>
                        Chờ/Chạy:{" "}
                        <strong className="text-ink">
                          {card.pendingCount}/{card.runningCount}
                        </strong>
                      </span>
                    </div>

                    {card.activeArcTitle && (
                      <p className="truncate text-[11px] text-muted">
                        Arc hiện tại: <span className="text-ink">{card.activeArcTitle}</span>
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-1.5 border-t border-hairline pt-2.5 text-[11px]">
                    <Link
                      href={`/admin/studio/${slugEnc}/plan`}
                      className="inline-flex items-center gap-1 rounded border border-hairline bg-page px-2.5 py-1 text-ink hover:bg-surface"
                    >
                      <ListChecks className="h-3 w-3" />
                      <span>Kế hoạch</span>
                    </Link>
                    <Link
                      href={`/admin/studio/${slugEnc}/queue`}
                      className="inline-flex items-center gap-1 rounded border border-hairline bg-page px-2.5 py-1 text-ink hover:bg-surface"
                    >
                      <ClipboardList className="h-3 w-3" />
                      <span>Hàng đợi</span>
                    </Link>
                    <Link
                      href={`/admin/studio/${slugEnc}/bible`}
                      className="inline-flex items-center gap-1 rounded border border-hairline bg-page px-2.5 py-1 text-ink hover:bg-surface"
                    >
                      <BookOpen className="h-3 w-3" />
                      <span>Bible</span>
                    </Link>
                    <Link
                      href={`/admin/studio/${slugEnc}/settings`}
                      className="inline-flex items-center gap-1 rounded border border-hairline bg-page px-2.5 py-1 text-ink hover:bg-surface"
                    >
                      <Settings2 className="h-3 w-3" />
                      <span>Cài đặt</span>
                    </Link>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      <ProjectWizardModal
        open={wizardOpen}
        genres={genres}
        defaultProvider="gemini"
        defaultProductionMode="economy"
        onClose={() => setWizardOpen(false)}
        onNotice={showNotice}
        onCreated={(created) => {
          router.push(`/admin/studio/${encodeURIComponent(created.slug)}/plan`);
          router.refresh();
        }}
      />
    </div>
  );
}

