import { ensureSchema, getSql, isDatabaseConfigured } from "./db.ts";
import {
  buildDeepContinuityAuditPrompt,
  computeAuditScoreFromIssues,
  DEFAULT_STALE_HOOK_GAP,
  MAX_DEEP_AUDIT_CHAPTERS,
  parseDeepContinuityAuditOutput,
  runStaticContinuityAudit,
} from "./continuity-auditor.ts";
import { estimateTokensVi } from "./context-packer.ts";
import { CURRENT_PROMPT_VERSION } from "./factory.ts";
import { pickAvailableCloudProvider } from "./factory-cloud.ts";
import { getFactoryOverviewFromStore } from "./factory-repo.ts";
import { getNovelFromStore } from "./novel-repo.ts";
import { listStudioPlansDb } from "./studio-repo.ts";
import type {
  AuditIssueStatus,
  AuditLens,
  EditorialLetter,
  FactoryProvider,
  StoryAuditIssue,
  StoryAuditRun,
} from "../types/novel.ts";

interface AuditRunRow {
  id: number;
  novel_slug: string;
  scope_label: string;
  start_chapter: number;
  end_chapter: number;
  mode: string;
  lens?: string | null;
  model: string;
  prompt_tokens: number;
  output_tokens: number;
  summary: string;
  overall_score: number | null;
  editorial_json?: unknown;
  issues_json: unknown;
  created_at: Date | string;
}

function parseEditorialLetter(raw: unknown): EditorialLetter | null {
  if (!raw) return null;
  let value = raw;
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      return null;
    }
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const obj = value as EditorialLetter;
  if (!obj.scorecard || typeof obj.scorecard !== "object") return null;
  return obj;
}

function parseLens(raw: string | null | undefined): AuditLens {
  if (raw === "continuity" || raw === "developmental") return raw;
  return "full_editor";
}

function parseIssues(raw: unknown): StoryAuditIssue[] {
  let value = raw;
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(value)) return [];
  return value.filter(
    (item): item is StoryAuditIssue =>
      Boolean(item && typeof item === "object" && typeof (item as StoryAuditIssue).id === "string")
  );
}

function mapAuditRunRow(row: AuditRunRow): StoryAuditRun {
  return {
    id: row.id,
    novelSlug: row.novel_slug,
    scopeLabel: row.scope_label,
    startChapter: Number(row.start_chapter) || 1,
    endChapter: Number(row.end_chapter) || 1,
    mode: row.mode === "deep" ? "deep" : "static",
    lens: parseLens(row.lens),
    model: row.model,
    promptTokens: Number(row.prompt_tokens) || 0,
    outputTokens: Number(row.output_tokens) || 0,
    summary: row.summary,
    overallScore: row.overall_score,
    editorialLetter: parseEditorialLetter(row.editorial_json),
    issues: parseIssues(row.issues_json),
    createdAt:
      row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
  };
}

export async function listAuditRunsDb(
  novelSlug: string,
  limit = 15
): Promise<StoryAuditRun[]> {
  if (!isDatabaseConfigured()) throw new Error("DATABASE_URL is not configured");
  await ensureSchema();
  const sql = getSql();
  const clamped = Math.min(30, Math.max(1, Math.floor(limit)));
  const rows = await sql<AuditRunRow[]>`
    SELECT id, novel_slug, scope_label, start_chapter, end_chapter, mode, lens, model,
           prompt_tokens, output_tokens, summary, overall_score, editorial_json, issues_json, created_at
    FROM story_audit_runs
    WHERE novel_slug = ${novelSlug}
    ORDER BY created_at DESC, id DESC
    LIMIT ${clamped}
  `;
  return rows.map(mapAuditRunRow);
}

