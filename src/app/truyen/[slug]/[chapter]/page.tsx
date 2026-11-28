import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { NOVELS } from "@/data/novels";
import {
  getAdjacentChapters,
  getChapter,
  getNovelBySlug,
} from "@/lib/novels";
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
  const novel = getNovelBySlug(NOVELS, slug);
  const chapterNumber = Number(chapterParam);
  const chapter = novel ? getChapter(novel, chapterNumber) : undefined;

  if (!novel || !chapter) {
    return { title: "Không tìm thấy chương" };
  }

  return {
    title: `Chương ${chapter.number}: ${chapter.title} — ${novel.title}`,
    description: chapter.content[0]?.slice(0, 150),
  };
}

export default async function ChapterReaderPage({
  params,
}: PageProps<"/truyen/[slug]/[chapter]">) {
  const { slug, chapter: chapterParam } = await params;
  const novel = getNovelBySlug(NOVELS, slug);
  const chapterNumber = Number(chapterParam);

  if (!novel || !Number.isInteger(chapterNumber)) {
    notFound();
  }

  const chapter = getChapter(novel, chapterNumber);
  if (!chapter) {
    notFound();
  }

  const { prev, next } = getAdjacentChapters(novel, chapterNumber);

  return (
    <ChapterReaderClient
      novel={novel}
      chapter={chapter}
      prevChapter={prev}
      nextChapter={next}
    />
  );
}

