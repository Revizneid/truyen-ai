import { ensureSchema, getSql, isDatabaseConfigured } from "./db.ts";
import {
  assertFactoryJobTransition,
  cleanGeneratedProse,
  CURRENT_PROMPT_VERSION,
  detectChapterStructureHint,
  evaluateChapterQuality,
  evaluateWordCountDiscipline,
  isCorruptedChapterSummary,
  mergeDraftQaJson,
  parseFactoryChapter,
  computeNextPublishSlot,
  computeScheduledPublishAt,
  type FactoryJobStatusValue,
} from "./factory.ts";
import { lintVietnameseProse } from "./prose-linter.ts";
import { packStudioContext } from "./context-packer.ts";
import {
  buildNovelExportPayload,
  type NovelExportBundle,
} from "./factory-critic.ts";
import {
  buildWeeklyStudioAnalytics,
  type RawAnalyticsJob,
  type RawAnalyticsLog,
} from "./studio-analytics.ts";
import {
  evaluateFinaleChecklist,
  type FinaleChecklistReport,
} from "./studio-finale.ts";
import {
  computeStudioCapacity,
  type StudioCapacityReport,
} from "./studio-capacity.ts";
import {
  classifyHumanDecision,
  computeEditRatio,
  normalizeDecisionReasons,
} from "./draft-feedback.ts";
import { listApiKeysForAdminDb } from "./key-pool-repo.ts";
import {
  mapChapterBlueprintRow,
  mapStoryArcRow,
  type ChapterBlueprintRow,
  type StoryArcRow,
} from "./studio.ts";
import { getNovelFromStore } from "./novel-repo.ts";
import type {
  AiKeyTier,
  ChapterBlueprint,
  ChapterSummary,
  ChapterWritingMode,
  ContextBlockPreview,
  ContinuityCriticReport,
  ContinuityLedgerItem,
  DraftRevisionSnapshot,
  FactoryJob,
  FactoryJobStage,
  FactoryJobStagePayload,
  FactoryJobStatus,
  FactoryPipeline,
  FactoryProductionMode,
  FactoryProvider,
  FactoryScheduleDay,
  FactoryScheduleEntry,
  HumanDecision,
  LintIssue,
  NovelStatus,
  PlotThread,
  PostApproveSuggestions,
  PromptQualityStat,
  PronounRule,
  ProseLintConfig,
  RecentChaptersContextMode,
  SceneBeat,
  StoryArc,
  StoryBible,
  StructuredEntity,
  StudioWeeklyAnalytics,
  StylePack,
} from "../types/novel.ts";

interface StoryBibleDbRow {
  novel_slug: string;
  world_rules: string;
  characters: string;
  plot_outline: string;
  style_guide: string;
  current_arc: string;
  lore_glossary?: string | null;
  structured_entities?: unknown;
  pronoun_matrix?: unknown;
  continuity_ledger?: unknown;
  plot_threads?: unknown;
  reference_pattern_ids?: unknown;
  style_pack?: unknown;
  target_words: number;
  updated_at: Date | string;
}

function parseJsonValue<T>(raw: unknown, fallback: T): T {
  if (raw === null || raw === undefined) return fallback;
  if (typeof raw === "string") {
    try {
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  }
  return raw as T;
}

function parseStructuredEntities(raw: unknown): StructuredEntity[] {
  const arr = parseJsonValue<unknown[]>(raw, []);
  if (!Array.isArray(arr)) return [];
  return arr
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
    .map((item, idx) => ({
      id: typeof item.id === "string" && item.id.trim() ? item.id.trim() : `ent-${idx + 1}`,
      name: typeof item.name === "string" ? item.name.trim() : "",
      ...(Array.isArray(item.aliases)
        ? { aliases: item.aliases.map((a) => String(a ?? "").trim()).filter(Boolean) }
        : {}),
      ...(typeof item.role === "string" && item.role.trim() ? { role: item.role.trim() } : {}),
      ...(typeof item.voiceNote === "string" && item.voiceNote.trim()
        ? { voiceNote: item.voiceNote.trim() }
        : {}),
      ...(typeof item.desire === "string" && item.desire.trim()
        ? { desire: item.desire.trim() }
        : {}),
      ...(typeof item.flaw === "string" && item.flaw.trim()
        ? { flaw: item.flaw.trim() }
        : {}),
      ...(typeof item.secret === "string" && item.secret.trim()
        ? { secret: item.secret.trim() }
        : {}),
      ...(typeof item.relationships === "string" && item.relationships.trim()
        ? { relationships: item.relationships.trim() }
        : {}),
      ...(typeof item.currentState === "string" && item.currentState.trim()
        ? { currentState: item.currentState.trim() }
        : {}),
      status: (
        item.status === "inactive" || item.status === "deceased" ? item.status : "active"
      ) as StructuredEntity["status"],
    }))
    .filter((item) => item.name.length > 0);
}

function parsePronounMatrix(raw: unknown): PronounRule[] {
  const arr = parseJsonValue<unknown[]>(raw, []);
  if (!Array.isArray(arr)) return [];
  return arr
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
    .map((item, idx) => ({
      id: typeof item.id === "string" && item.id.trim() ? item.id.trim() : `pro-${idx + 1}`,
      from: typeof item.from === "string" ? item.from.trim() : "",
      to: typeof item.to === "string" ? item.to.trim() : "",
      callAs: typeof item.callAs === "string" ? item.callAs.trim() : "",
      selfAs: typeof item.selfAs === "string" ? item.selfAs.trim() : "",
      ...(typeof item.context === "string" && item.context.trim()
        ? { context: item.context.trim() }
        : {}),
    }))
    .filter((item) => item.from.length > 0 && item.to.length > 0);
}

function parseContinuityLedger(raw: unknown): ContinuityLedgerItem[] {
  const arr = parseJsonValue<unknown[]>(raw, []);
  if (!Array.isArray(arr)) return [];
  return arr
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
    .map((item, idx) => {
      const kind: ContinuityLedgerItem["kind"] =
        item.kind === "item" ||
        item.kind === "injury" ||
        item.kind === "location" ||
        item.kind === "promise"
          ? item.kind
          : "hook";
      return {
        id: typeof item.id === "string" && item.id.trim() ? item.id.trim() : `hook-${idx + 1}`,
        kind,
        title: typeof item.title === "string" ? item.title.trim() : "",
        ...(typeof item.detail === "string" && item.detail.trim()
          ? { detail: item.detail.trim() }
          : {}),
        status: (item.status === "resolved" ? "resolved" : "open") as "open" | "resolved",
        ...(typeof item.introducedChapter === "number" && item.introducedChapter > 0
          ? { introducedChapter: item.introducedChapter }
          : {}),
        ...(typeof item.resolvedChapter === "number" && item.resolvedChapter > 0
          ? { resolvedChapter: item.resolvedChapter }
          : {}),
      };
    })
    .filter((item) => item.title.length > 0);
}

function parsePlotThreads(raw: unknown): PlotThread[] {
  const arr = parseJsonValue<unknown[]>(raw, []);
  if (!Array.isArray(arr)) return [];
  return arr
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
    .map((item, idx) => {
      const kind: PlotThread["kind"] =
        item.kind === "subplot" ||
        item.kind === "character_arc" ||
        item.kind === "mystery"
          ? item.kind
          : "main";
      const status: PlotThread["status"] =
        item.status === "planted" ||
        item.status === "climax" ||
        item.status === "resolved" ||
        item.status === "parked"
          ? item.status
          : "active";
      return {
        id: typeof item.id === "string" && item.id.trim() ? item.id.trim() : `thread-${idx + 1}`,
        kind,
        title: typeof item.title === "string" ? item.title.trim() : "",
        ...(typeof item.summary === "string" && item.summary.trim()
          ? { summary: item.summary.trim() }
          : {}),
        status,
        ...(typeof item.focusCharacters === "string" && item.focusCharacters.trim()
          ? { focusCharacters: item.focusCharacters.trim() }
          : {}),
        ...(typeof item.lastMentionedChapter === "number" && item.lastMentionedChapter > 0
          ? { lastMentionedChapter: item.lastMentionedChapter }
          : {}),
      };
    })
    .filter((item) => item.title.length > 0);
}

function parseReferencePatternIds(raw: unknown): number[] {
  const arr = parseJsonValue<unknown[]>(raw, []);
  if (!Array.isArray(arr)) return [];
  return Array.from(
    new Set(
      arr
        .map((v) => Number(v))
        .filter((n) => Number.isInteger(n) && n !== 0)
    )
  );
}

function parseStylePack(raw: unknown): StylePack {
  const obj = parseJsonValue<Record<string, unknown>>(raw, {});
  const exemplars = Array.isArray(obj.exemplars)
    ? obj.exemplars.map((s) => String(s ?? "").trim()).filter(Boolean)
    : [];
  const bannedPhrases = Array.isArray(obj.bannedPhrases)
    ? obj.bannedPhrases.map((s) => String(s ?? "").trim()).filter(Boolean)
    : [];
  const characterVoices = Array.isArray(obj.characterVoices)
    ? obj.characterVoices
        .filter((v): v is Record<string, unknown> => Boolean(v && typeof v === "object"))
        .map((v) => ({
          character: typeof v.character === "string" ? v.character.trim() : "",
          voice: typeof v.voice === "string" ? v.voice.trim() : "",
        }))
        .filter((v) => v.character.length > 0 && v.voice.length > 0)
    : [];
  return { exemplars, bannedPhrases, characterVoices };
}

function parseRecentChaptersMode(raw: unknown): RecentChaptersContextMode {
  return raw === "keep-1" || raw === "keep-2" ? raw : "auto";
}

function mapStoryBibleRow(r: StoryBibleDbRow): StoryBible {
  return {
    novelSlug: r.novel_slug,
    worldRules: r.world_rules,
    characters: r.characters,
    plotOutline: r.plot_outline,
    styleGuide: r.style_guide,
    currentArc: r.current_arc,
    loreGlossary: r.lore_glossary ?? "",
    structuredEntities: parseStructuredEntities(r.structured_entities),
    pronounMatrix: parsePronounMatrix(r.pronoun_matrix),
    continuityLedger: parseContinuityLedger(r.continuity_ledger),
    plotThreads: parsePlotThreads(r.plot_threads),
    referencePatternIds: parseReferencePatternIds(r.reference_pattern_ids),
    stylePack: parseStylePack(r.style_pack),
    targetWords: r.target_words,
    updatedAt: r.updated_at instanceof Date ? r.updated_at.toISOString() : String(r.updated_at),
  };
}

function parseParagraphArray(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.map((item) => String(item ?? "").trim()).filter(Boolean);
  }
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed)
        ? parsed.map((item) => String(item ?? "").trim()).filter(Boolean)
        : [];
    } catch {
      return [];
    }
  }
  return [];
}

function parseQaJson(raw: unknown): Record<string, unknown> {
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    return raw as Record<string, unknown>;
  }
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : {};
    } catch {
      return {};
    }
  }
  return {};
}

function readRevisionHistory(qaJson: Record<string, unknown>): DraftRevisionSnapshot[] {
  const raw = qaJson.revisionHistory;
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
    .map((item) => ({
      savedAt: typeof item.savedAt === "string" ? item.savedAt : new Date().toISOString(),
      instruction: typeof item.instruction === "string" ? item.instruction : "",
      title: typeof item.title === "string" ? item.title : "",
      content: parseParagraphArray(item.content),
      summary: typeof item.summary === "string" ? item.summary : "",
      wordCount: Number(item.wordCount) || 0,
      score: Number(item.score) || 0,
    }));
}

function parseStagePayload(raw: unknown): FactoryJobStagePayload {
  const obj = parseQaJson(raw);
  return obj as FactoryJobStagePayload;
}

function parseLintConfig(raw: unknown): ProseLintConfig {
  const obj = parseQaJson(raw);
  const disabledRules = Array.isArray(obj.disabledRules)
    ? obj.disabledRules.filter((r): r is NonNullable<ProseLintConfig["disabledRules"]>[number] => typeof r === "string")
    : undefined;
  const customCliches = Array.isArray(obj.customCliches)
    ? obj.customCliches.filter((c): c is string => typeof c === "string" && c.trim().length > 0)
    : undefined;
  const wordCountToleranceRatio =
    typeof obj.wordCountToleranceRatio === "number" && Number.isFinite(obj.wordCountToleranceRatio)
      ? obj.wordCountToleranceRatio
      : undefined;
  return {
    ...(disabledRules && disabledRules.length > 0 ? { disabledRules } : {}),
    ...(customCliches && customCliches.length > 0 ? { customCliches } : {}),
    ...(wordCountToleranceRatio !== undefined ? { wordCountToleranceRatio } : {}),
  };
}

export class FactoryJobConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FactoryJobConflictError";
  }
}

export interface FactoryOverviewOptions {
  novelSlug?: string;
  includePrompts?: boolean;
  jobLimit?: number;
}

type FactoryJobDbRow = {
  id: number;
  novel_slug: string;
  target_chapter: number;
  status: string;
  prompt_used?: string;
  prompt_chars?: number;
  stage?: string | null;
  prompt_version?: string | null;
  qa_score: number | null;
  qa_notes: string | null;
  attempts: number;
  scheduled_publish_at: string | null;
  error_log: string | null;
  chapter_number: number | null;
  locked_at: Date | string | null;
  lease_expires_at: Date | string | null;
  worker_id: string | null;
  runner: string;
  updated_at: Date | string;
  last_error: string | null;
  next_retry_at: Date | string | null;
  created_at: Date | string;
  finished_at: Date | string | null;
};

function mapFactoryJobRow(r: FactoryJobDbRow): FactoryJob {
  const toIso = (d: Date | string | null | undefined) =>
    d ? (d instanceof Date ? d.toISOString() : String(d)) : "";
  const promptUsed = typeof r.prompt_used === "string" ? r.prompt_used : "";
  const promptChars =
    typeof r.prompt_chars === "number" ? r.prompt_chars : promptUsed.length;
  return {
    id: r.id,
    novelSlug: r.novel_slug,
    targetChapter: r.target_chapter,
    chapterNumber: r.chapter_number ?? r.target_chapter,
    status: r.status as FactoryJobStatus,
    stage: (r.stage as FactoryJobStage) || "queued",
    promptVersion: r.prompt_version || "v1",
    promptUsed,
    promptChars,
    qaScore: r.qa_score,
    qaNotes: r.qa_notes,
    attempts: r.attempts,
    scheduledPublishAt: r.scheduled_publish_at,
    errorLog: r.error_log,
    lastError: r.last_error,
    nextRetryAt: r.next_retry_at ? toIso(r.next_retry_at) : null,
    runner: r.runner === "cloud" ? "cloud" : "local",
    workerId: r.worker_id,
    lockedAt: r.locked_at ? toIso(r.locked_at) : null,
    leaseExpiresAt: r.lease_expires_at ? toIso(r.lease_expires_at) : null,
    updatedAt: toIso(r.updated_at),
    createdAt: toIso(r.created_at),
    finishedAt: r.finished_at ? toIso(r.finished_at) : null,
  };
}

