"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  ProjectWizardModal,
  StudioPlannerSection,
} from "@/components/admin/StudioPlannerSection";
import { useStudioToast } from "@/components/studio/StudioToastProvider";
import type {
  FactoryProductionMode,
  FactoryProvider,
  Novel,
} from "@/types/novel";

export function StudioPlanWorkspace({
  novel,
  genres,
  plannedChapters,
  preferredProvider,
  productionMode,
  dbConnected,
}: {
  novel: Novel;
  genres: string[];
  plannedChapters: number;
  preferredProvider: FactoryProvider;
  productionMode: FactoryProductionMode;
  dbConnected: boolean;
}) {
  const router = useRouter();
  const { showNotice } = useStudioToast();
  const [wizardOpen, setWizardOpen] = useState(false);

  const latestChapterNumber = novel.chapters.reduce(
    (max, ch) => Math.max(max, ch.number),
    0
  );

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
      <StudioPlannerSection
        novelSlug={novel.slug}
        novelTitle={novel.title}
        novelStatus={novel.status}
        latestChapterNumber={latestChapterNumber}
        plannedChapters={plannedChapters}
        preferredProvider={preferredProvider}
        dbConnected={dbConnected}
        onNotice={showNotice}
        onOpenWizard={() => setWizardOpen(true)}
        onNovelStatusChange={() => {
          router.refresh();
        }}
      />

      <ProjectWizardModal
        open={wizardOpen}
        genres={genres}
        defaultProvider={preferredProvider}
        defaultProductionMode={productionMode}
        onClose={() => setWizardOpen(false)}
        onNotice={showNotice}
        onCreated={(created) => {
          router.push(`/admin/studio/${encodeURIComponent(created.slug)}/plan`);
          router.refresh();
        }}
      />
    </div>
  );
}

