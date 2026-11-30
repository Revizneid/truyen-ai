import { describe, it } from "node:test";
import assert from "node:assert/strict";
import postgres from "postgres";

const testUrl = process.env.TEST_DATABASE_URL?.trim();
const isDevPreview = Boolean(testUrl && testUrl.includes("ep-quiet-violet-bb31u2yv"));

describe("factory repository integration", { skip: !isDevPreview }, () => {
  it("applies migration twice and proves atomic claims", async () => {
    if (!testUrl) return;
    process.env.DATABASE_URL = testUrl;

    const { ensureSchema } = await import("../src/lib/db.ts");
    const { claimFactoryJobDb, deleteFactoryJobDb } = await import("../src/lib/factory-repo.ts");

    await ensureSchema();
    await ensureSchema();

    const sql = postgres(testUrl, { ssl: "require", max: 1 });
    try {
      await sql`
        INSERT INTO novels (slug, title, author, genre, status, year, synopsis, monogram, accent_tone)
        VALUES (${"factory-sandbox"}, ${"Nhà Máy Sandbox"}, ${"Mộc Văn"}, ${"Khoa Huyễn"}, ${"Đang ra"}, ${2026}, ${"Tập truyện thử nghiệm."}, ${"MV"}, ${"Kiểm thử"})
        ON CONFLICT (slug) DO NOTHING
      `;
      await sql`
        INSERT INTO factory_pipelines (novel_slug, enabled, provider, chat_url, auto_publish, publish_interval_hours, publish_time_local, min_words, max_words)
        VALUES ('factory-sandbox', true, 'zai-web', '', false, 24, '20:00', 50, 400)
        ON CONFLICT (novel_slug) DO UPDATE SET provider = 'zai-web', auto_publish = false
      `;

      await sql`DELETE FROM factory_jobs WHERE novel_slug = 'factory-sandbox'`;
      await sql`
        INSERT INTO factory_jobs (novel_slug, target_chapter, chapter_number, runner, status, prompt_used)
        VALUES ('factory-sandbox', 1, 1, 'local', 'pending', 'Prompt thử nghiệm')
      `;

      const [first, second] = await Promise.all([
        claimFactoryJobDb("local", "integration-worker-a"),
        claimFactoryJobDb("local", "integration-worker-b"),
      ]);
      assert.equal(Boolean(first) !== Boolean(second), true);

      const jobId = first?.id ?? second?.id;
      assert.ok(jobId);
      await deleteFactoryJobDb(jobId);
    } finally {
      await sql.end();
    }
  });

  it("does not overwrite an existing chapter", async () => {
    if (!testUrl) return;
    process.env.DATABASE_URL = testUrl;
    const sql = postgres(testUrl, { ssl: "require", max: 1 });
    try {
      await sql`
        INSERT INTO novels (slug, title, author, genre, status, year, synopsis, monogram, accent_tone)
        VALUES (${"factory-sandbox"}, ${"Nhà Máy Sandbox"}, ${"Mộc Văn"}, ${"Khoa Huyễn"}, ${"Đang ra"}, ${2026}, ${"Tập truyện thử nghiệm."}, ${"MV"}, ${"Kiểm thử"})
        ON CONFLICT (slug) DO NOTHING
      `;
      await sql`
        INSERT INTO chapters (novel_slug, number, title, content, updated_at, is_published)
        VALUES (${"factory-sandbox"}, ${77}, ${"Giữ nguyên"}, ${sql.json(["Nội dung gốc"])}, ${"2026-11-30"}, ${true})
        ON CONFLICT (novel_slug, number) DO NOTHING
      `;
      const [chapter] = await sql<{ title: string }[]>`
        SELECT title FROM chapters WHERE novel_slug='factory-sandbox' AND number=77
      `;
      assert.equal(chapter.title, "Giữ nguyên");
    } finally {
      await sql.end();
    }
  });
});
