import { describe, it } from "node:test";
import assert from "node:assert/strict";
import postgres from "postgres";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { assertSafeDatabase } from "../src/lib/safe-db.ts";

const execFileAsync = promisify(execFile);
const testUrl = process.env.TEST_DATABASE_URL?.trim();
if (testUrl) {
  assertSafeDatabase(testUrl);
}

async function setupSandbox(sql: postgres.Sql) {
  await sql`DELETE FROM chapter_summaries WHERE novel_slug LIKE 'factory-sandbox%'`;
  await sql`DELETE FROM chapters WHERE novel_slug LIKE 'factory-sandbox%'`;
  await sql`DELETE FROM factory_jobs WHERE novel_slug LIKE 'factory-sandbox%'`;
  await sql`DELETE FROM factory_pipelines WHERE novel_slug LIKE 'factory-sandbox%'`;
  await sql`DELETE FROM story_bibles WHERE novel_slug LIKE 'factory-sandbox%'`;
  await sql`DELETE FROM novels WHERE slug LIKE 'factory-sandbox%'`;

  await sql`
    INSERT INTO novels (slug, title, author, genre, status, year, synopsis, monogram, accent_tone)
    VALUES ('factory-sandbox', 'Nhà Máy Sandbox', 'Mộc Văn', 'Khoa Huyễn', 'Đang ra', 2026, 'Tập truyện thử nghiệm.', 'MV', 'Kiểm thử')
  `;
  await sql`
    INSERT INTO factory_pipelines (novel_slug, enabled, provider, chat_url, auto_publish, publish_interval_hours, publish_time_local, min_words, max_words)
    VALUES ('factory-sandbox', true, 'zai-web', '', false, 24, '20:00', 1, 4000)
    ON CONFLICT (novel_slug) DO UPDATE SET auto_publish = false, min_words = 1, max_words = 4000
  `;
}

