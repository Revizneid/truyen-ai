import { ensureSchema, getSql, isDatabaseConfigured } from "./db.ts";
import { computeLinterScore } from "./draft-feedback.ts";
import {
  cleanGeneratedProse,
  FACTORY_WRITER_SYSTEM_INSTRUCTION,
  normalizeFactoryChapterOutput,
  parseFactoryChapter,
} from "./factory.ts";
import {
  buildContinuityCriticPrompt,
  parseContinuityCriticOutput,
} from "./factory-critic.ts";
import { pickAvailableCloudProvider } from "./factory-cloud.ts";
import { getFactoryOverviewFromStore } from "./factory-repo.ts";
import { getNovelFromStore } from "./novel-repo.ts";
import { lintVietnameseProse } from "./prose-linter.ts";
import { estimateTokensVi } from "./context-packer.ts";
import { listStudioPlansDb } from "./studio-repo.ts";
import {
  buildRegressionPromptForVersion,
  compareEvalMetrics,
  type EvalMetricComparison,
} from "./studio-regression.ts";
import { resolveEvalPromptVersion, type EvalPromptVersionId } from "./prompt-versions.ts";
import type {
  FactoryProvider,
  StudioEvalRun,
} from "../types/novel.ts";

export interface EvalBenchmarkSuggestion {
  novelSlug: string;
  novelTitle: string;
  targetChapter: number;
  chaptersCount: number;
  hasBible: boolean;
  hasBlueprint: boolean;
  reason: string;
}

interface EvalRunRow {
  id: number;
  novel_slug: string;
  target_chapter: number;
  prompt_version: string;
  mode: string;
  model: string;
  prompt_tokens: number;
  output_tokens: number;
  llm_calls: number;
  linter_score: number | null;
  critic_score: number | null;
  linter_issues_count: number;
  output_preview: unknown;
  prompt_preview_chars: number;
  notes: string | null;
  created_at: Date | string;
}

function mapEvalRunRow(row: EvalRunRow): StudioEvalRun {
  let preview: string[] = [];
  if (Array.isArray(row.output_preview)) {
    preview = row.output_preview.map((s) => String(s ?? "")).filter(Boolean);
  } else if (typeof row.output_preview === "string") {
    try {
      const parsed = JSON.parse(row.output_preview);
      if (Array.isArray(parsed)) {
        preview = parsed.map((s) => String(s ?? "")).filter(Boolean);
      }
    } catch {
      preview = [];
    }
  }
  return {
    id: row.id,
    novelSlug: row.novel_slug,
    targetChapter: row.target_chapter,
    promptVersion: row.prompt_version,
    mode: row.mode === "live" ? "live" : "dry-run",
    model: row.model,
    promptTokens: Number(row.prompt_tokens) || 0,
    outputTokens: Number(row.output_tokens) || 0,
    llmCalls: Number(row.llm_calls) || 0,
    linterScore: row.linter_score,
    criticScore: row.critic_score,
    linterIssuesCount: Number(row.linter_issues_count) || 0,
    outputPreview: preview,
    promptPreviewChars: Number(row.prompt_preview_chars) || 0,
    notes: row.notes,
    createdAt:
      row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
  };
}

export async function listEvalBenchmarksDb(): Promise<{
  novels: Array<{ slug: string; title: string; latestChapter: number }>;
  suggestions: EvalBenchmarkSuggestion[];
}> {
  if (!isDatabaseConfigured()) throw new Error("DATABASE_URL is not configured");
  await ensureSchema();
  const sql = getSql();
  const [novelRows, bibleRows, bpRows] = await Promise.all([
    sql<Array<{ slug: string; title: string; max_ch: number }>>`
      SELECT n.slug, n.title, COALESCE(MAX(c.number), 0)::int AS max_ch
      FROM novels n
      LEFT JOIN chapters c ON c.novel_slug = n.slug
      GROUP BY n.slug, n.title
      ORDER BY max_ch DESC, n.title ASC
    `,
    sql<Array<{ novel_slug: string }>>`SELECT novel_slug FROM story_bibles`,
    sql<Array<{ novel_slug: string; chapter_number: number }>>`
      SELECT novel_slug, chapter_number FROM chapter_blueprints
      ORDER BY chapter_number DESC
    `,
  ]);

  const bibleSet = new Set(bibleRows.map((b) => b.novel_slug));
  const bpMap = new Map<string, number>();
  for (const bp of bpRows) {
    if (!bpMap.has(bp.novel_slug)) bpMap.set(bp.novel_slug, bp.chapter_number);
  }

  const novels = novelRows.map((r) => ({
    slug: r.slug,
    title: r.title,
    latestChapter: Number(r.max_ch) || 0,
  }));

  const suggestions: EvalBenchmarkSuggestion[] = novels
    .filter((n) => n.latestChapter >= 1)
    .slice(0, 5)
    .map((n) => {
      const hasBible = bibleSet.has(n.slug);
      const bpCh = bpMap.get(n.slug);
      const targetChapter = n.latestChapter + 1;
      const reason =
        n.latestChapter >= 50
          ? `Truyện dài (${n.latestChapter} ch.) — lý tưởng để đo % giảm token.`
          : hasBible && bpCh
            ? `Đủ Bible + Beat Sheet để test bám sát kịch bản.`
            : hasBible
              ? `Có sẵn Story Bible.`
              : `Mẫu đối chiếu nhanh từ chương ${n.latestChapter}.`;
      return {
        novelSlug: n.slug,
        novelTitle: n.title,
        targetChapter,
        chaptersCount: n.latestChapter,
        hasBible,
        hasBlueprint: Boolean(bpCh),
        reason,
      };
    });

  return { novels, suggestions };
}

