import { Suspense } from "react";
import { StudioKeysClient } from "@/components/studio/StudioKeysClient";
import { loadStudioKeysPageData } from "@/lib/studio-server";

async function StudioKeysContent() {
  const { dbConnected } = await loadStudioKeysPageData();
  return <StudioKeysClient dbConnected={dbConnected} />;
}

export default function StudioKeysPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto w-full max-w-6xl px-4 py-12 text-center text-xs text-muted">
          Đang tải quản lý API Keys...
        </div>
      }
    >
      <StudioKeysContent />
    </Suspense>
  );
}

