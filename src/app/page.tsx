import { Suspense } from "react";
import { connection } from "next/server";
import { SiteHeader } from "@/components/SiteHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { NovelCatalog } from "@/components/NovelCatalog";
import { listAllNovelsFromStore } from "@/lib/novel-repo";

async function CatalogContent() {
  await connection();
  const { novels, genres, dbConnected } = await listAllNovelsFromStore();
  return <NovelCatalog novels={novels} genres={genres} dbConnected={dbConnected} />;
}

export default function HomePage() {
  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader />
      <main className="flex-1">
        <Suspense
          fallback={
            <div className="mx-auto w-full max-w-4xl px-4 py-16 text-center text-xs text-muted">
              Đang tải thư viện...
            </div>
          }
        >
          <CatalogContent />
        </Suspense>
      </main>
      <SiteFooter />
    </div>
  );
}
