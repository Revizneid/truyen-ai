"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Columns3, ListChecks } from "lucide-react";
import {
  ProjectWizardModal,
  StudioPlannerSection,
} from "@/components/admin/StudioPlannerSection";
import { StudioChapterKanban } from "@/components/studio/StudioChapterKanban";
import { useStudioToast } from "@/components/studio/StudioToastProvider";
import type {
  ChapterBlueprint,
  FactoryJob,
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
  initialBlueprints = [],
  initialJobs = [],
  dbConnected,
}: {
  novel: Novel;
  genres: string[];
  plannedChapters: number;
  preferredProvider: FactoryProvider;
  productionMode: FactoryProductionMode;
  initialBlueprints?: ChapterBlueprint[];
  initialJobs?: FactoryJob[];
  dbConnected: boolean;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { showNotice } = useStudioToast();
  const [wizardOpen, setWizardOpen] = useState(false);
  const [view, setView] = useState<"beats" | "kanban">(() =>
    searchParams.get("view") === "kanban" ? "kanban" : "beats"
  );

  const handleViewChange = (next: "beats" | "kanban") => {
    setView(next);
    const params = new URLSearchParams(window.location.search);
    if (next === "beats") params.delete("view");
    else params.set("view", "kanban");
    const qs = params.toString();
    const base = `/admin/studio/${encodeURIComponent(novel.slug)}/plan`;
    window.history.replaceState(null, "", qs ? `${base}?${qs}` : base);
  };

  const latestChapterNumber = novel.chapters.reduce(
    (max, ch) => Math.max(max, ch.number),
    0
  );

  return (
    <div className="mx-auto max-w-6xl space-y-4 px-4 py-6 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex overflow-hidden rounded-md border border-hairline bg-page text-xs">
          <button
            type="button"
            onClick={() => handleViewChange("beats")}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 font-medium cursor-pointer ${
              view === "beats"
                ? "bg-accent text-accent-contrast"
                : "text-muted hover:text-ink"
            }`}
          >
            <ListChecks className="h-3.5 w-3.5" />
            <span>Danh sách Beat Sheet</span>
          </button>
          <button
            type="button"
            onClick={() => handleViewChange("kanban")}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 font-medium cursor-pointer ${
              view === "kanban"
                ? "bg-accent text-accent-contrast"
                : "text-muted hover:text-ink"
            }`}
          >
            <Columns3 className="h-3.5 w-3.5" />
            <span>Kanban tiến độ</span>
          </button>
        </div>
      </div>

      {view === "kanban" ? (
        <StudioChapterKanban
          novelSlug={novel.slug}
          chapters={novel.chapters}
          blueprints={initialBlueprints}
          jobs={initialJobs}
        />
      ) : (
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
      )}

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
