import { Suspense } from "react";
import { StudioRegressionClient } from "@/components/studio/StudioRegressionClient";
import { loadStudioKeysPageData } from "@/lib/studio-server";

async function RegressionContent() {
  const { dbConnected } = await loadStudioKeysPageData();
  return <StudioRegressionClient dbConnected={dbConnected} />;
}

export default function StudioRegressionPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto w-full max-w-6xl px-4 py-12 text-center text-xs text-muted">
          Đang tải Bộ Vàng Hồi quy...
        </div>
      }
    >
      <RegressionContent />
    </Suspense>
  );
}

