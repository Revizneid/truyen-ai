import { ensureSchema, getSql, isDatabaseConfigured } from "./db.ts";
import { pickAvailableCloudProvider } from "./factory-cloud.ts";
import {
  BUILTIN_CORPUS_SEEDS,
  BUILTIN_REFERENCE_PATTERNS,
  buildCorpusDiscoveryPrompt,
  buildPatternDistillPrompt,
  parseCorpusDiscoveryOutput,
  parsePatternDistillOutput,
  stripHtmlToReadableText,
} from "./reference-corpus.ts";
import type {
  CorpusDiscoveryCandidate,
  FactoryProvider,
  ReferencePattern,
  ReferencePatternKind,
  ReferenceWork,
  ReferenceWorkSourceType,
} from "../types/novel.ts";

interface ReferenceWorkRow {
  id: number;
  title: string;
  author_or_source: string;
  source_type: string;
  source_url: string;
  genre: string;
  tags: unknown;
  summary_notes: string;
  created_at: Date | string;
}

interface ReferencePatternRow {
  id: number;
  work_id: number;
  work_title?: string;
  kind: string;
  genre: string;
  title: string;
  description: string;
  structured_payload: unknown;
  quality_rating: number;
  usage_count: number;
  created_at: Date | string;
}

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : String(value);
}

function parseJsonArray(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.map((v) => String(v).trim()).filter(Boolean);
  }
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed)
        ? parsed.map((v) => String(v).trim()).filter(Boolean)
        : [];
    } catch {
      return [];
    }
  }
  return [];
}

