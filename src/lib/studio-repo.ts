import { ensureSchema, getSql, isDatabaseConfigured } from "./db.ts";
import { isCorruptedChapterSummary } from "./factory.ts";
import { pickAvailableCloudProvider } from "./factory-cloud.ts";
import { getNovelFromStore } from "./novel-repo.ts";
import { ACCENT_TONES, generateMonogram, slugifyTitle } from "./novels.ts";
import { listReferenceCorpusDb } from "./reference-repo.ts";
import {
  buildBeatSheetBatchPrompt,
  buildProjectWizardPrompt,
  buildStoryArcRefinePrompt,
  mapChapterBlueprintRow,
  mapStoryArcRow,
  normalizeSceneBeats,
  parseBeatSheetBatchOutput,
  parseProjectWizardOutput,
  parseStoryArcRefineOutput,
  type ChapterBlueprintRow,
  type GeneratedStoryArcPlan,
  type ProjectWizardGenerated,
  type StoryArcRefineDraft,
  type StoryArcRefineResult,
  type StoryArcRow,
} from "./studio.ts";
import type {
  BlueprintStatus,
  ChapterBlueprint,
  ChapterRole,
  ChapterWritingMode,
  FactoryProductionMode,
  FactoryProvider,
  Novel,
  PacingMode,
  SceneBeat,
  StoryArc,
  StoryArcStatus,
  StoryBible,
} from "../types/novel.ts";

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : String(value);
}

export async function listStudioPlansDb(novelSlug: string): Promise<{
  arcs: StoryArc[];
  blueprints: ChapterBlueprint[];
}> {
  if (!isDatabaseConfigured()) throw new Error("DATABASE_URL is not configured");
  await ensureSchema();
  const sql = getSql();
  const [arcRows, bpRows] = await Promise.all([
    sql<StoryArcRow[]>`
      SELECT id, novel_slug, arc_index, title, start_chapter, end_chapter,
             goal, key_conflicts, resolution_target, status, created_at, updated_at
      FROM story_arcs
      WHERE novel_slug = ${novelSlug}
      ORDER BY arc_index ASC
    `,
    sql<ChapterBlueprintRow[]>`
      SELECT id, novel_slug, chapter_number, arc_id, working_title, scene_beats,
             must_include_hooks, continuity_notes, chapter_role, tension_score, pacing_mode, plot_thread_ids,
             writing_mode, pinned_context_ids, excluded_context_ids,
             status, created_at, updated_at
      FROM chapter_blueprints
      WHERE novel_slug = ${novelSlug}
      ORDER BY chapter_number ASC
    `,
  ]);
  return {
    arcs: arcRows.map(mapStoryArcRow),
    blueprints: bpRows.map(mapChapterBlueprintRow),
  };
}

export async function upsertStoryArcDb(input: {
  id?: number;
  novelSlug: string;
  arcIndex: number;
  title: string;
  startChapter: number;
  endChapter: number;
  goal?: string;
  keyConflicts?: string;
  resolutionTarget?: string;
  status?: StoryArcStatus;
}): Promise<StoryArc> {
  if (!isDatabaseConfigured()) throw new Error("DATABASE_URL is not configured");
  await ensureSchema();
  const sql = getSql();
  const arcIndex = Math.max(1, Math.floor(input.arcIndex));
  const startChapter = Math.max(1, Math.floor(input.startChapter));
  const endChapter = Math.max(startChapter, Math.floor(input.endChapter));
  const status: StoryArcStatus =
    input.status === "active" || input.status === "completed" ? input.status : "planned";

  if (input.id && input.id > 0) {
    const [updated] = await sql<StoryArcRow[]>`
      UPDATE story_arcs
      SET arc_index = ${arcIndex},
          title = ${input.title.trim()},
          start_chapter = ${startChapter},
          end_chapter = ${endChapter},
          goal = ${input.goal?.trim() ?? ""},
          key_conflicts = ${input.keyConflicts?.trim() ?? ""},
          resolution_target = ${input.resolutionTarget?.trim() ?? ""},
          status = ${status},
          updated_at = NOW()
      WHERE id = ${input.id} AND novel_slug = ${input.novelSlug}
      RETURNING *
    `;
    if (updated) return mapStoryArcRow(updated);
  }

  const [saved] = await sql<StoryArcRow[]>`
    INSERT INTO story_arcs (
      novel_slug, arc_index, title, start_chapter, end_chapter,
      goal, key_conflicts, resolution_target, status
    )
    VALUES (
      ${input.novelSlug}, ${arcIndex}, ${input.title.trim()}, ${startChapter}, ${endChapter},
      ${input.goal?.trim() ?? ""}, ${input.keyConflicts?.trim() ?? ""},
      ${input.resolutionTarget?.trim() ?? ""}, ${status}
    )
    ON CONFLICT (novel_slug, arc_index) DO UPDATE SET
      title = EXCLUDED.title,
      start_chapter = EXCLUDED.start_chapter,
      end_chapter = EXCLUDED.end_chapter,
      goal = EXCLUDED.goal,
      key_conflicts = EXCLUDED.key_conflicts,
      resolution_target = EXCLUDED.resolution_target,
      status = EXCLUDED.status,
      updated_at = NOW()
    RETURNING *
  `;
  return mapStoryArcRow(saved);
}

