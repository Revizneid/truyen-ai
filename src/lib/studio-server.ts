import { redirect } from "next/navigation";
import { connection } from "next/server";
import { isAdminAuthenticated, isAdminAuthEnabled } from "./auth.ts";
import { ensureSchema, getSql, isDatabaseConfigured } from "./db.ts";
import {
  getFactoryDraftContextDb,
  getFactoryOverviewFromStore,
  getFactoryScheduleDb,
} from "./factory-repo.ts";
import { listStudioPlansDb } from "./studio-repo.ts";
import {
  buildDefaultMangaConfig,
  getMangaEpisodeWithPanelsDb,
  loadMangaWorkspaceDataDb,
} from "./manga-repo.ts";
import { getNovelFromStore } from "./novel-repo.ts";
import { mediaStorage } from "./media-storage.ts";
import { getCloudProviderStatusAsync } from "./llm-provider.ts";
import { listAllNovelsMetaFromStore } from "./novel-repo.ts";
import { assertAdminPageAccess } from "./studio-auth.ts";
import { buildStudioMapData } from "./studio-map.ts";
import type { ChapterBlueprintRow, StoryArcRow } from "./studio.ts";
import { mapChapterBlueprintRow, mapStoryArcRow } from "./studio.ts";
import type { ChapterBlueprint, Novel, StoryArc } from "../types/novel.ts";

export { assertAdminPageAccess };

/**
 * Enforces dynamic request evaluation and server-side admin authentication before reading Studio data.
 */
export async function requireAdminSession(): Promise<{ authEnabled: boolean }> {
  await connection();
  return assertAdminPageAccess({
    isAuthEnabled: isAdminAuthEnabled,
    isAuthenticated: isAdminAuthenticated,
    onRedirect: (path) => redirect(path),
  });
}

async function listAllArcsAndBlueprintsForMap(): Promise<{
  arcs: StoryArc[];
  blueprints: ChapterBlueprint[];
}> {
  if (!isDatabaseConfigured()) return { arcs: [], blueprints: [] };
  await ensureSchema();
  const sql = getSql();
  const [arcRows, bpRows] = await Promise.all([
    sql<StoryArcRow[]>`
      SELECT id, novel_slug, arc_index, title, start_chapter, end_chapter,
             goal, key_conflicts, resolution_target, status, created_at, updated_at
      FROM story_arcs
      ORDER BY arc_index ASC
    `,
    sql<ChapterBlueprintRow[]>`
      SELECT id, novel_slug, chapter_number, arc_id, working_title, scene_beats,
             must_include_hooks, continuity_notes, writing_mode, pinned_context_ids, excluded_context_ids,
             status, created_at, updated_at
      FROM chapter_blueprints
      ORDER BY chapter_number ASC
    `,
  ]);
  return {
    arcs: arcRows.map(mapStoryArcRow),
    blueprints: bpRows.map(mapChapterBlueprintRow),
  };
}

async function listAllScheduledSlotsForMap(): Promise<
  Array<{ novelSlug: string; publishAt: string }>
> {
  if (!isDatabaseConfigured()) return [];
  await ensureSchema();
  const sql = getSql();
  const [chapterSlots, jobSlots] = await Promise.all([
    sql<Array<{ novel_slug: string; publish_at: string }>>`
      SELECT novel_slug, publish_at
      FROM chapters
      WHERE publish_at IS NOT NULL
    `,
    sql<Array<{ novel_slug: string; scheduled_publish_at: string }>>`
      SELECT novel_slug, scheduled_publish_at
      FROM factory_jobs
      WHERE scheduled_publish_at IS NOT NULL
        AND status IN ('pending', 'running', 'qa_review')
    `,
  ]);
  return [
    ...chapterSlots.map((r) => ({ novelSlug: r.novel_slug, publishAt: r.publish_at })),
    ...jobSlots.map((r) => ({ novelSlug: r.novel_slug, publishAt: r.scheduled_publish_at })),
  ];
}

export async function loadStudioMapPageData() {
  await requireAdminSession();

  const [catalog, overview, planner, scheduleSlots, cloudStatus] = await Promise.all([
    listAllNovelsMetaFromStore(),
    getFactoryOverviewFromStore({ jobLimit: 100 }),
    listAllArcsAndBlueprintsForMap(),
    listAllScheduledSlotsForMap().catch(() => []),
    getCloudProviderStatusAsync().catch(() => null),
  ]);

  const mapData = buildStudioMapData({
    novels: catalog.novels,
    bibles: overview.bibles,
    pipelines: overview.pipelines,
    jobs: overview.jobs,
    summaries: overview.summaries,
    arcs: planner.arcs,
    blueprints: planner.blueprints,
    scheduleSlots,
  });

  return {
    dbConnected: catalog.dbConnected && overview.dbConnected,
    genres: catalog.genres,
    novels: catalog.novels,
    cloudStatus,
    ...mapData,
  };
}

