import { Suspense } from "react";
import type { Metadata } from "next";
import { connection } from "next/server";
import { notFound } from "next/navigation";
import { NOVELS } from "@/data/novels";
import { getChapter, isChapterVisible } from "@/lib/novels";
import { getNovelFromStore } from "@/lib/novel-repo";
import { ChapterReaderClient } from "@/components/ChapterReaderClient";

export function generateStaticParams() {
  return NOVELS.flatMap((novel) =>
    novel.chapters.map((ch) => ({
      slug: novel.slug,
      chapter: String(ch.number),
    }))
  );
}

export async function generateMetadata({
  params,
}: PageProps<"/truyen/[slug]/[chapter]">): Promise<Metadata> {
  const { slug, chapter: chapterParam } = await params;
  const novel = NOVELS.find((item) => item.slug === slug);
  const chapterNumber = Number(chapterParam);
  const chapter = novel ? getChapter(novel, chapterNumber) : undefined;

  if (!novel || !chapter) return { title: "Đọc truyện" };
  return {
    title: `Chương ${chapter.number}: ${chapter.title} — ${novel.title}`,
    description: chapter.content[0]?.slice(0, 150),
  };
}

async function ReaderContent({
  slug,
  chapterNumber,
}: {
  slug: string;
  chapterNumber: number;
}) {
  await connection();
  const { novel, dbConnected } = await getNovelFromStore(slug);
  if (!novel) { notFound(); return null; }
  const chapter = getChapter(novel, chapterNumber);
  if (!chapter || !isChapterVisible(chapter)) { notFound(); return null; }
  return (
    <ChapterReaderClient
      slug={slug}
      chapterNumber={chapterNumber}
      initialNovel={novel}
      dbConnected={dbConnected}
    />
  );
}

export default async function ChapterReaderPage({
  params,
}: PageProps<"/truyen/[slug]/[chapter]">) {
  const { slug, chapter: chapterParam } = await params;
  const chapterNumber = Number(chapterParam);

  await connection();
  const { novel } = await getNovelFromStore(slug);
  const chapter = novel ? getChapter(novel, chapterNumber) : undefined;
  if (!novel || !chapter || !isChapterVisible(chapter)) {
    notFound();
  }

  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-page text-ink flex items-center justify-center text-xs text-muted">
          Đang tải nội dung chương...
        </div>
      }
    >
      <ReaderContent
        slug={slug}
        chapterNumber={Number.isInteger(chapterNumber) ? chapterNumber : 1}
      />
    </Suspense>
  );
}

export const instant = false;
