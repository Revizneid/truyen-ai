import { Suspense } from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { SiteHeader } from "@/components/SiteHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { AdminClient } from "@/components/AdminClient";
import { isAdminAuthenticated, isAdminAuthEnabled } from "@/lib/auth";
import { listAllNovelsMetaFromStore } from "@/lib/novel-repo";

export const metadata: Metadata = {
  title: "Quản trị truyện",
  description: "Trang quản lý truyện và chương cho Mộc Văn.",
};

async function AdminContent({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  await connection();
  const authEnabled = isAdminAuthEnabled();
  const authenticated = await isAdminAuthenticated();

  if (authEnabled && !authenticated) {
    redirect("/admin/login");
  }

  const { tab } = await searchParams;
  if (tab === "factory") {
    redirect("/admin/studio");
  }

  const { novels, genres, dbConnected } = await listAllNovelsMetaFromStore();

  return (
    <AdminClient
      initialNovels={novels}
      initialGenres={genres}
      dbConnected={dbConnected}
      authEnabled={authEnabled}
    />
  );
}

export default function AdminPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader />
      <main className="flex-1">
        <Suspense
          fallback={
            <div className="mx-auto w-full max-w-4xl px-4 py-16 text-center text-xs text-muted">
              Đang tải trang quản trị...
            </div>
          }
        >
          <AdminContent searchParams={searchParams} />
        </Suspense>
      </main>
      <SiteFooter />
    </div>
  );
}
