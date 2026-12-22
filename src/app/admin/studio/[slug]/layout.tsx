import { Suspense, type ReactNode } from "react";
import { StudioNovelTabs } from "@/components/studio/StudioNovelTabs";
import { loadStudioShellNovels } from "@/lib/studio-server";

async function StudioSlugHeader({
  params,
  children,
}: {
  params: Promise<{ slug: string }>;
  children: ReactNode;
}) {
  const [{ novels }, { slug }] = await Promise.all([
    loadStudioShellNovels(),
    params,
  ]);
  const decodedSlug = decodeURIComponent(slug);

  return (
    <>
      <StudioNovelTabs currentSlug={decodedSlug} novels={novels} />
      {children}
    </>
  );
}

export default function StudioNovelLayout({
  params,
  children,
}: {
  params: Promise<{ slug: string }>;
  children: ReactNode;
}) {
  return (
    <Suspense
      fallback={
        <div className="mx-auto w-full max-w-6xl px-4 py-12 text-center text-xs text-muted">
          Đang tải không gian dự án...
        </div>
      }
    >
      <StudioSlugHeader params={params}>{children}</StudioSlugHeader>
    </Suspense>
  );
}

