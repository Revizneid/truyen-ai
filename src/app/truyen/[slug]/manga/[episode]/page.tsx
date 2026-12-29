import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { MangaReaderClient } from "@/components/MangaReaderClient";
import { getPublishedMangaEpisodeWithPanelsDb } from "@/lib/manga-repo";
import { getNovelFromStore } from "@/lib/novel-repo";

export async function generateMetadata({
  params,
}: PageProps<"/truyen/[slug]/manga/[episode]">): Promise<Metadata> {
  const { slug, episode } = await params;
  return {
    title: `Manga Tập ${episode} — ${slug}`,
  };
}

async function MangaReaderContent({
  params,
}: {
  params: Promise<{ slug: string; episode: string }>;
}) {
  await connection();
  const { slug, episode } = await params;
  const decodedSlug = decodeURIComponent(slug);
  const episodeNumber = Number(episode);

  if (!Number.isInteger(episodeNumber) || episodeNumber <= 0) {
    notFound();
  }

  const [{ novel }, data] = await Promise.all([
    getNovelFromStore(decodedSlug),
    getPublishedMangaEpisodeWithPanelsDb(decodedSlug, episodeNumber),
  ]);

  if (!novel || !data) {
    notFound();
  }

  return (
    <MangaReaderClient
      novelSlug={novel.slug}
      novelTitle={novel.title}
      episode={data.episode}
      panels={data.panels}
      config={data.config}
      visibleEpisodes={data.visibleEpisodes}
    />
  );
}

export default function PublicMangaReaderPage({
  params,
}: PageProps<"/truyen/[slug]/manga/[episode]">) {
  return (
    <div className="flex min-h-screen flex-col">
      <Suspense fallback={null}>
        <SiteHeader />
      </Suspense>
      <main className="flex-1">
        <Suspense
          fallback={
            <div className="mx-auto w-full max-w-3xl px-4 py-16 text-center text-xs text-muted">
              Đang tải tập Manga...
            </div>
          }
        >
          <MangaReaderContent params={params} />
        </Suspense>
      </main>
      <SiteFooter />
    </div>
  );
}
