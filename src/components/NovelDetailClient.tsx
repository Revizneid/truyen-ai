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
  Image as ImageIcon,
  SlidersHorizontal,
} from "lucide-react";
import type { MangaEpisode } from "@/types/manga";
import type { Novel } from "@/types/novel";
import {
  buildPublicNovelDownloadText,
  countWords,
  estimateReadingMinutes,
  getVisibleChapters,
  type PublicDownloadFormat,
  type PublicDownloadOptions,
} from "@/lib/novels";
import { useReader } from "@/components/ThemeProvider";

interface NovelDetailClientProps {
  slug: string;
  initialNovel?: Novel;
  dbConnected?: boolean;
  mangaEpisodes?: MangaEpisode[];
}

export function NovelDetailClient({
  slug,
  initialNovel,
  dbConnected = false,
  mangaEpisodes = [],
}: NovelDetailClientProps) {
  const [tocFormat, setTocFormat] = useState<"prose" | "manga">("prose");
  const [descending, setDescending] = useState(false);
  const [downloadPanelOpen, setDownloadPanelOpen] = useState(false);
  const [downloadMode, setDownloadMode] = useState<"all" | "range" | "select">("all");
  const [downloadFormat, setDownloadFormat] = useState<PublicDownloadFormat>("html");
  const [fromChapterInput, setFromChapterInput] = useState<string>("");
  const [toChapterInput, setToChapterInput] = useState<string>("");
  const [selectedChapters, setSelectedChapters] = useState<number[]>([]);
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
  const lastChapter = sortedChapters[sortedChapters.length - 1]?.number ?? firstChapter;
  const resumeChapter = progress?.chapterNumber ?? firstChapter;

  const parsedFrom = Number(fromChapterInput || firstChapter);
  const parsedTo = Number(toChapterInput || lastChapter);

  const toggleSelectedChapter = (chapterNum: number) => {
    setSelectedChapters((prev) =>
      prev.includes(chapterNum)
        ? prev.filter((n) => n !== chapterNum)
        : [...prev, chapterNum].sort((a, b) => a - b)
    );
  };

  const handleDownload = (
    format: PublicDownloadFormat,
    overrideOptions?: Omit<PublicDownloadOptions, "format">
  ) => {
    const options: PublicDownloadOptions = {
      format,
      ...overrideOptions,
    };

    if (dbConnected) {
      const params = new URLSearchParams({ format });
      if (options.chapterNumbers && options.chapterNumbers.length === 1) {
        params.set("chapter", String(options.chapterNumbers[0]));
      } else if (options.chapterNumbers && options.chapterNumbers.length > 1) {
        params.set("chapters", options.chapterNumbers.join(","));
      } else if (
        options.fromChapter !== undefined ||
        options.toChapter !== undefined
      ) {
        if (options.fromChapter !== undefined) {
          params.set("from", String(options.fromChapter));
        }
        if (options.toChapter !== undefined) {
          params.set("to", String(options.toChapter));
        }
      }
      const a = document.createElement("a");
      a.href = `/api/novels/${encodeURIComponent(novel.slug)}/download?${params.toString()}`;
      a.download = `${novel.slug}.${format}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      return;
    }

    const { content, filename, chapterCount } = buildPublicNovelDownloadText(
      novel,
      options
    );
    if (chapterCount === 0) return;
    const blob = new Blob([content], {
      type:
        format === "html"
          ? "text/html;charset=utf-8"
          : format === "md"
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

  const getCustomDownloadCount = () => {
    if (downloadMode === "all") return sortedChapters.length;
    if (downloadMode === "select") return selectedChapters.length;
    const low = Math.min(parsedFrom, parsedTo);
    const high = Math.max(parsedFrom, parsedTo);
    return sortedChapters.filter((ch) => ch.number >= low && ch.number <= high).length;
  };

  const handleCustomDownload = () => {
    if (downloadMode === "all") {
      handleDownload(downloadFormat);
      return;
    }
    if (downloadMode === "select") {
      if (selectedChapters.length === 0) return;
      handleDownload(downloadFormat, { chapterNumbers: selectedChapters });
      return;
    }
    handleDownload(downloadFormat, {
      fromChapter: Number.isFinite(parsedFrom) ? parsedFrom : firstChapter,
      toChapter: Number.isFinite(parsedTo) ? parsedTo : lastChapter,
    });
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

              {mangaEpisodes.length > 0 && (
                <Link
                  href={`/truyen/${encodeURIComponent(novel.slug)}/manga/${mangaEpisodes[0].episodeNumber}`}
                  className="inline-flex items-center gap-2 rounded-md border border-hairline bg-elevated px-4 py-2.5 text-xs font-medium text-ink transition-colors hover:bg-surface"
                >
                  <ImageIcon className="h-3.5 w-3.5" />
                  <span>Đọc Manga (Tập {mangaEpisodes[0].episodeNumber})</span>
                </Link>
              )}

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
                    onClick={() => handleDownload("html")}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2.5 transition-colors hover:bg-surface cursor-pointer"
                    title="Tải trọn bộ dạng HTML đọc offline đẹp mắt"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Tải .html</span>
                  </button>
                  <span className="h-4 w-px bg-hairline" aria-hidden="true" />
                  <button
                    type="button"
                    onClick={() => handleDownload("txt")}
                    className="px-2.5 py-2.5 text-muted transition-colors hover:bg-surface hover:text-ink cursor-pointer"
                    title="Tải trọn bộ dạng văn bản thuần (.txt)"
                  >
                    .txt
                  </button>
                  <span className="h-4 w-px bg-hairline" aria-hidden="true" />
                  <button
                    type="button"
                    onClick={() => handleDownload("md")}
                    className="px-2.5 py-2.5 text-muted transition-colors hover:bg-surface hover:text-ink cursor-pointer"
                    title="Tải trọn bộ dạng Markdown (.md)"
                  >
                    .md
                  </button>
                  <span className="h-4 w-px bg-hairline" aria-hidden="true" />
                  <button
                    type="button"
                    onClick={() => setDownloadPanelOpen((prev) => !prev)}
                    className={`inline-flex items-center gap-1 px-2.5 py-2.5 transition-colors cursor-pointer ${
                      downloadPanelOpen
                        ? "bg-surface text-ink"
                        : "text-muted hover:bg-surface hover:text-ink"
                    }`}
                    title="Tải theo khoảng hoặc chọn từng chương"
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5" />
                    <span>Tùy chọn</span>
                  </button>
                </div>
              )}
            </div>

            {downloadPanelOpen && sortedChapters.length > 0 && (
              <div className="mt-4 rounded-lg border border-hairline bg-elevated/70 p-4 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(
                      [
                        { id: "all", label: "Toàn bộ" },
                        { id: "range", label: "Theo khoảng" },
                        { id: "select", label: "Chọn chương" },
                      ] as const
                    ).map((mode) => (
                      <button
                        key={mode.id}
                        type="button"
                        onClick={() => setDownloadMode(mode.id)}
                        className={`rounded-md border px-2.5 py-1.5 transition-colors cursor-pointer ${
                          downloadMode === mode.id
                            ? "border-accent bg-accent text-accent-contrast"
                            : "border-hairline bg-page text-muted hover:text-ink"
                        }`}
                      >
                        {mode.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <span className="text-muted">Định dạng:</span>
                    {(["html", "txt", "md"] as const).map((fmt) => (
                      <button
                        key={fmt}
                        type="button"
                        onClick={() => setDownloadFormat(fmt)}
                        className={`rounded-md border px-2 py-1 uppercase transition-colors cursor-pointer ${
                          downloadFormat === fmt
                            ? "border-ink bg-surface text-ink font-medium"
                            : "border-hairline text-muted hover:text-ink"
                        }`}
                      >
                        .{fmt}
                      </button>
                    ))}
                  </div>
                </div>

                {downloadMode === "range" && (
                  <div className="mt-3 flex flex-wrap items-center gap-3">
                    <label className="inline-flex items-center gap-1.5 text-muted">
                      <span>Từ chương</span>
                      <input
                        type="number"
                        min={firstChapter}
                        max={lastChapter}
                        value={fromChapterInput || firstChapter}
                        onChange={(e) => setFromChapterInput(e.target.value)}
                        className="w-20 rounded-md border border-hairline bg-page px-2 py-1 text-ink"
                      />
                    </label>
                    <label className="inline-flex items-center gap-1.5 text-muted">
                      <span>Đến chương</span>
                      <input
                        type="number"
                        min={firstChapter}
                        max={lastChapter}
                        value={toChapterInput || lastChapter}
                        onChange={(e) => setToChapterInput(e.target.value)}
                        className="w-20 rounded-md border border-hairline bg-page px-2 py-1 text-ink"
                      />
                    </label>
                  </div>
                )}

                {downloadMode === "select" && (
                  <div className="mt-3 flex flex-wrap items-center gap-3 text-muted">
                    <span>Đã chọn {selectedChapters.length} chương trong mục lục bên dưới.</span>
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedChapters(sortedChapters.map((ch) => ch.number))
                      }
                      className="underline hover:text-ink cursor-pointer"
                    >
                      Chọn tất cả
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedChapters([])}
                      className="underline hover:text-ink cursor-pointer"
                    >
                      Bỏ chọn
                    </button>
                  </div>
                )}

                <div className="mt-3 flex items-center justify-end">
                  <button
                    type="button"
                    disabled={getCustomDownloadCount() === 0}
                    onClick={handleCustomDownload}
                    className="inline-flex items-center gap-1.5 rounded-md bg-accent px-4 py-2 font-medium text-accent-contrast transition-opacity hover:opacity-85 disabled:opacity-40 cursor-pointer"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>
                      Tải {getCustomDownloadCount()} chương (.{downloadFormat})
                    </span>
                  </button>
                </div>
              </div>
            )}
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
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="font-serif text-lg font-semibold text-ink">
              {tocFormat === "manga"
                ? `Bản Manga (${mangaEpisodes.length} tập)`
                : `Mục lục (${novel.chapters.length} chương)`}
            </h2>
            {mangaEpisodes.length > 0 && (
              <div className="inline-flex rounded-md border border-hairline bg-page p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setTocFormat("prose")}
                  className={`rounded px-2.5 py-1 font-medium cursor-pointer ${
                    tocFormat === "prose"
                      ? "bg-accent text-accent-contrast"
                      : "text-muted hover:text-ink"
                  }`}
                >
                  Truyện chữ
                </button>
                <button
                  type="button"
                  onClick={() => setTocFormat("manga")}
                  className={`rounded px-2.5 py-1 font-medium cursor-pointer ${
                    tocFormat === "manga"
                      ? "bg-accent text-accent-contrast"
                      : "text-muted hover:text-ink"
                  }`}
                >
                  Manga ({mangaEpisodes.length})
                </button>
              </div>
            )}
          </div>
          {tocFormat === "prose" && (
            <button
              type="button"
              onClick={() => setDescending((prev) => !prev)}
              className="inline-flex items-center gap-1.5 rounded-md border border-hairline px-2.5 py-1 text-xs text-muted transition-colors hover:text-ink cursor-pointer"
            >
              <ArrowUpDown className="h-3 w-3" />
              <span>{descending ? "Mới → Cũ" : "Cũ → Mới"}</span>
            </button>
          )}
        </div>

        {tocFormat === "manga" && mangaEpisodes.length > 0 ? (
          <ul className="divide-y divide-hairline rounded-lg border border-hairline bg-elevated/50">
            {mangaEpisodes.map((ep) => (
              <li
                key={ep.id}
                className="flex items-center justify-between gap-2 px-4 py-3.5 transition-colors hover:bg-surface/70"
              >
                <Link
                  href={`/truyen/${encodeURIComponent(novel.slug)}/manga/${ep.episodeNumber}`}
                  className="flex min-w-0 flex-1 items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="truncate font-serif text-sm font-medium text-ink">
                      Tập {ep.episodeNumber}: {ep.title}
                    </div>
                    <div className="mt-0.5 text-[11px] text-muted">
                      Chuyển thể Chương {ep.sourceChapterFrom}
                      {ep.sourceChapterTo > ep.sourceChapterFrom
                        ? `–${ep.sourceChapterTo}`
                        : ""}
                    </div>
                  </div>
                  <span className="shrink-0 rounded border border-hairline bg-page px-2.5 py-1 text-xs font-medium text-ink">
                    Đọc Manga
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
        <ul className="divide-y divide-hairline rounded-lg border border-hairline bg-elevated/50">
          {sortedChapters.map((ch) => {
            const isCurrent = progress?.chapterNumber === ch.number;
            const words = countWords(ch.content);
            const isChecked = selectedChapters.includes(ch.number);
            return (
              <li key={ch.number} className="flex items-center justify-between gap-2 px-4 py-3.5 transition-colors hover:bg-surface/70">
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  {downloadPanelOpen && downloadMode === "select" && (
                    <input
                      type="checkbox"
                      checked={isChecked}
                      onChange={() => toggleSelectedChapter(ch.number)}
                      aria-label={`Chọn Chương ${ch.number}`}
                      className="h-3.5 w-3.5 shrink-0 accent-ink cursor-pointer"
                    />
                  )}
                  <Link
                    href={`/truyen/${novel.slug}/${ch.number}`}
                    className="flex items-baseline gap-3 min-w-0 flex-1"
                  >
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
                  </Link>
                </div>
                <div className="flex shrink-0 items-center gap-3">
                  <span className="text-xs text-muted">
                    {estimateReadingMinutes(words)} phút
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      handleDownload(downloadFormat, { chapterNumbers: [ch.number] })
                    }
                    title={`Tải Chương ${ch.number} (.${downloadFormat})`}
                    aria-label={`Tải Chương ${ch.number}`}
                    className="rounded p-1 text-muted transition-colors hover:bg-surface hover:text-ink cursor-pointer"
                  >
                    <Download className="h-3.5 w-3.5" />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
        )}
      </section>
    </div>
  );
}

