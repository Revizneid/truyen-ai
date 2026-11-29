import { ensureSchema, getSql, isDatabaseConfigured } from "@/lib/db";
import { buildFactoryPrompt, computeScheduledPublishAt } from "@/lib/factory";
import { getNovelFromStore } from "@/lib/novel-repo";
import type {
  ChapterSummary,
  FactoryJob,
  FactoryJobStatus,
  FactoryPipeline,
  FactoryProvider,
  StoryBible,
} from "@/types/novel";

export async function getFactoryOverviewFromStore(): Promise<{
  bibles: StoryBible[];
  pipelines: FactoryPipeline[];
  jobs: FactoryJob[];
  summaries: ChapterSummary[];
  dbConnected: boolean;
}> {
  if (!isDatabaseConfigured()) {
    return {
      bibles: [],
      pipelines: [],
      jobs: [],
      summaries: [],
      dbConnected: false,
    };
  }

  await ensureSchema();
  const sql = getSql();

  const [bibleRows, pipelineRows, jobRows, summaryRows] = await Promise.all([
    sql<
      Array<{
        novel_slug: string;
        world_rules: string;
        characters: string;
        plot_outline: string;
        style_guide: string;
        current_arc: string;
        target_words: number;
        updated_at: Date | string;
      }>
    >`SELECT * FROM story_bibles ORDER BY updated_at DESC`,
    sql<
      Array<{
        novel_slug: string;
        enabled: boolean;
        provider: string;
        chat_url: string;
        auto_publish: boolean;
        publish_interval_hours: number;
        min_words: number;
        max_words: number;
        updated_at: Date | string;
      }>
    >`SELECT * FROM factory_pipelines ORDER BY updated_at DESC`,
    sql<
      Array<{
        id: number;
        novel_slug: string;
        target_chapter: number;
        status: string;
        prompt_used: string;
        qa_score: number | null;
        qa_notes: string | null;
        attempts: number;
        scheduled_publish_at: string | null;
        error_log: string | null;
        created_at: Date | string;
        finished_at: Date | string | null;
      }>
    >`SELECT * FROM factory_jobs ORDER BY id DESC LIMIT 60`,
    sql<
      Array<{
        novel_slug: string;
        chapter_number: number;
        summary: string;
        key_events: string;
        character_states: string;
        created_at: Date | string;
      }>
    >`SELECT * FROM chapter_summaries ORDER BY novel_slug ASC, chapter_number ASC`,
  ]);

  const toIso = (d: Date | string | null | undefined) =>
    d ? (d instanceof Date ? d.toISOString() : String(d)) : "";

  return {
    dbConnected: true,
    bibles: bibleRows.map((r) => ({
      novelSlug: r.novel_slug,
      worldRules: r.world_rules,
      characters: r.characters,
      plotOutline: r.plot_outline,
      styleGuide: r.style_guide,
      currentArc: r.current_arc,
      targetWords: r.target_words,
      updatedAt: toIso(r.updated_at),
    })),
    pipelines: pipelineRows.map((r) => ({
      novelSlug: r.novel_slug,
      enabled: r.enabled,
      provider: (r.provider as FactoryProvider) || "zai-web",
      chatUrl: r.chat_url,
      autoPublish: r.auto_publish,
      publishIntervalHours: r.publish_interval_hours,
      minWords: r.min_words,
      maxWords: r.max_words,
      updatedAt: toIso(r.updated_at),
    })),
    jobs: jobRows.map((r) => ({
      id: r.id,
      novelSlug: r.novel_slug,
      targetChapter: r.target_chapter,
      status: r.status as FactoryJobStatus,
      promptUsed: r.prompt_used,
      qaScore: r.qa_score,
      qaNotes: r.qa_notes,
      attempts: r.attempts,
      scheduledPublishAt: r.scheduled_publish_at,
      errorLog: r.error_log,
      createdAt: toIso(r.created_at),
      finishedAt: r.finished_at ? toIso(r.finished_at) : null,
    })),
    summaries: summaryRows.map((r) => ({
      novelSlug: r.novel_slug,
      chapterNumber: r.chapter_number,
      summary: r.summary,
      keyEvents: r.key_events,
      characterStates: r.character_states,
      createdAt: toIso(r.created_at),
    })),
  };
}