export async function deleteStoryArcDb(id: number): Promise<boolean> {
  if (!isDatabaseConfigured()) throw new Error("DATABASE_URL is not configured");
  await ensureSchema();
  const sql = getSql();
  const deleted = await sql<{ id: number }[]>`
    DELETE FROM story_arcs WHERE id = ${id} RETURNING id
  `;
  return deleted.length > 0;
}

export async function upsertChapterBlueprintDb(input: {
  id?: number;
  novelSlug: string;
  chapterNumber: number;
  arcId?: number | null;
  workingTitle?: string;
  sceneBeats: SceneBeat[];
  mustIncludeHooks?: string;
  continuityNotes?: string;
  chapterRole?: ChapterRole;
  tensionScore?: number;
  pacingMode?: PacingMode;
  plotThreadIds?: string[];
  writingMode?: ChapterWritingMode;
  pinnedContextIds?: string[];
  excludedContextIds?: string[];
  status?: BlueprintStatus;
}): Promise<ChapterBlueprint> {
  if (!isDatabaseConfigured()) throw new Error("DATABASE_URL is not configured");
  await ensureSchema();
  const sql = getSql();
  const chapterNumber = Math.max(1, Math.floor(input.chapterNumber));
  const status: BlueprintStatus =
    input.status === "drafted" || input.status === "approved" ? input.status : "planned";
  const chapterRole: ChapterRole =
    input.chapterRole === "escalation" ||
    input.chapterRole === "twist" ||
    input.chapterRole === "climax" ||
    input.chapterRole === "aftermath"
      ? input.chapterRole
      : "setup";
  const tensionScore =
    typeof input.tensionScore === "number" && Number.isFinite(input.tensionScore)
      ? Math.min(10, Math.max(1, Math.round(input.tensionScore)))
      : 5;
  const pacingMode: PacingMode =
    input.pacingMode === "fast-action" || input.pacingMode === "slow-burn"
      ? input.pacingMode
      : "balanced";
  const plotThreadIds = Array.isArray(input.plotThreadIds)
    ? Array.from(new Set(input.plotThreadIds.map((s) => String(s).trim()).filter(Boolean)))
    : null;
  const writingMode: ChapterWritingMode | null =
    input.writingMode === "scene-by-scene"
      ? "scene-by-scene"
      : input.writingMode === "standard"
        ? "standard"
        : null;
  const normalizedBeats = normalizeSceneBeats(input.sceneBeats);
  const pinnedIds = Array.isArray(input.pinnedContextIds)
    ? Array.from(new Set(input.pinnedContextIds.map((s) => String(s).trim()).filter(Boolean)))
    : null;
  const excludedIds = Array.isArray(input.excludedContextIds)
    ? Array.from(new Set(input.excludedContextIds.map((s) => String(s).trim()).filter(Boolean)))
    : null;

  const [saved] = await sql<ChapterBlueprintRow[]>`
    INSERT INTO chapter_blueprints (
      novel_slug, chapter_number, arc_id, working_title, scene_beats,
      must_include_hooks, continuity_notes, chapter_role, tension_score, pacing_mode, plot_thread_ids,
      writing_mode, pinned_context_ids, excluded_context_ids, status
    )
    VALUES (
      ${input.novelSlug}, ${chapterNumber}, ${input.arcId ?? null},
      ${input.workingTitle?.trim() ?? ""}, ${sql.json(normalizedBeats)},
      ${input.mustIncludeHooks?.trim() ?? ""}, ${input.continuityNotes?.trim() ?? ""},
      ${chapterRole}, ${tensionScore}, ${pacingMode}, ${sql.json(plotThreadIds ?? [])},
      ${writingMode ?? "standard"},
      ${sql.json(pinnedIds ?? [])}, ${sql.json(excludedIds ?? [])},
      ${status}
    )
    ON CONFLICT (novel_slug, chapter_number) DO UPDATE SET
      arc_id = COALESCE(EXCLUDED.arc_id, chapter_blueprints.arc_id),
      working_title = EXCLUDED.working_title,
      scene_beats = EXCLUDED.scene_beats,
      must_include_hooks = EXCLUDED.must_include_hooks,
      continuity_notes = EXCLUDED.continuity_notes,
      chapter_role = EXCLUDED.chapter_role,
      tension_score = EXCLUDED.tension_score,
      pacing_mode = EXCLUDED.pacing_mode,
      plot_thread_ids = COALESCE(${plotThreadIds ? sql.json(plotThreadIds) : null}, chapter_blueprints.plot_thread_ids),
      writing_mode = COALESCE(${writingMode}, chapter_blueprints.writing_mode),
      pinned_context_ids = COALESCE(${pinnedIds ? sql.json(pinnedIds) : null}, chapter_blueprints.pinned_context_ids),
      excluded_context_ids = COALESCE(${excludedIds ? sql.json(excludedIds) : null}, chapter_blueprints.excluded_context_ids),
      status = EXCLUDED.status,
      updated_at = NOW()
    RETURNING *
  `;
  return mapChapterBlueprintRow(saved);
}

