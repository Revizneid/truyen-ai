"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  ArrowLeft,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Columns2,
  ScrollText,
} from "lucide-react";
import { MangaBubbleOverlay } from "@/components/studio/MangaBubbleOverlay";
import type {
  MangaConfig,
  MangaEpisode,
  MangaPanel,
  MangaReadingFormat,
} from "@/types/manga";

export function MangaReaderClient({
  novelSlug,
  novelTitle,
  episode,
  panels,
  config,
  visibleEpisodes,
}: {
  novelSlug: string;
  novelTitle: string;
  episode: MangaEpisode;
  panels: MangaPanel[];
  config: MangaConfig;
  visibleEpisodes: MangaEpisode[];
}) {
  const router = useRouter();
  const [readingFormat, setReadingFormat] = useState<MangaReadingFormat>(
    config.readingFormat
  );
  const [pageIndex, setPageIndex] = useState(0);

  const currentIdx = visibleEpisodes.findIndex(
    (e) => e.episodeNumber === episode.episodeNumber
  );
  const prevEp = currentIdx > 0 ? visibleEpisodes[currentIdx - 1] : null;
  const nextEp =
    currentIdx >= 0 && currentIdx < visibleEpisodes.length - 1
      ? visibleEpisodes[currentIdx + 1]
      : null;

  useEffect(() => {
    if (readingFormat !== "manga_page") return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") {
        setPageIndex((p) => Math.min(panels.length - 1, p + 1));
      } else if (e.key === "ArrowLeft") {
        setPageIndex((p) => Math.max(0, p - 1));
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [readingFormat, panels.length]);

  const activePanel = panels[pageIndex] ?? panels[0];

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-6 sm:px-6">
      {/* Top Navigation */}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-hairline pb-4">
        <div className="min-w-0">
          <Link
            href={`/truyen/${encodeURIComponent(novelSlug)}`}
            className="inline-flex items-center gap-1.5 text-xs text-muted hover:text-ink"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>{novelTitle}</span>
          </Link>
          <h1 className="mt-1 font-serif text-xl font-semibold text-ink">
            Manga Tập {episode.episodeNumber}: {episode.title}
          </h1>
          <p className="text-[11px] text-muted">
            Chuyển thể từ Chương {episode.sourceChapterFrom}
            {episode.sourceChapterTo > episode.sourceChapterFrom
              ? `–${episode.sourceChapterTo}`
              : ""}{" "}
            • {panels.length} khung tranh
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={`/truyen/${encodeURIComponent(novelSlug)}/${episode.sourceChapterFrom}`}
            className="inline-flex items-center gap-1.5 rounded-md border border-hairline bg-elevated px-3 py-1.5 text-xs font-medium text-ink hover:bg-surface"
          >
            <BookOpen className="h-3.5 w-3.5" />
            <span>Đọc bản Truyện chữ</span>
          </Link>

          <div className="inline-flex rounded-md border border-hairline bg-page p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setReadingFormat("webtoon_scroll")}
              className={`inline-flex items-center gap-1 rounded px-2.5 py-1 font-medium ${
                readingFormat === "webtoon_scroll"
                  ? "bg-accent text-accent-contrast"
                  : "text-muted hover:text-ink"
              }`}
            >
              <ScrollText className="h-3.5 w-3.5" />
              <span>Cuộn dọc</span>
            </button>
            <button
              type="button"
              onClick={() => setReadingFormat("manga_page")}
              className={`inline-flex items-center gap-1 rounded px-2.5 py-1 font-medium ${
                readingFormat === "manga_page"
                  ? "bg-accent text-accent-contrast"
                  : "text-muted hover:text-ink"
              }`}
            >
              <Columns2 className="h-3.5 w-3.5" />
              <span>Theo trang</span>
            </button>
          </div>
        </div>
      </div>

      {/* Panels Display */}
      {panels.length === 0 ? (
        <div className="rounded-lg border border-dashed border-hairline p-10 text-center text-xs text-muted">
          Tập Manga này chưa có khung tranh nào.
        </div>
      ) : readingFormat === "webtoon_scroll" ? (
        <div className="space-y-4">
          {panels.map((panel) => (
            <div key={panel.id} className="mx-auto max-w-xl">
              <MangaBubbleOverlay
                imageUrl={panel.imageUrl}
                aspectRatio={panel.aspectRatio}
                bubbles={panel.bubblesJson}
                editable={false}
              />
            </div>
          ))}
        </div>
      ) : (
        <div className="space-y-4">
          {activePanel && (
            <div className="mx-auto max-w-xl">
              <MangaBubbleOverlay
                imageUrl={activePanel.imageUrl}
                aspectRatio={activePanel.aspectRatio}
                bubbles={activePanel.bubblesJson}
                editable={false}
              />
            </div>
          )}

          <div className="flex items-center justify-center gap-3 text-xs">
            <button
              type="button"
              onClick={() => setPageIndex((p) => Math.max(0, p - 1))}
              disabled={pageIndex === 0}
              className="inline-flex items-center gap-1 rounded border border-hairline bg-elevated px-3 py-1.5 font-medium text-ink disabled:opacity-40"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              <span>Trang trước</span>
            </button>
            <span className="font-mono text-muted">
              {pageIndex + 1} / {panels.length}
            </span>
            <button
              type="button"
              onClick={() =>
                setPageIndex((p) => Math.min(panels.length - 1, p + 1))
              }
              disabled={pageIndex >= panels.length - 1}
              className="inline-flex items-center gap-1 rounded border border-hairline bg-elevated px-3 py-1.5 font-medium text-ink disabled:opacity-40"
            >
              <span>Trang sau</span>
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Episode Footer Navigation */}
      <div className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-hairline pt-5 text-xs">
        <div>
          {prevEp ? (
            <Link
              href={`/truyen/${encodeURIComponent(novelSlug)}/manga/${prevEp.episodeNumber}`}
              className="inline-flex items-center gap-1.5 rounded-md border border-hairline bg-elevated px-3.5 py-2 font-medium text-ink hover:bg-surface"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              <span>Tập {prevEp.episodeNumber}</span>
            </Link>
          ) : (
            <span />
          )}
        </div>

        <select
          value={episode.episodeNumber}
          onChange={(e) =>
            router.push(
              `/truyen/${encodeURIComponent(novelSlug)}/manga/${e.target.value}`
            )
          }
          className="rounded-md border border-hairline bg-page px-3 py-2 text-xs text-ink"
        >
          {visibleEpisodes.map((ep) => (
            <option key={ep.id} value={ep.episodeNumber}>
              Tập {ep.episodeNumber}: {ep.title}
            </option>
          ))}
        </select>

        <div>
          {nextEp ? (
            <Link
              href={`/truyen/${encodeURIComponent(novelSlug)}/manga/${nextEp.episodeNumber}`}
              className="inline-flex items-center gap-1.5 rounded-md bg-accent px-3.5 py-2 font-medium text-accent-contrast hover:opacity-90"
            >
              <span>Tập {nextEp.episodeNumber}</span>
              <ChevronRight className="h-3.5 w-3.5" />
            </Link>
          ) : (
            <span />
          )}
        </div>
      </div>
    </div>
  );
}