export async function runStoryAuditDb(input: {
  novelSlug: string;
  startChapter?: number;
  endChapter?: number;
  mode: "static" | "deep";
  lens?: AuditLens;
  scopeLabel?: string;
  staleHookGap?: number;
  includeSeams?: boolean;
  provider?: FactoryProvider;
  signal: AbortSignal;
}): Promise<StoryAuditRun> {
  if (!isDatabaseConfigured()) throw new Error("DATABASE_URL is not configured");
  await ensureSchema();
  const sql = getSql();

  const novelSlug = input.novelSlug.trim();
  const [{ novel }, overview, planner] = await Promise.all([
    getNovelFromStore(novelSlug),
    getFactoryOverviewFromStore({ novelSlug, jobLimit: 1 }),
    listStudioPlansDb(novelSlug).catch(() => ({ arcs: [], blueprints: [] })),
  ]);
  if (!novel) {
    throw new Error(`Không tìm thấy truyện "${novelSlug}".`);
  }
  if (novel.chapters.length === 0) {
    throw new Error("Truyện chưa có chương nào để rà soát.");
  }

  const maxCh = novel.chapters.reduce((m, c) => Math.max(m, c.number), 1);
  const startChapter = Math.max(1, Math.min(maxCh, Math.floor(input.startChapter ?? 1)));
  const endChapter = Math.max(
    startChapter,
    Math.min(maxCh, Math.floor(input.endChapter ?? maxCh))
  );

  if (input.mode === "deep" && endChapter - startChapter + 1 > MAX_DEEP_AUDIT_CHAPTERS) {
    throw new Error(
      `Deep Audit bằng AI giới hạn tối đa ${MAX_DEEP_AUDIT_CHAPTERS} chương / lượt gọi. Hãy chọn từng Arc hoặc thu hẹp dải chương.`
    );
  }

  const bible = overview.bibles.find((b) => b.novelSlug === novelSlug) ?? null;
  const pipeline = overview.pipelines.find((p) => p.novelSlug === novelSlug) ?? null;
  const summaries = overview.summaries.filter((s) => s.novelSlug === novelSlug);

  // Layer 1: Always run 0-token rule-based scan
  const staticResult = runStaticContinuityAudit({
    chapters: novel.chapters,
    summaries,
    bible,
    startChapter,
    endChapter,
    staleHookGap: input.staleHookGap ?? DEFAULT_STALE_HOOK_GAP,
  });

  const lens = parseLens(input.lens);
  let mergedIssues: StoryAuditIssue[] = [...staticResult.issues];
  let model = "rule-engine";
  let promptTokens = 0;
  let outputTokens = 0;
  let summary = staticResult.summary;
  let overallScore = computeAuditScoreFromIssues(mergedIssues);
  let editorialLetter: EditorialLetter | null = null;

  // Layer 2: Optional 1-call LLM Senior Editor audit
  if (input.mode === "deep") {
    const picked = await pickAvailableCloudProvider(
      input.provider ?? pipeline?.provider,
      {
        role: "utility",
        taskType: "audit",
        novelSlug,
      }
    );
    if (!picked) {
      throw new Error("Chưa cấu hình API key cloud (Gemini hoặc Z.ai API) để chạy Deep Audit.");
    }

    const prompt = buildDeepContinuityAuditPrompt({
      novelTitle: novel.title,
      startChapter,
      endChapter,
      lens,
      bible,
      arcs: planner.arcs,
      summaries,
      chapters: novel.chapters,
      includeSeams: input.includeSeams === true,
    });
    promptTokens = estimateTokensVi(prompt.length);

    const raw = await picked.provider.generate(prompt, {
      signal: input.signal,
      timeoutMs: 120_000,
      temperature: 0.35,
      maxOutputTokens: 12288,
      thinkingBudget: 1024,
      responseMimeType: "application/json",
      taskType: "audit",
      promptVersion: CURRENT_PROMPT_VERSION,
    });
    outputTokens = estimateTokensVi(raw.length);
    model = picked.provider.getLastUsedModel?.() ?? picked.providerType;

    const parsed = parseDeepContinuityAuditOutput(raw);
    if (!parsed) {
      throw new Error("AI Biên tập viên không trả về JSON hợp lệ.");
    }

    editorialLetter = parsed.editorialLetter;
    mergedIssues = [...parsed.issues, ...staticResult.issues];
    summary = `${parsed.summary} (Kèm ${staticResult.issues.length} lưu ý quét code.)`;
    const staticScore = computeAuditScoreFromIssues(staticResult.issues);
    overallScore = Math.min(parsed.overallScore, Math.round((parsed.overallScore + staticScore) / 2));
  }

  const scopeLabel =
    input.scopeLabel?.trim() ||
    (startChapter === 1 && endChapter === maxCh
      ? `Toàn truyện (Ch.${startChapter}–${endChapter})`
      : `Ch.${startChapter}–${endChapter}`);

  const [saved] = await sql<AuditRunRow[]>`
    INSERT INTO story_audit_runs (
      novel_slug, scope_label, start_chapter, end_chapter, mode, lens, model,
      prompt_tokens, output_tokens, summary, overall_score, editorial_json, issues_json
    )
    VALUES (
      ${novelSlug}, ${scopeLabel}, ${startChapter}, ${endChapter}, ${input.mode}, ${lens}, ${model},
      ${promptTokens}, ${outputTokens}, ${summary}, ${overallScore},
      ${editorialLetter ? sql.json(editorialLetter) : null}, ${sql.json(mergedIssues)}
    )
    RETURNING id, novel_slug, scope_label, start_chapter, end_chapter, mode, lens, model,
              prompt_tokens, output_tokens, summary, overall_score, editorial_json, issues_json, created_at
  `;

  return mapAuditRunRow(saved);
}

export async function updateAuditIssueStatusDb(input: {
  runId: number;
  issueId: string;
  status: AuditIssueStatus;
}): Promise<StoryAuditRun | null> {
  if (!isDatabaseConfigured()) throw new Error("DATABASE_URL is not configured");
  await ensureSchema();
  const sql = getSql();

  return sql.begin(async (tx) => {
    const [row] = await tx<AuditRunRow[]>`
      SELECT id, novel_slug, scope_label, start_chapter, end_chapter, mode, lens, model,
             prompt_tokens, output_tokens, summary, overall_score, editorial_json, issues_json, created_at
      FROM story_audit_runs
      WHERE id = ${input.runId}
      FOR UPDATE
    `;
    if (!row) return null;

    const currentIssues = parseIssues(row.issues_json);
    const updatedIssues = currentIssues.map((item) =>
      item.id === input.issueId ? { ...item, status: input.status } : item
    );

    const [updated] = await tx<AuditRunRow[]>`
      UPDATE story_audit_runs
      SET issues_json = ${tx.json(updatedIssues)}
      WHERE id = ${input.runId}
      RETURNING id, novel_slug, scope_label, start_chapter, end_chapter, mode, lens, model,
                prompt_tokens, output_tokens, summary, overall_score, editorial_json, issues_json, created_at
    `;

    return updated ? mapAuditRunRow(updated) : null;
  });
}

