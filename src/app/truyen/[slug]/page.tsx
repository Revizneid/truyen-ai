import { Suspense } from "react";
import type { Metadata } from "next";
import { connection } from "next/server";
import { NOVELS } from "@/data/novels";
import { listPublishedMangaEpisodesDb } from "@/lib/manga-repo";
import { getNovelFromStore } from "@/lib/novel-repo";
import { SiteHeader } from "@/components/SiteHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { NovelDetailClient } from "@/components/NovelDetailClient";

export function generateStaticParams() {
  return NOVELS.map((novel) => ({ slug: novel.slug }));
}

export async function generateMetadata({
  params,
}: PageProps<"/truyen/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const novel = NOVELS.find((item) => item.slug === slug);
  if (!novel) return { title: "Chi tiết truyện" };
  return { title: novel.title, description: novel.synopsis };
}

async function NovelDetailContent({ slug }: { slug: string }) {
  await connection();
  const [{ novel, dbConnected }, mangaEpisodes] = await Promise.all([
    getNovelFromStore(slug),
    listPublishedMangaEpisodesDb(slug).catch(() => []),
  ]);
  return (
    <NovelDetailClient
      slug={slug}
      initialNovel={novel}
      dbConnected={dbConnected}
      mangaEpisodes={mangaEpisodes}
    />
  );
}

export default async function NovelDetailPage({
  params,
}: PageProps<"/truyen/[slug]">) {
  const { slug } = await params;

  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader />
      <main className="flex-1">
        <Suspense
          fallback={
            <div className="mx-auto w-full max-w-3xl px-4 py-16 text-center text-xs text-muted">
              Đang tải thông tin truyện...
            </div>
          }
        >
          <NovelDetailContent slug={slug} />
        </Suspense>
      </main>
      <SiteFooter />
    </div>
  );
}