export async function loadStudioShellNovels(): Promise<{
  novels: Novel[];
  dbConnected: boolean;
}> {
  await requireAdminSession();
  const { novels, dbConnected } = await listAllNovelsMetaFromStore();
  return { novels, dbConnected };
}

export async function loadStudioNovelWorkspaceData(slug: string) {
  await requireAdminSession();

  const [catalog, overview, planner, cloudStatus] = await Promise.all([
    listAllNovelsMetaFromStore(),
    getFactoryOverviewFromStore({ novelSlug: slug, jobLimit: 80 }),
    listStudioPlansDb(slug).catch(() => ({ arcs: [], blueprints: [] })),
    getCloudProviderStatusAsync().catch(() => null),
  ]);

  const novel = catalog.novels.find((n) => n.slug === slug) ?? null;
  if (!novel) {
    return null;
  }

  const bible = overview.bibles.find((b) => b.novelSlug === slug) ?? null;
  const pipeline = overview.pipelines.find((p) => p.novelSlug === slug) ?? null;
  const jobs = overview.jobs.filter((j) => j.novelSlug === slug);
  const summaries = overview.summaries.filter((s) => s.novelSlug === slug);

  return {
    dbConnected: catalog.dbConnected && overview.dbConnected,
    genres: catalog.genres,
    novel,
    allNovels: catalog.novels,
    bible,
    pipeline,
    jobs,
    summaries,
    arcs: planner.arcs,
    blueprints: planner.blueprints,
    cloudStatus,
  };
}

export async function loadStudioQueueSchedule(slug: string, days = 14) {
  await requireAdminSession();
  const schedule = await getFactoryScheduleDb(slug, new Date(), days).catch(() => null);
  return schedule ? schedule.days : [];
}

export async function loadStudioKeysPageData() {
  await requireAdminSession();
  return {
    dbConnected: isDatabaseConfigured(),
  };
}

export async function loadStudioWorkbenchData(slug: string, jobId: number) {
  await requireAdminSession();
  if (!Number.isInteger(jobId) || jobId <= 0) return null;

  const [ctx, overview] = await Promise.all([
    getFactoryDraftContextDb(jobId),
    getFactoryOverviewFromStore({ novelSlug: slug, jobLimit: 20 }),
  ]);

  if (!ctx || ctx.context.novelSlug !== slug) {
    return null;
  }

  const pipeline = overview.pipelines.find((p) => p.novelSlug === slug) ?? null;
  const recentSummaries = overview.summaries
    .filter(
      (s) =>
        s.novelSlug === slug &&
        s.chapterNumber < ctx.context.targetChapter
    )
    .slice(-5);

  return {
    dbConnected: isDatabaseConfigured() && overview.dbConnected,
    draft: ctx.draft,
    context: ctx.context,
    provider: pipeline?.provider ?? ("gemini" as const),
    recentSummaries,
  };
}

export async function loadStudioMangaWorkspaceData(slug: string) {
  await requireAdminSession();

  const [catalog, overview, mangaData] = await Promise.all([
    listAllNovelsMetaFromStore(),
    getFactoryOverviewFromStore({ novelSlug: slug, jobLimit: 1 }),
    loadMangaWorkspaceDataDb(slug).catch(() => null),
  ]);

  const novel = catalog.novels.find((n) => n.slug === slug) ?? null;
  if (!novel) {
    return null;
  }

  const bible = overview.bibles.find((b) => b.novelSlug === slug) ?? null;
  const storageHealth = mediaStorage.getHealth();

  return {
    dbConnected: catalog.dbConnected && overview.dbConnected,
    novel,
    structuredEntityCount: bible?.structuredEntities?.length ?? 0,
    mangaConfig: mangaData?.config ?? null,
    characterSheets: mangaData?.characterSheets ?? [],
    episodes: mangaData?.episodes ?? [],
    storageHealth,
  };
}

export async function loadStudioMangaEpisodeData(
  slug: string,
  episodeId: number
) {
  await requireAdminSession();
  if (!Number.isInteger(episodeId) || episodeId <= 0) return null;

  const [novelRes, episodeData, mangaData] = await Promise.all([
    getNovelFromStore(slug),
    getMangaEpisodeWithPanelsDb(episodeId, slug),
    loadMangaWorkspaceDataDb(slug).catch(() => null),
  ]);

  const novel = novelRes.novel;
  if (!novel || !episodeData) {
    return null;
  }

  const sourceChapters = novel.chapters.filter(
    (ch) =>
      ch.number >= episodeData.episode.sourceChapterFrom &&
      ch.number <= episodeData.episode.sourceChapterTo
  );

  return {
    dbConnected: novelRes.dbConnected,
    novelTitle: novel.title,
    novelSlug: novel.slug,
    episode: episodeData.episode,
    panels: episodeData.panels,
    sourceChapters,
    characterSheets: mangaData?.characterSheets ?? [],
    mangaConfig: mangaData?.config ?? buildDefaultMangaConfig(slug),
  };
}