export async function updateBlueprintContextSelectionDb(input: {
  novelSlug: string;
  chapterNumber: number;
  pinnedContextIds: string[];
  excludedContextIds: string[];
}): Promise<ChapterBlueprint | null> {
  if (!isDatabaseConfigured()) throw new Error("DATABASE_URL is not configured");
  await ensureSchema();
  const sql = getSql();
  const chapterNumber = Math.max(1, Math.floor(input.chapterNumber));
  const pinnedIds = Array.from(
    new Set(input.pinnedContextIds.map((s) => String(s).trim()).filter(Boolean))
  );
  const excludedIds = Array.from(
    new Set(input.excludedContextIds.map((s) => String(s).trim()).filter(Boolean))
  );

  const [updated] = await sql<ChapterBlueprintRow[]>`
    INSERT INTO chapter_blueprints (
      novel_slug, chapter_number, working_title, scene_beats,
      pinned_context_ids, excluded_context_ids, status
    )
    VALUES (
      ${input.novelSlug}, ${chapterNumber}, '', '[]'::jsonb,
      ${sql.json(pinnedIds)}, ${sql.json(excludedIds)}, 'planned'
    )
    ON CONFLICT (novel_slug, chapter_number) DO UPDATE SET
      pinned_context_ids = EXCLUDED.pinned_context_ids,
      excluded_context_ids = EXCLUDED.excluded_context_ids,
      updated_at = NOW()
    RETURNING *
  `;
  return updated ? mapChapterBlueprintRow(updated) : null;
}

export async function deleteChapterBlueprintDb(id: number): Promise<boolean> {
  if (!isDatabaseConfigured()) throw new Error("DATABASE_URL is not configured");
  await ensureSchema();
  const sql = getSql();
  const deleted = await sql<{ id: number }[]>`
    DELETE FROM chapter_blueprints WHERE id = ${id} RETURNING id
  `;
  return deleted.length > 0;
}

