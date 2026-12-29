"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowUpDown,
  Bookmark,
  BookmarkCheck,
  BookOpen,
  Clock,
  Download,
} from "lucide-react";
import type { Novel } from "@/types/novel";
import {
  buildPublicNovelDownloadText,
  countWords,
  estimateReadingMinutes,
  getVisibleChapters,
  type PublicDownloadFormat,
} from "@/lib/novels";
import { useReader } from "@/components/ThemeProvider";

interface NovelDetailClientProps {
  slug: string;
  initialNovel?: Novel;
  dbConnected?: boolean;
}

export function NovelDetailClient({
  slug,
  initialNovel,
  dbConnected = false,
}: NovelDetailClientProps) {
  const [descending, setDescending] = useState(false);
  const { novels, bookmarks, toggleNovelBookmark, progressMap, hydrated } =
    useReader();

  const novel = dbConnected
    ? initialNovel
    : hydrated
      ? novels.find((n) => n.slug === slug)
      : initialNovel;

  const isBookmarked = hydrated && bookmarks.includes(slug);
  const progress = hydrated ? progressMap[slug] : undefined;

  const sortedChapters = useMemo(() => {
    if (!novel) return [];
    const list = getVisibleChapters(novel.chapters);
    return descending ? [...list].reverse() : list;
  }, [novel, descending]);

  const totalWords = useMemo(() => {
    if (!novel) return 0;
    return getVisibleChapters(novel.chapters).reduce(
      (sum, ch) => sum + countWords(ch.content),
      0
    );
  }, [novel]);

  if (!hydrated && !novel) {
    return (
      <div className="mx-auto w-full max-w-3xl px-4 py-16 text-center text-xs text-muted">
        Đang tải thông tin truyện...
      </div>
    );
  }

  if (!novel) {
    return (
      <div className="mx-auto w-full max-w-3xl px-4 py-16 text-center">
        <p className="font-mono text-xs uppercase tracking-widest text-muted">
          404
        </p>
        <h1 className="mt-2 font-serif text-2xl font-semibold text-ink">
          Không tìm thấy tác phẩm
        </h1>
        <p className="mt-2 text-xs text-muted">
          Truyện này chưa có trong thư viện hoặc đã bị xóa.
        </p>
        <Link
          href="/"
          className="mt-6 inline-block rounded-md bg-accent px-4 py-2 text-xs font-medium text-accent-contrast"
        >
          Về thư viện
        </Link>
      </div>
    );
  }

  const firstChapter = sortedChapters[0]?.number ?? 1;
  const resumeChapter = progress?.chapterNumber ?? firstChapter;

  const handleDownload = (format: PublicDownloadFormat) => {
    if (dbConnected) {
      const a = document.createElement("a");
      a.href = `/api/novels/${encodeURIComponent(novel.slug)}/download?format=${format}`;
      a.download = `${novel.slug}.${format}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      return;
    }
    const { content, filename, chapterCount } = buildPublicNovelDownloadText(
      novel,
      format
    );
    if (chapterCount === 0) return;
    const blob = new Blob([content], {
      type:
        format === "md"
          ? "text/markdown;charset=utf-8"
          : "text/plain;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-6 sm:py-12">
      <Link
        href="/"
        className="mb-8 inline-flex items-center gap-1.5 text-xs text-muted transition-colors hover:text-ink"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        <span>Quay lại thư viện</span>
      </Link>

      {/* Book Header */}
      <header className="border-b border-hairline pb-8">
        <div className="flex flex-col gap-6 sm:flex-row sm:items-start">
          <div
            className="flex h-28 w-20 shrink-0 items-center justify-center rounded-sm border border-hairline font-serif text-xl font-semibold tracking-widest text-white/95 shadow-xs"
            style={{ backgroundColor: novel.accentTone }}
            aria-hidden="true"
          >
            {novel.monogram}
          </div>

          <div className="flex-1">
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
              <span className="rounded-full border border-hairline bg-surface px-2.5 py-0.5 text-ink">
                {novel.genre}
              </span>
              <span>•</span>
              <span>{novel.status}</span>
              <span>•</span>
              <span>{novel.year}</span>
            </div>

            <h1 className="mt-2.5 font-serif text-2xl font-semibold tracking-tight text-ink sm:text-3xl">
              {novel.title}
            </h1>
            <p className="mt-1 text-sm text-muted">Tác giả: {novel.author}</p>

            <div className="mt-3 flex flex-wrap items-center gap-4 text-xs text-muted">
              <span>{novel.chapters.length} chương</span>
              <span>{totalWords.toLocaleString("vi-VN")} chữ</span>
              <span className="inline-flex items-center gap-1">
                <Clock className="h-3.5 w-3.5" />
                ~{estimateReadingMinutes(totalWords)} phút đọc
              </span>
            </div>

            <div className="mt-6 flex flex-wrap items-center gap-3">
              <Link
                href={`/truyen/${novel.slug}/${resumeChapter}`}
                className="inline-flex items-center gap-2 rounded-md bg-accent px-5 py-2.5 text-xs font-medium text-accent-contrast transition-opacity hover:opacity-85"
              >
                <BookOpen className="h-3.5 w-3.5" />
                <span>
                  {progress
                    ? `Đọc tiếp (Chương ${progress.chapterNumber})`
                    : "Đọc từ đầu"}
                </span>
              </Link>

              <button
                type="button"
                onClick={() => toggleNovelBookmark(novel.slug)}
                className="inline-flex items-center gap-2 rounded-md border border-hairline bg-elevated px-4 py-2.5 text-xs font-medium text-ink transition-colors hover:bg-surface cursor-pointer"
              >
                {isBookmarked ? (
                  <>
                    <BookmarkCheck className="h-3.5 w-3.5" />
                    <span>Đã lưu vào tủ sách</span>
                  </>
                ) : (
                  <>
                    <Bookmark className="h-3.5 w-3.5" />
                    <span>Lưu vào tủ sách</span>
                  </>
                )}
              </button>

              {sortedChapters.length > 0 && (
                <div className="inline-flex items-center overflow-hidden rounded-md border border-hairline bg-elevated text-xs font-medium text-ink">
                  <button
                    type="button"
                    onClick={() => handleDownload("txt")}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2.5 transition-colors hover:bg-surface cursor-pointer"
                    title="Tải trọn bộ các chương đã xuất bản dưới dạng .txt"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Tải .txt</span>
                  </button>
                  <span className="h-4 w-px bg-hairline" aria-hidden="true" />
                  <button
                    type="button"
                    onClick={() => handleDownload("md")}
                    className="px-2.5 py-2.5 text-muted transition-colors hover:bg-surface hover:text-ink cursor-pointer"
                    title="Tải trọn bộ dưới dạng Markdown (.md)"
                  >
                    .md
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="mt-8">
          <h2 className="font-mono text-[11px] uppercase tracking-widest text-muted">
            Giới thiệu
          </h2>
          <p className="mt-2.5 font-serif text-sm leading-relaxed text-ink/90 sm:text-base">
            {novel.synopsis}
          </p>
        </div>
      </header>

      {/* Table of Contents */}
      <section className="mt-8">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="font-serif text-lg font-semibold text-ink">
            Mục lục ({novel.chapters.length} chương)
          </h2>
          <button
            type="button"
            onClick={() => setDescending((prev) => !prev)}
            className="inline-flex items-center gap-1.5 rounded-md border border-hairline px-2.5 py-1 text-xs text-muted transition-colors hover:text-ink cursor-pointer"
          >
            <ArrowUpDown className="h-3 w-3" />
            <span>{descending ? "Mới → Cũ" : "Cũ → Mới"}</span>
          </button>
        </div>

        <ul className="divide-y divide-hairline rounded-lg border border-hairline bg-elevated/50">
          {sortedChapters.map((ch) => {
            const isCurrent = progress?.chapterNumber === ch.number;
            const words = countWords(ch.content);
            return (
              <li key={ch.number}>
                <Link
                  href={`/truyen/${novel.slug}/${ch.number}`}
                  className="flex items-center justify-between gap-4 px-4 py-3.5 transition-colors hover:bg-surface/70"
                >
                  <div className="flex items-baseline gap-3 min-w-0">
                    <span className="font-mono text-xs text-muted shrink-0">
                      Ch.{String(ch.number).padStart(2, "0")}
                    </span>
                    <span className="truncate font-serif text-sm font-medium text-ink sm:text-base">
                      {ch.title}
                    </span>
                    {isCurrent && (
                      <span className="shrink-0 rounded bg-surface px-1.5 py-0.5 font-mono text-[10px] text-ink border border-hairline">
                        Đang đọc
                      </span>
                    )}
                  </div>
                  <span className="shrink-0 text-xs text-muted">
                    {estimateReadingMinutes(words)} phút
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}

