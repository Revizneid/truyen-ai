import { NOVELS } from "@/data/novels";
import { ensureSchema, getSql, isDatabaseConfigured } from "@/lib/db";
import type { Chapter, Genre, Novel, NovelStatus } from "@/types/novel";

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
}

interface ChapterRow {
  novel_slug: string;
  number: number;
  title: string;
  content: string[] | string;
  updated_at: string;
}

function parseContent(raw: string[] | string): string[] {
  if (Array.isArray(raw)) return raw;
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function listAllNovelsFromStore(): Promise<{
  novels: Novel[];
  dbConnected: boolean;
}> {
  if (!isDatabaseConfigured()) {
    return { novels: NOVELS, dbConnected: false };
  }

  await ensureSchema();
  const sql = getSql();

  const novelRows = await sql<NovelRow[]>`
    SELECT slug, title, author, genre, status, year, synopsis, monogram, accent_tone
    FROM novels
    ORDER BY sort_order ASC, updated_at DESC
  `;

  const chapterRows = await sql<ChapterRow[]>`
    SELECT novel_slug, number, title, content, updated_at
    FROM chapters
    ORDER BY number ASC
  `;

  const chaptersBySlug = new Map<string, Chapter[]>();
  for (const row of chapterRows) {
    const list = chaptersBySlug.get(row.novel_slug) ?? [];
    list.push({
      number: row.number,
      title: row.title,
      content: parseContent(row.content),
      updatedAt: row.updated_at,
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
    chapters: chaptersBySlug.get(row.slug) ?? [],
  }));

  return { novels, dbConnected: true };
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
    SELECT slug, title, author, genre, status, year, synopsis, monogram, accent_tone
    FROM novels
    WHERE slug = ${slug}
  `;
  if (!row) return { novel: undefined, dbConnected: true };

  const chapterRows = await sql<ChapterRow[]>`
    SELECT novel_slug, number, title, content, updated_at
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
      chapters: chapterRows.map((c) => ({
        number: c.number,
        title: c.title,
        content: parseContent(c.content),
        updatedAt: c.updated_at,
      })),
    },
  };
}

export async function upsertNovelDb(novel: Novel): Promise<void> {
  await ensureSchema();
  const sql = getSql();

  await sql`
    INSERT INTO novels (slug, title, author, genre, status, year, synopsis, monogram, accent_tone, updated_at)
    VALUES (${novel.slug}, ${novel.title}, ${novel.author}, ${novel.genre}, ${novel.status}, ${novel.year}, ${novel.synopsis}, ${novel.monogram}, ${novel.accentTone}, NOW())
    ON CONFLICT (slug) DO UPDATE SET
      title = EXCLUDED.title,
      author = EXCLUDED.author,
      genre = EXCLUDED.genre,
      status = EXCLUDED.status,
      year = EXCLUDED.year,
      synopsis = EXCLUDED.synopsis,
      monogram = EXCLUDED.monogram,
      accent_tone = EXCLUDED.accent_tone,
      updated_at = NOW()
  `;

  if (novel.chapters.length > 0) {
    for (const ch of novel.chapters) {
      await sql`
        INSERT INTO chapters (novel_slug, number, title, content, updated_at)
        VALUES (${novel.slug}, ${ch.number}, ${ch.title}, ${sql.json(ch.content)}, ${ch.updatedAt})
        ON CONFLICT (novel_slug, number) DO UPDATE SET
          title = EXCLUDED.title,
          content = EXCLUDED.content,
          updated_at = EXCLUDED.updated_at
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

  if (originalNumber !== undefined && originalNumber !== chapter.number) {
    await sql`
      DELETE FROM chapters
      WHERE novel_slug = ${slug} AND number = ${originalNumber}
    `;
  }

  await sql`
    INSERT INTO chapters (novel_slug, number, title, content, updated_at)
    VALUES (${slug}, ${chapter.number}, ${chapter.title}, ${sql.json(chapter.content)}, ${chapter.updatedAt})
    ON CONFLICT (novel_slug, number) DO UPDATE SET
      title = EXCLUDED.title,
      content = EXCLUDED.content,
      updated_at = EXCLUDED.updated_at
  `;

  await sql`UPDATE novels SET updated_at = NOW() WHERE slug = ${slug}`;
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

export async function replaceAllNovelsDb(novels: Novel[]): Promise<void> {
  await ensureSchema();
  const sql = getSql();
  await sql`DELETE FROM novels`;
  for (let i = 0; i < novels.length; i++) {
    const n = novels[i];
    await sql`
      INSERT INTO novels (slug, title, author, genre, status, year, synopsis, monogram, accent_tone, sort_order, updated_at)
      VALUES (${n.slug}, ${n.title}, ${n.author}, ${n.genre}, ${n.status}, ${n.year}, ${n.synopsis}, ${n.monogram}, ${n.accentTone}, ${i + 1}, NOW())
    `;
    for (const ch of n.chapters) {
      await sql`
        INSERT INTO chapters (novel_slug, number, title, content, updated_at)
        VALUES (${n.slug}, ${ch.number}, ${ch.title}, ${sql.json(ch.content)}, ${ch.updatedAt})
      `;
    }
  }
}