export async function generateProjectWizardDraftWithCloud(input: {
  titleHint?: string;
  genre: string;
  premise: string;
  mainCharacters?: string;
  tone?: string;
  plannedChapters: number;
  desiredArcCount?: number;
  targetWords: number;
  structureTemplate?: string;
  referencePatternIds?: number[];
  preferredProvider?: FactoryProvider;
  signal: AbortSignal;
}): Promise<{
  proposal: ProjectWizardGenerated;
  providerUsed: "gemini" | "zai-api";
  modelUsed?: string;
  keyUsed?: string;
}> {
  const picked = await pickAvailableCloudProvider(input.preferredProvider, {
    role: "utility",
    taskType: "wizard",
  });
  if (!picked) {
    throw new Error("Chưa cấu hình API key cloud (Gemini hoặc Z.ai API).");
  }

  let referencePatterns: Awaited<ReturnType<typeof listReferenceCorpusDb>>["patterns"] = [];
  if (input.referencePatternIds && input.referencePatternIds.length > 0) {
    const idSet = new Set(input.referencePatternIds);
    const corpus = await listReferenceCorpusDb();
    referencePatterns = corpus.patterns.filter((p) => idSet.has(p.id));
  }

  const prompt = buildProjectWizardPrompt({
    titleHint: input.titleHint,
    genre: input.genre,
    premise: input.premise,
    mainCharacters: input.mainCharacters,
    tone: input.tone,
    plannedChapters: input.plannedChapters,
    desiredArcCount: input.desiredArcCount,
    targetWords: input.targetWords,
    structureTemplate: input.structureTemplate,
    referencePatterns,
  });

  const effectiveArcCount = input.desiredArcCount ?? (input.plannedChapters > 80 ? 12 : 5);
  const maxOutputTokens = effectiveArcCount >= 10 ? 16384 : 8192;

  const raw = await picked.provider.generate(prompt, {
    signal: input.signal,
    timeoutMs: 120_000,
    temperature: 0.65,
    maxOutputTokens,
    thinkingBudget: 512,
    responseMimeType: "application/json",
  });

  const proposal = parseProjectWizardOutput(raw, input.plannedChapters);
  if (!proposal) {
    throw new Error("AI không trả về đề án JSON hợp lệ. Vui lòng thử lại.");
  }

  return {
    proposal,
    providerUsed: picked.providerType,
    modelUsed: picked.provider.getLastUsedModel?.(),
    keyUsed: picked.provider.getLastUsedKeyLabel?.(),
  };
}

