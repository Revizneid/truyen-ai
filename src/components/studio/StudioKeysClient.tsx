"use client";

import { KeyPoolSection } from "@/components/admin/KeyPoolSection";
import { StudioCapacityCard } from "@/components/studio/StudioCapacityCard";
import { StudioFeedbackStatsCard } from "@/components/studio/StudioFeedbackStatsCard";
import { useStudioToast } from "@/components/studio/StudioToastProvider";

export function StudioKeysClient({ dbConnected }: { dbConnected: boolean }) {
  const { showNotice } = useStudioToast();

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
      <div className="mb-4">
        <h1 className="font-serif text-xl font-semibold text-ink">
          API Keys & Thống kê Quota Studio
        </h1>
        <p className="mt-0.5 text-xs text-muted">
          Quản lý Gemini Key Pool đa tài khoản và theo dõi sản lượng / token 14 ngày gần nhất.
        </p>
      </div>
      <StudioCapacityCard dbConnected={dbConnected} onNotice={showNotice} />
      <StudioFeedbackStatsCard dbConnected={dbConnected} onNotice={showNotice} />
      <KeyPoolSection dbConnected={dbConnected} onNotice={showNotice} />
    </div>
  );
}