export async function upsertStoryBibleDb(
  bible: Omit<StoryBible, "updatedAt">
): Promise<void> {
  await ensureSchema();
  const sql = getSql();
  await sql`
    INSERT INTO story_bibles (novel_slug, world_rules, characters, plot_outline, style_guide, current_arc, target_words, updated_at)
    VALUES (${bible.novelSlug}, ${bible.worldRules}, ${bible.characters}, ${bible.plotOutline}, ${bible.styleGuide}, ${bible.currentArc}, ${bible.targetWords}, NOW())
    ON CONFLICT (novel_slug) DO UPDATE SET
      world_rules = EXCLUDED.world_rules,
      characters = EXCLUDED.characters,
      plot_outline = EXCLUDED.plot_outline,
      style_guide = EXCLUDED.style_guide,
      current_arc = EXCLUDED.current_arc,
      target_words = EXCLUDED.target_words,
      updated_at = NOW()
  `;
}

export async function upsertFactoryPipelineDb(
  pipeline: Omit<FactoryPipeline, "updatedAt">
): Promise<void> {
  await ensureSchema();
  const sql = getSql();
  await sql`
    INSERT INTO factory_pipelines (novel_slug, enabled, provider, chat_url, auto_publish, publish_interval_hours, min_words, max_words, updated_at)
    VALUES (${pipeline.novelSlug}, ${pipeline.enabled}, ${pipeline.provider}, ${pipeline.chatUrl}, ${pipeline.autoPublish}, ${pipeline.publishIntervalHours}, ${pipeline.minWords}, ${pipeline.maxWords}, NOW())
    ON CONFLICT (novel_slug) DO UPDATE SET
      enabled = EXCLUDED.enabled,
      provider = EXCLUDED.provider,
      chat_url = EXCLUDED.chat_url,
      auto_publish = EXCLUDED.auto_publish,
      publish_interval_hours = EXCLUDED.publish_interval_hours,
      min_words = EXCLUDED.min_words,
      max_words = EXCLUDED.max_words,
      updated_at = NOW()
  `;
}

