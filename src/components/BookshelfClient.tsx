"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight, BookMarked, History, Trash2 } from "lucide-react";
import type { Novel } from "@/types/novel";
import { useReader } from "@/components/ThemeProvider";

interface BookshelfClientProps {
  novels: Novel[];
  dbConnected?: boolean;
}

export function BookshelfClient({
  novels: initialNovels,
  dbConnected = false,
}: BookshelfClientProps) {
  const [tab, setTab] = useState<"reading" | "saved">("reading");
  const {
    novels: storeNovels,
    hydrated,
    progressMap,
    deleteProgress,
    bookmarks,
    toggleNovelBookmark,
  } = useReader();

  const novels = dbConnected ? initialNovels : hydrated ? storeNovels : initialNovels;

  const readingItems = useMemo(() => {
    if (!hydrated) return [];
    return Object.values(progressMap)
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .map((p) => {
        const novel = novels.find((n) => n.slug === p.slug);
        return novel ? { novel, progress: p } : null;
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  }, [hydrated, progressMap, novels]);

  const savedNovels = useMemo(() => {
    if (!hydrated) return [];
    return bookmarks
      .map((slug) => novels.find((n) => n.slug === slug))
      .filter((n): n is Novel => Boolean(n));
  }, [hydrated, bookmarks, novels]);

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-10 sm:px-6 sm:py-14">
      <header className="mb-8 border-b border-hairline pb-6">
        <p className="font-mono text-xs uppercase tracking-widest text-muted">
          Cá nhân
        </p>
        <h1 className="mt-1.5 font-serif text-2xl font-semibold tracking-tight text-ink sm:text-3xl">
          Tủ sách của bạn
        </h1>
        <p className="mt-2 text-xs text-muted sm:text-sm">
          Lịch sử đọc và danh sách truyện đã lưu được đồng bộ cục bộ trên trình
          duyệt.
        </p>
      </header>

      {/* Tabs */}
      <div className="mb-6 flex items-center gap-2 border-b border-hairline pb-3">
        <button
          type="button"
          onClick={() => setTab("reading")}
          className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
            tab === "reading"
              ? "bg-accent text-accent-contrast"
              : "text-muted hover:bg-surface hover:text-ink"
          }`}
        >
          <History className="h-3.5 w-3.5" />
          <span>Đang đọc ({readingItems.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setTab("saved")}
          className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
            tab === "saved"
              ? "bg-accent text-accent-contrast"
              : "text-muted hover:bg-surface hover:text-ink"
          }`}
        >
          <BookMarked className="h-3.5 w-3.5" />
          <span>Đã lưu ({savedNovels.length})</span>
        </button>
      </div>

      {!hydrated ? (
        <div className="py-16 text-center text-xs text-muted">
          Đang tải tủ sách...
        </div>
      ) : tab === "reading" ? (
        readingItems.length === 0 ? (
          <EmptyState
            title="Chưa có lịch sử đọc"
            description="Hãy chọn một tác phẩm từ thư viện để bắt đầu đọc."
          />
        ) : (
          <ul className="divide-y divide-hairline rounded-lg border border-hairline bg-elevated/60">
            {readingItems.map(({ novel, progress }) => (
              <li
                key={novel.slug}
                className="flex flex-col justify-between gap-4 p-4 sm:flex-row sm:items-center"
              >
                <div className="min-w-0">
                  <Link
                    href={`/truyen/${novel.slug}`}
                    className="font-serif text-base font-semibold text-ink hover:underline underline-offset-4"
                  >
                    {novel.title}
                  </Link>
                  <p className="mt-0.5 text-xs text-muted">
                    {novel.author} • Chương {progress.chapterNumber}/
                    {novel.chapters.length} ({Math.round(progress.scrollPercent)}
                    %)
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <Link
                    href={`/truyen/${novel.slug}/${progress.chapterNumber}`}
                    className="inline-flex items-center gap-1.5 rounded-md bg-accent px-3.5 py-2 text-xs font-medium text-accent-contrast hover:opacity-85"
                  >
                    <span>Đọc tiếp</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                  <button
                    type="button"
                    onClick={() => deleteProgress(novel.slug)}
                    title="Xóa khỏi lịch sử"
                    aria-label={`Xóa lịch sử đọc ${novel.title}`}
                    className="rounded-md border border-hairline p-2 text-muted transition-colors hover:bg-surface hover:text-ink cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )
      ) : savedNovels.length === 0 ? (
        <EmptyState
          title="Chưa có truyện đã lưu"
          description="Nhấn biểu tượng đánh dấu ở bất kỳ truyện nào để lưu lại đọc sau."
        />
      ) : (
        <ul className="divide-y divide-hairline rounded-lg border border-hairline bg-elevated/60">
          {savedNovels.map((novel) => (
            <li
              key={novel.slug}
              className="flex flex-col justify-between gap-4 p-4 sm:flex-row sm:items-center"
            >
              <div className="min-w-0">
                <Link
                  href={`/truyen/${novel.slug}`}
                  className="font-serif text-base font-semibold text-ink hover:underline underline-offset-4"
                >
                  {novel.title}
                </Link>
                <p className="mt-0.5 text-xs text-muted">
                  {novel.author} • {novel.genre} • {novel.chapters.length} chương
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <Link
                  href={`/truyen/${novel.slug}/1`}
                  className="inline-flex items-center gap-1.5 rounded-md border border-hairline bg-page px-3.5 py-2 text-xs font-medium text-ink hover:bg-surface"
                >
                  <span>Đọc ngay</span>
                </Link>
                <button
                  type="button"
                  onClick={() => toggleNovelBookmark(novel.slug)}
                  title="Bỏ lưu"
                  aria-label={`Bỏ lưu ${novel.title}`}
                  className="rounded-md border border-hairline p-2 text-muted transition-colors hover:bg-surface hover:text-ink cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function EmptyState({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <div className="rounded-lg border border-dashed border-hairline py-16 text-center">
      <p className="font-serif text-base text-ink">{title}</p>
      <p className="mt-1 text-xs text-muted">{description}</p>
      <Link
        href="/"
        className="mt-4 inline-block rounded-md border border-hairline px-4 py-2 text-xs font-medium text-ink hover:bg-surface"
      >
        Khám phá thư viện
      </Link>
    </div>
  );
}

