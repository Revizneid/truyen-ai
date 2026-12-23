import { NextResponse } from "next/server";
import { isAdminAuthenticated } from "@/lib/auth";
import { isDatabaseConfigured } from "@/lib/db";
import {
  listAuditRunsDb,
  runStoryAuditDb,
  updateAuditIssueStatusDb,
} from "@/lib/audit-repo";
import type { AuditIssueStatus, AuditLens, FactoryProvider } from "@/types/novel";

export const maxDuration = 180;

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
    const novelSlug = new URL(req.url).searchParams.get("novelSlug")?.trim();
    if (!novelSlug) {
      return NextResponse.json({ error: "Missing novelSlug" }, { status: 400 });
    }
    const runs = await listAuditRunsDb(novelSlug);
    return NextResponse.json({ ok: true, runs });
  } catch (error) {
    console.error(
      "GET /api/admin/factory/audit failed:",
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
      startChapter?: number;
      endChapter?: number;
      mode?: "static" | "deep";
      lens?: AuditLens;
      scopeLabel?: string;
      staleHookGap?: number;
      includeSeams?: boolean;
      provider?: FactoryProvider;
    };

    const novelSlug = body.novelSlug?.trim();
    if (!novelSlug) {
      return NextResponse.json({ error: "Missing novelSlug" }, { status: 400 });
    }

    const mode: "static" | "deep" = body.mode === "deep" ? "deep" : "static";
    const lens: AuditLens =
      body.lens === "continuity" || body.lens === "developmental"
        ? body.lens
        : "full_editor";
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 160_000);
    try {
      const run = await runStoryAuditDb({
        novelSlug,
        startChapter: body.startChapter,
        endChapter: body.endChapter,
        mode,
        lens,
        scopeLabel: body.scopeLabel,
        staleHookGap: body.staleHookGap,
        includeSeams: body.includeSeams === true,
        provider:
          body.provider === "gemini" || body.provider === "zai-api"
            ? body.provider
            : undefined,
        signal: controller.signal,
      });
      return NextResponse.json({ ok: true, run });
    } finally {
      clearTimeout(timer);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "Story audit failed";
    console.error("POST /api/admin/factory/audit failed:", message);
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

export async function PATCH(req: Request) {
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
      runId?: number;
      issueId?: string;
      status?: AuditIssueStatus;
    };
    const runId = Number(body.runId);
    const issueId = typeof body.issueId === "string" ? body.issueId.trim() : "";
    const status: AuditIssueStatus =
      body.status === "resolved" || body.status === "dismissed" ? body.status : "open";

    if (!Number.isInteger(runId) || runId <= 0 || !issueId) {
      return NextResponse.json(
        { error: "Thiếu runId hoặc issueId hợp lệ." },
        { status: 400 }
      );
    }

    const updated = await updateAuditIssueStatusDb({ runId, issueId, status });
    if (!updated) {
      return NextResponse.json({ error: "Bản ghi audit không tồn tại." }, { status: 404 });
    }
    return NextResponse.json({ ok: true, run: updated });
  } catch (error) {
    console.error(
      "PATCH /api/admin/factory/audit failed:",
      error instanceof Error ? error.message : "unknown error"
    );
    return NextResponse.json({ error: "Database error" }, { status: 500 });
  }
}

