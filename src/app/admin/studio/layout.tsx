import { Suspense, type ReactNode } from "react";
import type { Metadata } from "next";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { StudioShellHeader } from "@/components/studio/StudioShellHeader";
import { StudioToastProvider } from "@/components/studio/StudioToastProvider";
import { isDatabaseConfigured } from "@/lib/db";
import { getGlobalQaPendingCountDb } from "@/lib/factory-repo";
import { requireAdminSession } from "@/lib/studio-server";

export const metadata: Metadata = {
  title: "Mộc Văn Studio",
  description: "Trung tâm điều phối và sản xuất truyện AI cho Mộc Văn.",
};

async function StudioLayoutShell({ children }: { children: ReactNode }) {
  await requireAdminSession();
  const dbConnected = isDatabaseConfigured();
  const qaPendingTotal = dbConnected
    ? await getGlobalQaPendingCountDb().catch(() => 0)
    : 0;
  return (
    <StudioToastProvider>
      <StudioShellHeader dbConnected={dbConnected} qaPendingTotal={qaPendingTotal} />
      {children}
    </StudioToastProvider>
  );
}

export default function StudioRootLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col">
      <Suspense fallback={<div className="h-[57px] border-b border-hairline bg-page" />}>
        <SiteHeader />
      </Suspense>
      <main className="flex-1">
        <Suspense
          fallback={
            <div className="mx-auto w-full max-w-6xl px-4 py-16 text-center text-xs text-muted">
              Đang tải Mộc Văn Studio...
            </div>
          }
        >
          <StudioLayoutShell>{children}</StudioLayoutShell>
        </Suspense>
      </main>
      <SiteFooter />
    </div>
  );
}