export async function getFactoryOverviewFromStore(
  options?: FactoryOverviewOptions
): Promise<{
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
  const novelSlug = options?.novelSlug?.trim() || null;
  const includePrompts = options?.includePrompts === true;
  const jobLimit = Math.min(100, Math.max(1, options?.jobLimit ?? 60));

  const [bibleRows, pipelineRows, jobRows, summaryRows] = await Promise.all([
    sql<StoryBibleDbRow[]>`
      SELECT novel_slug, world_rules, characters, plot_outline, style_guide, current_arc,
             lore_glossary, structured_entities, pronoun_matrix, continuity_ledger, plot_threads, reference_pattern_ids, style_pack,
             target_words, updated_at
      FROM story_bibles
      WHERE (${novelSlug}::text IS NULL OR novel_slug = ${novelSlug})
      ORDER BY updated_at DESC
    `,
    sql<
      Array<{
        novel_slug: string;
        enabled: boolean;
        provider: string;
        chat_url: string;
        auto_publish: boolean;
        publish_interval_hours: number;
        publish_time_local: string;
        min_words: number;
        max_words: number;
        production_mode: string | null;
        planned_chapters: number | null;
        structure_template: string | null;
        enable_critic: boolean | null;
        enable_context_cache: boolean | null;
        lint_config?: unknown;
        recent_chapters_mode?: string | null;
        updated_at: Date | string;
      }>
    >`
      SELECT novel_slug, enabled, provider, chat_url, auto_publish, publish_interval_hours,
             publish_time_local, min_words, max_words, production_mode, planned_chapters,
             structure_template, enable_critic, enable_context_cache, lint_config,
             recent_chapters_mode, updated_at
      FROM factory_pipelines
      WHERE (${novelSlug}::text IS NULL OR novel_slug = ${novelSlug})
      ORDER BY updated_at DESC
    `,
    includePrompts
      ? sql<FactoryJobDbRow[]>`
          SELECT id, novel_slug, target_chapter, status, stage, prompt_version,
                 prompt_used, LENGTH(prompt_used)::int AS prompt_chars,
                 qa_score, qa_notes, attempts, scheduled_publish_at, error_log,
                 chapter_number, locked_at, lease_expires_at, worker_id, runner,
                 updated_at, last_error, next_retry_at, created_at, finished_at
          FROM factory_jobs
          WHERE (${novelSlug}::text IS NULL OR novel_slug = ${novelSlug})
          ORDER BY id DESC
          LIMIT ${jobLimit}
        `
      : sql<FactoryJobDbRow[]>`
          SELECT id, novel_slug, target_chapter, status, stage, prompt_version,
                 LENGTH(prompt_used)::int AS prompt_chars,
                 qa_score, qa_notes, attempts, scheduled_publish_at, error_log,
                 chapter_number, locked_at, lease_expires_at, worker_id, runner,
                 updated_at, last_error, next_retry_at, created_at, finished_at
          FROM factory_jobs
          WHERE (${novelSlug}::text IS NULL OR novel_slug = ${novelSlug})
          ORDER BY id DESC
          LIMIT ${jobLimit}
        `,
    sql<
      Array<{
        novel_slug: string;
        chapter_number: number;
        summary: string;
        key_events: string;
        character_states: string;
        created_at: Date | string;
      }>
    >`
      SELECT novel_slug, chapter_number, summary, key_events, character_states, created_at
      FROM chapter_summaries
      WHERE (${novelSlug}::text IS NULL OR novel_slug = ${novelSlug})
      ORDER BY novel_slug ASC, chapter_number ASC
    `,
  ]);

  const toIso = (d: Date | string | null | undefined) =>
    d ? (d instanceof Date ? d.toISOString() : String(d)) : "";

  return {
    dbConnected: true,
    bibles: bibleRows.map(mapStoryBibleRow),
    pipelines: pipelineRows.map((r) => ({
      novelSlug: r.novel_slug,
      enabled: r.enabled,
      provider: (r.provider as FactoryProvider) || "zai-web",
      chatUrl: r.chat_url,
      autoPublish: r.auto_publish,
      publishIntervalHours: r.publish_interval_hours,
      publishTimeLocal: r.publish_time_local || "20:00",
      minWords: r.min_words,
      maxWords: r.max_words,
      productionMode:
        r.production_mode === "studio-quality" ? "studio-quality" : "economy",
      plannedChapters: Number(r.planned_chapters) || 0,
      structureTemplate: r.structure_template || "",
      enableCritic: Boolean(r.enable_critic),
      enableContextCache: Boolean(r.enable_context_cache),
      lintConfig: parseLintConfig(r.lint_config),
      recentChaptersMode: parseRecentChaptersMode(r.recent_chapters_mode),
      updatedAt: toIso(r.updated_at),
    })),
    jobs: jobRows.map(mapFactoryJobRow),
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

export async function getFactoryJobByIdDb(id: number): Promise<FactoryJob | null> {
  if (!isDatabaseConfigured()) return null;
  await ensureSchema();
  const sql = getSql();
  const [row] = await sql<FactoryJobDbRow[]>`
    SELECT id, novel_slug, target_chapter, status, stage, prompt_version,
           prompt_used, LENGTH(prompt_used)::int AS prompt_chars,
           qa_score, qa_notes, attempts, scheduled_publish_at, error_log,
           chapter_number, locked_at, lease_expires_at, worker_id, runner,
           updated_at, last_error, next_retry_at, created_at, finished_at
    FROM factory_jobs
    WHERE id = ${id}
    LIMIT 1
  `;
  return row ? mapFactoryJobRow(row) : null;
}

export async function upsertStoryBibleDb(
  bible: Omit<StoryBible, "updatedAt">
): Promise<void> {
  await ensureSchema();
  const sql = getSql();
  const loreGlossary = bible.loreGlossary?.trim() ?? "";
  const structuredEntities =
    bible.structuredEntities !== undefined
      ? parseStructuredEntities(bible.structuredEntities)
      : null;
  const pronounMatrix =
    bible.pronounMatrix !== undefined
      ? parsePronounMatrix(bible.pronounMatrix)
      : null;
  const continuityLedger =
    bible.continuityLedger !== undefined
      ? parseContinuityLedger(bible.continuityLedger)
      : null;
  const plotThreads =
    bible.plotThreads !== undefined ? parsePlotThreads(bible.plotThreads) : null;
  const referencePatternIds =
    bible.referencePatternIds !== undefined
      ? parseReferencePatternIds(bible.referencePatternIds)
      : null;
  const stylePack =
    bible.stylePack !== undefined ? parseStylePack(bible.stylePack) : null;

  await sql`
    INSERT INTO story_bibles (
      novel_slug, world_rules, characters, plot_outline, style_guide, current_arc,
      lore_glossary, structured_entities, pronoun_matrix, continuity_ledger, plot_threads, reference_pattern_ids, style_pack,
      target_words, updated_at
    )
    VALUES (
      ${bible.novelSlug}, ${bible.worldRules}, ${bible.characters}, ${bible.plotOutline},
      ${bible.styleGuide}, ${bible.currentArc}, ${loreGlossary},
      ${sql.json(structuredEntities ?? [])},
      ${sql.json(pronounMatrix ?? [])},
      ${sql.json(continuityLedger ?? [])},
      ${sql.json(plotThreads ?? [])},
      ${sql.json(referencePatternIds ?? [])},
      ${sql.json(stylePack ?? { exemplars: [], bannedPhrases: [], characterVoices: [] })},
      ${bible.targetWords}, NOW()
    )
    ON CONFLICT (novel_slug) DO UPDATE SET
      world_rules = EXCLUDED.world_rules,
      characters = EXCLUDED.characters,
      plot_outline = EXCLUDED.plot_outline,
      style_guide = EXCLUDED.style_guide,
      current_arc = EXCLUDED.current_arc,
      lore_glossary = EXCLUDED.lore_glossary,
      structured_entities = COALESCE(${structuredEntities ? sql.json(structuredEntities) : null}, story_bibles.structured_entities),
      pronoun_matrix = COALESCE(${pronounMatrix ? sql.json(pronounMatrix) : null}, story_bibles.pronoun_matrix),
      continuity_ledger = COALESCE(${continuityLedger ? sql.json(continuityLedger) : null}, story_bibles.continuity_ledger),
      plot_threads = COALESCE(${plotThreads ? sql.json(plotThreads) : null}, story_bibles.plot_threads),
      reference_pattern_ids = COALESCE(${referencePatternIds ? sql.json(referencePatternIds) : null}, story_bibles.reference_pattern_ids),
      style_pack = COALESCE(${stylePack ? sql.json(stylePack) : null}, story_bibles.style_pack),
      target_words = EXCLUDED.target_words,
      updated_at = NOW()
  `;
}

function extractPreviousTail(paragraphs: string[]): string {
  const selected: string[] = [];
  let chars = 0;
  for (let i = paragraphs.length - 1; i >= 0 && selected.length < 6; i--) {
    const p = paragraphs[i]?.trim();
    if (!p) continue;
    if (selected.length >= 2 && chars + p.length > 3500) break;
    selected.unshift(p);
    chars += p.length;
  }
  return selected.join("\n\n");
}

function buildMissingSummaryExcerpt(chapter: { title: string; content: string[] }): string {
  const first = chapter.content.slice(0, 2).join(" ").trim();
  const last = chapter.content.length > 2 ? chapter.content[chapter.content.length - 1]?.trim() ?? "" : "";
  const combined = last ? `${first} [...] ${last}` : first;
  return combined.slice(0, 550);
}

function buildContinuityPromptForChapter(options: {
  novel: { title: string; synopsis: string; chapters: Array<{ number: number; title: string; content: string[] }> };
  targetChapter: number;
  bible: StoryBible | null;
  summaries: ChapterSummary[];
  arcs?: StoryArc[];
  activeArc?: StoryArc | null;
  chapterBlueprint?: ChapterBlueprint | null;
  structureTemplate?: string;
  runner?: "local" | "cloud";
  recentChaptersMode?: RecentChaptersContextMode;
  minWords?: number;
  maxWords?: number;
  includeTail?: boolean;
}): {
  promptUsed: string;
  structureGuide: string;
  blocks: ContextBlockPreview[];
  estimatedTokens: number;
} {
  const {
    novel,
    targetChapter,
    bible,
    summaries,
    arcs = [],
    activeArc = null,
    chapterBlueprint = null,
    structureTemplate = "",
    runner = "local",
    recentChaptersMode = "auto",
    minWords,
    maxWords,
    includeTail = true,
  } = options;

  const cleanPriorSummaries = summaries
    .filter((s) => s.chapterNumber < targetChapter && !isCorruptedChapterSummary(s.summary))
    .sort((a, b) => a.chapterNumber - b.chapterNumber);

  const recentSummaries = cleanPriorSummaries.slice(-8);
  const earlierSummaries = cleanPriorSummaries.slice(0, Math.max(0, cleanPriorSummaries.length - 8));
  const summaryNumbers = new Set(cleanPriorSummaries.map((s) => s.chapterNumber));

  const priorChapters = [...novel.chapters]
    .filter((chapter) => chapter.number < targetChapter)
    .sort((a, b) => a.number - b.number);

  const detectedHint = detectChapterStructureHint(priorChapters);
  const structureGuide = [structureTemplate.trim(), detectedHint]
    .filter(Boolean)
    .join(" ");

  const recentMissingSummaries = includeTail
    ? priorChapters
        .slice(-5)
        .filter((chapter) => !summaryNumbers.has(chapter.number))
        .map((chapter) => ({
          number: chapter.number,
          title: chapter.title,
          snippet: buildMissingSummaryExcerpt(chapter),
        }))
    : [];

  const recentFullChapters =
    includeTail && runner === "cloud"
      ? priorChapters.slice(-2).map((ch) => ({
          number: ch.number,
          title: ch.title,
          content: ch.content,
        }))
      : [];

  const previous = priorChapters[priorChapters.length - 1];
  const previousChapterTail =
    includeTail && previous ? extractPreviousTail(previous.content) : "";

  const packed = packStudioContext({
    novelTitle: novel.title,
    novelSynopsis: novel.synopsis,
    targetChapter,
    bible,
    arcs,
    earlierSummaries,
    recentSummaries,
    recentMissingSummaries,
    recentFullChapters,
    recentChaptersMode,
    structureGuide,
    activeArc,
    chapterBlueprint,
    previousChapterNumber: previous?.number ?? targetChapter - 1,
    previousChapterTitle: previous?.title ?? "",
    previousChapterTail,
    targetWords: bible?.targetWords ?? 2500,
    minWords,
    maxWords,
    promptVersion: CURRENT_PROMPT_VERSION,
  });

  return {
    promptUsed: packed.promptUsed,
    structureGuide,
    blocks: packed.blocks,
    estimatedTokens: packed.estimatedTokens,
  };
}

export async function upsertFactoryPipelineDb(
  pipeline: Omit<FactoryPipeline, "updatedAt">,
  options?: { syncPendingRunner?: boolean }
): Promise<{ updatedPendingJobs: number }> {
  await ensureSchema();
  const sql = getSql();
  const productionMode: FactoryProductionMode =
    pipeline.productionMode === "studio-quality" ? "studio-quality" : "economy";
  const plannedChapters = Math.max(0, Math.floor(Number(pipeline.plannedChapters) || 0));
  const structureTemplate = pipeline.structureTemplate?.trim() ?? "";
  const enableCritic = Boolean(pipeline.enableCritic);
  const enableContextCache = Boolean(pipeline.enableContextCache);
  const lintConfig = parseLintConfig(pipeline.lintConfig);
  const recentChaptersMode =
    pipeline.recentChaptersMode !== undefined
      ? parseRecentChaptersMode(pipeline.recentChaptersMode)
      : null;
  await sql`
    INSERT INTO factory_pipelines (novel_slug, enabled, provider, chat_url, auto_publish, publish_interval_hours, publish_time_local, min_words, max_words, production_mode, planned_chapters, structure_template, enable_critic, enable_context_cache, lint_config, recent_chapters_mode, updated_at)
    VALUES (${pipeline.novelSlug}, ${pipeline.enabled}, ${pipeline.provider}, ${pipeline.chatUrl}, ${pipeline.autoPublish}, ${pipeline.publishIntervalHours}, ${pipeline.publishTimeLocal}, ${pipeline.minWords}, ${pipeline.maxWords}, ${productionMode}, ${plannedChapters}, ${structureTemplate}, ${enableCritic}, ${enableContextCache}, ${sql.json(lintConfig)}, ${recentChaptersMode ?? "auto"}, NOW())
    ON CONFLICT (novel_slug) DO UPDATE SET
      enabled = EXCLUDED.enabled,
      provider = EXCLUDED.provider,
      chat_url = EXCLUDED.chat_url,
      auto_publish = EXCLUDED.auto_publish,
      publish_interval_hours = EXCLUDED.publish_interval_hours,
      publish_time_local = EXCLUDED.publish_time_local,
      min_words = EXCLUDED.min_words,
      max_words = EXCLUDED.max_words,
      production_mode = EXCLUDED.production_mode,
      planned_chapters = EXCLUDED.planned_chapters,
      structure_template = EXCLUDED.structure_template,
      enable_critic = EXCLUDED.enable_critic,
      enable_context_cache = EXCLUDED.enable_context_cache,
      lint_config = COALESCE(${pipeline.lintConfig ? sql.json(lintConfig) : null}, factory_pipelines.lint_config),
      recent_chapters_mode = COALESCE(${recentChaptersMode}, factory_pipelines.recent_chapters_mode),
      updated_at = NOW()
  `;

  if (!options?.syncPendingRunner) {
    return { updatedPendingJobs: 0 };
  }

  const nextRunner = pipeline.provider === "zai-web" ? "local" : "cloud";
  const updated = await sql<{ id: number }[]>`
    UPDATE factory_jobs
    SET runner = ${nextRunner}, updated_at = NOW()
    WHERE novel_slug = ${pipeline.novelSlug}
      AND status IN ('pending', 'failed')
      AND runner <> ${nextRunner}
    RETURNING id
  `;
  return { updatedPendingJobs: updated.length };
}

export async function enqueueFactoryJobsDb(
  slug: string,
  count: number,
  requestedRunner?: "local" | "cloud"
): Promise<FactoryJob[]> {
  await ensureSchema();
  const sql = getSql();
  const { novel } = await getNovelFromStore(slug);
  if (!novel) throw new Error(`Novel "${slug}" not found`);

  return sql.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(hashtext('mocvan-factory-enqueue:' || ${slug}))`;

    const [{ max_ch }] = await tx<[{ max_ch: number }]>`
      SELECT COALESCE(MAX(number), 0)::int AS max_ch
      FROM chapters WHERE novel_slug = ${slug}
    `;
    const [{ max_job }] = await tx<[{ max_job: number }]>`
      SELECT COALESCE(MAX(target_chapter), 0)::int AS max_job
      FROM factory_jobs
      WHERE novel_slug = ${slug} AND status IN ('pending', 'running', 'qa_review', 'failed')
    `;
    const startChapter = Math.max(Number(max_ch), Number(max_job)) + 1;

    const [bibleRow] = await tx<StoryBibleDbRow[]>`
      SELECT novel_slug, world_rules, characters, plot_outline, style_guide, current_arc,
             lore_glossary, structured_entities, pronoun_matrix, continuity_ledger, plot_threads, reference_pattern_ids, style_pack,
             target_words, updated_at
      FROM story_bibles
      WHERE novel_slug = ${slug}
    `;

    const [pipelineRow] = await tx<Array<{
      publish_interval_hours: number;
      publish_time_local: string;
      provider: string;
      auto_publish: boolean;
      min_words: number;
      max_words: number;
      structure_template: string | null;
      recent_chapters_mode: string | null;
    }>>`SELECT publish_interval_hours, publish_time_local, provider, auto_publish, min_words, max_words, structure_template, recent_chapters_mode FROM factory_pipelines WHERE novel_slug = ${slug}`;

    const summaryRows = await tx<Array<{
      novel_slug: string; chapter_number: number; summary: string; key_events: string;
      character_states: string; created_at: Date;
    }>>`
      SELECT novel_slug, chapter_number, summary, key_events, character_states, created_at
      FROM chapter_summaries
      WHERE novel_slug = ${slug}
      ORDER BY chapter_number ASC
    `;

    const arcRows = await tx<StoryArcRow[]>`
      SELECT id, novel_slug, arc_index, title, start_chapter, end_chapter,
             goal, key_conflicts, resolution_target, status, created_at, updated_at
      FROM story_arcs
      WHERE novel_slug = ${slug}
      ORDER BY arc_index ASC
    `;
    const blueprintRows = await tx<ChapterBlueprintRow[]>`
      SELECT id, novel_slug, chapter_number, arc_id, working_title, scene_beats,
             must_include_hooks, continuity_notes, writing_mode, pinned_context_ids, excluded_context_ids,
             status, created_at, updated_at
      FROM chapter_blueprints
      WHERE novel_slug = ${slug}
    `;
    const arcs = arcRows.map(mapStoryArcRow);
    const blueprintMap = new Map(
      blueprintRows.map((row) => {
        const bp = mapChapterBlueprintRow(row);
        return [bp.chapterNumber, bp] as const;
      })
    );

    const bible: StoryBible | null = bibleRow ? mapStoryBibleRow(bibleRow) : null;

    const summaries: ChapterSummary[] = summaryRows.map((r) => ({
      novelSlug: r.novel_slug,
      chapterNumber: r.chapter_number,
      summary: r.summary,
      keyEvents: r.key_events,
      characterStates: r.character_states,
      createdAt: r.created_at.toISOString(),
    }));

    const intervalHours = pipelineRow?.publish_interval_hours ?? 0;
    const now = new Date();
    const created: FactoryJob[] = [];

    for (let i = 0; i < count; i++) {
      const targetChapter = startChapter + i;
      const runner = requestedRunner ?? (pipelineRow?.provider === "zai-web" ? "local" : "cloud");
      const activeArc =
        arcs.find(
          (a) => targetChapter >= a.startChapter && targetChapter <= a.endChapter
        ) ??
        arcs.find((a) => a.status === "active") ??
        null;
      const chapterBlueprint = blueprintMap.get(targetChapter) ?? null;
      const { promptUsed } = buildContinuityPromptForChapter({
        novel,
        targetChapter,
        bible,
        summaries,
        arcs,
        activeArc,
        chapterBlueprint,
        structureTemplate: pipelineRow?.structure_template ?? "",
        runner,
        recentChaptersMode: parseRecentChaptersMode(pipelineRow?.recent_chapters_mode),
        minWords: pipelineRow?.min_words ?? 1500,
        maxWords: pipelineRow?.max_words ?? 4000,
        includeTail: i === 0,
      });
      const scheduledPublishAt = intervalHours > 0
        ? computeScheduledPublishAt(now, i, intervalHours)
        : computeNextPublishSlot({ now, publishTimeLocal: pipelineRow?.publish_time_local || "20:00", intervalHours: 0 });

      const [inserted] = await tx<Array<{
        id: number; novel_slug: string; target_chapter: number; chapter_number: number | null;
        runner: string; status: string; stage: string | null; prompt_version: string | null;
        prompt_used: string; qa_score: number | null; qa_notes: string | null;
        attempts: number; scheduled_publish_at: string | null; error_log: string | null;
        locked_at: Date | string | null; lease_expires_at: Date | string | null; worker_id: string | null;
        updated_at: Date | string; last_error: string | null; next_retry_at: Date | string | null;
        created_at: Date | string; finished_at: Date | string | null;
      }>>`
        INSERT INTO factory_jobs (novel_slug, target_chapter, chapter_number, runner, status, stage, prompt_version, prompt_used, scheduled_publish_at)
        VALUES (${slug}, ${targetChapter}, ${targetChapter}, ${runner}, 'pending', 'queued', ${CURRENT_PROMPT_VERSION}, ${promptUsed}, ${scheduledPublishAt})
        RETURNING *
      `;

      created.push({
        id: inserted.id,
        novelSlug: inserted.novel_slug,
        targetChapter: inserted.target_chapter,
        chapterNumber: inserted.chapter_number ?? inserted.target_chapter,
        status: inserted.status as FactoryJobStatus,
        stage: (inserted.stage as FactoryJobStage) || "queued",
        promptVersion: inserted.prompt_version || CURRENT_PROMPT_VERSION,
        promptUsed: inserted.prompt_used,
        qaScore: inserted.qa_score,
        qaNotes: inserted.qa_notes,
        attempts: inserted.attempts,
        scheduledPublishAt: inserted.scheduled_publish_at,
        errorLog: inserted.error_log,
        lastError: null,
        nextRetryAt: null,
        runner: inserted.runner === "cloud" ? "cloud" : "local",
        workerId: null,
        lockedAt: null,
        leaseExpiresAt: null,
        updatedAt: inserted.created_at instanceof Date ? inserted.created_at.toISOString() : String(inserted.created_at),
        createdAt: inserted.created_at instanceof Date ? inserted.created_at.toISOString() : String(inserted.created_at),
        finishedAt: inserted.finished_at instanceof Date ? inserted.finished_at.toISOString() : inserted.finished_at ? String(inserted.finished_at) : null,
      });
    }

    return created;
  });
}

export async function updateFactoryJobDb(
  id: number,
  patch: {
    status?: FactoryJobStatus;
    runner?: "local" | "cloud";
    qaScore?: number | null;
    qaNotes?: string | null;
    attempts?: number;
    errorLog?: string | null;
  }
): Promise<void> {
  await ensureSchema();
  const sql = getSql();
  const [current] = await sql<{ status: string }[]>`
    SELECT status FROM factory_jobs WHERE id = ${id}
  `;
  if (!current) throw new FactoryJobConflictError("Job không tồn tại.");

  if (patch.status && patch.status !== current.status) {
    try {
      assertFactoryJobTransition(
        current.status as FactoryJobStatusValue,
        patch.status as FactoryJobStatusValue
      );
    } catch (error) {
      throw new FactoryJobConflictError(
        error instanceof Error ? error.message : "Chuyển trạng thái job không hợp lệ."
      );
    }
  }

  const nextStatus = patch.status ?? current.status;
  if (patch.runner && nextStatus !== "pending" && nextStatus !== "failed") {
    throw new FactoryJobConflictError("Chỉ có thể đổi runner khi job đang chờ xử lý hoặc lỗi.");
  }

  const isFinished = patch.status === "completed" || patch.status === "failed";
  await sql`
    UPDATE factory_jobs SET
      status = COALESCE(${patch.status ?? null}, status),
      runner = COALESCE(${patch.runner ?? null}, runner),
      qa_score = COALESCE(${patch.qaScore ?? null}, qa_score),
      qa_notes = COALESCE(${patch.qaNotes ?? null}, qa_notes),
      attempts = COALESCE(${patch.attempts ?? null}, attempts),
      error_log = COALESCE(${patch.errorLog ?? null}, error_log),
      last_error = COALESCE(${patch.errorLog ?? null}, last_error),
      finished_at = CASE WHEN ${isFinished} THEN NOW() ELSE finished_at END,
      worker_id = CASE WHEN ${patch.status === "pending"} THEN NULL ELSE worker_id END,
      locked_at = CASE WHEN ${patch.status === "pending"} THEN NULL ELSE locked_at END,
      lease_expires_at = CASE WHEN ${patch.status === "pending"} THEN NULL ELSE lease_expires_at END,
      next_retry_at = CASE WHEN ${patch.status === "pending"} THEN NOW() ELSE next_retry_at END,
      updated_at = NOW()
    WHERE id = ${id}
  `;
}

export async function prepareCloudJobForImmediateRunDb(id: number): Promise<void> {
  await ensureSchema();
  const sql = getSql();
  await sql`
    UPDATE factory_jobs
    SET status = 'pending',
        runner = 'cloud',
        attempts = CASE WHEN status = 'failed' THEN 0 ELSE attempts END,
        error_log = CASE WHEN status = 'failed' THEN NULL ELSE error_log END,
        last_error = CASE WHEN status = 'failed' THEN NULL ELSE last_error END,
        worker_id = NULL,
        locked_at = NULL,
        lease_expires_at = NULL,
        finished_at = NULL,
        next_retry_at = NOW(),
        updated_at = NOW()
    WHERE id = ${id}
      AND status IN ('pending', 'failed')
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

export interface ClaimedFactoryJob {
  id: number;
  novelSlug: string;
  targetChapter: number;
  promptUsed: string;
  scheduledPublishAt: string | null;
  runner: "local" | "cloud";
  workerId: string;
  targetWords: number;
  minWords: number;
  maxWords: number;
  productionMode: FactoryProductionMode;
  enableCritic: boolean;
  enableContextCache: boolean;
  staticCachePrefix?: string;
  dynamicPromptSuffix?: string;
  structureGuide: string;
  previousChapterTail?: string;
  stage: FactoryJobStage;
  stagePayload: FactoryJobStagePayload;
  promptVersion: string;
  lintConfig?: ProseLintConfig;
  writingMode?: ChapterWritingMode;
  workingTitle?: string;
  sceneBeats?: SceneBeat[];
}

export async function saveFactoryJobStageDb(
  id: number,
  workerId: string,
  stage: FactoryJobStage,
  stagePayload: FactoryJobStagePayload
): Promise<void> {
  if (!isDatabaseConfigured()) return;
  await ensureSchema();
  const sql = getSql();
  await sql`
    UPDATE factory_jobs
    SET stage = ${stage},
        stage_payload = ${sql.json({
          ...stagePayload,
          updatedAt: new Date().toISOString(),
        })},
        updated_at = NOW()
    WHERE id = ${id}
      AND status = 'running'
      AND worker_id = ${workerId}
  `;
}

export async function recoverExpiredFactoryLeasesDb(options?: {
  leaseMinutes?: number;
  maxAttempts?: number;
}): Promise<number> {
  await ensureSchema();
  const sql = getSql();
  const leaseMinutes = Math.max(1, options?.leaseMinutes ?? (Number(process.env.LEASE_MINUTES) || 15));
  const maxAttempts = Math.max(1, options?.maxAttempts ?? (Number(process.env.MAX_ATTEMPTS) || 3));

  const recovered = await sql<{ id: number }[]>`
    UPDATE factory_jobs
    SET status = CASE
          WHEN attempts >= ${maxAttempts} THEN 'failed'
          ELSE 'pending'
        END,
        last_error = CASE
          WHEN attempts >= ${maxAttempts} THEN 'Lease hết hạn; đã đạt số lần thử tối đa.'
          ELSE 'Lease hết hạn; job đã được trả về hàng đợi.'
        END,
        error_log = CASE
          WHEN attempts >= ${maxAttempts} THEN 'Lease hết hạn; đã đạt số lần thử tối đa.'
          ELSE 'Lease hết hạn; job đã được trả về hàng đợi.'
        END,
        next_retry_at = CASE
          WHEN attempts >= ${maxAttempts} THEN NULL
          ELSE NOW() + interval '30 seconds'
        END,
        worker_id = NULL,
        locked_at = NULL,
        lease_expires_at = NULL,
        finished_at = CASE WHEN attempts >= ${maxAttempts} THEN NOW() ELSE finished_at END,
        updated_at = NOW()
    WHERE status = 'running'
      AND lease_expires_at IS NOT NULL
      AND lease_expires_at < NOW()
    RETURNING id
  `;

  void leaseMinutes;
  return recovered.length;
}

export async function claimFactoryJobDb(
  runner: "local" | "cloud",
  workerId: string,
  novelSlug?: string
): Promise<ClaimedFactoryJob | null> {
  await ensureSchema();
  await recoverExpiredFactoryLeasesDb();
  const sql = getSql();
  const leaseMinutes = Math.max(1, Number(process.env.LEASE_MINUTES) || 15);

  const [job] = await sql<
    Array<{
      id: number;
      novel_slug: string;
      target_chapter: number;
      scheduled_publish_at: string | null;
      runner: string;
      stage: string | null;
      stage_payload: unknown;
      prompt_version: string | null;
    }>
  >`
    UPDATE factory_jobs j
    SET status = 'running',
        runner = ${runner},
        worker_id = ${workerId},
        locked_at = NOW(),
        lease_expires_at = NOW() + (${leaseMinutes}::text || ' minutes')::interval,
        updated_at = NOW()
    WHERE j.id = (
      SELECT candidate.id
      FROM factory_jobs candidate
      WHERE candidate.status = 'pending'
        AND candidate.runner = ${runner}
        AND (${novelSlug ?? null}::text IS NULL OR candidate.novel_slug = ${novelSlug ?? null}::text)
        AND (candidate.next_retry_at IS NULL OR candidate.next_retry_at <= NOW())
        AND NOT EXISTS (
          SELECT 1
          FROM generate_series(1, GREATEST(candidate.target_chapter - 1, 0)) AS expected(number)
          WHERE NOT EXISTS (
            SELECT 1 FROM chapters c
            WHERE c.novel_slug = candidate.novel_slug
              AND c.number = expected.number
          )
        )
        AND NOT EXISTS (
          SELECT 1
          FROM factory_jobs earlier
          WHERE earlier.novel_slug = candidate.novel_slug
            AND earlier.target_chapter < candidate.target_chapter
            AND earlier.status IN ('pending', 'running', 'qa_review', 'failed')
        )
      ORDER BY candidate.created_at ASC, candidate.target_chapter ASC
      FOR UPDATE SKIP LOCKED
      LIMIT 1
    )
    RETURNING j.id, j.novel_slug, j.target_chapter, j.scheduled_publish_at, j.runner, j.stage, j.stage_payload, j.prompt_version
  `;

  if (!job) return null;

  const { novel } = await getNovelFromStore(job.novel_slug);
  if (!novel) {
    throw new Error(`Novel "${job.novel_slug}" not found`);
  }

  const [bibleRows, pipelineRows, summaryRows, arcRows, blueprintRows] = await Promise.all([
    sql<StoryBibleDbRow[]>`
      SELECT novel_slug, world_rules, characters, plot_outline, style_guide, current_arc,
             lore_glossary, structured_entities, pronoun_matrix, continuity_ledger, plot_threads, reference_pattern_ids, style_pack,
             target_words, updated_at
      FROM story_bibles
      WHERE novel_slug = ${job.novel_slug}
    `,
    sql<
      Array<{ min_words: number; max_words: number; production_mode: string | null; structure_template: string | null; enable_critic: boolean | null; enable_context_cache: boolean | null; lint_config: unknown; recent_chapters_mode: string | null }>
    >`SELECT min_words, max_words, production_mode, structure_template, enable_critic, enable_context_cache, lint_config, recent_chapters_mode FROM factory_pipelines WHERE novel_slug = ${job.novel_slug}`,
    sql<
      Array<{ novel_slug: string; chapter_number: number; summary: string; key_events: string; character_states: string; created_at: Date }>
    >`
      SELECT novel_slug, chapter_number, summary, key_events, character_states, created_at
      FROM chapter_summaries
      WHERE novel_slug = ${job.novel_slug} AND chapter_number < ${job.target_chapter}
      ORDER BY chapter_number ASC
    `,
    sql<StoryArcRow[]>`
      SELECT id, novel_slug, arc_index, title, start_chapter, end_chapter,
             goal, key_conflicts, resolution_target, status, created_at, updated_at
      FROM story_arcs
      WHERE novel_slug = ${job.novel_slug}
      ORDER BY arc_index ASC
    `,
    sql<ChapterBlueprintRow[]>`
      SELECT id, novel_slug, chapter_number, arc_id, working_title, scene_beats,
             must_include_hooks, continuity_notes, writing_mode, pinned_context_ids, excluded_context_ids,
             status, created_at, updated_at
      FROM chapter_blueprints
      WHERE novel_slug = ${job.novel_slug} AND chapter_number = ${job.target_chapter}
    `,
  ]);

  const bibleRow = bibleRows[0];
  const bible = bibleRow ? mapStoryBibleRow(bibleRow) : null;

  const minWords = pipelineRows[0]?.min_words ?? 1500;
  const maxWords = pipelineRows[0]?.max_words ?? 4000;
  const productionMode: FactoryProductionMode =
    pipelineRows[0]?.production_mode === "studio-quality"
      ? "studio-quality"
      : "economy";
  const enableCritic = Boolean(pipelineRows[0]?.enable_critic);
  const enableContextCache = Boolean(pipelineRows[0]?.enable_context_cache);
  const targetWords = bible?.targetWords ?? 2500;

  const allSummaries = summaryRows.map((row) => ({
    novelSlug: row.novel_slug,
    chapterNumber: row.chapter_number,
    summary: row.summary,
    keyEvents: row.key_events,
    characterStates: row.character_states,
    createdAt: row.created_at.toISOString(),
  }));

  const arcs = arcRows.map(mapStoryArcRow);
  const activeArc =
    arcs.find(
      (a) => job.target_chapter >= a.startChapter && job.target_chapter <= a.endChapter
    ) ??
    arcs.find((a) => a.status === "active") ??
    null;
  const chapterBlueprint = blueprintRows[0]
    ? mapChapterBlueprintRow(blueprintRows[0])
    : null;

  const { promptUsed, structureGuide } = buildContinuityPromptForChapter({
    novel,
    targetChapter: job.target_chapter,
    bible,
    summaries: allSummaries,
    arcs,
    activeArc,
    chapterBlueprint,
    structureTemplate: pipelineRows[0]?.structure_template ?? "",
    runner,
    recentChaptersMode: parseRecentChaptersMode(pipelineRows[0]?.recent_chapters_mode),
    minWords,
    maxWords,
    includeTail: true,
  });

  await sql`
    UPDATE factory_jobs
    SET prompt_used = ${promptUsed},
        prompt_version = ${CURRENT_PROMPT_VERSION},
        updated_at = NOW()
    WHERE id = ${job.id}
  `;

  const prevChapter = [...novel.chapters]
    .filter((ch) => ch.number < job.target_chapter)
    .sort((a, b) => a.number - b.number)
    .pop();
  const previousChapterTail = prevChapter ? extractPreviousTail(prevChapter.content) : "";

  let staticCachePrefix: string | undefined;
  let dynamicPromptSuffix: string | undefined;
  if (enableContextCache && promptUsed.length >= 8000) {
    const marker = "\n\n## Tóm tắt & Trí nhớ các chương gần nhất";
    const idx = promptUsed.indexOf(marker);
    if (idx > 6000) {
      staticCachePrefix = promptUsed.slice(0, idx).trim();
      dynamicPromptSuffix = promptUsed.slice(idx).trim();
    }
  }

  return {
    id: job.id,
    novelSlug: job.novel_slug,
    targetChapter: job.target_chapter,
    promptUsed,
    scheduledPublishAt: job.scheduled_publish_at,
    runner,
    workerId,
    targetWords,
    minWords,
    maxWords,
    productionMode,
    enableCritic,
    enableContextCache,
    staticCachePrefix,
    dynamicPromptSuffix,
    structureGuide,
    previousChapterTail,
    stage: (job.stage as FactoryJobStage) || "queued",
    stagePayload: parseStagePayload(job.stage_payload),
    promptVersion: job.prompt_version || CURRENT_PROMPT_VERSION,
    lintConfig: parseLintConfig(pipelineRows[0]?.lint_config),
    writingMode: chapterBlueprint?.writingMode ?? "standard",
    workingTitle: chapterBlueprint?.workingTitle ?? "",
    sceneBeats: chapterBlueprint?.sceneBeats ?? [],
  };
}

export async function getFactoryContextPreviewDb(
  novelSlug: string,
  runnerOverride?: "local" | "cloud"
): Promise<{
  novelSlug: string;
  targetChapter: number;
  runner: "local" | "cloud";
  recentChaptersMode: RecentChaptersContextMode;
  promptPreview: string;
  estimatedTokens: number;
  blocks: ContextBlockPreview[];
  pinnedContextIds: string[];
  excludedContextIds: string[];
  structureGuide: string;
  totalChapters: number;
  cleanSummaryCount: number;
  corruptedChapters: number[];
  missingChapters: number[];
}> {
  if (!isDatabaseConfigured()) throw new Error("DATABASE_URL is not configured");
  await ensureSchema();
  const sql = getSql();
  const { novel } = await getNovelFromStore(novelSlug);
  if (!novel) throw new Error(`Novel "${novelSlug}" not found`);

  const [bibleRows, pipelineRows, summaryRows, arcRows, blueprintRows] = await Promise.all([
    sql<StoryBibleDbRow[]>`
      SELECT novel_slug, world_rules, characters, plot_outline, style_guide, current_arc,
             lore_glossary, structured_entities, pronoun_matrix, continuity_ledger, plot_threads, reference_pattern_ids, style_pack,
             target_words, updated_at
      FROM story_bibles
      WHERE novel_slug = ${novelSlug}
    `,
    sql<Array<{ provider: string; min_words: number; max_words: number; structure_template: string | null; recent_chapters_mode: string | null }>>`
      SELECT provider, min_words, max_words, structure_template, recent_chapters_mode FROM factory_pipelines WHERE novel_slug = ${novelSlug}
    `,
    sql<Array<{
      novel_slug: string; chapter_number: number; summary: string; key_events: string;
      character_states: string; created_at: Date;
    }>>`
      SELECT novel_slug, chapter_number, summary, key_events, character_states, created_at
      FROM chapter_summaries
      WHERE novel_slug = ${novelSlug}
      ORDER BY chapter_number ASC
    `,
    sql<StoryArcRow[]>`
      SELECT id, novel_slug, arc_index, title, start_chapter, end_chapter,
             goal, key_conflicts, resolution_target, status, created_at, updated_at
      FROM story_arcs
      WHERE novel_slug = ${novelSlug}
      ORDER BY arc_index ASC
    `,
    sql<ChapterBlueprintRow[]>`
      SELECT id, novel_slug, chapter_number, arc_id, working_title, scene_beats,
             must_include_hooks, continuity_notes, pinned_context_ids, excluded_context_ids,
             status, created_at, updated_at
      FROM chapter_blueprints
      WHERE novel_slug = ${novelSlug}
    `,
  ]);

  const sortedChapters = [...novel.chapters].sort((a, b) => a.number - b.number);
  const latestNum = sortedChapters.length > 0 ? sortedChapters[sortedChapters.length - 1].number : 0;
  const targetChapter = latestNum + 1;
  const pipeline = pipelineRows[0];
  const runner = runnerOverride ?? (pipeline?.provider === "zai-web" ? "local" : "cloud");

  const bibleRow = bibleRows[0];
  const bible: StoryBible | null = bibleRow ? mapStoryBibleRow(bibleRow) : null;

  const summaries: ChapterSummary[] = summaryRows.map((row) => ({
    novelSlug: row.novel_slug,
    chapterNumber: row.chapter_number,
    summary: row.summary,
    keyEvents: row.key_events,
    characterStates: row.character_states,
    createdAt: row.created_at.toISOString(),
  }));

  const summaryMap = new Map(summaries.map((s) => [s.chapterNumber, s]));
  const corruptedChapters: number[] = [];
  const missingChapters: number[] = [];
  let cleanSummaryCount = 0;

  for (const ch of sortedChapters) {
    const sum = summaryMap.get(ch.number);
    if (!sum) missingChapters.push(ch.number);
    else if (isCorruptedChapterSummary(sum.summary)) corruptedChapters.push(ch.number);
    else cleanSummaryCount += 1;
  }

  const arcs = arcRows.map(mapStoryArcRow);
  const activeArc =
    arcs.find((a) => targetChapter >= a.startChapter && targetChapter <= a.endChapter) ??
    arcs.find((a) => a.status === "active") ??
    null;
  const matchedBlueprintRow = blueprintRows.find((r) => r.chapter_number === targetChapter);
  const chapterBlueprint = matchedBlueprintRow
    ? mapChapterBlueprintRow(matchedBlueprintRow)
    : null;

  const recentChaptersMode = parseRecentChaptersMode(pipeline?.recent_chapters_mode);
  const { promptUsed, structureGuide, blocks, estimatedTokens } = buildContinuityPromptForChapter({
    novel,
    targetChapter,
    bible,
    summaries,
    arcs,
    activeArc,
    chapterBlueprint,
    structureTemplate: pipelineRows[0]?.structure_template ?? "",
    runner,
    recentChaptersMode,
    minWords: pipeline?.min_words ?? 1500,
    maxWords: pipeline?.max_words ?? 4000,
    includeTail: true,
  });

  return {
    novelSlug,
    targetChapter,
    runner,
    recentChaptersMode,
    promptPreview: promptUsed,
    estimatedTokens,
    blocks,
    pinnedContextIds: chapterBlueprint?.pinnedContextIds ?? [],
    excludedContextIds: chapterBlueprint?.excludedContextIds ?? [],
    structureGuide,
    totalChapters: sortedChapters.length,
    cleanSummaryCount,
    corruptedChapters,
    missingChapters,
  };
}

export interface WorkerJobSubmitInput {
  workerId: string;
  title?: string;
  content: string;
  summary?: string;
  keyEvents?: string;
  characterStates?: string;
  lintIssues?: LintIssue[];
  stage?: FactoryJobStage;
}

export async function heartbeatFactoryJobDb(
  id: number,
  workerId: string
): Promise<boolean> {
  await ensureSchema();
  const sql = getSql();
  const leaseMinutes = Math.max(1, Number(process.env.LEASE_MINUTES) || 15);
  const updated = await sql<{ id: number }[]>`
    UPDATE factory_jobs
    SET lease_expires_at = NOW() + (${leaseMinutes}::text || ' minutes')::interval,
        updated_at = NOW()
    WHERE id = ${id}
      AND status = 'running'
      AND worker_id = ${workerId}
    RETURNING id
  `;
  return updated.length === 1;
}

export async function failFactoryJobInfraDb(
  id: number,
  input: {
    workerId: string;
    code: string;
    message: string;
  }
): Promise<boolean> {
  await ensureSchema();
  const sql = getSql();
  const updated = await sql<{ id: number }[]>`
    UPDATE factory_jobs
    SET status = 'pending',
        last_error = ${input.code},
        error_log = ${input.message.slice(0, 500)},
        next_retry_at = NOW() + interval '30 seconds',
        worker_id = NULL,
        locked_at = NULL,
        lease_expires_at = NULL,
        updated_at = NOW()
    WHERE id = ${id}
      AND status = 'running'
      AND worker_id = ${input.workerId}
    RETURNING id
  `;
  return updated.length === 1;
}

export async function submitJobResultDb(
  id: number,
  input: WorkerJobSubmitInput
): Promise<{
  status: FactoryJobStatus;
  qaScore: number;
  qaNotes: string;
  chapterInserted: boolean;
  idempotent: boolean;
}> {
  await ensureSchema();
  const sql = getSql();
  const maxAttempts = Math.max(1, Number(process.env.MAX_ATTEMPTS) || 3);

  return sql.begin(async (tx) => {
    const [job] = await tx<
      Array<{
        id: number;
        novel_slug: string;
        target_chapter: number;
        status: string;
        worker_id: string | null;
        attempts: number;
        scheduled_publish_at: string | null;
        prompt_used: string;
        prompt_version: string | null;
      }>
    >`
      SELECT id, novel_slug, target_chapter, status, worker_id, attempts,
             scheduled_publish_at, prompt_used, prompt_version
      FROM factory_jobs
      WHERE id = ${id}
      FOR UPDATE
    `;

    if (!job) throw new FactoryJobConflictError("Job không tồn tại.");
    if (job.status !== "running") {
      if (job.status === "completed" || job.status === "qa_review") {
        return {
          status: job.status as FactoryJobStatus,
          qaScore: 0,
          qaNotes: "Kết quả đã được xử lý trước đó.",
          chapterInserted: false,
          idempotent: true,
        };
      }
      throw new FactoryJobConflictError("Job không ở trạng thái running.");
    }
    if (job.worker_id !== input.workerId) {
      throw new FactoryJobConflictError("workerId không khớp với lease job.");
    }

    const raw = typeof input.content === "string" ? input.content : "";
    const cleaned = cleanGeneratedProse(raw);
    const parsed = parseFactoryChapter(cleaned, job.target_chapter);

    const title = parsed?.title
      ? `# Chương ${job.target_chapter}: ${parsed.title}`
      : `# Chương ${job.target_chapter}: ${input.title?.trim() || "Không rõ tiêu đề"}`;
    const content = parsed?.content ?? [];

    const [pipeline] = await tx<
      Array<{ auto_publish: boolean; min_words: number; max_words: number; lint_config: unknown }>
    >`SELECT auto_publish, min_words, max_words, lint_config FROM factory_pipelines WHERE novel_slug = ${job.novel_slug}`;

    const [bibleRow] = await tx<
      Array<{
        lore_glossary: string | null;
        characters: string | null;
        structured_entities?: unknown;
        style_pack?: unknown;
      }>
    >`
      SELECT lore_glossary, characters, structured_entities, style_pack FROM story_bibles WHERE novel_slug = ${job.novel_slug}
    `;

    const [previous] = await tx<{ content: string[] | string }[]>`
      SELECT content FROM chapters
      WHERE novel_slug = ${job.novel_slug}
        AND number = ${job.target_chapter - 1}
    `;

    let previousEnding = "";
    if (previous?.content) {
      if (Array.isArray(previous.content)) previousEnding = previous.content.slice(-3).join("\n\n");
      else {
        try {
          const parsedContent = JSON.parse(previous.content);
          previousEnding = Array.isArray(parsedContent) ? parsedContent.slice(-3).join("\n\n") : "";
        } catch {
          previousEnding = "";
        }
      }
    }

    const recent = await tx<{ summary: string }[]>`
      SELECT summary FROM chapter_summaries
      WHERE novel_slug = ${job.novel_slug}
      ORDER BY chapter_number DESC
      LIMIT 5
    `;

    const qa = evaluateChapterQuality({
      title,
      content,
      summary: input.summary,
      expectedNumber: job.target_chapter,
      minWords: pipeline?.min_words ?? 1500,
      maxWords: pipeline?.max_words ?? 4000,
      previousEnding,
      recentSummaries: recent.map((row) => row.summary),
    });

    const keyEvents = input.keyEvents?.trim() ?? "";
    const characterStates = input.characterStates?.trim() ?? "";
    const lintConfig = parseLintConfig(pipeline?.lint_config);
    const lintIssues =
      input.lintIssues ??
      lintVietnameseProse({
        paragraphs: content,
        loreGlossary: bibleRow?.lore_glossary,
        characters: bibleRow?.characters,
        structuredEntities: bibleRow ? parseStructuredEntities(bibleRow.structured_entities) : [],
        stylePack: bibleRow ? parseStylePack(bibleRow.style_pack) : undefined,
        config: lintConfig,
      });

    const wordDiscipline = evaluateWordCountDiscipline({
      wordCount: qa.wordCount,
      minWords: pipeline?.min_words ?? 1500,
      maxWords: pipeline?.max_words ?? 4000,
      toleranceRatio: lintConfig.wordCountToleranceRatio,
    });
    if (wordDiscipline.softWarning && !qa.softWarnings.includes(wordDiscipline.softWarning)) {
      qa.softWarnings.push(wordDiscipline.softWarning);
    }

    const jobPromptVersion = job.prompt_version || CURRENT_PROMPT_VERSION;
    const [existingDraft] = await tx<
      Array<{ initial_content: unknown; qa_json: unknown }>
    >`SELECT initial_content, qa_json FROM factory_job_drafts WHERE job_id = ${job.id}`;
    const existingDraftQa = existingDraft ? parseQaJson(existingDraft.qa_json) : {};
    const awaitingFreshInitial = existingDraftQa.awaitingFreshInitial === true;

    const nextQaPayload = {
      hardErrors: qa.hardErrors,
      softWarnings: qa.softWarnings,
      score: qa.score,
      wordCount: qa.wordCount,
      keyEvents,
      characterStates,
      lintIssues,
    };

    await tx`
      INSERT INTO factory_job_drafts (
        job_id, title, content, summary, qa_json,
        initial_title, initial_content, prompt_version, polish_count, updated_at
      )
      VALUES (
        ${job.id},
        ${title},
        ${tx.json(content)},
        ${input.summary?.trim() ?? ""},
        ${tx.json(nextQaPayload)},
        ${title},
        ${tx.json(content)},
        ${jobPromptVersion},
        0,
        NOW()
      )
      ON CONFLICT (job_id) DO UPDATE SET
        title = EXCLUDED.title,
        content = EXCLUDED.content,
        summary = EXCLUDED.summary,
        qa_json = EXCLUDED.qa_json,
        initial_title = CASE
          WHEN ${awaitingFreshInitial} OR factory_job_drafts.initial_content IS NULL
            THEN EXCLUDED.initial_title
          ELSE factory_job_drafts.initial_title
        END,
        initial_content = CASE
          WHEN ${awaitingFreshInitial} OR factory_job_drafts.initial_content IS NULL
            THEN EXCLUDED.initial_content
          ELSE factory_job_drafts.initial_content
        END,
        prompt_version = CASE
          WHEN ${awaitingFreshInitial} OR factory_job_drafts.initial_content IS NULL
            THEN EXCLUDED.prompt_version
          ELSE factory_job_drafts.prompt_version
        END,
        polish_count = CASE
          WHEN ${awaitingFreshInitial} THEN 0
          ELSE factory_job_drafts.polish_count
        END,
        human_decision = CASE
          WHEN ${awaitingFreshInitial} THEN NULL
          ELSE factory_job_drafts.human_decision
        END,
        decision_reasons = CASE
          WHEN ${awaitingFreshInitial} THEN '[]'::jsonb
          ELSE factory_job_drafts.decision_reasons
        END,
        edit_ratio = CASE
          WHEN ${awaitingFreshInitial} THEN NULL
          ELSE factory_job_drafts.edit_ratio
        END,
        updated_at = NOW()
    `;

    if (qa.hardErrors.length > 0) {
      const nextAttempts = job.attempts + 1;
      const exhausted = nextAttempts >= maxAttempts;
      await tx`
        UPDATE factory_jobs
        SET status = ${exhausted ? "failed" : "pending"},
            attempts = ${nextAttempts},
            qa_score = ${qa.score},
            qa_notes = ${qa.hardErrors.join("; ")},
            last_error = ${qa.hardErrors.join("; ").slice(0, 500)},
            error_log = ${qa.hardErrors.join("; ").slice(0, 500)},
            next_retry_at = ${exhausted ? null : new Date(Date.now() + 30_000)},
            worker_id = NULL,
            locked_at = NULL,
            lease_expires_at = NULL,
            finished_at = ${exhausted ? new Date() : null},
            updated_at = NOW()
        WHERE id = ${job.id}
      `;
      return {
        status: exhausted ? "failed" : "pending",
        qaScore: qa.score,
        qaNotes: qa.hardErrors.join("; "),
        chapterInserted: false,
        idempotent: false,
      };
    }

    if (qa.softWarnings.length > 0 || !pipeline?.auto_publish) {
      await tx`
        UPDATE factory_jobs
        SET status = 'qa_review',
            stage = ${input.stage ?? "summary_done"},
            attempts = attempts,
            qa_score = ${qa.score},
            qa_notes = ${qa.softWarnings.join("; ") || "Đang chờ duyệt QA theo cấu hình pipeline."},
            worker_id = NULL,
            locked_at = NULL,
            lease_expires_at = NULL,
            finished_at = NULL,
            updated_at = NOW()
        WHERE id = ${job.id}
      `;
      await tx`
        UPDATE chapter_blueprints
        SET status = 'drafted', updated_at = NOW()
        WHERE novel_slug = ${job.novel_slug}
          AND chapter_number = ${job.target_chapter}
          AND status = 'planned'
      `;
      return {
        status: "qa_review",
        qaScore: qa.score,
        qaNotes: qa.softWarnings.join("; ") || "Đang chờ duyệt QA theo cấu hình pipeline.",
        chapterInserted: false,
        idempotent: false,
      };
    }

    const scheduledPublishAt = job.scheduled_publish_at;
    const [inserted] = await tx<{ novel_slug: string }[]>`
      INSERT INTO chapters (
        novel_slug, number, title, content, updated_at,
        is_published, publish_at, source
      )
      VALUES (
        ${job.novel_slug}, ${job.target_chapter},
        ${parsed?.title || input.title?.trim() || `Chương ${job.target_chapter}`},
        ${tx.json(content)}, NOW()::text,
        ${scheduledPublishAt ? false : true}, ${scheduledPublishAt}, 'factory-job'
      )
      ON CONFLICT (novel_slug, number) DO NOTHING
      RETURNING novel_slug
    `;

    if (!inserted) {
      await tx`
        UPDATE factory_jobs
        SET status = 'qa_review',
            qa_score = ${qa.score},
            qa_notes = 'Số chương đã tồn tại; không ghi đè. Cần kiểm tra thủ công.',
            worker_id = NULL,
            locked_at = NULL,
            lease_expires_at = NULL,
            updated_at = NOW()
        WHERE id = ${job.id}
      `;
      await tx`
        UPDATE chapter_blueprints
        SET status = 'drafted', updated_at = NOW()
        WHERE novel_slug = ${job.novel_slug}
          AND chapter_number = ${job.target_chapter}
          AND status = 'planned'
      `;
      return {
        status: "qa_review",
        qaScore: qa.score,
        qaNotes: "Số chương đã tồn tại; không ghi đè. Cần kiểm tra thủ công.",
        chapterInserted: false,
        idempotent: true,
      };
    }

    await tx`
      INSERT INTO chapter_summaries (novel_slug, chapter_number, summary, key_events, character_states)
      VALUES (${job.novel_slug}, ${job.target_chapter}, ${input.summary?.trim() || ""}, ${keyEvents}, ${characterStates})
      ON CONFLICT (novel_slug, chapter_number) DO UPDATE SET
        summary = EXCLUDED.summary,
        key_events = EXCLUDED.key_events,
        character_states = EXCLUDED.character_states,
        created_at = NOW()
    `;

    await tx`
      UPDATE factory_jobs
      SET status = 'completed',
          stage = ${input.stage ?? "summary_done"},
          qa_score = ${qa.score},
          qa_notes = ${qa.softWarnings.join("; ") || "Đạt QA và tự động xuất bản theo pipeline."},
          worker_id = NULL,
          locked_at = NULL,
          lease_expires_at = NULL,
          finished_at = NOW(),
          updated_at = NOW()
      WHERE id = ${job.id}
    `;
    await tx`
      UPDATE chapter_blueprints
      SET status = 'approved', updated_at = NOW()
      WHERE novel_slug = ${job.novel_slug}
        AND chapter_number = ${job.target_chapter}
    `;

    return {
      status: "completed",
      qaScore: qa.score,
      qaNotes: qa.softWarnings.join("; ") || "Đạt QA.",
      chapterInserted: true,
      idempotent: false,
    };
  });
}

export async function approveFactoryDraftDb(
  id: number,
  input: {
    title?: string;
    content?: string[];
    summary?: string;
    keyEvents?: string;
    characterStates?: string;
    decisionReasons?: string[];
    publishNow?: boolean;
  }
): Promise<{
  qaScore: number;
  qaNotes: string;
  editRatio: number;
  humanDecision: HumanDecision;
  postApproveSuggestions: PostApproveSuggestions;
}> {
  await ensureSchema();
  const sql = getSql();
  return sql.begin(async (tx) => {
    const [job] = await tx<Array<{ id: number; novel_slug: string; target_chapter: number; status: string; scheduled_publish_at: string | null }>>`
      SELECT id, novel_slug, target_chapter, status, scheduled_publish_at
      FROM factory_jobs WHERE id = ${id} FOR UPDATE
    `;
    if (!job) throw new FactoryJobConflictError("Job không tồn tại.");
    if (job.status !== "qa_review") throw new FactoryJobConflictError("Job không ở trạng thái qa_review.");

    const [draft] = await tx<
      Array<{
        title: string;
        content: string[] | string;
        summary: string;
        qa_json: string | Record<string, unknown>;
        initial_content: unknown;
        polish_count: number | null;
      }>
    >`
      SELECT title, content, summary, qa_json, initial_content, polish_count
      FROM factory_job_drafts WHERE job_id = ${id}
    `;
    if (!draft) throw new FactoryJobConflictError("Không có bản nháp để duyệt.");

    let draftQa: Record<string, unknown> = {};
    if (typeof draft.qa_json === "string") {
      try {
        draftQa = JSON.parse(draft.qa_json) as Record<string, unknown>;
      } catch {
        draftQa = {};
      }
    } else if (draft.qa_json && typeof draft.qa_json === "object") {
      draftQa = draft.qa_json;
    }

    let content = input.content ?? (Array.isArray(draft.content) ? draft.content : []);
    if (!Array.isArray(content) || content.length === 0) {
      throw new FactoryJobConflictError("Nội dung nháp rỗng.");
    }
    content = content.map((part) => part.trim()).filter(Boolean);

    const title = input.title?.trim() || draft.title;
    const summary = input.summary?.trim() ?? draft.summary;
    const keyEvents =
      input.keyEvents?.trim() ??
      (typeof draftQa.keyEvents === "string" ? draftQa.keyEvents.trim() : "");
    const characterStates =
      input.characterStates?.trim() ??
      (typeof draftQa.characterStates === "string" ? draftQa.characterStates.trim() : "");

    const [pipeline] = await tx<Array<{ min_words: number; max_words: number }>>`
      SELECT min_words, max_words FROM factory_pipelines WHERE novel_slug = ${job.novel_slug}
    `;
    const titleForQa = /^#\s*Chương\s+\d+\s*:/i.test(title)
      ? title
      : `# Chương ${job.target_chapter}: ${title}`;
    const qa = evaluateChapterQuality({
      title: titleForQa,
      content,
      summary,
      expectedNumber: job.target_chapter,
      minWords: pipeline?.min_words ?? 1500,
      maxWords: pipeline?.max_words ?? 4000,
    });
    if (qa.hardErrors.length > 0) {
      throw new FactoryJobConflictError(`Lỗi QA cứng: ${qa.hardErrors.join("; ")}`);
    }

    const mergedQaJson = mergeDraftQaJson({
      previousQaJson: draftQa,
      qa,
      keyEvents,
      characterStates,
      revisionHistory: readRevisionHistory(draftQa),
    });

    const initialParagraphs = parseParagraphArray(draft.initial_content);
    const editBaseline =
      initialParagraphs.length > 0
        ? initialParagraphs
        : parseParagraphArray(draft.content);
    const editRatio = computeEditRatio(editBaseline, content);
    const polishCount = Math.max(0, Number(draft.polish_count) || 0);
    const humanDecision = classifyHumanDecision({
      action: "approve",
      editRatio,
      polishCount,
    });
    const decisionReasons = normalizeDecisionReasons(input.decisionReasons);

    await tx`
      UPDATE factory_job_drafts
      SET title = ${title},
          content = ${tx.json(content)},
          summary = ${summary},
          qa_json = ${tx.json(mergedQaJson)},
          human_decision = ${humanDecision},
          decision_reasons = ${tx.json(decisionReasons)},
          edit_ratio = ${editRatio},
          updated_at = NOW()
      WHERE job_id = ${id}
    `;

    const scheduled = input.publishNow ? null : job.scheduled_publish_at;
    const [inserted] = await tx<{ novel_slug: string }[]>`
      INSERT INTO chapters (novel_slug, number, title, content, updated_at, is_published, publish_at, source)
      VALUES (
        ${job.novel_slug}, ${job.target_chapter},
        ${title.replace(/^#\s*Chương\s+\d+\s*:\s*/i, "") || `Chương ${job.target_chapter}`},
        ${tx.json(content)}, NOW()::text,
        ${scheduled ? false : true}, ${scheduled}, 'factory-job'
      )
      ON CONFLICT (novel_slug, number) DO NOTHING
      RETURNING novel_slug
    `;
    if (!inserted) throw new FactoryJobConflictError("Chương đã tồn tại; không ghi đè.");

    await tx`
      INSERT INTO chapter_summaries (novel_slug, chapter_number, summary, key_events, character_states)
      VALUES (${job.novel_slug}, ${job.target_chapter}, ${summary}, ${keyEvents}, ${characterStates})
      ON CONFLICT (novel_slug, chapter_number) DO UPDATE SET
        summary = EXCLUDED.summary,
        key_events = EXCLUDED.key_events,
        character_states = EXCLUDED.character_states,
        created_at = NOW()
    `;
    await tx`
      UPDATE factory_jobs SET status = 'completed', qa_score = ${qa.score},
        qa_notes = ${qa.softWarnings.join("; ") || "Admin duyệt QA 1-click."},
        worker_id = NULL, locked_at = NULL, lease_expires_at = NULL,
        finished_at = NOW(), updated_at = NOW()
      WHERE id = ${id}
    `;
    await tx`
      UPDATE chapter_blueprints
      SET status = 'approved', updated_at = NOW()
      WHERE novel_slug = ${job.novel_slug}
        AND chapter_number = ${job.target_chapter}
    `;

    const completedArcs = await tx<Array<{ title: string }>>`
      UPDATE story_arcs
      SET status = 'completed', updated_at = NOW()
      WHERE novel_slug = ${job.novel_slug}
        AND status <> 'completed'
        AND end_chapter <= ${job.target_chapter}
      RETURNING title
    `;

    const suggestedHooks = keyEvents
      ? keyEvents
          .split(/[;\n]+/)
          .map((s) => s.trim())
          .filter((s) => s.length >= 6)
          .slice(0, 3)
      : [];

    return {
      qaScore: qa.score,
      qaNotes: qa.softWarnings.join("; ") || "Admin duyệt QA 1-click.",
      editRatio,
      humanDecision,
      postApproveSuggestions: {
        completedArcTitles: completedArcs.map((a) => a.title),
        suggestedHooks,
        characterStateHint: characterStates,
      },
    };
  });
}

export async function rewriteFactoryDraftDb(
  id: number,
  note?: string,
  decisionReasons?: string[]
): Promise<void> {
  await ensureSchema();
  const sql = getSql();
  const cleanReasons = normalizeDecisionReasons(decisionReasons);
  await sql.begin(async (tx) => {
    const [job] = await tx<Array<{ status: string }>>`
      SELECT status FROM factory_jobs WHERE id = ${id} FOR UPDATE
    `;
    if (!job) throw new FactoryJobConflictError("Job không tồn tại.");
    if (job.status !== "qa_review") throw new FactoryJobConflictError("Job không ở trạng thái qa_review.");
    assertFactoryJobTransition(job.status as FactoryJobStatusValue, "pending");

    const [draft] = await tx<Array<{ qa_json: unknown }>>`
      SELECT qa_json FROM factory_job_drafts WHERE job_id = ${id} FOR UPDATE
    `;
    if (draft) {
      const nextQa = {
        ...parseQaJson(draft.qa_json),
        awaitingFreshInitial: true,
      };
      await tx`
        UPDATE factory_job_drafts
        SET human_decision = 'rewrite_requested',
            decision_reasons = ${tx.json(cleanReasons)},
            qa_json = ${tx.json(nextQa)},
            updated_at = NOW()
        WHERE job_id = ${id}
      `;
    }

    await tx`
      UPDATE factory_jobs SET status = 'pending', attempts = attempts + 1,
        stage = 'queued',
        stage_payload = '{}'::jsonb,
        prompt_version = ${CURRENT_PROMPT_VERSION},
        qa_notes = ${note?.trim() || "Admin yêu cầu viết lại."}, last_error = ${note?.trim() || null},
        worker_id = NULL, locked_at = NULL, lease_expires_at = NULL,
        next_retry_at = NOW() + interval '30 seconds', finished_at = NULL, updated_at = NOW()
      WHERE id = ${id}
    `;
  });
}

export async function rejectFactoryDraftDb(
  id: number,
  note?: string,
  decisionReasons?: string[]
): Promise<void> {
  await ensureSchema();
  const sql = getSql();
  const cleanReasons = normalizeDecisionReasons(decisionReasons);
  await sql.begin(async (tx) => {
    const [job] = await tx<Array<{ status: string }>>`
      SELECT status FROM factory_jobs WHERE id = ${id} FOR UPDATE
    `;
    if (!job) throw new FactoryJobConflictError("Job không tồn tại.");
    if (job.status !== "qa_review") throw new FactoryJobConflictError("Job không ở trạng thái qa_review.");
    assertFactoryJobTransition(job.status as FactoryJobStatusValue, "failed");
    const message = note?.trim() || "Admin từ chối bản nháp.";

    await tx`
      UPDATE factory_job_drafts
      SET human_decision = 'rejected',
          decision_reasons = ${tx.json(cleanReasons)},
          updated_at = NOW()
      WHERE job_id = ${id}
    `;

    await tx`
      UPDATE factory_jobs SET status = 'failed', qa_notes = ${message},
        error_log = ${message}, last_error = ${message},
        worker_id = NULL, locked_at = NULL, lease_expires_at = NULL,
        next_retry_at = NULL, finished_at = NOW(), updated_at = NOW()
      WHERE id = ${id}
    `;
  });
}

export interface FactoryDraftContextResult {
  draft: {
    jobId: number;
    title: string;
    content: string[];
    summary: string;
    qaJson: Record<string, unknown>;
    initialTitle: string | null;
    initialContent: string[] | null;
    promptVersion: string;
    humanDecision: HumanDecision | null;
    decisionReasons: string[];
    editRatio: number | null;
    polishCount: number;
    createdAt: string;
    updatedAt: string;
  };
  context: {
    novelSlug: string;
    novelTitle: string;
    targetChapter: number;
    status: FactoryJobStatus;
    previousEnding: string;
    targetWords: number;
    minWords: number;
    maxWords: number;
    bible: StoryBible | null;
    blueprint: ChapterBlueprint | null;
  };
}

export async function getFactoryDraftContextDb(
  jobId: number
): Promise<FactoryDraftContextResult | null> {
  await ensureSchema();
  const sql = getSql();
  const [row] = await sql<
    Array<{
      job_id: number;
      title: string;
      content: unknown;
      summary: string;
      qa_json: unknown;
      initial_title: string | null;
      initial_content: unknown;
      prompt_version: string | null;
      human_decision: string | null;
      decision_reasons: unknown;
      edit_ratio: number | null;
      polish_count: number | null;
      created_at: Date | string;
      updated_at: Date | string;
      novel_slug: string;
      target_chapter: number;
      job_status: string;
    }>
  >`
    SELECT d.job_id, d.title, d.content, d.summary, d.qa_json,
           d.initial_title, d.initial_content, d.prompt_version,
           d.human_decision, d.decision_reasons, d.edit_ratio, d.polish_count,
           d.created_at, d.updated_at,
           j.novel_slug, j.target_chapter, j.status AS job_status
    FROM factory_job_drafts d
    JOIN factory_jobs j ON j.id = d.job_id
    WHERE d.job_id = ${jobId}
  `;
  if (!row) return null;

  const [{ novel }, bibleRows, pipelineRows, previousRows, blueprintRows] = await Promise.all([
    getNovelFromStore(row.novel_slug),
    sql<StoryBibleDbRow[]>`
      SELECT novel_slug, world_rules, characters, plot_outline, style_guide, current_arc,
             lore_glossary, structured_entities, pronoun_matrix, continuity_ledger, plot_threads, reference_pattern_ids, style_pack,
             target_words, updated_at
      FROM story_bibles
      WHERE novel_slug = ${row.novel_slug}
    `,
    sql<Array<{ min_words: number; max_words: number }>>`
      SELECT min_words, max_words FROM factory_pipelines WHERE novel_slug = ${row.novel_slug}
    `,
    sql<Array<{ content: unknown }>>`
      SELECT content FROM chapters
      WHERE novel_slug = ${row.novel_slug} AND number = ${row.target_chapter - 1}
    `,
    sql<ChapterBlueprintRow[]>`
      SELECT id, novel_slug, chapter_number, arc_id, working_title, scene_beats,
             must_include_hooks, continuity_notes, pinned_context_ids, excluded_context_ids,
             status, created_at, updated_at
      FROM chapter_blueprints
      WHERE novel_slug = ${row.novel_slug} AND chapter_number = ${row.target_chapter}
    `,
  ]);

  const previousParagraphs = parseParagraphArray(previousRows[0]?.content);
  const previousEnding = previousParagraphs.slice(-4).join("\n\n");
  const bibleRow = bibleRows[0];
  const bible: StoryBible | null = bibleRow ? mapStoryBibleRow(bibleRow) : null;

  return {
    draft: {
      jobId: row.job_id,
      title: row.title,
      content: parseParagraphArray(row.content),
      summary: row.summary,
      qaJson: parseQaJson(row.qa_json),
      initialTitle: row.initial_title ?? null,
      initialContent:
        row.initial_content !== null && row.initial_content !== undefined
          ? parseParagraphArray(row.initial_content)
          : null,
      promptVersion: row.prompt_version || CURRENT_PROMPT_VERSION,
      humanDecision: (row.human_decision as HumanDecision | null) ?? null,
      decisionReasons: normalizeDecisionReasons(parseJsonValue(row.decision_reasons, [])),
      editRatio:
        typeof row.edit_ratio === "number" && Number.isFinite(row.edit_ratio)
          ? row.edit_ratio
          : null,
      polishCount: Math.max(0, Number(row.polish_count) || 0),
      createdAt:
        row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
      updatedAt:
        row.updated_at instanceof Date ? row.updated_at.toISOString() : String(row.updated_at),
    },
    context: {
      novelSlug: row.novel_slug,
      novelTitle: novel?.title || row.novel_slug,
      targetChapter: row.target_chapter,
      status: row.job_status as FactoryJobStatus,
      previousEnding,
      targetWords: bible?.targetWords ?? 2500,
      minWords: pipelineRows[0]?.min_words ?? 1500,
      maxWords: pipelineRows[0]?.max_words ?? 4000,
      bible,
      blueprint: blueprintRows[0] ? mapChapterBlueprintRow(blueprintRows[0]) : null,
    },
  };
}

export async function applyPolishedDraftDb(
  jobId: number,
  input: {
    instruction: string;
    title: string;
    content: string[];
    summary?: string;
    keyEvents?: string;
    characterStates?: string;
  }
): Promise<{
  title: string;
  content: string[];
  summary: string;
  qaJson: Record<string, unknown>;
  qaScore: number;
  qaNotes: string;
}> {
  await ensureSchema();
  const sql = getSql();
  return sql.begin(async (tx) => {
    const [job] = await tx<
      Array<{ id: number; novel_slug: string; target_chapter: number; status: string }>
    >`
      SELECT id, novel_slug, target_chapter, status
      FROM factory_jobs WHERE id = ${jobId} FOR UPDATE
    `;
    if (!job) throw new FactoryJobConflictError("Job không tồn tại.");
    if (job.status !== "qa_review") {
      throw new FactoryJobConflictError("Chỉ có thể chỉnh sửa AI khi job đang ở trạng thái qa_review.");
    }

    const [draft] = await tx<
      Array<{ title: string; content: unknown; summary: string; qa_json: unknown }>
    >`SELECT title, content, summary, qa_json FROM factory_job_drafts WHERE job_id = ${jobId} FOR UPDATE`;
    if (!draft) throw new FactoryJobConflictError("Không tìm thấy bản nháp của job.");

    const oldQa = parseQaJson(draft.qa_json);
    const oldContent = parseParagraphArray(draft.content);
    const oldHistory = readRevisionHistory(oldQa);
    const snapshot: DraftRevisionSnapshot = {
      savedAt: new Date().toISOString(),
      instruction: input.instruction.trim().slice(0, 300),
      title: draft.title,
      content: oldContent,
      summary: draft.summary,
      wordCount: Number(oldQa.wordCount) || 0,
      score: Number(oldQa.score) || 0,
    };
    const revisionHistory = [snapshot, ...oldHistory].slice(0, 5);

    const [pipeline, previousRows, recentRows, bibleRows] = await Promise.all([
      tx<Array<{ min_words: number; max_words: number; lint_config: unknown }>>`
        SELECT min_words, max_words, lint_config FROM factory_pipelines WHERE novel_slug = ${job.novel_slug}
      `,
      tx<Array<{ content: unknown }>>`
        SELECT content FROM chapters
        WHERE novel_slug = ${job.novel_slug} AND number = ${job.target_chapter - 1}
      `,
      tx<Array<{ summary: string }>>`
        SELECT summary FROM chapter_summaries
        WHERE novel_slug = ${job.novel_slug}
        ORDER BY chapter_number DESC
        LIMIT 5
      `,
      tx<
        Array<{
          lore_glossary: string | null;
          characters: string | null;
          structured_entities?: unknown;
          style_pack?: unknown;
        }>
      >`
        SELECT lore_glossary, characters, structured_entities, style_pack FROM story_bibles WHERE novel_slug = ${job.novel_slug}
      `,
    ]);

    const minWords = pipeline[0]?.min_words ?? 1500;
    const maxWords = pipeline[0]?.max_words ?? 4000;
    const lintConfig = parseLintConfig(pipeline[0]?.lint_config);
    const previousEnding = parseParagraphArray(previousRows[0]?.content)
      .slice(-3)
      .join("\n\n");

    const nextTitle = input.title.trim() || draft.title;
    const nextContent = input.content.map((p) => p.trim()).filter(Boolean);
    const nextSummary = input.summary?.trim() || draft.summary;
    const nextKeyEvents =
      input.keyEvents?.trim() ||
      (typeof oldQa.keyEvents === "string" ? oldQa.keyEvents : "");
    const nextCharacterStates =
      input.characterStates?.trim() ||
      (typeof oldQa.characterStates === "string" ? oldQa.characterStates : "");

    const titleForQa = /^#\s*Chương\s+\d+\s*:/i.test(nextTitle)
      ? nextTitle
      : `# Chương ${job.target_chapter}: ${nextTitle}`;

    const qa = evaluateChapterQuality({
      title: titleForQa,
      content: nextContent,
      summary: nextSummary,
      expectedNumber: job.target_chapter,
      minWords,
      maxWords,
      previousEnding,
      recentSummaries: recentRows.map((r) => r.summary),
    });

    const lintIssues = lintVietnameseProse({
      paragraphs: nextContent,
      loreGlossary: bibleRows[0]?.lore_glossary,
      characters: bibleRows[0]?.characters,
      structuredEntities: bibleRows[0]
        ? parseStructuredEntities(bibleRows[0].structured_entities)
        : [],
      stylePack: bibleRows[0] ? parseStylePack(bibleRows[0].style_pack) : undefined,
      config: lintConfig,
    });

    const nextQaJson = mergeDraftQaJson({
      previousQaJson: oldQa,
      qa,
      keyEvents: nextKeyEvents,
      characterStates: nextCharacterStates,
      revisionHistory,
      lintIssues,
    });

    const qaNotes =
      [...qa.hardErrors, ...qa.softWarnings].join("; ") ||
      "Đã biên tập lại bằng AI, chờ duyệt.";

    await tx`
      UPDATE factory_job_drafts
      SET title = ${titleForQa},
          content = ${tx.json(nextContent)},
          summary = ${nextSummary},
          qa_json = ${tx.json(nextQaJson)},
          polish_count = COALESCE(polish_count, 0) + 1,
          updated_at = NOW()
      WHERE job_id = ${jobId}
    `;

    await tx`
      UPDATE factory_jobs
      SET qa_score = ${qa.score},
          qa_notes = ${qaNotes},
          updated_at = NOW()
      WHERE id = ${jobId}
    `;

    return {
      title: titleForQa,
      content: nextContent,
      summary: nextSummary,
      qaJson: nextQaJson,
      qaScore: qa.score,
      qaNotes,
    };
  });
}

export type { FactoryScheduleDay, FactoryScheduleEntry };

export async function getFactoryScheduleDb(
  novelSlug: string,
  now = new Date(),
  daysCount = 7
): Promise<{ from: string; to: string; daysCount: number; days: FactoryScheduleDay[] }> {
  if (!isDatabaseConfigured()) throw new Error("DATABASE_URL is not configured");
  await ensureSchema();
  const sql = getSql();
  const clampedDays = Math.max(1, Math.min(30, Math.floor(Number(daysCount) || 7)));

  const vnParts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const getPart = (type: Intl.DateTimeFormatPartTypes) =>
    vnParts.find((part) => part.type === type)?.value ?? "";
  const startDateUtc = Date.UTC(
    Number(getPart("year")),
    Number(getPart("month")) - 1,
    Number(getPart("day")),
    0,
    0,
    0
  );
  const dayKeys: string[] = [];
  for (let i = 0; i < clampedDays; i += 1) {
    dayKeys.push(new Date(startDateUtc + i * 24 * 60 * 60 * 1000).toISOString().slice(0, 10));
  }

  const fromUtc = new Date(startDateUtc - 7 * 60 * 60 * 1000).toISOString();
  const toUtc = new Date(startDateUtc + clampedDays * 24 * 60 * 60 * 1000 - 7 * 60 * 60 * 1000).toISOString();

  const chapterRows = await sql<Array<{ novel_slug: string; number: number; title: string; publish_at: string }>>`
    SELECT novel_slug, number, title, publish_at
    FROM chapters
    WHERE novel_slug = ${novelSlug}
      AND publish_at IS NOT NULL
      AND publish_at::timestamptz >= ${fromUtc}::timestamptz
      AND publish_at::timestamptz < ${toUtc}::timestamptz
    ORDER BY publish_at::timestamptz ASC, number ASC
  `;

  const jobRows = await sql<Array<{ id: number; novel_slug: string; target_chapter: number; status: string; scheduled_publish_at: string }>>`
    SELECT id, novel_slug, target_chapter, status, scheduled_publish_at
    FROM factory_jobs
    WHERE novel_slug = ${novelSlug}
      AND status IN ('pending', 'running', 'qa_review')
      AND scheduled_publish_at IS NOT NULL
      AND scheduled_publish_at::timestamptz >= ${fromUtc}::timestamptz
      AND scheduled_publish_at::timestamptz < ${toUtc}::timestamptz
    ORDER BY scheduled_publish_at::timestamptz ASC, target_chapter ASC
  `;

  const entries: FactoryScheduleEntry[] = [
    ...chapterRows.map((row) => ({
      kind: "chapter" as const,
      novelSlug: row.novel_slug,
      chapterNumber: row.number,
      title: row.title,
      publishAt: new Date(row.publish_at).toISOString(),
    })),
    ...jobRows.map((row) => ({
      kind: "job" as const,
      jobId: row.id,
      status: row.status as FactoryJobStatus,
      novelSlug: row.novel_slug,
      chapterNumber: row.target_chapter,
      title: `Chương ${row.target_chapter}`,
      publishAt: new Date(row.scheduled_publish_at).toISOString(),
    })),
  ];

  const dateKey = (value: Date | string) => {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Ho_Chi_Minh",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(value instanceof Date ? value : new Date(value));
    const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? "";
    return `${get("year")}-${get("month")}-${get("day")}`;
  };

  const days = dayKeys.map((date) => {
    const dayEntries = entries
      .filter((entry) => dateKey(entry.publishAt) === date)
      .sort((a, b) => Date.parse(a.publishAt) - Date.parse(b.publishAt));
    return { date, entries: dayEntries, empty: dayEntries.length === 0 };
  });

  return { from: fromUtc, to: toUtc, daysCount: clampedDays, days };
}

export async function updateScheduledJobDb(
  jobId: number,
  publishAt: string,
  now = new Date()
): Promise<{ novelSlug: string; targetChapter: number; publishAt: string }> {
  await ensureSchema();
  const sql = getSql();
  const normalized = new Date(publishAt);
  if (!Number.isFinite(normalized.getTime())) throw new FactoryJobConflictError("publishAt không hợp lệ.");
  if (normalized.getTime() <= now.getTime()) throw new FactoryJobConflictError("Không thể đặt lịch trong quá khứ.");

  return sql.begin(async (tx) => {
    const [job] = await tx<Array<{ id: number; novel_slug: string; target_chapter: number; status: string }>>`
      SELECT id, novel_slug, target_chapter, status
      FROM factory_jobs
      WHERE id = ${jobId}
      FOR UPDATE
    `;
    if (!job) throw new FactoryJobConflictError("Job không tồn tại.");
    if (!["pending", "running", "qa_review"].includes(job.status)) {
      throw new FactoryJobConflictError("Chỉ có thể đổi lịch cho job đang chờ, đang chạy hoặc chờ duyệt QA.");
    }

    const collisionChapter = await tx<Array<{ number: number }>>`
      SELECT number FROM chapters
      WHERE novel_slug = ${job.novel_slug}
        AND publish_at IS NOT NULL
        AND publish_at::timestamptz = ${normalized.toISOString()}::timestamptz
      LIMIT 1
    `;
    if (collisionChapter.length > 0) throw new FactoryJobConflictError("Slot xuất bản đã có chương khác.");

    const collisionJob = await tx<Array<{ id: number }>>`
      SELECT id FROM factory_jobs
      WHERE novel_slug = ${job.novel_slug}
        AND id <> ${jobId}
        AND status IN ('pending', 'running', 'qa_review')
        AND scheduled_publish_at IS NOT NULL
        AND scheduled_publish_at::timestamptz = ${normalized.toISOString()}::timestamptz
      LIMIT 1
    `;
    if (collisionJob.length > 0) throw new FactoryJobConflictError("Slot xuất bản đã có job khác.");

    await tx`
      UPDATE factory_jobs
      SET scheduled_publish_at = ${normalized.toISOString()}, updated_at = NOW()
      WHERE id = ${jobId}
    `;

    return {
      novelSlug: job.novel_slug,
      targetChapter: job.target_chapter,
      publishAt: normalized.toISOString(),
    };
  });
}

export async function updateScheduledChapterDb(
  novelSlug: string,
  chapterNumber: number,
  publishAt: string,
  now = new Date()
): Promise<void> {
  await ensureSchema();
  const sql = getSql();
  const normalized = new Date(publishAt);
  if (!Number.isFinite(normalized.getTime())) throw new FactoryJobConflictError("publishAt không hợp lệ.");
  if (normalized.getTime() <= now.getTime()) throw new FactoryJobConflictError("Không thể đặt lịch trong quá khứ.");

  await sql.begin(async (tx) => {
    const [chapter] = await tx<Array<{ publish_at: string | null }>>`
      SELECT publish_at FROM chapters
      WHERE novel_slug = ${novelSlug} AND number = ${chapterNumber}
      FOR UPDATE
    `;
    if (!chapter) throw new FactoryJobConflictError("Chương không tồn tại.");
    if (!chapter.publish_at) throw new FactoryJobConflictError("Chương này chưa được hẹn giờ.");

    const collisionChapter = await tx<Array<{ number: number }>>`
      SELECT number FROM chapters
      WHERE novel_slug = ${novelSlug}
        AND number <> ${chapterNumber}
        AND publish_at IS NOT NULL
        AND publish_at::timestamptz = ${normalized.toISOString()}::timestamptz
      LIMIT 1
    `;
    if (collisionChapter.length > 0) throw new FactoryJobConflictError("Slot xuất bản đã có chương khác.");

    const collisionJob = await tx<Array<{ id: number }>>`
      SELECT id FROM factory_jobs
      WHERE novel_slug = ${novelSlug}
        AND target_chapter <> ${chapterNumber}
        AND status IN ('pending', 'running', 'qa_review')
        AND scheduled_publish_at IS NOT NULL
        AND scheduled_publish_at::timestamptz = ${normalized.toISOString()}::timestamptz
      LIMIT 1
    `;
    if (collisionJob.length > 0) throw new FactoryJobConflictError("Slot xuất bản đã có job khác.");

    await tx`
      UPDATE chapters
      SET publish_at = ${normalized.toISOString()}, is_published = false, updated_at = NOW()
      WHERE novel_slug = ${novelSlug} AND number = ${chapterNumber}
    `;
  });
}

export async function saveDraftCriticReportDb(
  jobId: number,
  report: ContinuityCriticReport
): Promise<Record<string, unknown>> {
  await ensureSchema();
  const sql = getSql();
  return sql.begin(async (tx) => {
    const [job] = await tx<Array<{ id: number; status: string; qa_notes: string | null }>>`
      SELECT id, status, qa_notes FROM factory_jobs WHERE id = ${jobId} FOR UPDATE
    `;
    if (!job) throw new FactoryJobConflictError("Job không tồn tại.");
    if (job.status !== "qa_review") {
      throw new FactoryJobConflictError("Chỉ có thể chạy Continuity Critic khi job đang ở trạng thái qa_review.");
    }

    const [draft] = await tx<Array<{ qa_json: unknown }>>`
      SELECT qa_json FROM factory_job_drafts WHERE job_id = ${jobId} FOR UPDATE
    `;
    if (!draft) throw new FactoryJobConflictError("Không tìm thấy bản nháp.");

    const oldQa = parseQaJson(draft.qa_json);
    const nextQaJson = {
      ...oldQa,
      criticReport: report,
    };

    await tx`
      UPDATE factory_job_drafts
      SET qa_json = ${tx.json(nextQaJson)}, updated_at = NOW()
      WHERE job_id = ${jobId}
    `;

    const criticNote = `AI Critic: ${report.overallScore}/100 (${report.verdict === "pass" ? "Đạt" : "Cần sửa"}) — ${report.summary}`;
    await tx`
      UPDATE factory_jobs
      SET stage = 'critic_done',
          qa_notes = ${criticNote.slice(0, 500)},
          updated_at = NOW()
      WHERE id = ${jobId}
    `;

    return nextQaJson;
  });
}

export async function markNovelStatusDb(
  novelSlug: string,
  status: NovelStatus
): Promise<{ novelSlug: string; status: NovelStatus }> {
  if (!isDatabaseConfigured()) throw new Error("DATABASE_URL is not configured");
  await ensureSchema();
  const sql = getSql();
  const [updated] = await sql<{ slug: string; status: string }[]>`
    UPDATE novels
    SET status = ${status}, updated_at = NOW()
    WHERE slug = ${novelSlug}
    RETURNING slug, status
  `;
  if (!updated) {
    throw new FactoryJobConflictError(`Không tìm thấy truyện "${novelSlug}".`);
  }
  return {
    novelSlug: updated.slug,
    status: updated.status === "Hoàn thành" ? "Hoàn thành" : "Đang ra",
  };
}

export async function getNovelExportBundleDb(
  novelSlug: string
): Promise<NovelExportBundle> {
  if (!isDatabaseConfigured()) throw new Error("DATABASE_URL is not configured");
  await ensureSchema();
  const sql = getSql();

  const [{ novel }, bibleRows, arcRows, blueprintRows, summaryRows] = await Promise.all([
    getNovelFromStore(novelSlug),
    sql<StoryBibleDbRow[]>`
      SELECT novel_slug, world_rules, characters, plot_outline, style_guide, current_arc,
             lore_glossary, structured_entities, pronoun_matrix, continuity_ledger, plot_threads, reference_pattern_ids, style_pack,
             target_words, updated_at
      FROM story_bibles
      WHERE novel_slug = ${novelSlug}
    `,
    sql<StoryArcRow[]>`
      SELECT id, novel_slug, arc_index, title, start_chapter, end_chapter,
             goal, key_conflicts, resolution_target, status, created_at, updated_at
      FROM story_arcs
      WHERE novel_slug = ${novelSlug}
      ORDER BY arc_index ASC
    `,
    sql<ChapterBlueprintRow[]>`
      SELECT id, novel_slug, chapter_number, arc_id, working_title, scene_beats,
             must_include_hooks, continuity_notes, pinned_context_ids, excluded_context_ids,
             status, created_at, updated_at
      FROM chapter_blueprints
      WHERE novel_slug = ${novelSlug}
      ORDER BY chapter_number ASC
    `,
    sql<Array<{
      novel_slug: string;
      chapter_number: number;
      summary: string;
      key_events: string;
      character_states: string;
      created_at: Date | string;
    }>>`
      SELECT novel_slug, chapter_number, summary, key_events, character_states, created_at
      FROM chapter_summaries
      WHERE novel_slug = ${novelSlug}
      ORDER BY chapter_number ASC
    `,
  ]);

  if (!novel) {
    throw new FactoryJobConflictError(`Không tìm thấy truyện "${novelSlug}".`);
  }

  return buildNovelExportPayload({
    novel,
    bible: bibleRows[0] ? mapStoryBibleRow(bibleRows[0]) : null,
    arcs: arcRows.map(mapStoryArcRow),
    blueprints: blueprintRows.map(mapChapterBlueprintRow),
    summaries: summaryRows.map((row) => ({
      novelSlug: row.novel_slug,
      chapterNumber: row.chapter_number,
      summary: row.summary,
      keyEvents: row.key_events,
      characterStates: row.character_states,
      createdAt:
        row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
    })),
  });
}

export async function pruneOldStudioTelemetryDb(options?: {
  usageLogRetentionDays?: number;
  jobPromptArchiveDays?: number;
  stagePayloadRetentionDays?: number;
  initialDraftRetentionDays?: number;
}): Promise<{
  deletedUsageLogs: number;
  compactedJobPrompts: number;
  clearedStagePayloads: number;
  clearedInitialDrafts: number;
}> {
  if (!isDatabaseConfigured()) throw new Error("DATABASE_URL is not configured");
  await ensureSchema();
  const sql = getSql();
  const usageDays = Math.max(7, Math.floor(options?.usageLogRetentionDays ?? 30));
  const archiveDays = Math.max(7, Math.floor(options?.jobPromptArchiveDays ?? 30));
  const stageDays = Math.max(
    7,
    Math.floor(
      options?.stagePayloadRetentionDays ??
        (Number(process.env.STAGE_PAYLOAD_RETENTION_DAYS) || archiveDays)
    )
  );
  const initialDraftDays = Math.max(
    14,
    Math.floor(
      options?.initialDraftRetentionDays ??
        (Number(process.env.INITIAL_DRAFT_RETENTION_DAYS) || 60)
    )
  );

  const [deletedLogs, compactedJobs, clearedStages, clearedInitial] = await Promise.all([
    sql<{ id: number }[]>`
      DELETE FROM ai_usage_logs
      WHERE created_at < NOW() - make_interval(days => ${usageDays})
      RETURNING id
    `,
    sql<{ id: number }[]>`
      UPDATE factory_jobs
      SET prompt_used = '(archived)', updated_at = NOW()
      WHERE status = 'completed'
        AND finished_at IS NOT NULL
        AND finished_at < NOW() - make_interval(days => ${archiveDays})
        AND length(prompt_used) > 200
      RETURNING id
    `,
    sql<{ id: number }[]>`
      UPDATE factory_jobs
      SET stage_payload = '{}'::jsonb, updated_at = NOW()
      WHERE status IN ('completed', 'failed')
        AND updated_at < NOW() - make_interval(days => ${stageDays})
        AND stage_payload <> '{}'::jsonb
      RETURNING id
    `,
    sql<{ job_id: number }[]>`
      UPDATE factory_job_drafts d
      SET initial_content = NULL, initial_title = NULL
      FROM factory_jobs j
      WHERE d.job_id = j.id
        AND j.status IN ('completed', 'failed')
        AND j.updated_at < NOW() - make_interval(days => ${initialDraftDays})
        AND d.initial_content IS NOT NULL
      RETURNING d.job_id
    `,
  ]);

  return {
    deletedUsageLogs: deletedLogs.length,
    compactedJobPrompts: compactedJobs.length,
    clearedStagePayloads: clearedStages.length,
    clearedInitialDrafts: clearedInitial.length,
  };
}

export async function getPromptFeedbackStatsDb(daysInput = 30): Promise<{
  days: number;
  byPromptModel: PromptQualityStat[];
  topReasons: Array<{ reason: string; count: number }>;
}> {
  if (!isDatabaseConfigured()) throw new Error("DATABASE_URL is not configured");
  await ensureSchema();
  const sql = getSql();
  const days = Math.max(1, Math.min(180, Math.floor(Number(daysInput) || 30)));

  const rows = await sql<
    Array<{
      job_id: number;
      prompt_version: string | null;
      human_decision: string | null;
      decision_reasons: unknown;
      edit_ratio: number | null;
      polish_count: number | null;
      qa_score: number | null;
      writer_model: string | null;
    }>
  >`
    SELECT d.job_id,
           COALESCE(d.prompt_version, j.prompt_version, 'v1') AS prompt_version,
           d.human_decision,
           d.decision_reasons,
           d.edit_ratio,
           d.polish_count,
           j.qa_score,
           (
             SELECT l.model
             FROM ai_usage_logs l
             WHERE l.job_id = d.job_id
               AND l.task_type IN ('writer', 'scene_writer')
               AND l.status_code BETWEEN 200 AND 299
             ORDER BY l.created_at DESC
             LIMIT 1
           ) AS writer_model
    FROM factory_job_drafts d
    JOIN factory_jobs j ON j.id = d.job_id
    WHERE d.human_decision IS NOT NULL
      AND d.updated_at >= NOW() - make_interval(days => ${days})
    ORDER BY d.updated_at DESC
    LIMIT 500
  `;

  type Bucket = {
    promptVersion: string;
    model: string;
    totalReviewed: number;
    approvedCount: number;
    approvedAsIsCount: number;
    rewriteCount: number;
    rejectedCount: number;
    editSum: number;
    editCount: number;
    polishSum: number;
    qaSum: number;
    qaCount: number;
  };

  const buckets = new Map<string, Bucket>();
  const reasonCounts = new Map<string, number>();

  for (const r of rows) {
    const promptVersion = r.prompt_version || "v1";
    const model = r.writer_model || "unknown";
    const key = `${promptVersion}::${model}`;
    const b = buckets.get(key) ?? {
      promptVersion,
      model,
      totalReviewed: 0,
      approvedCount: 0,
      approvedAsIsCount: 0,
      rewriteCount: 0,
      rejectedCount: 0,
      editSum: 0,
      editCount: 0,
      polishSum: 0,
      qaSum: 0,
      qaCount: 0,
    };

    b.totalReviewed += 1;
    if (
      r.human_decision === "approved_as_is" ||
      r.human_decision === "minor_manual_edit" ||
      r.human_decision === "major_rewrite" ||
      r.human_decision === "ai_polished"
    ) {
      b.approvedCount += 1;
    }
    if (r.human_decision === "approved_as_is") b.approvedAsIsCount += 1;
    if (r.human_decision === "rewrite_requested") b.rewriteCount += 1;
    if (r.human_decision === "rejected") b.rejectedCount += 1;

    if (typeof r.edit_ratio === "number" && Number.isFinite(r.edit_ratio)) {
      b.editSum += r.edit_ratio;
      b.editCount += 1;
    }
    b.polishSum += Math.max(0, Number(r.polish_count) || 0);
    if (typeof r.qa_score === "number" && Number.isFinite(r.qa_score)) {
      b.qaSum += r.qa_score;
      b.qaCount += 1;
    }
    buckets.set(key, b);

    const reasons = normalizeDecisionReasons(parseJsonValue(r.decision_reasons, []));
    for (const reason of reasons) {
      reasonCounts.set(reason, (reasonCounts.get(reason) ?? 0) + 1);
    }
  }

  const byPromptModel: PromptQualityStat[] = Array.from(buckets.values())
    .map((b) => ({
      promptVersion: b.promptVersion,
      model: b.model,
      totalReviewed: b.totalReviewed,
      approvedCount: b.approvedCount,
      approvedAsIsCount: b.approvedAsIsCount,
      approvedAsIsRate:
        b.approvedCount > 0
          ? Number(((b.approvedAsIsCount / b.approvedCount) * 100).toFixed(1))
          : 0,
      rewriteCount: b.rewriteCount,
      rejectedCount: b.rejectedCount,
      avgEditRatio:
        b.editCount > 0 ? Number((b.editSum / b.editCount).toFixed(4)) : null,
      avgPolishCount:
        b.totalReviewed > 0 ? Number((b.polishSum / b.totalReviewed).toFixed(2)) : 0,
      avgQaScore:
        b.qaCount > 0 ? Math.round(b.qaSum / b.qaCount) : null,
    }))
    .sort((a, b) => b.totalReviewed - a.totalReviewed);

  const topReasons = Array.from(reasonCounts.entries())
    .map(([reason, count]) => ({ reason, count }))
    .sort((a, b) => b.count - a.count);

  return { days, byPromptModel, topReasons };
}

export async function getStudioAnalyticsDb(options?: {
  days?: number;
  novelSlug?: string;
}): Promise<StudioWeeklyAnalytics> {
  if (!isDatabaseConfigured()) throw new Error("DATABASE_URL is not configured");
  await ensureSchema();
  const sql = getSql();
  const days = Math.max(1, Math.min(30, Math.floor(options?.days ?? 14)));
  const slugFilter = options?.novelSlug?.trim() || null;

  const [logRows, jobRows, keyRows] = await Promise.all([
    sql<
      Array<{
        key_id: number | null;
        model: string;
        novel_slug: string | null;
        status_code: number;
        prompt_tokens: number;
        output_tokens: number;
        duration_ms: number;
        created_at: Date | string;
      }>
    >`
      SELECT key_id, model, novel_slug, status_code, prompt_tokens, output_tokens, duration_ms, created_at
      FROM ai_usage_logs
      WHERE created_at >= NOW() - make_interval(days => ${days + 1})
        AND (${slugFilter}::text IS NULL OR novel_slug = ${slugFilter})
      ORDER BY created_at DESC
    `,
    sql<
      Array<{
        novel_slug: string;
        status: string;
        qa_score: number | null;
        finished_at: Date | string | null;
      }>
    >`
      SELECT novel_slug, status, qa_score, finished_at
      FROM factory_jobs
      WHERE status = 'completed'
        AND finished_at >= NOW() - make_interval(days => ${days + 1})
        AND (${slugFilter}::text IS NULL OR novel_slug = ${slugFilter})
    `,
    sql<Array<{ id: number; tier: string }>>`
      SELECT id, tier FROM ai_api_keys
    `,
  ]);

  const logs: RawAnalyticsLog[] = logRows.map((r) => ({
    keyId: r.key_id,
    model: r.model,
    novelSlug: r.novel_slug,
    statusCode: Number(r.status_code) || 0,
    promptTokens: Number(r.prompt_tokens) || 0,
    outputTokens: Number(r.output_tokens) || 0,
    durationMs: Number(r.duration_ms) || 0,
    createdAt: r.created_at,
  }));

  const jobs: RawAnalyticsJob[] = jobRows.map((j) => ({
    novelSlug: j.novel_slug,
    status: j.status,
    qaScore: j.qa_score,
    finishedAt: j.finished_at,
  }));

  const keyTierById = new Map<number, AiKeyTier>(
    keyRows.map((k) => [k.id, k.tier === "paid" ? "paid" : "free"])
  );

  return buildWeeklyStudioAnalytics({
    days,
    logs,
    jobs,
    keyTierById,
  });
}

export async function getGlobalQaPendingCountDb(): Promise<number> {
  if (!isDatabaseConfigured()) return 0;
  await ensureSchema();
  const sql = getSql();
  const [row] = await sql<Array<{ count: number }>>`
    SELECT COUNT(*)::int AS count
    FROM factory_jobs
    WHERE status = 'qa_review'
  `;
  return Number(row?.count) || 0;
}

export async function getFinaleChecklistDb(novelSlug: string): Promise<{
  status: NovelStatus;
  checklist: FinaleChecklistReport;
}> {
  if (!isDatabaseConfigured()) throw new Error("DATABASE_URL is not configured");
  await ensureSchema();
  const sql = getSql();
  const [novelRows, chapterCountRows, pipelineRows, bibleRows, jobRows] =
    await Promise.all([
      sql<Array<{ slug: string; status: string }>>`
        SELECT slug, status FROM novels WHERE slug = ${novelSlug}
      `,
      sql<Array<{ count: number }>>`
        SELECT COUNT(*)::int AS count FROM chapters WHERE novel_slug = ${novelSlug}
      `,
      sql<Array<{ planned_chapters: number | null }>>`
        SELECT planned_chapters FROM factory_pipelines WHERE novel_slug = ${novelSlug}
      `,
      sql<Array<{ continuity_ledger: unknown }>>`
        SELECT continuity_ledger FROM story_bibles WHERE novel_slug = ${novelSlug}
      `,
      sql<Array<{ status: string }>>`
        SELECT status FROM factory_jobs WHERE novel_slug = ${novelSlug}
      `,
    ]);

  if (!novelRows[0]) {
    throw new FactoryJobConflictError(`Không tìm thấy truyện "${novelSlug}".`);
  }

  const checklist = evaluateFinaleChecklist({
    novelSlug,
    chaptersCount: Number(chapterCountRows[0]?.count) || 0,
    plannedChapters: Number(pipelineRows[0]?.planned_chapters) || 0,
    jobs: jobRows.map((r) => ({ status: r.status as FactoryJobStatus })),
    continuityLedger: bibleRows[0]
      ? parseContinuityLedger(bibleRows[0].continuity_ledger)
      : [],
  });

  return {
    status: novelRows[0].status === "Hoàn thành" ? "Hoàn thành" : "Đang ra",
    checklist,
  };
}

export async function getStudioCapacityDb(options?: {
  days?: number;
  rpdPerKey?: number;
}): Promise<StudioCapacityReport> {
  if (!isDatabaseConfigured()) throw new Error("DATABASE_URL is not configured");
  await ensureSchema();
  const sql = getSql();
  const days = Math.max(1, Math.min(30, Math.floor(options?.days ?? 14)));

  const [logRows, completedJobRows, pipelineRows, keyList] = await Promise.all([
    sql<
      Array<{
        novel_slug: string | null;
        job_id: number | null;
        task_type: string;
        status_code: number;
        prompt_tokens: number;
        output_tokens: number;
      }>
    >`
      SELECT novel_slug, job_id, task_type, status_code, prompt_tokens, output_tokens
      FROM ai_usage_logs
      WHERE created_at >= NOW() - make_interval(days => ${days + 1})
    `,
    sql<Array<{ id: number; novel_slug: string }>>`
      SELECT id, novel_slug
      FROM factory_jobs
      WHERE status = 'completed'
        AND finished_at IS NOT NULL
        AND finished_at >= NOW() - make_interval(days => ${days + 1})
    `,
    sql<
      Array<{
        novel_slug: string;
        title: string;
        status: string;
        production_mode: string | null;
      }>
    >`
      SELECT p.novel_slug, n.title, n.status, p.production_mode
      FROM factory_pipelines p
      JOIN novels n ON n.slug = p.novel_slug
    `,
    listApiKeysForAdminDb(),
  ]);

  const geminiKeys = keyList.keys.filter((k) => k.provider === "gemini" && k.enabled);
  const activeKeys = geminiKeys.filter((k) => k.status !== "invalid").length;

  return computeStudioCapacity({
    days,
    rpdPerKey: options?.rpdPerKey,
    activeKeys,
    totalKeys: geminiKeys.length,
    logs: logRows.map((r) => ({
      novelSlug: r.novel_slug,
      jobId: r.job_id,
      taskType: r.task_type,
      statusCode: Number(r.status_code) || 0,
      promptTokens: Number(r.prompt_tokens) || 0,
      outputTokens: Number(r.output_tokens) || 0,
    })),
    completedJobs: completedJobRows.map((j) => ({
      id: j.id,
      novelSlug: j.novel_slug,
    })),
    pipelines: pipelineRows.map((p) => ({
      novelSlug: p.novel_slug,
      title: p.title,
      status: p.status,
      productionMode:
        p.production_mode === "studio-quality" ? "studio-quality" : "economy",
    })),
  });
}

export interface FactoryJobConsoleData {
  job: {
    id: number;
    novelSlug: string;
    targetChapter: number;
    status: FactoryJobStatus;
    stage: FactoryJobStage;
    promptVersion: string;
    runner: "local" | "cloud";
    workerId: string | null;
    attempts: number;
    qaScore: number | null;
    qaNotes: string | null;
    lastError: string | null;
    updatedAt: string;
    finishedAt: string | null;
  };
  stageSummary: {
    writingMode: ChapterWritingMode;
    completedScenes: number;
    totalScenes: number;
    outlineChars: number;
    wordCount: number;
    hasDraft: boolean;
    hasSummary: boolean;
    updatedAt: string | null;
  };
  logs: Array<{
    id: number;
    taskType: string;
    model: string;
    keyLabel: string;
    statusCode: number;
    promptTokens: number;
    outputTokens: number;
    durationMs: number;
    promptVersion: string;
    errorMessage: string | null;
    createdAt: string;
  }>;
}

export async function getFactoryJobLogsDb(
  jobId: number
): Promise<FactoryJobConsoleData | null> {
  if (!isDatabaseConfigured()) throw new Error("DATABASE_URL is not configured");
  await ensureSchema();
  const sql = getSql();
  const [jobRow] = await sql<
    Array<{
      id: number;
      novel_slug: string;
      target_chapter: number;
      status: string;
      stage: string | null;
      stage_payload: unknown;
      prompt_version: string | null;
      runner: string;
      worker_id: string | null;
      attempts: number;
      qa_score: number | null;
      qa_notes: string | null;
      last_error: string | null;
      updated_at: Date | string;
      finished_at: Date | string | null;
    }>
  >`
    SELECT id, novel_slug, target_chapter, status, stage, stage_payload, prompt_version,
           runner, worker_id, attempts, qa_score, qa_notes, last_error, updated_at, finished_at
    FROM factory_jobs
    WHERE id = ${jobId}
  `;
  if (!jobRow) return null;

  const logRows = await sql<
    Array<{
      id: number;
      task_type: string;
      model: string;
      key_label: string;
      status_code: number;
      prompt_tokens: number;
      output_tokens: number;
      duration_ms: number;
      prompt_version: string | null;
      error_message: string | null;
      created_at: Date | string;
    }>
  >`
    SELECT id, task_type, model, key_label, status_code, prompt_tokens, output_tokens,
           duration_ms, prompt_version, error_message, created_at
    FROM ai_usage_logs
    WHERE job_id = ${jobId}
    ORDER BY created_at ASC, id ASC
    LIMIT 100
  `;

  const payload = parseStagePayload(jobRow.stage_payload);
  const sceneDrafts = Array.isArray(payload.sceneDrafts) ? payload.sceneDrafts : [];
  const toIso = (d: Date | string | null) =>
    d ? (d instanceof Date ? d.toISOString() : String(d)) : null;

  return {
    job: {
      id: jobRow.id,
      novelSlug: jobRow.novel_slug,
      targetChapter: jobRow.target_chapter,
      status: jobRow.status as FactoryJobStatus,
      stage: (jobRow.stage as FactoryJobStage) || "queued",
      promptVersion: jobRow.prompt_version || CURRENT_PROMPT_VERSION,
      runner: jobRow.runner === "cloud" ? "cloud" : "local",
      workerId: jobRow.worker_id,
      attempts: Number(jobRow.attempts) || 0,
      qaScore: jobRow.qa_score,
      qaNotes: jobRow.qa_notes,
      lastError: jobRow.last_error,
      updatedAt: toIso(jobRow.updated_at) ?? "",
      finishedAt: toIso(jobRow.finished_at),
    },
    stageSummary: {
      writingMode:
        payload.writingMode === "scene-by-scene" ? "scene-by-scene" : "standard",
      completedScenes:
        typeof payload.completedScenes === "number"
          ? payload.completedScenes
          : sceneDrafts.length,
      totalScenes: typeof payload.totalScenes === "number" ? payload.totalScenes : 0,
      outlineChars: typeof payload.outline === "string" ? payload.outline.length : 0,
      wordCount: Number(payload.wordCount) || 0,
      hasDraft: Boolean(payload.draftText && payload.draftText.trim().length > 0),
      hasSummary: Boolean(payload.summary && payload.summary.trim().length > 0),
      updatedAt: typeof payload.updatedAt === "string" ? payload.updatedAt : null,
    },
    logs: logRows.map((l) => ({
      id: Number(l.id),
      taskType: l.task_type,
      model: l.model,
      keyLabel: l.key_label,
      statusCode: Number(l.status_code) || 0,
      promptTokens: Number(l.prompt_tokens) || 0,
      outputTokens: Number(l.output_tokens) || 0,
      durationMs: Number(l.duration_ms) || 0,
      promptVersion: l.prompt_version || CURRENT_PROMPT_VERSION,
      errorMessage: l.error_message,
      createdAt: toIso(l.created_at) ?? "",
    })),
  };
}