export async function createNovelFromWizardDb(input: {
  title: string;
  slug?: string;
  author?: string;
  genre: string;
  synopsis: string;
  tags?: string[];
  worldRules: string;
  characters: string;
  plotOutline: string;
  styleGuide: string;
  currentArc: string;
  plannedChapters: number;
  targetWords: number;
  minWords: number;
  maxWords: number;
  structureTemplate?: string;
  provider?: FactoryProvider;
  productionMode?: FactoryProductionMode;
  bannedPhrases?: string[];
  referencePatternIds?: number[];
  arcs: GeneratedStoryArcPlan[];
}): Promise<{
  novel: Novel;
  arcsCount: number;
}> {
  if (!isDatabaseConfigured()) throw new Error("DATABASE_URL is not configured");
  await ensureSchema();
  const sql = getSql();

  const title = input.title.trim();
  if (!title) throw new Error("Tên truyện không được để trống.");

  const baseSlug = slugifyTitle(input.slug?.trim() || title) || `truyen-${Date.now()}`;
  const existingSlugs = await sql<{ slug: string }[]>`
    SELECT slug FROM novels WHERE slug = ${baseSlug} OR slug LIKE ${`${baseSlug}-%`}
  `;
  const used = new Set(existingSlugs.map((r) => r.slug));
  let finalSlug = baseSlug;
  let suffix = 2;
  while (used.has(finalSlug)) {
    finalSlug = `${baseSlug}-${suffix}`;
    suffix += 1;
  }

  const year = new Date().getFullYear();
  const monogram = generateMonogram(title);
  const accentTone = ACCENT_TONES[Math.abs(finalSlug.length) % ACCENT_TONES.length];
  const tags = (input.tags ?? []).map((t) => t.trim()).filter(Boolean).slice(0, 8);
  const plannedChapters = Math.max(0, Math.floor(input.plannedChapters || 30));
  const targetWords = Math.max(500, Math.floor(input.targetWords || 2500));
  const minWords = Math.max(300, Math.floor(input.minWords || 1500));
  const maxWords = Math.max(minWords + 200, Math.floor(input.maxWords || 4000));
  const provider: FactoryProvider =
    input.provider === "gemini" || input.provider === "zai-api" || input.provider === "zai-web"
      ? input.provider
      : "gemini";
  const productionMode: FactoryProductionMode =
    input.productionMode === "studio-quality" ? "studio-quality" : "economy";

  return sql.begin(async (tx) => {
    await tx`
      INSERT INTO genres (name, sort_order)
      VALUES (${input.genre.trim() || "Kỳ Ảo"}, 99)
      ON CONFLICT (name) DO NOTHING
    `;

    await tx`
      INSERT INTO novels (slug, title, author, genre, status, year, synopsis, monogram, accent_tone, tags, updated_at)
      VALUES (
        ${finalSlug},
        ${title},
        ${input.author?.trim() || "Mộc Văn Studio"},
        ${input.genre.trim() || "Kỳ Ảo"},
        'Đang ra',
        ${year},
        ${input.synopsis.trim() || "Tác phẩm mới từ Mộc Văn Studio."},
        ${monogram},
        ${accentTone},
        ${tx.json(tags)},
        NOW()
      )
    `;

    const bannedPhrases = Array.from(
      new Set((input.bannedPhrases ?? []).map((p) => p.trim()).filter(Boolean))
    ).slice(0, 60);
    const initialStylePack = {
      exemplars: [] as string[],
      bannedPhrases,
      characterVoices: [] as Array<{ character: string; voice: string }>,
    };

    const referencePatternIds = Array.from(
      new Set(
        (input.referencePatternIds ?? [])
          .map((id) => Number(id))
          .filter((id) => Number.isInteger(id) && id !== 0)
      )
    ).slice(0, 12);

    await tx`
      INSERT INTO story_bibles (
        novel_slug, world_rules, characters, plot_outline, style_guide, current_arc,
        reference_pattern_ids, style_pack, target_words, updated_at
      )
      VALUES (
        ${finalSlug},
        ${input.worldRules.trim()},
        ${input.characters.trim()},
        ${input.plotOutline.trim()},
        ${input.styleGuide.trim()},
        ${input.currentArc.trim()},
        ${tx.json(referencePatternIds)},
        ${tx.json(initialStylePack)},
        ${targetWords},
        NOW()
      )
    `;

    await tx`
      INSERT INTO factory_pipelines (
        novel_slug, enabled, provider, chat_url, auto_publish,
        publish_interval_hours, publish_time_local, min_words, max_words,
        production_mode, planned_chapters, structure_template, updated_at
      )
      VALUES (
        ${finalSlug}, false, ${provider}, '', false,
        24, '20:00', ${minWords}, ${maxWords},
        ${productionMode}, ${plannedChapters}, ${input.structureTemplate?.trim() ?? ""}, NOW()
      )
    `;

    let arcsCount = 0;
    for (let i = 0; i < input.arcs.length; i++) {
      const arc = input.arcs[i];
      if (!arc.title.trim()) continue;
      const startCh = Math.max(1, Math.floor(arc.startChapter || 1));
      const endCh = Math.max(startCh, Math.floor(arc.endChapter || startCh));
      await tx`
        INSERT INTO story_arcs (
          novel_slug, arc_index, title, start_chapter, end_chapter,
          goal, key_conflicts, resolution_target, status
        )
        VALUES (
          ${finalSlug}, ${Math.max(1, Math.floor(arc.arcIndex || i + 1))},
          ${arc.title.trim()}, ${startCh}, ${endCh},
          ${arc.goal?.trim() ?? ""}, ${arc.keyConflicts?.trim() ?? ""},
          ${arc.resolutionTarget?.trim() ?? ""}, ${i === 0 ? "active" : "planned"}
        )
      `;
      arcsCount += 1;
    }

    const novel: Novel = {
      slug: finalSlug,
      title,
      author: input.author?.trim() || "Mộc Văn Studio",
      genre: input.genre.trim() || "Kỳ Ảo",
      status: "Đang ra",
      year,
      synopsis: input.synopsis.trim() || "Tác phẩm mới từ Mộc Văn Studio.",
      monogram,
      accentTone,
      tags,
      chapters: [],
    };

    return { novel, arcsCount };
  });
}

