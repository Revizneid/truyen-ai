import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { verifyPasswordMatch } from "@/lib/auth-token";
import { isDatabaseConfigured } from "@/lib/db";
import {
  claimFactoryJobDb,
  failFactoryJobInfraDb,
  getFactoryOverviewFromStore,
  submitJobResultDb,
} from "@/lib/factory-repo";
import { GeminiLlmProvider, ZaiLlmProvider, type LlmProvider } from "@/lib/llm-provider";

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
    const overview = await getFactoryOverviewFromStore();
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

      let provider: LlmProvider | null = null;
      if (pipeline.provider === "zai-api") {
        if (!process.env.ZAI_API_KEY?.trim()) {
          skipped += 1;
          continue;
        }
        provider = new ZaiLlmProvider(process.env.ZAI_API_KEY.trim());
      } else if (pipeline.provider === "gemini") {
        if (!process.env.GEMINI_API_KEY?.trim()) {
          skipped += 1;
          continue;
        }
        provider = new GeminiLlmProvider(process.env.GEMINI_API_KEY.trim());
      }
      if (!provider) {
        skipped += 1;
        continue;
      }

      const workerId = `cron-${process.env.VERCEL_DEPLOYMENT_ID || "local"}-${Date.now()}`;
      const job = await claimFactoryJobDb("cloud", workerId, pipeline.novelSlug);
      if (!job) continue;
      claimed += 1;

      const remainingMs = deadline - Date.now();
      if (remainingMs < 30_000) break;

      const controller = new AbortController();
      const timeoutMs = 120_000;
      const timer = setTimeout(() => controller.abort(), timeoutMs);

      try {
        const chapterText = await provider.generate(job.promptUsed, { signal: controller.signal, timeoutMs });
        const summary = await provider.generate(
          `Hãy tóm tắt chương vừa viết trong 150–250 chữ tiếng Việt. Chỉ trả về phần tóm tắt, không thêm lời chào hoặc giải thích.`,
          { signal: controller.signal, timeoutMs }
        );
        const result = await submitJobResultDb(job.id, {
          workerId,
          content: chapterText,
          summary,
        });
        if (result.status === "completed") {
          completed += 1;
          revalidatePath(`/novel/${pipeline.novelSlug}`);
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : "Cloud generation failed";
        const code = /429|quota|rate limit/i.test(message)
          ? "RATE_LIMITED"
          : /abort|timeout/i.test(message)
            ? "TIMEOUT"
            : "CDP_UNAVAILABLE";
        await failFactoryJobInfraDb(job.id, { workerId, code, message: message.slice(0, 500) });
        if (code === "RATE_LIMITED") break;
      } finally {
        clearTimeout(timer);
      }
    }

    revalidatePath("/");
    revalidatePath("/tu-sach");
    revalidatePath("/truyen/[slug]", "page");
    revalidatePath("/truyen/[slug]/[chapter]", "page");

    return NextResponse.json({ ok: true, claimed, completed, skipped });
  } catch (error) {
    console.error("Cloud factory cron failed:", error instanceof Error ? error.message : "unknown error");
    return NextResponse.json({ ok: false, claimed: 0, completed: 0 }, { status: 500 });
  }
}