export async function enqueueFactoryJobsDb(
  slug: string,
  count: number
): Promise<FactoryJob[]> {
  await ensureSchema();
  const sql = getSql();
  const { novel } = await getNovelFromStore(slug);
  if (!novel) {
    throw new Error(`Novel "${slug}" not found`);
  }

  const [{ max_ch }] = await sql<[{ max_ch: number }]>`
    SELECT COALESCE(MAX(number), 0)::int AS max_ch
    FROM chapters
    WHERE novel_slug = ${slug}
  `;
  const [{ max_job }] = await sql<[{ max_job: number }]>`
    SELECT COALESCE(MAX(target_chapter), 0)::int AS max_job
    FROM factory_jobs
    WHERE novel_slug = ${slug} AND status IN ('pending', 'running', 'qa_review')
  `;

  const startChapter = Math.max(Number(max_ch), Number(max_job)) + 1;

  const [bibleRow] = await sql<
    Array<{
      novel_slug: string;
      world_rules: string;
      characters: string;
      plot_outline: string;
      style_guide: string;
      current_arc: string;
      target_words: number;
      updated_at: Date;
    }>
  >`SELECT * FROM story_bibles WHERE novel_slug = ${slug}`;

  const [pipelineRow] = await sql<
    Array<{ publish_interval_hours: number }>
  >`SELECT publish_interval_hours FROM factory_pipelines WHERE novel_slug = ${slug}`;

  const summaryRows = await sql<
    Array<{
      novel_slug: string;
      chapter_number: number;
      summary: string;
      key_events: string;
      character_states: string;
      created_at: Date;
    }>
  >`
    SELECT * FROM chapter_summaries
    WHERE novel_slug = ${slug}
    ORDER BY chapter_number DESC
    LIMIT 5
  `;

  const bible: StoryBible | null = bibleRow
    ? {
        novelSlug: bibleRow.novel_slug,
        worldRules: bibleRow.world_rules,
        characters: bibleRow.characters,
        plotOutline: bibleRow.plot_outline,
        styleGuide: bibleRow.style_guide,
        currentArc: bibleRow.current_arc,
        targetWords: bibleRow.target_words,
        updatedAt: bibleRow.updated_at.toISOString(),
      }
    : null;

  const summaries: ChapterSummary[] = summaryRows
    .map((r) => ({
      novelSlug: r.novel_slug,
      chapterNumber: r.chapter_number,
      summary: r.summary,
      keyEvents: r.key_events,
      characterStates: r.character_states,
      createdAt: r.created_at.toISOString(),
    }))
    .reverse();

  const lastChapter =
    novel.chapters.length > 0
      ? [...novel.chapters].sort((a, b) => a.number - b.number).pop()
      : undefined;
  const previousChapterTail = lastChapter
    ? lastChapter.content.slice(-3).join("\n\n")
    : "";

  const intervalHours = pipelineRow?.publish_interval_hours ?? 0;
  const now = new Date();
  const created: FactoryJob[] = [];

  for (let i = 0; i < count; i++) {
    const targetChapter = startChapter + i;
    const promptUsed = buildFactoryPrompt({
      novelTitle: novel.title,
      targetChapter,
      bible,
      recentSummaries: summaries,
      previousChapterTail: i === 0 ? previousChapterTail : "",
      targetWords: bible?.targetWords ?? 2500,
    });
    const scheduledPublishAt = computeScheduledPublishAt(
      now,
      i,
      intervalHours
    );

    const [inserted] = await sql<
      Array<{
        id: number;
        novel_slug: string;
        target_chapter: number;
        status: string;
        prompt_used: string;
        qa_score: number | null;
        qa_notes: string | null;
        attempts: number;
        scheduled_publish_at: string | null;
        error_log: string | null;
        created_at: Date;
        finished_at: Date | null;
      }>
    >`
      INSERT INTO factory_jobs (novel_slug, target_chapter, status, prompt_used, scheduled_publish_at)
      VALUES (${slug}, ${targetChapter}, 'pending', ${promptUsed}, ${scheduledPublishAt})
      RETURNING *
    `;

    created.push({
      id: inserted.id,
      novelSlug: inserted.novel_slug,
      targetChapter: inserted.target_chapter,
      status: inserted.status as FactoryJobStatus,
      promptUsed: inserted.prompt_used,
      qaScore: inserted.qa_score,
      qaNotes: inserted.qa_notes,
      attempts: inserted.attempts,
      scheduledPublishAt: inserted.scheduled_publish_at,
      errorLog: inserted.error_log,
      createdAt: inserted.created_at.toISOString(),
      finishedAt: inserted.finished_at
        ? inserted.finished_at.toISOString()
        : null,
    });
  }

  return created;
}

export async function updateFactoryJobDb(
  id: number,
  patch: {
    status?: FactoryJobStatus;
    qaScore?: number | null;
    qaNotes?: string | null;
    attempts?: number;
    errorLog?: string | null;
  }
): Promise<void> {
  await ensureSchema();
  const sql = getSql();
  const isFinished =
    patch.status === "completed" || patch.status === "failed";

  await sql`
    UPDATE factory_jobs SET
      status = COALESCE(${patch.status ?? null}, status),
      qa_score = COALESCE(${patch.qaScore ?? null}, qa_score),
      qa_notes = COALESCE(${patch.qaNotes ?? null}, qa_notes),
      attempts = COALESCE(${patch.attempts ?? null}, attempts),
      error_log = COALESCE(${patch.errorLog ?? null}, error_log),
      finished_at = CASE WHEN ${isFinished} THEN NOW() ELSE finished_at END
    WHERE id = ${id}
  `;
}

export async function deleteFactoryJobDb(id: number): Promise<void> {
  await ensureSchema();
  const sql = getSql();
  await sql`DELETE FROM factory_jobs WHERE id = ${id}`;
}

export async function upsertChapterSummaryDb(
  summary: Omit<ChapterSummary, "createdAt">
): Promise<void> {
  await ensureSchema();
  const sql = getSql();
  await sql`
    INSERT INTO chapter_summaries (novel_slug, chapter_number, summary, key_events, character_states)
    VALUES (${summary.novelSlug}, ${summary.chapterNumber}, ${summary.summary}, ${summary.keyEvents}, ${summary.characterStates})
    ON CONFLICT (novel_slug, chapter_number) DO UPDATE SET
      summary = EXCLUDED.summary,
      key_events = EXCLUDED.key_events,
      character_states = EXCLUDED.character_states,
      created_at = NOW()
  `;
}

