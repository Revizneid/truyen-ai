"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Bookmark,
  BookmarkCheck,
  Clock,
  Search,
  X,
} from "lucide-react";
import type { Genre, Novel, NovelStatus } from "@/types/novel";
import {
  ALL_GENRES,
  countWords,
  estimateReadingMinutes,
  filterNovels,
  getVisibleChapters,
} from "@/lib/novels";
import { useReader } from "@/components/ThemeProvider";

interface NovelCatalogProps {
  novels: Novel[];
  genres?: string[];
  dbConnected?: boolean;
}

export function NovelCatalog({
  novels: initialNovels,
  genres,
  dbConnected = false,
}: NovelCatalogProps) {
  const genrePills = useMemo(
    () => (genres && genres.length > 0 ? ["Tất cả", ...genres] : ALL_GENRES),
    [genres]
  );
  const [query, setQuery] = useState("");
  const [genre, setGenre] = useState<Genre | "Tất cả">("Tất cả");
  const [status, setStatus] = useState<NovelStatus | "Tất cả">("Tất cả");
  const searchInputRef = useRef<HTMLInputElement>(null);

  const {
    novels: storeNovels,
    bookmarks,
    toggleNovelBookmark,
    progressMap,
    hydrated,
  } = useReader();

  const novels = dbConnected ? initialNovels : hydrated ? storeNovels : initialNovels;

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        e.key === "/" &&
        document.activeElement?.tagName !== "INPUT" &&
        document.activeElement?.tagName !== "TEXTAREA"
      ) {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  const filteredNovels = useMemo(
    () => filterNovels(novels, { query, genre, status }),
    [novels, query, genre, status]
  );

  const mostRecentProgress = useMemo(() => {
    if (!hydrated) return null;
    const entries = Object.values(progressMap).sort(
      (a, b) => b.updatedAt - a.updatedAt
    );
    if (entries.length === 0) return null;
    const latest = entries[0];
    const novel = novels.find((n) => n.slug === latest.slug);
    if (!novel) return null;
    return { novel, progress: latest };
  }, [hydrated, progressMap, novels]);

  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-10 sm:px-6 sm:py-14">
      {/* Editorial Hero */}
      <section className="mb-10 border-b border-hairline pb-8">
        <p className="mb-2 font-mono text-xs uppercase tracking-widest text-muted">
          Thư viện tối giản
        </p>
        <h1 className="font-serif text-3xl font-semibold tracking-tight text-ink sm:text-4xl">
          Đọc chậm. Nghĩ sâu.
        </h1>
        <p className="mt-3 max-w-xl text-sm leading-relaxed text-muted sm:text-base">
          Tập hợp những tác phẩm chọn lọc trong không gian chữ tinh gọn — không
          quảng cáo, không phân tâm, chỉ còn lại bạn và trang sách.
        </p>
      </section>

      {/* Continue Reading Banner */}
      {mostRecentProgress && (
        <section className="mb-8 rounded-lg border border-hairline bg-surface/70 p-4 sm:p-5">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div>
              <span className="font-mono text-[11px] uppercase tracking-wider text-muted">
                Đang đọc dở
              </span>
              <h2 className="mt-1 font-serif text-lg font-medium text-ink">
                {mostRecentProgress.novel.title}
              </h2>
              <p className="mt-0.5 text-xs text-muted">
                Chương {mostRecentProgress.progress.chapterNumber} • Đã đọc{" "}
                {Math.round(mostRecentProgress.progress.scrollPercent)}%
              </p>
            </div>
            <Link
              href={`/truyen/${mostRecentProgress.novel.slug}/${mostRecentProgress.progress.chapterNumber}`}
              className="inline-flex items-center justify-center gap-2 rounded-md bg-accent px-4 py-2 text-xs font-medium text-accent-contrast transition-opacity hover:opacity-85"
            >
              <span>Đọc tiếp</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </section>
      )}

      {/* Search & Filters */}
      <section className="mb-8 space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
            <input
              ref={searchInputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Tìm tên truyện, tác giả hoặc nội dung... (nhấn /)"
              aria-label="Tìm kiếm truyện"
              className="w-full rounded-md border border-hairline bg-elevated py-2 pl-9 pr-9 text-sm text-ink placeholder:text-muted/70 focus:border-ink focus:outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                aria-label="Xóa từ khóa"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted hover:text-ink cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5 self-start sm:self-auto">
            {(["Tất cả", "Hoàn thành", "Đang ra"] as const).map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => setStatus(item)}
                className={`rounded-md border px-2.5 py-1.5 text-xs transition-colors cursor-pointer ${
                  status === item
                    ? "border-ink bg-accent text-accent-contrast font-medium"
                    : "border-hairline bg-page text-muted hover:text-ink"
                }`}
              >
                {item}
              </button>
            ))}
          </div>
        </div>

        {/* Genre Pills */}
        <div className="flex flex-wrap gap-1.5">
          {genrePills.map((g) => (
            <button
              key={g}
              type="button"
              onClick={() => setGenre(g)}
              className={`rounded-full border px-3 py-1 text-xs transition-colors cursor-pointer ${
                genre === g
                  ? "border-ink bg-surface text-ink font-medium"
                  : "border-hairline bg-transparent text-muted hover:text-ink"
              }`}
            >
              {g}
            </button>
          ))}
        </div>
      </section>

      {/* Novel List */}
      {filteredNovels.length === 0 ? (
        <div className="rounded-lg border border-dashed border-hairline py-16 text-center">
          <p className="font-serif text-base text-ink">
            Không tìm thấy tác phẩm phù hợp.
          </p>
          <p className="mt-1 text-xs text-muted">
            Thử đổi từ khóa hoặc bỏ bộ lọc thể loại.
          </p>
          <button
            type="button"
            onClick={() => {
              setQuery("");
              setGenre("Tất cả");
              setStatus("Tất cả");
            }}
            className="mt-4 rounded-md border border-hairline px-3 py-1.5 text-xs text-ink hover:bg-surface cursor-pointer"
          >
            Đặt lại bộ lọc
          </button>
        </div>
      ) : (
        <div className="grid gap-5 sm:grid-cols-2">
          {filteredNovels.map((novel) => {
            const isBookmarked = hydrated && bookmarks.includes(novel.slug);
            const visibleChapters = getVisibleChapters(novel.chapters);
            const totalWords = visibleChapters.reduce(
              (acc, ch) => acc + countWords(ch.content),
              0
            );
            const totalMinutes = estimateReadingMinutes(totalWords);
            const progress = hydrated ? progressMap[novel.slug] : undefined;

            return (
              <article
                key={novel.slug}
                className="group flex flex-col justify-between rounded-lg border border-hairline bg-elevated/60 p-5 transition-colors hover:border-ink/40"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3.5">
                      {/* Minimalist Typographic Spine */}
                      <div
                        className="flex h-14 w-10 shrink-0 items-center justify-center rounded-sm border border-hairline font-serif text-xs font-semibold tracking-wider text-white/95"
                        style={{ backgroundColor: novel.accentTone }}
                        aria-hidden="true"
                      >
                        {novel.monogram}
                      </div>

                      <div>
                        <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted">
                          <span>{novel.genre}</span>
                          <span>•</span>
                          <span>{novel.status}</span>
                        </div>
                        <Link
                          href={`/truyen/${novel.slug}`}
                          className="mt-0.5 block font-serif text-lg font-semibold leading-snug text-ink group-hover:underline decoration-1 underline-offset-4"
                        >
                          {novel.title}
                        </Link>
                        <p className="mt-0.5 text-xs text-muted">
                          {novel.author}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => toggleNovelBookmark(novel.slug)}
                      aria-label={
                        isBookmarked
                          ? `Bỏ lưu ${novel.title}`
                          : `Lưu ${novel.title} vào tủ sách`
                      }
                      title={isBookmarked ? "Đã lưu" : "Lưu vào tủ sách"}
                      className="rounded-md p-1.5 text-muted transition-colors hover:bg-surface hover:text-ink cursor-pointer"
                    >
                      {isBookmarked ? (
                        <BookmarkCheck className="h-4 w-4 text-ink" />
                      ) : (
                        <Bookmark className="h-4 w-4" />
                      )}
                    </button>
                  </div>

                  <p className="mt-3.5 line-clamp-2 text-xs leading-relaxed text-muted sm:text-[13px]">
                    {novel.synopsis}
                  </p>
                </div>

                <div className="mt-5 flex items-center justify-between border-t border-hairline pt-3 text-xs text-muted">
                  <div className="flex items-center gap-3">
                    <span>{visibleChapters.length} chương</span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3 w-3" />
                      {totalMinutes} phút
                    </span>
                  </div>

                  <Link
                    href={
                      progress
                        ? `/truyen/${novel.slug}/${progress.chapterNumber}`
                        : `/truyen/${novel.slug}/1`
                    }
                    className="font-medium text-ink hover:underline underline-offset-4"
                  >
                    {progress
                      ? `Đọc tiếp Ch.${progress.chapterNumber}`
                      : "Đọc ngay →"}
                  </Link>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

