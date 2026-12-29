import { Suspense } from "react";
import { StudioCorpusClient } from "@/components/studio/StudioCorpusClient";
import { listReferenceCorpusDb } from "@/lib/reference-repo";
import { loadStudioKeysPageData } from "@/lib/studio-server";

async function CorpusContent() {
  const { dbConnected } = await loadStudioKeysPageData();
  const initialData = await listReferenceCorpusDb();
  return (
    <StudioCorpusClient
      dbConnected={dbConnected}
      initialWorks={initialData.works}
      initialPatterns={initialData.patterns}
    />
  );
}

export default function StudioCorpusPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto w-full max-w-6xl px-4 py-12 text-center text-xs text-muted">
          Đang tải Kho mẫu Cấu trúc...
        </div>
      }
    >
      <CorpusContent />
    </Suspense>
  );
}

