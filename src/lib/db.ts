import postgres, { type Sql } from "postgres";
import { NOVELS } from "@/data/novels";
import { GENRE_OPTIONS } from "@/lib/novels";

declare global {
  var __mocvanSql: Sql | undefined;
  var __mocvanSchemaReady: Promise<void> | undefined;
}

export function isDatabaseConfigured(): boolean {
  return Boolean(process.env.DATABASE_URL?.trim());
}

export function getSql(): Sql {
  const url = process.env.DATABASE_URL?.trim();
  if (!url) {
    throw new Error("DATABASE_URL is not configured");
  }
  if (!globalThis.__mocvanSql) {
    globalThis.__mocvanSql = postgres(url, {
      max: 5,
      idle_timeout: 20,
      connect_timeout: 10,
      ssl:
        url.includes("localhost") || url.includes("127.0.0.1")
          ? false
          : "require",
    });
  }
  return globalThis.__mocvanSql;
}

export async function ensureSchema(): Promise<void> {
  if (!isDatabaseConfigured()) return;
  if (!globalThis.__mocvanSchemaReady) {
    globalThis.__mocvanSchemaReady = initSchemaAndSeed().catch((err) => {
      globalThis.__mocvanSchemaReady = undefined;
      throw err;
    });
  }
  await globalThis.__mocvanSchemaReady;
}

async function initSchemaAndSeed(): Promise<void> {
  const sql = getSql();

  await sql`
    CREATE TABLE IF NOT EXISTS novels (
      slug TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      author TEXT NOT NULL,
      genre TEXT NOT NULL,
      status TEXT NOT NULL,
      year INTEGER NOT NULL,
      synopsis TEXT NOT NULL,
      monogram TEXT NOT NULL,
      accent_tone TEXT NOT NULL,
      tags JSONB NOT NULL DEFAULT '[]'::jsonb,
      views INTEGER NOT NULL DEFAULT 0,
      sort_order INTEGER NOT NULL DEFAULT 0,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;

  await sql`ALTER TABLE novels ADD COLUMN IF NOT EXISTS tags JSONB NOT NULL DEFAULT '[]'::jsonb`;
  await sql`ALTER TABLE novels ADD COLUMN IF NOT EXISTS views INTEGER NOT NULL DEFAULT 0`;

  await sql`
    CREATE TABLE IF NOT EXISTS chapters (
      novel_slug TEXT NOT NULL REFERENCES novels(slug) ON DELETE CASCADE,
      number INTEGER NOT NULL,
      title TEXT NOT NULL,
      content JSONB NOT NULL,
      updated_at TEXT NOT NULL,
      is_published BOOLEAN NOT NULL DEFAULT true,
      publish_at TEXT,
      views INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (novel_slug, number)
    )
  `;

  await sql`ALTER TABLE chapters ADD COLUMN IF NOT EXISTS is_published BOOLEAN NOT NULL DEFAULT true`;
  await sql`ALTER TABLE chapters ADD COLUMN IF NOT EXISTS publish_at TEXT`;
  await sql`ALTER TABLE chapters ADD COLUMN IF NOT EXISTS views INTEGER NOT NULL DEFAULT 0`;

  await sql`
    CREATE TABLE IF NOT EXISTS genres (
      name TEXT PRIMARY KEY,
      sort_order INTEGER NOT NULL DEFAULT 0
    )
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS chapter_revisions (
      id SERIAL PRIMARY KEY,
      novel_slug TEXT NOT NULL REFERENCES novels(slug) ON DELETE CASCADE,
      chapter_number INTEGER NOT NULL,
      title TEXT NOT NULL,
      content JSONB NOT NULL,
      saved_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS story_bibles (
      novel_slug TEXT PRIMARY KEY REFERENCES novels(slug) ON DELETE CASCADE,
      world_rules TEXT NOT NULL DEFAULT '',
      characters TEXT NOT NULL DEFAULT '',
      plot_outline TEXT NOT NULL DEFAULT '',
      style_guide TEXT NOT NULL DEFAULT '',
      current_arc TEXT NOT NULL DEFAULT '',
      target_words INTEGER NOT NULL DEFAULT 2500,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS chapter_summaries (
      novel_slug TEXT NOT NULL REFERENCES novels(slug) ON DELETE CASCADE,
      chapter_number INTEGER NOT NULL,
      summary TEXT NOT NULL,
      key_events TEXT NOT NULL DEFAULT '',
      character_states TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (novel_slug, chapter_number)
    )
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS factory_pipelines (
      novel_slug TEXT PRIMARY KEY REFERENCES novels(slug) ON DELETE CASCADE,
      enabled BOOLEAN NOT NULL DEFAULT false,
      provider TEXT NOT NULL DEFAULT 'zai-web',
      chat_url TEXT NOT NULL DEFAULT '',
      auto_publish BOOLEAN NOT NULL DEFAULT true,
      publish_interval_hours INTEGER NOT NULL DEFAULT 0,
      min_words INTEGER NOT NULL DEFAULT 1500,
      max_words INTEGER NOT NULL DEFAULT 4000,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS factory_jobs (
      id SERIAL PRIMARY KEY,
      novel_slug TEXT NOT NULL REFERENCES novels(slug) ON DELETE CASCADE,
      target_chapter INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      prompt_used TEXT NOT NULL DEFAULT '',
      qa_score INTEGER,
      qa_notes TEXT,
      attempts INTEGER NOT NULL DEFAULT 0,
      scheduled_publish_at TEXT,
      error_log TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      finished_at TIMESTAMPTZ
    )
  `;

  const [{ genreCount }] = await sql<[{ genreCount: string }]>`
    SELECT COUNT(*)::text AS "genreCount" FROM genres
  `;

  if (Number(genreCount) === 0) {
    for (let i = 0; i < GENRE_OPTIONS.length; i++) {
      await sql`
        INSERT INTO genres (name, sort_order)
        VALUES (${GENRE_OPTIONS[i]}, ${i + 1})
        ON CONFLICT (name) DO NOTHING
      `;
    }
  }

  const [{ count }] = await sql<[{ count: string }]>`
    SELECT COUNT(*)::text AS count FROM novels
  `;

  if (Number(count) === 0) {
    for (let i = 0; i < NOVELS.length; i++) {
      const n = NOVELS[i];
      await sql`
        INSERT INTO novels (slug, title, author, genre, status, year, synopsis, monogram, accent_tone, tags, sort_order)
        VALUES (${n.slug}, ${n.title}, ${n.author}, ${n.genre}, ${n.status}, ${n.year}, ${n.synopsis}, ${n.monogram}, ${n.accentTone}, ${sql.json(n.tags ?? [])}, ${i + 1})
        ON CONFLICT (slug) DO NOTHING
      `;
      for (const ch of n.chapters) {
        await sql`
          INSERT INTO chapters (novel_slug, number, title, content, updated_at, is_published, publish_at)
          VALUES (${n.slug}, ${ch.number}, ${ch.title}, ${sql.json(ch.content)}, ${ch.updatedAt}, ${ch.isPublished ?? true}, ${ch.publishAt ?? null})
          ON CONFLICT (novel_slug, number) DO NOTHING
        `;
      }
    }
  }
}
