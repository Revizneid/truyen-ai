import type { Metadata } from "next";
import { NOVELS } from "@/data/novels";
import { getNovelBySlug } from "@/lib/novels";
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
  const novel = getNovelBySlug(NOVELS, slug);
  if (!novel) {
    return { title: "Chi tiết truyện" };
  }
  return {
    title: novel.title,
    description: novel.synopsis,
  };
}

export default async function NovelDetailPage({
  params,
}: PageProps<"/truyen/[slug]">) {
  const { slug } = await params;
  const novel = getNovelBySlug(NOVELS, slug);

  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader />
      <main className="flex-1">
        <NovelDetailClient slug={slug} initialNovel={novel} />
      </main>
      <SiteFooter />
    </div>
  );
}

