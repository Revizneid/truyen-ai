import { NOVELS } from "../data/novels.ts";
import { countWords, GENRE_OPTIONS, reindexChapters } from "./novels.ts";
import { ensureSchema, getSql, isDatabaseConfigured } from "./db.ts";
import type {
  Chapter,
  ChapterRevision,
  Genre,
  Novel,
  NovelStatus,
} from "../types/novel.ts";

interface NovelRow {
  slug: string;
  title: string;
  author: string;
  genre: string;
  status: string;
  year: number;
  synopsis: string;
  monogram: string;
  accent_tone: string;
  tags: string[] | string | null;
  views: number | null;
}

interface ChapterRow {
  novel_slug: string;
  number: number;
  title: string;
  content: string[] | string;
  updated_at: string;
  is_published: boolean | null;
  publish_at: string | null;
  views: number | null;
}

function parseJsonArray(raw: string[] | string | null | undefined): string[] {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw;
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function listGenresFromStore(): Promise<string[]> {
  if (!isDatabaseConfigured()) return GENRE_OPTIONS;
  await ensureSchema();
  const sql = getSql();
  const rows = await sql<{ name: string }[]>`
    SELECT name FROM genres ORDER BY sort_order ASC, name ASC
  `;
  return rows.length > 0 ? rows.map((r) => r.name) : GENRE_OPTIONS;
}

export async function addGenreDb(name: string): Promise<void> {
  await ensureSchema();
  const sql = getSql();
  const clean = name.trim();
  if (!clean) return;
  await sql`
    INSERT INTO genres (name, sort_order)
    VALUES (${clean}, 99)
    ON CONFLICT (name) DO NOTHING
  `;
}

export async function deleteGenreDb(name: string): Promise<void> {
  await ensureSchema();
  const sql = getSql();
  await sql`DELETE FROM genres WHERE name = ${name}`;
}

export async function listAllNovelsFromStore(): Promise<{
  novels: Novel[];
  genres: string[];
  dbConnected: boolean;
}> {
  if (!isDatabaseConfigured()) {
    return { novels: NOVELS, genres: GENRE_OPTIONS, dbConnected: false };
  }

  await ensureSchema();
  const sql = getSql();

  const [novelRows, chapterRows, genreRows] = await Promise.all([
    sql<NovelRow[]>`
      SELECT slug, title, author, genre, status, year, synopsis, monogram, accent_tone, tags, views
      FROM novels
      ORDER BY sort_order ASC, updated_at DESC
    `,
    sql<ChapterRow[]>`
      SELECT novel_slug, number, title, content, updated_at, is_published, publish_at, views
      FROM chapters
      ORDER BY number ASC
    `,
    sql<{ name: string }[]>`
      SELECT name FROM genres ORDER BY sort_order ASC, name ASC
    `,
  ]);

  const chaptersBySlug = new Map<string, Chapter[]>();
  for (const row of chapterRows) {
    const list = chaptersBySlug.get(row.novel_slug) ?? [];
    list.push({
      number: row.number,
      title: row.title,
      content: parseJsonArray(row.content),
      updatedAt: row.updated_at,
      isPublished: row.is_published ?? true,
      publishAt: row.publish_at ?? null,
      views: row.views ?? 0,
    });
    chaptersBySlug.set(row.novel_slug, list);
  }

  const novels: Novel[] = novelRows.map((row) => ({
    slug: row.slug,
    title: row.title,
    author: row.author,
    genre: row.genre as Genre,
    status: row.status as NovelStatus,
    year: row.year,
    synopsis: row.synopsis,
    monogram: row.monogram,
    accentTone: row.accent_tone,
    tags: parseJsonArray(row.tags),
    views: row.views ?? 0,
    chapters: chaptersBySlug.get(row.slug) ?? [],
  }));

  const genres =
    genreRows.length > 0 ? genreRows.map((g) => g.name) : GENRE_OPTIONS;

  return { novels, genres, dbConnected: true };
}

/**
 * Loads novels, genres, and chapter metadata without full chapter prose content (keeps /admin RSC lightweight).
 */
export async function listAllNovelsMetaFromStore(): Promise<{
  novels: Novel[];
  genres: string[];
  dbConnected: boolean;
}> {
  if (!isDatabaseConfigured()) {
    const novels: Novel[] = NOVELS.map((novel) => ({
      ...novel,
      chapters: novel.chapters.map((ch) => ({
        ...ch,
        wordCount: ch.wordCount ?? countWords(ch.content),
        content: [],
      })),
    }));
    return { novels, genres: GENRE_OPTIONS, dbConnected: false };
  }

  await ensureSchema();
  const sql = getSql();

  const [novelRows, chapterRows, genreRows] = await Promise.all([
    sql<NovelRow[]>`
      SELECT slug, title, author, genre, status, year, synopsis, monogram, accent_tone, tags, views
      FROM novels
      ORDER BY sort_order ASC, updated_at DESC
    `,
    sql<
      Array<{
        novel_slug: string;
        number: number;
        title: string;
        updated_at: string;
        is_published: boolean | null;
        publish_at: string | null;
        views: number | null;
        word_count: number | null;
      }>
    >`
      SELECT
        novel_slug,
        number,
        title,
        updated_at,
        is_published,
        publish_at,
        views,
        (
          SELECT COALESCE(
            SUM(cardinality(regexp_split_to_array(trim(elem), '\\s+'))),
            0
          )::int
          FROM jsonb_array_elements_text(
            CASE WHEN jsonb_typeof(content) = 'array' THEN content ELSE '[]'::jsonb END
          ) AS elem
          WHERE trim(elem) <> ''
        ) AS word_count
      FROM chapters
      ORDER BY number ASC
    `,
    sql<{ name: string }[]>`
      SELECT name FROM genres ORDER BY sort_order ASC, name ASC
    `,
  ]);

  const chaptersBySlug = new Map<string, Chapter[]>();
  for (const row of chapterRows) {
    const list = chaptersBySlug.get(row.novel_slug) ?? [];
    list.push({
      number: row.number,
      title: row.title,
      content: [],
      updatedAt: row.updated_at,
      isPublished: row.is_published ?? true,
      publishAt: row.publish_at ?? null,
      views: row.views ?? 0,
      wordCount: Number(row.word_count) || 0,
    });
    chaptersBySlug.set(row.novel_slug, list);
  }

  const novels: Novel[] = novelRows.map((row) => ({
    slug: row.slug,
    title: row.title,
    author: row.author,
    genre: row.genre as Genre,
    status: row.status as NovelStatus,
    year: row.year,
    synopsis: row.synopsis,
    monogram: row.monogram,
    accentTone: row.accent_tone,
    tags: parseJsonArray(row.tags),
    views: row.views ?? 0,
    chapters: chaptersBySlug.get(row.slug) ?? [],
  }));

  const genres =
    genreRows.length > 0 ? genreRows.map((g) => g.name) : GENRE_OPTIONS;

  return { novels, genres, dbConnected: true };
}

export async function getNovelFromStore(slug: string): Promise<{
  novel: Novel | undefined;
  dbConnected: boolean;
}> {
  if (!isDatabaseConfigured()) {
    return {
      novel: NOVELS.find((n) => n.slug === slug),
      dbConnected: false,
    };
  }

  await ensureSchema();
  const sql = getSql();

  const [row] = await sql<NovelRow[]>`
    SELECT slug, title, author, genre, status, year, synopsis, monogram, accent_tone, tags, views
    FROM novels
    WHERE slug = ${slug}
  `;
  if (!row) return { novel: undefined, dbConnected: true };

  const chapterRows = await sql<ChapterRow[]>`
    SELECT novel_slug, number, title, content, updated_at, is_published, publish_at, views
    FROM chapters
    WHERE novel_slug = ${slug}
    ORDER BY number ASC
  `;

  return {
    dbConnected: true,
    novel: {
      slug: row.slug,
      title: row.title,
      author: row.author,
      genre: row.genre as Genre,
      status: row.status as NovelStatus,
      year: row.year,
      synopsis: row.synopsis,
      monogram: row.monogram,
      accentTone: row.accent_tone,
      tags: parseJsonArray(row.tags),
      views: row.views ?? 0,
      chapters: chapterRows.map((c) => ({
        number: c.number,
        title: c.title,
        content: parseJsonArray(c.content),
        updatedAt: c.updated_at,
        isPublished: c.is_published ?? true,
        publishAt: c.publish_at ?? null,
        views: c.views ?? 0,
      })),
    },
  };
}

export async function upsertNovelDb(novel: Novel): Promise<void> {
  await ensureSchema();
  const sql = getSql();

  await sql`
    INSERT INTO novels (slug, title, author, genre, status, year, synopsis, monogram, accent_tone, tags, updated_at)
    VALUES (${novel.slug}, ${novel.title}, ${novel.author}, ${novel.genre}, ${novel.status}, ${novel.year}, ${novel.synopsis}, ${novel.monogram}, ${novel.accentTone}, ${sql.json(novel.tags ?? [])}, NOW())
    ON CONFLICT (slug) DO UPDATE SET
      title = EXCLUDED.title,
      author = EXCLUDED.author,
      genre = EXCLUDED.genre,
      status = EXCLUDED.status,
      year = EXCLUDED.year,
      synopsis = EXCLUDED.synopsis,
      monogram = EXCLUDED.monogram,
      accent_tone = EXCLUDED.accent_tone,
      tags = EXCLUDED.tags,
      updated_at = NOW()
  `;

  if (novel.chapters.length > 0) {
    for (const ch of novel.chapters) {
      await sql`
        INSERT INTO chapters (novel_slug, number, title, content, updated_at, is_published, publish_at)
        VALUES (${novel.slug}, ${ch.number}, ${ch.title}, ${sql.json(ch.content)}, ${ch.updatedAt}, ${ch.isPublished ?? true}, ${ch.publishAt ?? null})
        ON CONFLICT (novel_slug, number) DO UPDATE SET
          title = EXCLUDED.title,
          content = EXCLUDED.content,
          updated_at = EXCLUDED.updated_at,
          is_published = EXCLUDED.is_published,
          publish_at = EXCLUDED.publish_at
      `;
    }
  }
}

export async function deleteNovelDb(slug: string): Promise<void> {
  await ensureSchema();
  const sql = getSql();
  await sql`DELETE FROM novels WHERE slug = ${slug}`;
}

export async function upsertChapterDb(
  slug: string,
  chapter: Chapter,
  originalNumber?: number
): Promise<void> {
  await ensureSchema();
  const sql = getSql();

  const lookupNum = originalNumber ?? chapter.number;
  const [existing] = await sql<ChapterRow[]>`
    SELECT novel_slug, number, title, content, updated_at, is_published, publish_at, views
    FROM chapters
    WHERE novel_slug = ${slug} AND number = ${lookupNum}
  `;

  if (existing) {
    await sql`
      INSERT INTO chapter_revisions (novel_slug, chapter_number, title, content)
      VALUES (${slug}, ${existing.number}, ${existing.title}, ${sql.json(parseJsonArray(existing.content))})
    `;
  }

  if (originalNumber !== undefined && originalNumber !== chapter.number) {
    await sql`
      DELETE FROM chapters
      WHERE novel_slug = ${slug} AND number = ${originalNumber}
    `;
  }

  await sql`
    INSERT INTO chapters (novel_slug, number, title, content, updated_at, is_published, publish_at)
    VALUES (${slug}, ${chapter.number}, ${chapter.title}, ${sql.json(chapter.content)}, ${chapter.updatedAt}, ${chapter.isPublished ?? true}, ${chapter.publishAt ?? null})
    ON CONFLICT (novel_slug, number) DO UPDATE SET
      title = EXCLUDED.title,
      content = EXCLUDED.content,
      updated_at = EXCLUDED.updated_at,
      is_published = EXCLUDED.is_published,
      publish_at = EXCLUDED.publish_at
  `;

  await sql`UPDATE novels SET updated_at = NOW() WHERE slug = ${slug}`;
}

export async function bulkUpsertChaptersDb(
  slug: string,
  chapters: Chapter[]
): Promise<void> {
  await ensureSchema();
  const sql = getSql();
  for (const ch of chapters) {
    await sql`
      INSERT INTO chapters (novel_slug, number, title, content, updated_at, is_published, publish_at)
      VALUES (${slug}, ${ch.number}, ${ch.title}, ${sql.json(ch.content)}, ${ch.updatedAt}, ${ch.isPublished ?? true}, ${ch.publishAt ?? null})
      ON CONFLICT (novel_slug, number) DO UPDATE SET
        title = EXCLUDED.title,
        content = EXCLUDED.content,
        updated_at = EXCLUDED.updated_at,
        is_published = EXCLUDED.is_published,
        publish_at = EXCLUDED.publish_at
    `;
  }
  await sql`UPDATE novels SET updated_at = NOW() WHERE slug = ${slug}`;
}

export async function reindexChaptersDb(slug: string): Promise<Chapter[]> {
  await ensureSchema();
  const sql = getSql();
  const rows = await sql<ChapterRow[]>`
    SELECT novel_slug, number, title, content, updated_at, is_published, publish_at, views
    FROM chapters
    WHERE novel_slug = ${slug}
    ORDER BY number ASC
  `;
  const current: Chapter[] = rows.map((c) => ({
    number: c.number,
    title: c.title,
    content: parseJsonArray(c.content),
    updatedAt: c.updated_at,
    isPublished: c.is_published ?? true,
    publishAt: c.publish_at ?? null,
    views: c.views ?? 0,
  }));
  const reindexed = reindexChapters(current);
  await sql`DELETE FROM chapters WHERE novel_slug = ${slug}`;
  for (const ch of reindexed) {
    await sql`
      INSERT INTO chapters (novel_slug, number, title, content, updated_at, is_published, publish_at, views)
      VALUES (${slug}, ${ch.number}, ${ch.title}, ${sql.json(ch.content)}, ${ch.updatedAt}, ${ch.isPublished ?? true}, ${ch.publishAt ?? null}, ${ch.views ?? 0})
    `;
  }
  await sql`UPDATE novels SET updated_at = NOW() WHERE slug = ${slug}`;
  return reindexed;
}

export async function listChapterRevisionsDb(
  slug: string,
  chapterNumber: number
): Promise<ChapterRevision[]> {
  if (!isDatabaseConfigured()) return [];
  await ensureSchema();
  const sql = getSql();
  const rows = await sql<
    Array<{
      id: number;
      novel_slug: string;
      chapter_number: number;
      title: string;
      content: string[] | string;
      saved_at: Date | string;
    }>
  >`
    SELECT id, novel_slug, chapter_number, title, content, saved_at
    FROM chapter_revisions
    WHERE novel_slug = ${slug} AND chapter_number = ${chapterNumber}
    ORDER BY saved_at DESC
    LIMIT 10
  `;
  return rows.map((r) => ({
    id: r.id,
    novelSlug: r.novel_slug,
    chapterNumber: r.chapter_number,
    title: r.title,
    content: parseJsonArray(r.content),
    savedAt:
      r.saved_at instanceof Date ? r.saved_at.toISOString() : String(r.saved_at),
  }));
}

export async function deleteChapterDb(
  slug: string,
  chapterNumber: number
): Promise<void> {
  await ensureSchema();
  const sql = getSql();
  await sql`
    DELETE FROM chapters
    WHERE novel_slug = ${slug} AND number = ${chapterNumber}
  `;
  await sql`UPDATE novels SET updated_at = NOW() WHERE slug = ${slug}`;
}

export async function incrementViewsDb(
  slug: string,
  chapterNumber?: number
): Promise<void> {
  if (!isDatabaseConfigured()) return;
  await ensureSchema();
  const sql = getSql();
  await sql`
    UPDATE novels SET views = COALESCE(views, 0) + 1 WHERE slug = ${slug}
  `;
  if (chapterNumber !== undefined && Number.isInteger(chapterNumber)) {
    await sql`
      UPDATE chapters
      SET views = COALESCE(views, 0) + 1
      WHERE novel_slug = ${slug} AND number = ${chapterNumber}
    `;
  }
}

export async function replaceAllNovelsDb(novels: Novel[]): Promise<void> {
  await ensureSchema();
  const sql = getSql();
  await sql`DELETE FROM novels`;
  for (let i = 0; i < novels.length; i++) {
    const n = novels[i];
    await sql`
      INSERT INTO novels (slug, title, author, genre, status, year, synopsis, monogram, accent_tone, tags, views, sort_order, updated_at)
      VALUES (${n.slug}, ${n.title}, ${n.author}, ${n.genre}, ${n.status}, ${n.year}, ${n.synopsis}, ${n.monogram}, ${n.accentTone}, ${sql.json(n.tags ?? [])}, ${n.views ?? 0}, ${i + 1}, NOW())
    `;
    for (const ch of n.chapters) {
      await sql`
        INSERT INTO chapters (novel_slug, number, title, content, updated_at, is_published, publish_at, views)
        VALUES (${n.slug}, ${ch.number}, ${ch.title}, ${sql.json(ch.content)}, ${ch.updatedAt}, ${ch.isPublished ?? true}, ${ch.publishAt ?? null}, ${ch.views ?? 0})
      `;
    }
  }
}
