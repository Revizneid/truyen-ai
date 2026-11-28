import postgres, { type Sql } from "postgres";
import { NOVELS } from "@/data/novels";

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
      ssl: url.includes("localhost") || url.includes("127.0.0.1") ? false : "require",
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
      sort_order INTEGER NOT NULL DEFAULT 0,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS chapters (
      novel_slug TEXT NOT NULL REFERENCES novels(slug) ON DELETE CASCADE,
      number INTEGER NOT NULL,
      title TEXT NOT NULL,
      content JSONB NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (novel_slug, number)
    )
  `;

  const [{ count }] = await sql<[{ count: string }]>`
    SELECT COUNT(*)::text AS count FROM novels
  `;

  if (Number(count) === 0) {
    for (let i = 0; i < NOVELS.length; i++) {
      const n = NOVELS[i];
      await sql`
        INSERT INTO novels (slug, title, author, genre, status, year, synopsis, monogram, accent_tone, sort_order)
        VALUES (${n.slug}, ${n.title}, ${n.author}, ${n.genre}, ${n.status}, ${n.year}, ${n.synopsis}, ${n.monogram}, ${n.accentTone}, ${i + 1})
        ON CONFLICT (slug) DO NOTHING
      `;
      for (const ch of n.chapters) {
        await sql`
          INSERT INTO chapters (novel_slug, number, title, content, updated_at)
          VALUES (${n.slug}, ${ch.number}, ${ch.title}, ${sql.json(ch.content)}, ${ch.updatedAt})
          ON CONFLICT (novel_slug, number) DO NOTHING
        `;
      }
    }
  }
}

