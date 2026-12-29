import { Suspense } from "react";
import { notFound } from "next/navigation";
import { StudioMangaWorkspace } from "@/components/studio/StudioMangaWorkspace";
import { loadStudioMangaWorkspaceData } from "@/lib/studio-server";
import { buildDefaultMangaConfig } from "@/lib/manga-repo";

async function MangaContent({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const decoded = decodeURIComponent(slug);
  const data = await loadStudioMangaWorkspaceData(decoded);
  if (!data) notFound();

  return (
    <StudioMangaWorkspace
      novelSlug={data.novel.slug}
      novelTitle={data.novel.title}
      chapters={data.novel.chapters.map((c) => ({
        number: c.number,
        title: c.title,
      }))}
      structuredEntityCount={data.structuredEntityCount}
      initialConfig={data.mangaConfig ?? buildDefaultMangaConfig(data.novel.slug)}
      initialCharacters={data.characterSheets}
      initialEpisodes={data.episodes}
      initialStorageHealth={data.storageHealth}
      dbConnected={data.dbConnected}
    />
  );
}

export default function StudioMangaPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="mx-auto w-full max-w-6xl px-4 py-12 text-center text-xs text-muted">
          Đang tải Manga Studio...
        </div>
      }
    >
      <MangaContent params={params} />
    </Suspense>
  );
}