export async function generateBeatSheetsWithCloud(options: {
  novelSlug: string;
  startChapter?: number;
  count?: number;
  preferredProvider?: FactoryProvider;
  signal: AbortSignal;
}): Promise<{
  arcs: StoryArc[];
  blueprints: ChapterBlueprint[];
  generatedChapters: number[];
  providerUsed: "gemini" | "zai-api";
  modelUsed?: string;
  keyUsed?: string;
}> {
  if (!isDatabaseConfigured()) throw new Error("DATABASE_URL is not configured");
  await ensureSchema();
  const sql = getSql();

  const [{ novel }, plans, bibleRows, pipelineRows, summaryRows] = await Promise.all([
    getNovelFromStore(options.novelSlug),
    listStudioPlansDb(options.novelSlug),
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
    >`
      SELECT novel_slug, world_rules, characters, plot_outline, style_guide,
             current_arc, target_words, updated_at
      FROM story_bibles
      WHERE novel_slug = ${options.novelSlug}
    `,
    sql<Array<{ structure_template: string | null }>>`
      SELECT structure_template FROM factory_pipelines WHERE novel_slug = ${options.novelSlug}
    `,
    sql<
      Array<{
        chapter_number: number;
        summary: string;
        key_events: string;
      }>
    >`
      SELECT chapter_number, summary, key_events
      FROM chapter_summaries
      WHERE novel_slug = ${options.novelSlug}
      ORDER BY chapter_number ASC
    `,
  ]);

  if (!novel) {
    throw new Error(`Không tìm thấy truyện "${options.novelSlug}".`);
  }

  const picked = await pickAvailableCloudProvider(options.preferredProvider, {
    role: "utility",
    taskType: "beat-sheet",
    novelSlug: options.novelSlug,
  });
  if (!picked) {
    throw new Error("Chưa cấu hình API key cloud (Gemini hoặc Z.ai API).");
  }

  const maxExistingChapter = novel.chapters.reduce(
    (max, ch) => Math.max(max, ch.number),
    0
  );
  const startChapter = Math.max(
    1,
    Math.floor(options.startChapter ?? maxExistingChapter + 1)
  );
  const count = Math.max(1, Math.min(5, Math.floor(options.count ?? 5)));

  const bibleRow = bibleRows[0];
  const bible: StoryBible | null = bibleRow
    ? {
        novelSlug: bibleRow.novel_slug,
        worldRules: bibleRow.world_rules,
        characters: bibleRow.characters,
        plotOutline: bibleRow.plot_outline,
        styleGuide: bibleRow.style_guide,
        currentArc: bibleRow.current_arc,
        targetWords: bibleRow.target_words,
        updatedAt: toIso(bibleRow.updated_at),
      }
    : null;

  const targetWords = bible?.targetWords ?? 2500;
  const coveringArc =
    plans.arcs.find(
      (arc) => startChapter >= arc.startChapter && startChapter <= arc.endChapter
    ) ??
    plans.arcs.find((arc) => arc.status === "active") ??
    plans.arcs[0] ??
    null;

  const chapterTitleMap = new Map(novel.chapters.map((ch) => [ch.number, ch.title]));
  const cleanSummaries = summaryRows
    .filter((s) => !isCorruptedChapterSummary(s.summary))
    .map((s) => ({
      chapterNumber: s.chapter_number,
      title: chapterTitleMap.get(s.chapter_number),
      summary: s.summary,
      keyEvents: s.key_events,
    }));

  const prompt = buildBeatSheetBatchPrompt({
    novelTitle: novel.title,
    bible,
    activeArc: coveringArc,
    allArcs: plans.arcs,
    recentSummaries: cleanSummaries,
    existingBlueprints: plans.blueprints,
    startChapter,
    count,
    targetWords,
    structureTemplate: pipelineRows[0]?.structure_template ?? "",
  });

  const raw = await picked.provider.generate(prompt, {
    signal: options.signal,
    timeoutMs: 90_000,
    temperature: 0.55,
    maxOutputTokens: 8192,
    thinkingBudget: 512,
    responseMimeType: "application/json",
  });

  const generated = parseBeatSheetBatchOutput(raw, startChapter, count, targetWords);
  if (generated.length === 0) {
    throw new Error("AI không trả về Beat Sheet JSON hợp lệ.");
  }

  const generatedChapters: number[] = [];
  for (const item of generated) {
    const matchedArc =
      plans.arcs.find(
        (arc) =>
          item.chapterNumber >= arc.startChapter &&
          item.chapterNumber <= arc.endChapter
      ) ?? coveringArc;

    await upsertChapterBlueprintDb({
      novelSlug: options.novelSlug,
      chapterNumber: item.chapterNumber,
      arcId: matchedArc?.id ?? null,
      workingTitle: item.workingTitle,
      sceneBeats: item.sceneBeats,
      mustIncludeHooks: item.mustIncludeHooks,
      continuityNotes: item.continuityNotes,
      chapterRole: item.chapterRole,
      tensionScore: item.tensionScore,
      pacingMode: item.pacingMode,
      plotThreadIds: item.plotThreadIds,
      status: "planned",
    });
    generatedChapters.push(item.chapterNumber);
  }

  const updated = await listStudioPlansDb(options.novelSlug);
  return {
    arcs: updated.arcs,
    blueprints: updated.blueprints,
    generatedChapters,
    providerUsed: picked.providerType,
    modelUsed: picked.provider.getLastUsedModel?.(),
    keyUsed: picked.provider.getLastUsedKeyLabel?.(),
  };
}