function parseJsonObject(raw: unknown): Record<string, unknown> {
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

function mapWorkRow(row: ReferenceWorkRow): ReferenceWork {
  return {
    id: row.id,
    title: row.title,
    authorOrSource: row.author_or_source,
    sourceType: (row.source_type || "manual") as ReferenceWorkSourceType,
    sourceUrl: row.source_url,
    genre: row.genre,
    tags: parseJsonArray(row.tags),
    summaryNotes: row.summary_notes,
    createdAt: toIso(row.created_at),
  };
}

function mapPatternRow(row: ReferencePatternRow): ReferencePattern {
  return {
    id: row.id,
    workId: row.work_id,
    workTitle: row.work_title,
    kind: row.kind as ReferencePatternKind,
    genre: row.genre,
    title: row.title,
    description: row.description,
    structuredPayload: parseJsonObject(row.structured_payload),
    qualityRating: row.quality_rating,
    usageCount: row.usage_count,
    createdAt: toIso(row.created_at),
  };
}

export async function seedBuiltinReferenceCorpusDb(): Promise<{
  seededWorks: number;
  seededPatterns: number;
}> {
  if (!isDatabaseConfigured()) {
    return { seededWorks: 0, seededPatterns: 0 };
  }
  await ensureSchema();
  const sql = getSql();

  const existing = await sql<Array<{ title: string }>>`
    SELECT title FROM reference_works WHERE source_type = 'builtin'
  `;
  const existingTitles = new Set(existing.map((r) => r.title));

  let seededWorks = 0;
  let seededPatterns = 0;

  for (const seed of BUILTIN_CORPUS_SEEDS) {
    if (existingTitles.has(seed.work.title)) continue;
    const [workRow] = await sql<Array<{ id: number }>>`
      INSERT INTO reference_works (
        title, author_or_source, source_type, source_url, genre, tags, summary_notes
      )
      VALUES (
        ${seed.work.title},
        ${seed.work.authorOrSource},
        'builtin',
        ${seed.work.sourceUrl},
        ${seed.work.genre},
        ${JSON.stringify(seed.work.tags)}::jsonb,
        ${seed.work.summaryNotes}
      )
      RETURNING id
    `;
    seededWorks += 1;

    for (const p of seed.patterns) {
      await sql`
        INSERT INTO reference_patterns (
          work_id, kind, genre, title, description, structured_payload, quality_rating
        )
        VALUES (
          ${workRow.id},
          ${p.kind},
          ${p.genre},
          ${p.title},
          ${p.description},
          ${JSON.stringify(p.structuredPayload)}::jsonb,
          ${p.qualityRating}
        )
      `;
      seededPatterns += 1;
    }
  }

  return { seededWorks, seededPatterns };
}

export async function listReferenceCorpusDb(filters?: {
  genre?: string;
  kind?: string;
  query?: string;
}): Promise<{
  works: ReferenceWork[];
  patterns: ReferencePattern[];
  dbConnected: boolean;
}> {
  const genreFilter = filters?.genre?.trim() || "";
  const kindFilter = filters?.kind?.trim() || "";
  const qFilter = (filters?.query?.trim() || "").toLowerCase();

  if (!isDatabaseConfigured()) {
    const works: ReferenceWork[] = BUILTIN_CORPUS_SEEDS.map((s, idx) => ({
      id: -(idx + 1),
      ...s.work,
      createdAt: "2026-01-01T00:00:00.000Z",
    }));
    const patterns = BUILTIN_REFERENCE_PATTERNS.filter((p) => {
      if (genreFilter && genreFilter !== "Tất cả" && p.genre !== genreFilter) return false;
      if (kindFilter && kindFilter !== "all" && p.kind !== kindFilter) return false;
      if (
        qFilter &&
        !`${p.title} ${p.description} ${p.workTitle ?? ""}`.toLowerCase().includes(qFilter)
      ) {
        return false;
      }
      return true;
    });
    return { works, patterns, dbConnected: false };
  }

  await ensureSchema();
  const sql = getSql();

  const [{ workCount }] = await sql<[{ workCount: string }]>`
    SELECT COUNT(*)::text AS "workCount" FROM reference_works
  `;
  if (Number(workCount) === 0) {
    await seedBuiltinReferenceCorpusDb();
  }

  const [workRows, patternRows] = await Promise.all([
    sql<ReferenceWorkRow[]>`
      SELECT id, title, author_or_source, source_type, source_url, genre, tags, summary_notes, created_at
      FROM reference_works
      ORDER BY created_at DESC, id DESC
      LIMIT 100
    `,
    sql<ReferencePatternRow[]>`
      SELECT p.id, p.work_id, w.title AS work_title, p.kind, p.genre, p.title, p.description,
             p.structured_payload, p.quality_rating, p.usage_count, p.created_at
      FROM reference_patterns p
      JOIN reference_works w ON w.id = p.work_id
      ORDER BY p.quality_rating DESC, p.usage_count DESC, p.id DESC
      LIMIT 300
    `,
  ]);

  const works = workRows.map(mapWorkRow).filter((w) => {
    if (genreFilter && genreFilter !== "Tất cả" && w.genre !== genreFilter) return false;
    if (
      qFilter &&
      !`${w.title} ${w.authorOrSource} ${w.summaryNotes}`.toLowerCase().includes(qFilter)
    ) {
      return false;
    }
    return true;
  });

  const patterns = patternRows.map(mapPatternRow).filter((p) => {
    if (genreFilter && genreFilter !== "Tất cả" && p.genre !== genreFilter) return false;
    if (kindFilter && kindFilter !== "all" && p.kind !== kindFilter) return false;
    if (
      qFilter &&
      !`${p.title} ${p.description} ${p.workTitle ?? ""}`.toLowerCase().includes(qFilter)
    ) {
      return false;
    }
    return true;
  });

  return { works, patterns, dbConnected: true };
}

export async function discoverTopNovelsForCorpusDb(options: {
  genre: string;
  focus?: string;
  count?: number;
  preferredProvider?: FactoryProvider;
}): Promise<{
  candidates: CorpusDiscoveryCandidate[];
  providerLabel: string;
}> {
  if (!isDatabaseConfigured()) throw new Error("DATABASE_URL is not configured");
  const picked = await pickAvailableCloudProvider(options.preferredProvider, {
    role: "utility",
    taskType: "corpus",
  });
  if (!picked) {
    throw new Error("Chưa cấu hình API key cloud (Gemini hoặc Z.ai API).");
  }

  const prompt = buildCorpusDiscoveryPrompt({
    genre: options.genre,
    focus: options.focus,
    count: options.count,
  });

  const raw = await picked.provider.generate(prompt, {
    signal: AbortSignal.timeout(90_000),
    timeoutMs: 90_000,
    systemInstruction:
      "Bạn là Biên tập viên Văn học chuyên nghiên cứu cấu trúc, nhịp truyện và đánh giá độc giả. Chỉ trả về JSON hợp lệ theo đúng cấu trúc yêu cầu.",
    temperature: 0.4,
    maxOutputTokens: 3500,
    responseMimeType: "application/json",
    taskType: "corpus",
    promptVersion: "corpus-discover-v1",
  });

  const candidates = parseCorpusDiscoveryOutput(raw, options.genre);
  if (candidates.length === 0) {
    throw new Error("AI không trả về danh sách tác phẩm hợp lệ. Vui lòng thử lại.");
  }

  return {
    candidates,
    providerLabel: picked.provider.getLastUsedModel?.() ?? picked.providerType,
  };
}

export async function distillAndSaveReferenceWorkDb(input: {
  title: string;
  authorOrSource?: string;
  sourceType: ReferenceWorkSourceType;
  sourceUrl?: string;
  genre: string;
  rawText?: string;
  preferredProvider?: FactoryProvider;
}): Promise<{
  work: ReferenceWork;
  patterns: ReferencePattern[];
  providerLabel: string;
}> {
  if (!isDatabaseConfigured()) throw new Error("DATABASE_URL is not configured");
  await ensureSchema();
  const sql = getSql();

  let sourceContent = (input.rawText ?? "").trim();
  if (!sourceContent && input.sourceUrl?.trim()) {
    const url = input.sourceUrl.trim();
    if (!/^https?:\/\//i.test(url)) {
      throw new Error("URL tham khảo phải bắt đầu bằng http:// hoặc https://");
    }
    const res = await fetch(url, {
      headers: { "User-Agent": "MocVan-StoryStudio/1.0 (+reference-distiller)" },
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) {
      throw new Error(`Không thể đọc URL tham khảo (HTTP ${res.status}).`);
    }
    const html = await res.text();
    sourceContent = stripHtmlToReadableText(html, 18_000);
  }

  if (sourceContent.length < 60) {
    throw new Error("Nội dung tham khảo quá ngắn (cần tối thiểu 60 ký tự để chưng cất Pattern).");
  }

  const picked = await pickAvailableCloudProvider(input.preferredProvider, {
    role: "utility",
    taskType: "corpus",
  });
  if (!picked) {
    throw new Error("Chưa cấu hình API key cloud (Gemini hoặc Z.ai API).");
  }

  const prompt = buildPatternDistillPrompt({
    title: input.title,
    authorOrSource: input.authorOrSource,
    genre: input.genre,
    rawText: sourceContent,
  });

  const raw = await picked.provider.generate(prompt, {
    signal: AbortSignal.timeout(90_000),
    timeoutMs: 90_000,
    systemInstruction:
      "Bạn là Chuyên gia phân tích cấu trúc tiểu thuyết. Chỉ trích xuất mẫu cấu trúc JSON (Distill-and-Discard), không sao chép nguyên văn dài.",
    temperature: 0.35,
    maxOutputTokens: 3200,
    responseMimeType: "application/json",
    taskType: "corpus",
    promptVersion: "corpus-distill-v1",
  });

  const distilled = parsePatternDistillOutput(raw);
  if (distilled.patterns.length === 0) {
    throw new Error("AI chưa trích xuất được Pattern Card hợp lệ từ tài liệu này.");
  }

  const [workRow] = await sql<ReferenceWorkRow[]>`
    INSERT INTO reference_works (
      title, author_or_source, source_type, source_url, genre, tags, summary_notes
    )
    VALUES (
      ${input.title.trim()},
      ${(input.authorOrSource ?? "").trim()},
      ${input.sourceType},
      ${(input.sourceUrl ?? "").trim()},
      ${input.genre.trim()},
      ${JSON.stringify(distilled.tags)}::jsonb,
      ${distilled.summaryNotes}
    )
    RETURNING id, title, author_or_source, source_type, source_url, genre, tags, summary_notes, created_at
  `;

  const savedPatterns: ReferencePattern[] = [];
  for (const p of distilled.patterns) {
    const [pRow] = await sql<ReferencePatternRow[]>`
      INSERT INTO reference_patterns (
        work_id, kind, genre, title, description, structured_payload, quality_rating
      )
      VALUES (
        ${workRow.id},
        ${p.kind},
        ${input.genre.trim()},
        ${p.title},
        ${p.description},
        ${JSON.stringify(p.structuredPayload)}::jsonb,
        ${p.qualityRating}
      )
      RETURNING id, work_id, kind, genre, title, description, structured_payload, quality_rating, usage_count, created_at
    `;
    savedPatterns.push(
      mapPatternRow({ ...pRow, work_title: workRow.title })
    );
  }

  return {
    work: mapWorkRow(workRow),
    patterns: savedPatterns,
    providerLabel: picked.provider.getLastUsedModel?.() ?? picked.providerType,
  };
}

export async function deleteReferenceWorkDb(workId: number): Promise<void> {
  if (!isDatabaseConfigured()) throw new Error("DATABASE_URL is not configured");
  await ensureSchema();
  const sql = getSql();
  await sql`DELETE FROM reference_works WHERE id = ${workId}`;
}

export async function deleteReferencePatternDb(patternId: number): Promise<void> {
  if (!isDatabaseConfigured()) throw new Error("DATABASE_URL is not configured");
  await ensureSchema();
  const sql = getSql();
  await sql`DELETE FROM reference_patterns WHERE id = ${patternId}`;
}