export async function listEvalRunsDb(options?: {
  novelSlug?: string;
  targetChapter?: number;
  limit?: number;
}): Promise<StudioEvalRun[]> {
  if (!isDatabaseConfigured()) throw new Error("DATABASE_URL is not configured");
  await ensureSchema();
  const sql = getSql();
  const slug = options?.novelSlug?.trim() || null;
  const chapter =
    typeof options?.targetChapter === "number" && options.targetChapter > 0
      ? Math.floor(options.targetChapter)
      : null;
  const limit = Math.min(50, Math.max(1, Math.floor(options?.limit ?? 20)));

  const rows = await sql<EvalRunRow[]>`
    SELECT id, novel_slug, target_chapter, prompt_version, mode, model,
           prompt_tokens, output_tokens, llm_calls, linter_score, critic_score,
           linter_issues_count, output_preview, prompt_preview_chars, notes, created_at
    FROM studio_eval_runs
    WHERE (${slug}::text IS NULL OR novel_slug = ${slug})
      AND (${chapter}::int IS NULL OR target_chapter = ${chapter})
    ORDER BY created_at DESC, id DESC
    LIMIT ${limit}
  `;
  return rows.map(mapEvalRunRow);
}

export async function runRegressionCaseDb(input: {
  novelSlug: string;
  targetChapter: number;
  versions: EvalPromptVersionId[];
  mode: "dry-run" | "live";
  runCritic?: boolean;
  provider?: FactoryProvider;
  signal: AbortSignal;
}): Promise<{
  runs: StudioEvalRun[];
  comparison: EvalMetricComparison | null;
}> {
  if (!isDatabaseConfigured()) throw new Error("DATABASE_URL is not configured");
  await ensureSchema();
  const sql = getSql();

  const novelSlug = input.novelSlug.trim();
  const targetChapter = Math.max(1, Math.floor(input.targetChapter));
  const uniqueVersions = Array.from(
    new Set(input.versions.map((v) => resolveEvalPromptVersion(v)))
  ).slice(0, 2);

  if (uniqueVersions.length === 0) {
    throw new Error("Cần chọn ít nhất 1 phiên bản prompt.");
  }

  const [{ novel }, overview, planner] = await Promise.all([
    getNovelFromStore(novelSlug),
    getFactoryOverviewFromStore({ novelSlug, jobLimit: 1 }),
    listStudioPlansDb(novelSlug).catch(() => ({ arcs: [], blueprints: [] })),
  ]);
  if (!novel) {
    throw new Error(`Không tìm thấy truyện "${novelSlug}".`);
  }

  const bible = overview.bibles.find((b) => b.novelSlug === novelSlug) ?? null;
  const pipeline = overview.pipelines.find((p) => p.novelSlug === novelSlug) ?? null;
  const summaries = overview.summaries.filter((s) => s.novelSlug === novelSlug);
  const blueprint =
    planner.blueprints.find((bp) => bp.chapterNumber === targetChapter) ?? null;

  let pickedWriter: Awaited<ReturnType<typeof pickAvailableCloudProvider>> = null;
  if (input.mode === "live") {
    pickedWriter = await pickAvailableCloudProvider(
      input.provider ?? pipeline?.provider,
      {
        role: "writer",
        taskType: "regression",
        novelSlug,
      }
    );
    if (!pickedWriter) {
      throw new Error("Chưa cấu hình API key cloud (Gemini hoặc Z.ai API) để chạy live eval.");
    }
  }

  const savedRuns: StudioEvalRun[] = [];
  for (const version of uniqueVersions) {
    const built = buildRegressionPromptForVersion({
      version,
      novelTitle: novel.title,
      novelSynopsis: novel.synopsis,
      chapters: novel.chapters,
      targetChapter,
      bible,
      summaries,
      arcs: planner.arcs,
      blueprint,
      structureTemplate: pipeline?.structureTemplate ?? "",
      minWords: pipeline?.minWords ?? 1500,
      maxWords: pipeline?.maxWords ?? 4000,
    });

    let model = "dry-run";
    const promptTokens = built.estimatedTokens;
    let outputTokens = 0;
    let llmCalls = 0;
    let linterScore: number | null = null;
    let criticScore: number | null = null;
    let linterIssuesCount = 0;
    let outputPreview: string[] = [];
    let notes = `${built.blockCount} khối ngữ cảnh`;

    if (input.mode === "live" && pickedWriter) {
      const raw = await pickedWriter.provider.generate(built.promptText, {
        signal: input.signal,
        timeoutMs: 120_000,
        systemInstruction: FACTORY_WRITER_SYSTEM_INSTRUCTION,
        temperature: 0.7,
        maxOutputTokens: 16384,
        thinkingBudget: 1024,
        taskType: "regression",
        promptVersion: version,
      });
      llmCalls += 1;
      model = pickedWriter.provider.getLastUsedModel?.() ?? pickedWriter.providerType;

      const cleaned = normalizeFactoryChapterOutput(
        cleanGeneratedProse(raw),
        targetChapter
      );
      const parsed = parseFactoryChapter(cleaned, targetChapter);
      const paragraphs =
        parsed?.content ??
        cleaned
          .split(/\n\s*\n/)
          .map((p) => p.trim())
          .filter(Boolean);
      outputPreview = paragraphs.slice(0, 12);
      outputTokens = estimateTokensVi(cleaned.length);

      const lintIssues = lintVietnameseProse({
        paragraphs,
        loreGlossary: bible?.loreGlossary,
        characters: bible?.characters,
        structuredEntities: bible?.structuredEntities,
        stylePack: bible?.stylePack,
        config: pipeline?.lintConfig,
      });
      linterIssuesCount = lintIssues.length;
      linterScore = computeLinterScore(lintIssues);
      notes = `${paragraphs.length} đoạn • ${lintIssues.length} lưu ý linter`;

      if (input.runCritic) {
        const criticPrompt = buildContinuityCriticPrompt({
          novelTitle: novel.title,
          targetChapter,
          draftTitle: parsed?.title ?? `Chương ${targetChapter}`,
          paragraphs,
          bible,
          recentSummaries: summaries
            .filter((s) => s.chapterNumber < targetChapter)
            .slice(-6)
            .map((s) => ({
              chapterNumber: s.chapterNumber,
              summary: s.summary,
              keyEvents: s.keyEvents,
              characterStates: s.characterStates,
            })),
          blueprint,
        });
        const rawCritic = await pickedWriter.provider
          .generate(criticPrompt, {
            signal: input.signal,
            timeoutMs: 60_000,
            temperature: 0.2,
            maxOutputTokens: 4096,
            thinkingBudget: 0,
            responseMimeType: "application/json",
            taskType: "regression",
            promptVersion: version,
          })
          .catch(() => "");
        if (rawCritic) {
          llmCalls += 1;
          const report = parseContinuityCriticOutput(rawCritic);
          if (report) {
            criticScore = report.overallScore;
          }
        }
      }
    }

    const [inserted] = await sql<EvalRunRow[]>`
      INSERT INTO studio_eval_runs (
        novel_slug, target_chapter, prompt_version, mode, model,
        prompt_tokens, output_tokens, llm_calls, linter_score, critic_score,
        linter_issues_count, output_preview, prompt_preview_chars, notes
      )
      VALUES (
        ${novelSlug}, ${targetChapter}, ${version}, ${input.mode}, ${model},
        ${promptTokens}, ${outputTokens}, ${llmCalls}, ${linterScore}, ${criticScore},
        ${linterIssuesCount}, ${sql.json(outputPreview)}, ${built.chars}, ${notes}
      )
      RETURNING *
    `;
    savedRuns.push(mapEvalRunRow(inserted));
  }

  const comparison =
    savedRuns.length === 2
      ? compareEvalMetrics(
          {
            promptVersion: savedRuns[0].promptVersion,
            promptTokens: savedRuns[0].promptTokens,
            outputTokens: savedRuns[0].outputTokens,
            llmCalls: savedRuns[0].llmCalls,
            linterScore: savedRuns[0].linterScore,
            criticScore: savedRuns[0].criticScore,
          },
          {
            promptVersion: savedRuns[1].promptVersion,
            promptTokens: savedRuns[1].promptTokens,
            outputTokens: savedRuns[1].outputTokens,
            llmCalls: savedRuns[1].llmCalls,
            linterScore: savedRuns[1].linterScore,
            criticScore: savedRuns[1].criticScore,
          }
        )
      : null;

  return { runs: savedRuns, comparison };
}

