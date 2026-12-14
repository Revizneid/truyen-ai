import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { verifyPasswordMatch } from "@/lib/auth-token";
import { isDatabaseConfigured } from "@/lib/db";
import { runSingleCloudFactoryJob } from "@/lib/factory-cloud";
import {
  getFactoryOverviewFromStore,
  pruneOldStudioTelemetryDb,
  recoverExpiredFactoryLeasesDb,
} from "@/lib/factory-repo";
import { resolveCloudProviderWithPool } from "@/lib/llm-provider";

export const maxDuration = 300;

function isVietnamToday(iso: string | null): boolean {
  if (!iso) return false;
  const value = new Date(iso);
  if (!Number.isFinite(value.getTime())) return false;
  const nowParts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(value);
  const nowVN = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const key = (parts: Intl.DateTimeFormatPart[]) =>
    `${parts.find((p) => p.type === "year")?.value}-${parts.find((p) => p.type === "month")?.value}-${parts.find((p) => p.type === "day")?.value}`;
  return key(nowParts) === key(nowVN);
}

export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return NextResponse.json({ error: "Cron authentication is not configured" }, { status: 401 });
  const auth = req.headers.get("authorization") ?? "";
  if (!auth.startsWith("Bearer ")) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const candidate = auth.slice(7).trim();
  if (!verifyPasswordMatch(candidate, secret)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isDatabaseConfigured()) return NextResponse.json({ skipped: true, reason: "DATABASE_URL is not configured" }, { status: 200 });

  try {
    const [recoveredLeases, maintenance, overview] = await Promise.all([
      recoverExpiredFactoryLeasesDb().catch(() => 0),
      pruneOldStudioTelemetryDb({ usageLogRetentionDays: 30, jobPromptArchiveDays: 30 }).catch(
        () => ({ deletedUsageLogs: 0, compactedJobPrompts: 0 })
      ),
      getFactoryOverviewFromStore(),
    ]);
    const maxPerRun = Math.max(1, Number(process.env.CRON_MAX_JOBS_PER_RUN) || 1);
    const maxPerDay = Math.max(1, Number(process.env.CRON_MAX_CHAPTERS_PER_DAY) || 3);
    const deadline = Date.now() + 240_000;

    let claimed = 0;
    let completed = 0;
    let skipped = 0;

    for (const pipeline of overview.pipelines) {
      if (claimed >= maxPerRun) break;
      if (!pipeline.enabled || pipeline.provider === "zai-web") continue;

      const todayCount = overview.jobs.filter(
        (job) => job.novelSlug === pipeline.novelSlug && job.status === "completed" && isVietnamToday(job.finishedAt)
      ).length;
      if (todayCount >= maxPerDay) {
        skipped += 1;
        continue;
      }

      if (!(await resolveCloudProviderWithPool(pipeline.provider))) {
        skipped += 1;
        continue;
      }

      const remainingMs = deadline - Date.now();
      if (remainingMs < 30_000) break;

      const workerId = `cron-${process.env.VERCEL_DEPLOYMENT_ID || "local"}-${Date.now()}`;
      const controller = new AbortController();
      const result = await runSingleCloudFactoryJob({
        novelSlug: pipeline.novelSlug,
        providerType: pipeline.provider,
        workerId,
        signal: controller.signal,
        timeoutMs: Math.min(120_000, remainingMs - 10_000),
      });

      if (!result.claimed) continue;
      claimed += 1;

      if (result.status === "completed") {
        completed += 1;
        revalidatePath(`/truyen/${pipeline.novelSlug}`);
      }
      if (result.errorCode === "RATE_LIMITED") break;
    }

    revalidatePath("/");
    revalidatePath("/tu-sach");
    revalidatePath("/truyen/[slug]", "page");
    revalidatePath("/truyen/[slug]/[chapter]", "page");

    return NextResponse.json({
      ok: true,
      claimed,
      completed,
      skipped,
      recoveredLeases,
      deletedUsageLogs: maintenance.deletedUsageLogs,
      compactedJobPrompts: maintenance.compactedJobPrompts,
    });
  } catch (error) {
    console.error("Cloud factory cron failed:", error instanceof Error ? error.message : "unknown error");
    return NextResponse.json({ ok: false, claimed: 0, completed: 0 }, { status: 500 });
  }
}