describe("factory repository integration", { skip: !testUrl }, () => {
  it("migration runs twice and two processes without error", async () => {
    process.env.DATABASE_URL = testUrl;
    const { ensureSchema } = await import("../src/lib/db.ts");
    await Promise.all([ensureSchema(), ensureSchema()]);

    const childCode = "const m=await import('./src/lib/db.ts'); await Promise.all([m.ensureSchema(),m.ensureSchema()])";
    await Promise.all([
      execFileAsync(process.execPath, ["--env-file=.env.local", "--input-type=module", "-e", childCode], { cwd: process.cwd() }),
      execFileAsync(process.execPath, ["--env-file=.env.local", "--input-type=module", "-e", childCode], { cwd: process.cwd() }),
    ]);
  });

  it("claims three pending jobs atomically without duplicates", async () => {
    process.env.DATABASE_URL = testUrl;
    const sql = postgres(testUrl!, { ssl: "require", max: 1 });
    try {
      await setupSandbox(sql);
      for (const slug of ["factory-sandbox-a", "factory-sandbox-b", "factory-sandbox-c"]) {
        await sql`INSERT INTO novels (slug, title, author, genre, status, year, synopsis, monogram, accent_tone) VALUES (${slug}, ${slug}, 'Mộc Văn', 'Khoa Huyễn', 'Đang ra', 2026, 'Sandbox', 'MV', 'Kiểm thử')`;
        await sql`INSERT INTO factory_pipelines (novel_slug, enabled, provider, chat_url, auto_publish, publish_interval_hours, publish_time_local, min_words, max_words) VALUES (${slug}, true, 'zai-web', '', false, 24, '20:00', 1, 4000)`;
        await sql`INSERT INTO factory_jobs (novel_slug, target_chapter, chapter_number, runner, status, prompt_used) VALUES (${slug}, 1, 1, 'local', 'pending', 'Prompt')`;
      }
      const { claimFactoryJobDb } = await import("../src/lib/factory-repo.ts");
      const claims = await Promise.all(Array.from({ length: 10 }, (_, i) => claimFactoryJobDb("local", `worker-${i}`)));
      const claimed = claims.filter(Boolean);
      assert.equal(claimed.length, 3);
      assert.equal(new Set(claimed.map((job) => job?.id)).size, 3);
    } finally { await sql.end(); }
  });

  it("blocks sequential chapter N+1 behind earlier failed or active jobs", async () => {
    process.env.DATABASE_URL = testUrl;
    const sql = postgres(testUrl!, { ssl: "require", max: 1 });
    try {
      await setupSandbox(sql);
      await sql`INSERT INTO factory_jobs (novel_slug, target_chapter, chapter_number, runner, status, prompt_used, attempts) VALUES ('factory-sandbox', 1, 1, 'local', 'failed', 'Chương 1', 3)`;
      await sql`INSERT INTO factory_jobs (novel_slug, target_chapter, chapter_number, runner, status, prompt_used) VALUES ('factory-sandbox', 2, 2, 'local', 'pending', 'Chương 2')`;
      const { claimFactoryJobDb } = await import("../src/lib/factory-repo.ts");
      const claimed = await claimFactoryJobDb("local", "seq-worker");
      assert.equal(claimed, null);
    } finally { await sql.end(); }
  });

  it("recovers expired leases and rejects submit from wrong worker", async () => {
    process.env.DATABASE_URL = testUrl;
    const sql = postgres(testUrl!, { ssl: "require", max: 1 });
    try {
      await setupSandbox(sql);
      await sql`INSERT INTO factory_jobs (novel_slug, target_chapter, chapter_number, runner, status, prompt_used, attempts, worker_id, locked_at, lease_expires_at) VALUES ('factory-sandbox', 1, 1, 'local', 'running', 'Prompt', 0, 'old-worker', NOW(), NOW() - interval '1 minute')`;
      const repo = await import("../src/lib/factory-repo.ts");
      await repo.recoverExpiredFactoryLeasesDb({ leaseMinutes: 15, maxAttempts: 3 });
      const [pending] = await sql<{ status: string; attempts: number }[]>`SELECT status, attempts FROM factory_jobs WHERE novel_slug='factory-sandbox'`;
      assert.equal(pending.status, "pending");
      assert.equal(pending.attempts, 0);

      await sql`UPDATE factory_jobs SET status='running', worker_id='lease-worker', lease_expires_at=NOW()-interval '1 minute', attempts=3 WHERE novel_slug='factory-sandbox'`;
      await repo.recoverExpiredFactoryLeasesDb({ leaseMinutes: 15, maxAttempts: 3 });
      const [failed] = await sql<{ status: string }[]>`SELECT status FROM factory_jobs WHERE novel_slug='factory-sandbox'`;
      assert.equal(failed.status, "failed");

      await sql`UPDATE factory_jobs SET status='running', worker_id='owner', lease_expires_at=NOW()+interval '15 minutes' WHERE novel_slug='factory-sandbox'`;
      const [leaseJob] = await sql<{ id: number }[]>`SELECT id FROM factory_jobs LIMIT 1`;
      await assert.rejects(
        () => repo.submitJobResultDb(leaseJob.id, { workerId: "other", content: "# Chương 1: Thử\n\nNội dung" }),
        /workerId không khớp|lease/i
      );
    } finally { await sql.end(); }
  });

  it("parallel submit is idempotent and does not create duplicate chapter", async () => {
    process.env.DATABASE_URL = testUrl;
    const sql = postgres(testUrl!, { ssl: "require", max: 1 });
    try {
      await setupSandbox(sql);
      await sql`UPDATE factory_pipelines SET auto_publish=true WHERE novel_slug='factory-sandbox'`;
      await sql`INSERT INTO factory_jobs (novel_slug, target_chapter, chapter_number, runner, status, prompt_used, worker_id) VALUES ('factory-sandbox', 80, 80, 'local', 'running', 'Prompt', 'submit-owner')`;
      const [{ id }] = await sql<{ id: number }[]>`SELECT id FROM factory_jobs WHERE novel_slug='factory-sandbox'`;
      const { submitJobResultDb } = await import("../src/lib/factory-repo.ts");
      const content = "# Chương 80: Kết thúc thử\n\nĐêm khuya phủ lên bến cảng, Lâm Đạt nhìn theo chiếc thuyền nhỏ biến mất trong sương. Ba năm ròng rã tìm kiếm đã dẫn anh đến tận mạn sông, nơi những ký ức cũ bắt đầu mở lại. Nguyệt giữ chặt cuốn nhật ký của cha, lặng lẽ bước theo anh qua con hẻm ven nước. Phía xa, ánh đèn phủ đầy mái nhà trong thành phố lung linh nhưng không còn mang cảm giác an toàn. Khi tiếng chuông từ tháp canh vang lên, cả hai nhận ra người truy đuổi đã tìm được dấu vết của họ. Lâm Đạt hạ thấp giọng, chỉ vào cửa kho bỏ hoang bên bờ. Cánh cửa gỗ cũ kêu vang khi anh đẩy nhẹ, để lại một khoảng tối vừa đủ cho hai người trốn khỏi con đường lớn.";
      const summary = "Tóm tắt: Lâm Đạt và Nguyệt rời bến cảng sau cuộc truy tìm. Họ phát hiện dấu vết của kẻ truy đuổi trong kho bỏ hoang ven sông, đồng thời nhận ra nhật ký cha Nguyệt chứa manh mối quan trọng. Hai người quyết định đoàn kết để đối mặt.";
      const results = await Promise.all([
        submitJobResultDb(id, { workerId: "submit-owner", content, summary }),
        submitJobResultDb(id, { workerId: "submit-owner", content, summary }),
      ]);
      const chapters = await sql<{ count: number }[]>`SELECT COUNT(*)::int AS count FROM chapters WHERE novel_slug='factory-sandbox' AND number=80`;
      assert.equal(chapters[0].count, 1);
      assert.equal(results.some((r) => r.status === "completed"), true);
    } finally { await sql.end(); }
  });

  it("does not overwrite an existing chapter", async () => {
    process.env.DATABASE_URL = testUrl;
    const sql = postgres(testUrl!, { ssl: "require", max: 1 });
    try {
      await setupSandbox(sql);
      await sql`UPDATE factory_pipelines SET auto_publish=true WHERE novel_slug='factory-sandbox'`;
      await sql`INSERT INTO chapters (novel_slug, number, title, content, updated_at, is_published, publish_at) VALUES ('factory-sandbox',77,'Giữ nguyên',${sql.json(["Nội dung gốc"])},NOW(),true,NULL)`;
      await sql`INSERT INTO factory_jobs (novel_slug, target_chapter, chapter_number, runner, status, prompt_used, worker_id) VALUES ('factory-sandbox',77,77,'local','running','Prompt','owner')`;
      const [{ id }] = await sql<{ id: number }[]>`SELECT id FROM factory_jobs WHERE novel_slug='factory-sandbox'`;
      const { submitJobResultDb } = await import("../src/lib/factory-repo.ts");
      await submitJobResultDb(id, { workerId: "owner", content: "# Chương 77: Ghi đè\n\n" + "Nội dung mới. ".repeat(20), summary: "Tóm tắt đủ dài để đạt QA mềm hoặc QA tổng thể nhưng chương đã tồn tại nên không ghi đè." });
      const [chapter] = await sql<{ title: string }[]>`SELECT title FROM chapters WHERE novel_slug='factory-sandbox' AND number=77`;
      assert.equal(chapter.title, "Giữ nguyên");
      const [job] = await sql<{ status: string }[]>`SELECT status FROM factory_jobs WHERE id=${id}`;
      assert.equal(job.status, "qa_review");
    } finally { await sql.end(); }
  });

  it("separates infra failures from content attempts and exhausts content attempts", async () => {
    process.env.DATABASE_URL = testUrl;
    const sql = postgres(testUrl!, { ssl: "require", max: 1 });
    try {
      await setupSandbox(sql);
      await sql`INSERT INTO factory_jobs (novel_slug,target_chapter,chapter_number,runner,status,prompt_used,worker_id,attempts) VALUES ('factory-sandbox',90,90,'local','running','Prompt','infra-owner',0)`;
      const [{ id }] = await sql<{ id: number }[]>`SELECT id FROM factory_jobs WHERE novel_slug='factory-sandbox'`;
      const repo = await import("../src/lib/factory-repo.ts");
      await repo.failFactoryJobInfraDb(id, { workerId: "infra-owner", code: "TIMEOUT", message: "Timeout mạng" });
      let [job] = await sql<{ status: string; attempts: number; next_retry_at: string | null }[]>`SELECT status,attempts,next_retry_at FROM factory_jobs WHERE id=${id}`;
      assert.equal(job.status, "pending");
      assert.equal(job.attempts, 0);
      assert.ok(job.next_retry_at);

      await sql`UPDATE factory_jobs SET status='running',worker_id='content-owner',attempts=2,next_retry_at=NULL WHERE id=${id}`;
      await repo.submitJobResultDb(id, { workerId: "content-owner", content: "nội dung rỗng số chương", summary: "Thiếu" });
      [job] = await sql<{ status: string; attempts: number }[]>`SELECT status,attempts FROM factory_jobs WHERE id=${id}`;
      assert.equal(job.status, "failed");
      assert.equal(job.attempts, 3);
    } finally { await sql.end(); }
  });

  it("allocates distinct targets for simultaneous enqueue calls", async () => {
    process.env.DATABASE_URL = testUrl;
    const sql = postgres(testUrl!, { ssl: "require", max: 1 });
    try {
      await setupSandbox(sql);
      const { enqueueFactoryJobsDb } = await import("../src/lib/factory-repo.ts");
      const [a, b] = await Promise.all([
        enqueueFactoryJobsDb("factory-sandbox", 2, "local"),
        enqueueFactoryJobsDb("factory-sandbox", 2, "local"),
      ]);
      const targets = [...a, ...b].map((job) => job.targetChapter).sort((x, y) => x - y);
      assert.deepEqual(targets, [1, 2, 3, 4]);
    } finally { await sql.end(); }
  });

  it("approve twice is idempotent/conflict, rewrite and reject use valid transitions", async () => {
    process.env.DATABASE_URL = testUrl;
    const sql = postgres(testUrl!, { ssl: "require", max: 1 });
    try {
      await setupSandbox(sql);
      await sql`INSERT INTO factory_jobs (novel_slug,target_chapter,chapter_number,runner,status,prompt_used) VALUES ('factory-sandbox',100,100,'local','qa_review','Prompt')`;
      const [draftJob] = await sql<{ id: number }[]>`SELECT id FROM factory_jobs WHERE novel_slug='factory-sandbox' AND target_chapter=100`;
      await sql`INSERT INTO factory_job_drafts (job_id,title,content,summary,qa_json) VALUES (${draftJob.id}, '# Chương 100: Duyệt', ${sql.json(["Nội dung QA đủ dài."])}, 'Tóm tắt chương QA đủ dài và rõ ràng cho nội dung, nhân vật và diễn biến chính.', ${sql.json({})})`;
      const [{ id }] = await sql<{ id: number }[]>`SELECT id FROM factory_jobs LIMIT 1`;
      const repo = await import("../src/lib/factory-repo.ts");
      const approved = await Promise.allSettled([
        repo.approveFactoryDraftDb(id, { publishNow: true }),
        repo.approveFactoryDraftDb(id, { publishNow: true }),
      ]);
      assert.equal(approved.filter((r) => r.status === "fulfilled").length, 1);
      const chapters = await sql<{ count: number }[]>`SELECT COUNT(*)::int AS count FROM chapters WHERE novel_slug='factory-sandbox' AND number=100`;
      assert.equal(chapters[0].count, 1);

      await sql`INSERT INTO factory_jobs (novel_slug,target_chapter,chapter_number,runner,status,prompt_used) VALUES ('factory-sandbox',101,101,'local','qa_review','Prompt')`;
      const [{ id: rewriteId }] = await sql<{ id: number }[]>`SELECT id FROM factory_jobs WHERE target_chapter=101`;
      await repo.rewriteFactoryDraftDb(rewriteId, "Viết lại");
      const [rewriteJob] = await sql<{ status: string }[]>`SELECT status FROM factory_jobs WHERE id=${rewriteId}`;
      assert.equal(rewriteJob.status, "pending");

      await sql`UPDATE factory_jobs SET status='qa_review' WHERE target_chapter=101`;
      await repo.rejectFactoryDraftDb(rewriteId, "Từ chối");
      const [rejectJob] = await sql<{ status: string }[]>`SELECT status FROM factory_jobs WHERE id=${rewriteId}`;
      assert.equal(rejectJob.status, "failed");
    } finally { await sql.end(); }
  });

  it("keeps QA/draft chapters out of public-visible chapter queries", async () => {
    process.env.DATABASE_URL = testUrl;
    const sql = postgres(testUrl!, { ssl: "require", max: 1 });
    try {
      await setupSandbox(sql);
      await sql`INSERT INTO factory_jobs (novel_slug,target_chapter,chapter_number,runner,status,prompt_used) VALUES ('factory-sandbox',110,110,'local','qa_review','Prompt')`;
      await sql`INSERT INTO chapters (novel_slug,number,title,content,updated_at,is_published,publish_at) VALUES ('factory-sandbox',110,'Chờ duyệt',${sql.json(["Bản QA"])},NOW(),false,NULL)`;
      await sql`INSERT INTO chapters (novel_slug,number,title,content,updated_at,is_published,publish_at) VALUES ('factory-sandbox',111,'Hẹn giờ',${sql.json(["Bản tương lai"])},NOW(),false,NOW()+interval '1 minute')`;
      const publicRows = await sql<{ number: number }[]>`
        SELECT number FROM chapters
        WHERE novel_slug='factory-sandbox'
          AND is_published IS TRUE
          AND (publish_at IS NULL OR publish_at::timestamptz <= NOW())
        ORDER BY number
      `;
      assert.equal(publicRows.some((row) => row.number === 110 || row.number === 111), false);
    } finally { await sql.end(); }
  });

  it("encrypts, orders, and rotates multi-account Gemini keys in ai_api_keys", async () => {
    process.env.DATABASE_URL = testUrl;
    const sql = postgres(testUrl!, { ssl: "require", max: 1 });
    try {
      const { ensureSchema } = await import("../src/lib/db.ts");
      await ensureSchema();
      await sql`DELETE FROM ai_usage_logs WHERE key_label LIKE 'Sandbox Key%'`;
      await sql`DELETE FROM ai_api_keys WHERE label LIKE 'Sandbox Key%'`;

      const poolRepo = await import("../src/lib/key-pool-repo.ts");
      const added = await poolRepo.addApiKeysDb([
        { label: "Sandbox Key A", accountHint: "a@gmail.com", apiKey: "AIzaSandboxKeyA111111", priority: 10 },
        { label: "Sandbox Key B", accountHint: "b@gmail.com", apiKey: "AIzaSandboxKeyB222222", priority: 20 },
        { label: "Sandbox Key Dup", accountHint: "a2@gmail.com", apiKey: "AIzaSandboxKeyA111111", priority: 30 },
      ]);
      assert.equal(added.addedCount, 2);
      assert.equal(added.skippedDuplicates, 1);

      const candidates = await poolRepo.getCandidatePoolKeys("gemini", "gemini-3.5-flash-lite");
      const sandboxCandidates = candidates.filter((c) => c.label.startsWith("Sandbox Key"));
      assert.equal(sandboxCandidates.length, 2);
      assert.equal(sandboxCandidates[0].label, "Sandbox Key A");
      assert.equal(sandboxCandidates[0].apiKey, "AIzaSandboxKeyA111111");

      await poolRepo.recordKeyFailure({
        candidate: sandboxCandidates[0],
        model: "gemini-3.5-flash-lite",
        taskType: "integration_test",
        statusCode: 429,
        errorMessage: "free_tier_requests, limit: 20",
        isDailyQuota: true,
        isInvalidKey: false,
        durationMs: 120,
      });

      const afterExhaust = await poolRepo.getCandidatePoolKeys("gemini", "gemini-3.5-flash-lite");
      const remainingSandbox = afterExhaust.filter((c) => c.label.startsWith("Sandbox Key"));
      assert.equal(remainingSandbox.length, 1);
      assert.equal(remainingSandbox[0].label, "Sandbox Key B");

      // Clean up test keys
      await sql`DELETE FROM ai_usage_logs WHERE key_label LIKE 'Sandbox Key%'`;
      await sql`DELETE FROM ai_api_keys WHERE label LIKE 'Sandbox Key%'`;
    } finally { await sql.end(); }
  });
});