export async function generateStoryArcCompletionWithCloud(options: {
  novelSlug: string;
  draft: StoryArcRefineDraft;
  preferredProvider?: FactoryProvider;
  signal: AbortSignal;
}): Promise<{
  arc: StoryArcRefineResult;
  providerUsed: "gemini" | "zai-api";
  modelUsed?: string;
  keyUsed?: string;
}> {
  if (!isDatabaseConfigured()) throw new Error("DATABASE_URL is not configured");
  await ensureSchema();
  const sql = getSql();

  const [{ novel }, plans, bibleRows, summaryRows] = await Promise.all([
    getNovelFromStore(options.novelSlug),
    listStudioPlansDb(options.novelSlug),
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
    >`
      SELECT novel_slug, world_rules, characters, plot_outline, style_guide, current_arc, target_words, updated_at
      FROM story_bibles
      WHERE novel_slug = ${options.novelSlug}
    `,
    sql<
      Array<{
        chapter_number: number;
        summary: string;
        key_events: string;
      }>
    >`
      SELECT chapter_number, summary, key_events
      FROM chapter_summaries
      WHERE novel_slug = ${options.novelSlug}
      ORDER BY chapter_number DESC
      LIMIT 6
    `,
  ]);

  if (!novel) {
    throw new Error(`Không tìm thấy truyện "${options.novelSlug}".`);
  }

  const picked = await pickAvailableCloudProvider(options.preferredProvider, {
    role: "utility",
    taskType: "utility",
    novelSlug: options.novelSlug,
  });
  if (!picked) {
    throw new Error("Chưa cấu hình API key cloud (Gemini hoặc Z.ai API).");
  }

  const bible: StoryBible | null = bibleRows[0]
    ? {
        novelSlug: bibleRows[0].novel_slug,
        worldRules: bibleRows[0].world_rules,
        characters: bibleRows[0].characters,
        plotOutline: bibleRows[0].plot_outline,
        styleGuide: bibleRows[0].style_guide,
        currentArc: bibleRows[0].current_arc,
        targetWords: bibleRows[0].target_words,
        updatedAt: toIso(bibleRows[0].updated_at),
      }
    : null;

  const cleanSummaries = summaryRows
    .reverse()
    .filter((s) => s.summary && !isCorruptedChapterSummary(s.summary))
    .map((s) => ({
      chapterNumber: s.chapter_number,
      summary: s.summary,
      keyEvents: s.key_events,
    }));

  const prompt = buildStoryArcRefinePrompt({
    novelTitle: novel.title,
    novelSynopsis: novel.synopsis,
    bible,
    existingArcs: plans.arcs,
    recentSummaries: cleanSummaries,
    draft: options.draft,
  });

  const raw = await picked.provider.generate(prompt, {
    signal: options.signal,
    timeoutMs: 60_000,
    temperature: 0.6,
    maxOutputTokens: 2048,
    thinkingBudget: 256,
    responseMimeType: "application/json",
    taskType: "utility",
  });

  const refined = parseStoryArcRefineOutput(raw);
  if (!refined) {
    throw new Error("AI không trả về dữ liệu Arc JSON hợp lệ. Vui lòng thử lại.");
  }

  return {
    arc: refined,
    providerUsed: picked.providerType,
    modelUsed: picked.provider.getLastUsedModel?.(),
    keyUsed: picked.provider.getLastUsedKeyLabel?.(),
  };
}

