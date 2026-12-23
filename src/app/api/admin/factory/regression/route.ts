import { NextResponse } from "next/server";
import { isAdminAuthenticated } from "@/lib/auth";
import { isDatabaseConfigured } from "@/lib/db";
import {
  listEvalBenchmarksDb,
  listEvalRunsDb,
  runRegressionCaseDb,
} from "@/lib/regression-repo";
import { listPromptVersions, resolveEvalPromptVersion } from "@/lib/prompt-versions";
import type { FactoryProvider } from "@/types/novel";

export const maxDuration = 240;

export async function GET(req: Request) {
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!isDatabaseConfigured()) {
    return NextResponse.json(
      { error: "DATABASE_URL is not configured" },
      { status: 503 }
    );
  }

  try {
    const url = new URL(req.url);
    const novelSlug = url.searchParams.get("novelSlug")?.trim() || undefined;
    const chapterRaw = Number(url.searchParams.get("targetChapter") || "0");
    const targetChapter =
      Number.isInteger(chapterRaw) && chapterRaw > 0 ? chapterRaw : undefined;

    const [benchmarks, history] = await Promise.all([
      listEvalBenchmarksDb(),
      listEvalRunsDb({ novelSlug, targetChapter, limit: 25 }),
    ]);

    return NextResponse.json({
      ok: true,
      promptVersions: listPromptVersions(),
      ...benchmarks,
      history,
    });
  } catch (error) {
    console.error(
      "GET /api/admin/factory/regression failed:",
      error instanceof Error ? error.message : "unknown error"
    );
    return NextResponse.json({ error: "Database error" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!isDatabaseConfigured()) {
    return NextResponse.json(
      { error: "DATABASE_URL is not configured" },
      { status: 503 }
    );
  }

  try {
    const body = (await req.json().catch(() => ({}))) as {
      novelSlug?: string;
      targetChapter?: number;
      versions?: string[];
      mode?: "dry-run" | "live";
      runCritic?: boolean;
      provider?: FactoryProvider;
    };

    const novelSlug = body.novelSlug?.trim();
    const targetChapter = Number(body.targetChapter);
    if (!novelSlug || !Number.isInteger(targetChapter) || targetChapter <= 0) {
      return NextResponse.json(
        { error: "Thiếu novelSlug hoặc targetChapter hợp lệ." },
        { status: 400 }
      );
    }

    const mode: "dry-run" | "live" = body.mode === "live" ? "live" : "dry-run";
    const versions = Array.isArray(body.versions) && body.versions.length > 0
      ? body.versions.slice(0, 2).map((v) => resolveEvalPromptVersion(v))
      : (["v1-legacy", "v2.0"] as const);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 210_000);
    try {
      const result = await runRegressionCaseDb({
        novelSlug,
        targetChapter,
        versions: [...versions],
        mode,
        runCritic: body.runCritic === true,
        provider:
          body.provider === "gemini" || body.provider === "zai-api"
            ? body.provider
            : undefined,
        signal: controller.signal,
      });
      return NextResponse.json({ ok: true, ...result });
    } finally {
      clearTimeout(timer);
    }
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Regression eval failed";
    console.error("POST /api/admin/factory/regression failed:", message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

