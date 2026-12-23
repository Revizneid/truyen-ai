"use client";

import { useState } from "react";
import Link from "next/link";
import { buildChapterKanbanColumns } from "@/lib/studio-kanban";
import type { Chapter, ChapterBlueprint, FactoryJob } from "@/types/novel";

const COLUMN_TONE: Record<string, string> = {
  planned: "border-hairline bg-elevated/40",
  in_progress: "border-sky-500/35 bg-sky-500/5",
  qa_review: "border-amber-500/40 bg-amber-500/5",
  published_or_scheduled: "border-emerald-500/35 bg-emerald-500/5",
};

export function StudioChapterKanban({
  novelSlug,
  chapters,
  blueprints,
  jobs,
}: {
  novelSlug: string;
  chapters: Chapter[];
  blueprints: ChapterBlueprint[];
  jobs: FactoryJob[];
}) {
  const [showAllPublished, setShowAllPublished] = useState(false);
  const columns = buildChapterKanbanColumns({
    novelSlug,
    chapters,
    blueprints,
    jobs,
  });

  return (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
      {columns.map((col) => {
        const isPub = col.id === "published_or_scheduled";
        const visibleCards =
          isPub && !showAllPublished ? col.cards.slice(0, 15) : col.cards;
        const hiddenCount = col.cards.length - visibleCards.length;

        return (
          <section
            key={col.id}
            className={`flex flex-col rounded-lg border p-3 ${COLUMN_TONE[col.id] ?? "border-hairline bg-elevated/40"}`}
          >
            <header className="mb-2.5 flex items-center justify-between border-b border-hairline pb-2">
              <h3 className="font-serif text-sm font-semibold text-ink">
                {col.label}
              </h3>
              <span className="rounded bg-page px-2 py-0.5 font-mono text-[10px] text-muted border border-hairline">
                {col.cards.length}
              </span>
            </header>

            {visibleCards.length === 0 ? (
              <p className="py-6 text-center text-[11px] text-muted">
                Chưa có chương
              </p>
            ) : (
              <ul className="space-y-2">
                {visibleCards.map((card) => (
                  <li
                    key={card.id}
                    className="rounded-md border border-hairline bg-page p-2.5 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span className="font-mono text-[11px] font-semibold text-ink">
                        Ch.{card.chapterNumber}
                      </span>
                      <div className="flex flex-wrap items-center gap-1">
                        {card.writingMode === "scene-by-scene" && (
                          <span className="rounded border border-sky-500/40 bg-sky-500/10 px-1.5 py-0.5 font-mono text-[9px] text-sky-800 dark:text-sky-300">
                            Từng cảnh
                          </span>
                        )}
                        <span
                          className={`rounded px-1.5 py-0.5 font-mono text-[9px] ${
                            card.column === "qa_review"
                              ? "bg-amber-500/20 text-amber-800 dark:text-amber-300"
                              : card.isScheduled
                                ? "bg-sky-500/15 text-sky-800 dark:text-sky-300"
                                : card.jobStatus === "failed"
                                  ? "bg-red-500/15 text-red-700 dark:text-red-300"
                                  : "bg-surface text-muted"
                          }`}
                        >
                          {card.badge}
                        </span>
                      </div>
                    </div>
                    <p className="mt-1 line-clamp-2 font-medium text-ink">
                      {card.title}
                    </p>
                    {card.publishAt && card.isScheduled && (
                      <p className="mt-1 font-mono text-[10px] text-muted">
                        Hẹn:{" "}
                        {new Date(card.publishAt).toLocaleString("vi-VN", {
                          timeZone: "Asia/Ho_Chi_Minh",
                          month: "2-digit",
                          day: "2-digit",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </p>
                    )}
                    {card.href && (
                      <Link
                        href={card.href}
                        className="mt-1.5 inline-block text-[10px] font-medium underline underline-offset-2 text-muted hover:text-ink"
                      >
                        {card.column === "qa_review"
                          ? "Mở Workbench →"
                          : card.column === "in_progress"
                            ? "Xem hàng đợi →"
                            : "Xem chương →"}
                      </Link>
                    )}
                  </li>
                ))}
              </ul>
            )}

            {isPub && hiddenCount > 0 && (
              <button
                type="button"
                onClick={() => setShowAllPublished(true)}
                className="mt-2.5 w-full rounded border border-hairline bg-page py-1.5 text-[11px] text-muted hover:text-ink cursor-pointer"
              >
                Hiện thêm {hiddenCount} chương
              </button>
            )}
          </section>
        );
      })}
    </div>
  );
}

