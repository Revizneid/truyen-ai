import { Suspense } from "react";
import type { Metadata } from "next";
import { connection } from "next/server";
import { SiteHeader } from "@/components/SiteHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { BookshelfClient } from "@/components/BookshelfClient";
import { listAllNovelsFromStore } from "@/lib/novel-repo";

export const metadata: Metadata = {
  title: "Tủ sách",
  description: "Danh sách truyện đang đọc và đã lưu của bạn.",
};

async function BookshelfContent() {
  await connection();
  const { novels, dbConnected } = await listAllNovelsFromStore();
  return <BookshelfClient novels={novels} dbConnected={dbConnected} />;
}

export default function BookshelfPage() {
  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader />
      <main className="flex-1">
        <Suspense
          fallback={
            <div className="mx-auto w-full max-w-3xl px-4 py-16 text-center text-xs text-muted">
              Đang tải tủ sách...
            </div>
          }
        >
          <BookshelfContent />
        </Suspense>
      </main>
      <SiteFooter />
    </div>
  );
}
