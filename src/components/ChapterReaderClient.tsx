"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Bookmark,
  BookmarkCheck,
  ChevronLeft,
  ChevronRight,
  Download,
  List,
  Maximize2,
  Minimize2,
  SlidersHorizontal,
  X,
} from "lucide-react";
import type { ContentWidth, Novel, ThemeMode } from "@/types/novel";
import {
  buildPublicNovelDownloadText,
  countWords,
  estimateReadingMinutes,
  getAdjacentChapters,
  getChapter,
  getVisibleChapters,
  type PublicDownloadFormat,
} from "@/lib/novels";
import { useReader } from "@/components/ThemeProvider";

interface ChapterReaderClientProps {
  slug: string;
  chapterNumber: number;
  initialNovel?: Novel;
  dbConnected?: boolean;
}

const WIDTH_CLASS: Record<ContentWidth, string> = {
  narrow: "max-w-[600px]",
  medium: "max-w-[700px]",
  wide: "max-w-[820px]",
};

export function ChapterReaderClient({
  slug,
  chapterNumber,
  initialNovel,
  dbConnected = false,
}: ChapterReaderClientProps) {
  const router = useRouter();
  const {
    novels,
    settings,
    updateSettings,
    bookmarks,
    toggleNovelBookmark,
    recordProgress,
    hydrated,
  } = useReader();

  const novel = dbConnected
    ? initialNovel
    : hydrated
      ? novels.find((n) => n.slug === slug)
      : initialNovel;
  const chapter = novel ? getChapter(novel, chapterNumber) : undefined;
  const { prev: prevChapter, next: nextChapter } = novel
    ? getAdjacentChapters(novel, chapterNumber, true)
    : { prev: undefined, next: undefined };

  const [scrollPercent, setScrollPercent] = useState(0);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [tocOpen, setTocOpen] = useState(false);
  const [zenMode, setZenMode] = useState(false);

  const lastSavedRef = useRef<number>(0);

  const isBookmarked = hydrated && bookmarks.includes(slug);
  const wordCount = useMemo(
    () => (chapter ? countWords(chapter.content) : 0),
    [chapter]
  );
  const readMinutes = useMemo(
    () => estimateReadingMinutes(wordCount),
    [wordCount]
  );

  // Record initial chapter visit & view count
  useEffect(() => {
    if (!novel || !chapter) return;
    recordProgress(novel.slug, chapter.number, 0);
    if (dbConnected) {
      fetch("/api/views", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slug: novel.slug, chapterNumber: chapter.number }),
      }).catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug, chapterNumber, Boolean(novel), Boolean(chapter)]);

  // Track scroll progress
  useEffect(() => {
    if (!novel || !chapter) return;
    const onScroll = () => {
      const docHeight =
        document.documentElement.scrollHeight - window.innerHeight;
      const pct =
        docHeight > 0
          ? Math.min(100, Math.max(0, (window.scrollY / docHeight) * 100))
          : 100;
      setScrollPercent(pct);

      const now = Date.now();
      if (now - lastSavedRef.current > 800) {
        lastSavedRef.current = now;
        recordProgress(novel.slug, chapter.number, Math.round(pct));
      }
    };

    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug, chapterNumber, Boolean(novel), Boolean(chapter)]);

  // Keyboard shortcuts: Left/Right for prev/next chapter, Escape to close overlays
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setSettingsOpen(false);
        setTocOpen(false);
        setZenMode(false);
        return;
      }
      if (
        document.activeElement?.tagName === "INPUT" ||
        document.activeElement?.tagName === "TEXTAREA"
      ) {
        return;
      }
      if (e.key === "ArrowLeft" && prevChapter) {
        router.push(`/truyen/${slug}/${prevChapter.number}`);
      } else if (e.key === "ArrowRight" && nextChapter) {
        router.push(`/truyen/${slug}/${nextChapter.number}`);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [slug, prevChapter, nextChapter, router]);

  if (!hydrated && (!novel || !chapter)) {
    return (
      <div className="min-h-screen bg-page text-ink flex items-center justify-center text-xs text-muted">
        Đang tải nội dung chương...
      </div>
    );
  }

  if (!novel || !chapter) {
    return (
      <div className="min-h-screen bg-page text-ink flex flex-col items-center justify-center px-4 text-center">
        <p className="font-mono text-xs uppercase tracking-widest text-muted">
          404
        </p>
        <h1 className="mt-2 font-serif text-2xl font-semibold text-ink">
          Không tìm thấy chương này
        </h1>
        <Link
          href={novel ? `/truyen/${novel.slug}` : "/"}
          className="mt-6 rounded-md bg-accent px-4 py-2 text-xs font-medium text-accent-contrast"
        >
          {novel ? "Về trang truyện" : "Về thư viện"}
        </Link>
      </div>
    );
  }

  const handleDownloadCurrentChapter = (format: PublicDownloadFormat = "html") => {
    if (!novel || !chapter) return;
    if (dbConnected) {
      const a = document.createElement("a");
      a.href = `/api/novels/${encodeURIComponent(novel.slug)}/download?format=${format}&chapter=${chapter.number}`;
      a.download = `${novel.slug}-chuong-${chapter.number}.${format}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      return;
    }
    const { content, filename, chapterCount } = buildPublicNovelDownloadText(
      novel,
      { format, chapterNumbers: [chapter.number] }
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

  return (
    <div className="min-h-screen bg-page text-ink">
      {/* Top 2px Reading Progress Bar */}
      <div className="fixed left-0 top-0 z-50 h-[2px] w-full bg-hairline/40">
        <div
          className="h-full bg-ink transition-[width] duration-150"
          style={{ width: `${scrollPercent}%` }}
        />
      </div>

      {/* Minimalist Reader Top Bar */}
      {!zenMode ? (
        <header className="sticky top-0 z-30 border-b border-hairline bg-page/92 backdrop-blur-md">
          <div className="mx-auto flex h-13 max-w-4xl items-center justify-between gap-3 px-4 sm:px-6">
            <div className="flex min-w-0 items-center gap-2.5">
              <Link
                href={`/truyen/${novel.slug}`}
                className="inline-flex items-center gap-1 rounded-md p-1.5 text-muted transition-colors hover:bg-surface hover:text-ink"
                title="Về trang truyện"
                aria-label="Về trang truyện"
              >
                <ArrowLeft className="h-4 w-4" />
              </Link>
              <div className="min-w-0">
                <Link
                  href={`/truyen/${novel.slug}`}
                  className="block truncate text-xs text-muted hover:text-ink"
                >
                  {novel.title}
                </Link>
                <p className="truncate font-serif text-sm font-medium text-ink">
                  Chương {chapter.number}: {chapter.title}
                </p>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  setTocOpen((v) => !v);
                  setSettingsOpen(false);
                }}
                title="Mục lục"
                aria-label="Mở mục lục"
                className="rounded-md p-2 text-muted transition-colors hover:bg-surface hover:text-ink cursor-pointer"
              >
                <List className="h-4 w-4" />
              </button>

              <button
                type="button"
                onClick={() => toggleNovelBookmark(novel.slug)}
                title={isBookmarked ? "Đã lưu" : "Lưu truyện"}
                aria-label="Lưu truyện vào tủ sách"
                className="rounded-md p-2 text-muted transition-colors hover:bg-surface hover:text-ink cursor-pointer"
              >
                {isBookmarked ? (
                  <BookmarkCheck className="h-4 w-4 text-ink" />
                ) : (
                  <Bookmark className="h-4 w-4" />
                )}
              </button>

              <button
                type="button"
                onClick={() => handleDownloadCurrentChapter("html")}
                title="Tải chương này (.html)"
                aria-label="Tải chương này dưới dạng HTML"
                className="rounded-md p-2 text-muted transition-colors hover:bg-surface hover:text-ink cursor-pointer"
              >
                <Download className="h-4 w-4" />
              </button>

              <button
                type="button"
                onClick={() => {
                  setSettingsOpen((v) => !v);
                  setTocOpen(false);
                }}
                title="Cài đặt đọc"
                aria-label="Cài đặt giao diện đọc"
                className={`rounded-md p-2 transition-colors cursor-pointer ${
                  settingsOpen
                    ? "bg-surface text-ink"
                    : "text-muted hover:bg-surface hover:text-ink"
                }`}
              >
                <SlidersHorizontal className="h-4 w-4" />
              </button>

              <button
                type="button"
                onClick={() => {
                  setZenMode(true);
                  setSettingsOpen(false);
                  setTocOpen(false);
                }}
                title="Chế độ tập trung (Zen)"
                aria-label="Bật chế độ tập trung"
                className="hidden sm:inline-flex rounded-md p-2 text-muted transition-colors hover:bg-surface hover:text-ink cursor-pointer"
              >
                <Maximize2 className="h-4 w-4" />
              </button>
            </div>
          </div>
        </header>
      ) : (
        <button
          type="button"
          onClick={() => setZenMode(false)}
          title="Thoát chế độ tập trung (Esc)"
          aria-label="Thoát chế độ tập trung"
          className="fixed right-4 top-4 z-40 rounded-full border border-hairline bg-page/85 p-2 text-muted backdrop-blur-sm transition-colors hover:text-ink cursor-pointer"
        >
          <Minimize2 className="h-4 w-4" />
        </button>
      )}

      {/* Reader Settings Popover */}
      {settingsOpen && (
        <div className="fixed right-4 top-16 z-40 w-80 rounded-lg border border-hairline bg-elevated p-4 shadow-lg sm:right-6">
          <div className="mb-3 flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-muted">
              Cài đặt đọc
            </span>
            <button
              type="button"
              onClick={() => setSettingsOpen(false)}
              className="rounded p-1 text-muted hover:text-ink cursor-pointer"
              aria-label="Đóng cài đặt"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="space-y-4 text-xs">
            {/* Theme */}
            <div>
              <span className="mb-1.5 block text-muted">Nền giấy</span>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: "light", label: "Sáng", bg: "#FAF9F6", fg: "#1C1917" },
                    { id: "sepia", label: "Giấy vàng", bg: "#F4ECD8", fg: "#3E3223" },
                    { id: "dark", label: "Đêm tối", bg: "#141413", fg: "#E7E5E4" },
                  ] as Array<{ id: ThemeMode; label: string; bg: string; fg: string }>
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => updateSettings({ theme: t.id })}
                    style={{ backgroundColor: t.bg, color: t.fg }}
                    className={`rounded-md border py-2 text-center font-medium transition-all cursor-pointer ${
                      settings.theme === t.id
                        ? "border-ink ring-1 ring-ink"
                        : "border-hairline opacity-80 hover:opacity-100"
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Font Family */}
            <div>
              <span className="mb-1.5 block text-muted">Kiểu chữ</span>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => updateSettings({ font: "serif" })}
                  className={`rounded-md border py-1.5 font-serif text-sm cursor-pointer ${
                    settings.font === "serif"
                      ? "border-ink bg-surface font-medium text-ink"
                      : "border-hairline text-muted hover:text-ink"
                  }`}
                >
                  Lora (Có chân)
                </button>
                <button
                  type="button"
                  onClick={() => updateSettings({ font: "sans" })}
                  className={`rounded-md border py-1.5 font-sans text-sm cursor-pointer ${
                    settings.font === "sans"
                      ? "border-ink bg-surface font-medium text-ink"
                      : "border-hairline text-muted hover:text-ink"
                  }`}
                >
                  Inter (Không chân)
                </button>
              </div>
            </div>

            {/* Font Size */}
            <div>
              <div className="mb-1.5 flex items-center justify-between text-muted">
                <span>Cỡ chữ</span>
                <span className="font-mono text-ink">{settings.fontSize}px</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    updateSettings({
                      fontSize: Math.max(15, settings.fontSize - 1),
                    })
                  }
                  className="flex-1 rounded-md border border-hairline py-1.5 text-sm hover:bg-surface cursor-pointer"
                >
                  A−
                </button>
                <button
                  type="button"
                  onClick={() =>
                    updateSettings({
                      fontSize: Math.min(26, settings.fontSize + 1),
                    })
                  }
                  className="flex-1 rounded-md border border-hairline py-1.5 text-sm hover:bg-surface cursor-pointer"
                >
                  A+
                </button>
              </div>
            </div>

            {/* Line Height */}
            <div>
              <span className="mb-1.5 block text-muted">Giãn dòng</span>
              <div className="grid grid-cols-3 gap-2">
                {([1.6, 1.8, 2.0] as const).map((lh) => (
                  <button
                    key={lh}
                    type="button"
                    onClick={() => updateSettings({ lineHeight: lh })}
                    className={`rounded-md border py-1.5 font-mono cursor-pointer ${
                      settings.lineHeight === lh
                        ? "border-ink bg-surface font-medium text-ink"
                        : "border-hairline text-muted hover:text-ink"
                    }`}
                  >
                    {lh.toFixed(1)}
                  </button>
                ))}
              </div>
            </div>

            {/* Content Width */}
            <div>
              <span className="mb-1.5 block text-muted">Độ rộng trang</span>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: "narrow", label: "Hẹp" },
                    { id: "medium", label: "Vừa" },
                    { id: "wide", label: "Rộng" },
                  ] as Array<{ id: ContentWidth; label: string }>
                ).map((w) => (
                  <button
                    key={w.id}
                    type="button"
                    onClick={() => updateSettings({ width: w.id })}
                    className={`rounded-md border py-1.5 cursor-pointer ${
                      settings.width === w.id
                        ? "border-ink bg-surface font-medium text-ink"
                        : "border-hairline text-muted hover:text-ink"
                    }`}
                  >
                    {w.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Table of Contents Drawer */}
      {tocOpen && (
        <div className="fixed inset-0 z-40 flex justify-end bg-black/30 backdrop-blur-[1px]">
          <div className="flex h-full w-full max-w-xs flex-col border-l border-hairline bg-elevated p-5 shadow-xl">
            <div className="mb-4 flex items-center justify-between border-b border-hairline pb-3">
              <div>
                <p className="text-xs text-muted">Mục lục</p>
                <h2 className="font-serif text-base font-semibold text-ink">
                  {novel.title}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setTocOpen(false)}
                className="rounded p-1.5 text-muted hover:bg-surface hover:text-ink cursor-pointer"
                aria-label="Đóng mục lục"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <ul className="flex-1 space-y-1 overflow-y-auto pr-1">
              {getVisibleChapters(novel.chapters).map((ch) => {
                const active = ch.number === chapter.number;
                return (
                  <li key={ch.number}>
                    <Link
                      href={`/truyen/${novel.slug}/${ch.number}`}
                      onClick={() => setTocOpen(false)}
                      className={`flex items-baseline gap-2.5 rounded-md px-3 py-2 text-sm transition-colors ${
                        active
                          ? "bg-surface font-medium text-ink"
                          : "text-muted hover:bg-surface/60 hover:text-ink"
                      }`}
                    >
                      <span className="font-mono text-xs shrink-0">
                        {String(ch.number).padStart(2, "0")}
                      </span>
                      <span className="truncate font-serif">{ch.title}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      )}

      {/* Main Reading Canvas */}
      <main
        className={`mx-auto px-5 py-10 sm:px-8 sm:py-14 ${WIDTH_CLASS[settings.width]}`}
      >
        <header className="mb-10 border-b border-hairline pb-6 text-center">
          <p className="font-mono text-xs uppercase tracking-widest text-muted">
            Chương {chapter.number}
          </p>
          <h1 className="mt-2 font-serif text-2xl font-semibold tracking-tight text-ink sm:text-3xl">
            {chapter.title}
          </h1>
          <p className="mt-3 text-xs text-muted">
            {novel.author} • {wordCount.toLocaleString("vi-VN")} chữ • ~
            {readMinutes} phút đọc
          </p>
        </header>

        <article
          className={settings.font === "serif" ? "font-serif" : "font-sans"}
          style={{
            fontSize: `${settings.fontSize}px`,
            lineHeight: settings.lineHeight,
          }}
        >
          <div className="space-y-6">
            {chapter.content.map((paragraph, idx) => (
              <p key={idx} className="text-pretty">
                {paragraph}
              </p>
            ))}
          </div>
        </article>

        {/* Bottom Chapter Navigation */}
        <nav
          aria-label="Điều hướng chương"
          className="mt-16 flex items-center justify-between gap-3 border-t border-hairline pt-8"
        >
          {prevChapter ? (
            <Link
              href={`/truyen/${novel.slug}/${prevChapter.number}`}
              className="inline-flex items-center gap-1.5 rounded-md border border-hairline bg-elevated px-4 py-2.5 text-xs font-medium text-ink transition-colors hover:bg-surface"
            >
              <ChevronLeft className="h-4 w-4" />
              <span>Chương trước</span>
            </Link>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-md border border-hairline/50 px-4 py-2.5 text-xs text-muted/50">
              <ChevronLeft className="h-4 w-4" />
              <span>Chương đầu</span>
            </span>
          )}

          <button
            type="button"
            onClick={() => setTocOpen(true)}
            className="rounded-md border border-hairline px-3.5 py-2.5 text-xs text-muted transition-colors hover:bg-surface hover:text-ink cursor-pointer"
          >
            Mục lục
          </button>

          {nextChapter ? (
            <Link
              href={`/truyen/${novel.slug}/${nextChapter.number}`}
              className="inline-flex items-center gap-1.5 rounded-md bg-accent px-4 py-2.5 text-xs font-medium text-accent-contrast transition-opacity hover:opacity-85"
            >
              <span>Chương sau</span>
              <ChevronRight className="h-4 w-4" />
            </Link>
          ) : (
            <Link
              href={`/truyen/${novel.slug}`}
              className="inline-flex items-center gap-1.5 rounded-md border border-hairline px-4 py-2.5 text-xs text-ink transition-colors hover:bg-surface"
            >
              <span>Hết truyện</span>
            </Link>
          )}
        </nav>

        <p className="mt-6 text-center text-[11px] text-muted">
          Mẹo: Dùng phím mũi tên <kbd className="font-mono">←</kbd>{" "}
          <kbd className="font-mono">→</kbd> để chuyển chương nhanh.
        </p>
      </main>
    </div>
  );
}

