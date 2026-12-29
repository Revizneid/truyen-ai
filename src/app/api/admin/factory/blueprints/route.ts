import { NextResponse } from "next/server";
import { isAdminAuthenticated } from "@/lib/auth";
import { isDatabaseConfigured } from "@/lib/db";
import {
  deleteChapterBlueprintDb,
  generateBeatSheetsWithCloud,
  listStudioPlansDb,
  upsertChapterBlueprintDb,
} from "@/lib/studio-repo";
import type {
  BlueprintStatus,
  ChapterRole,
  ChapterWritingMode,
  FactoryProvider,
  PacingMode,
  SceneBeat,
} from "@/types/novel";

export const maxDuration = 120;

const VALID_BLUEPRINT_STATUS: readonly BlueprintStatus[] = [
  "planned",
  "drafted",
  "approved",
];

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
  const url = new URL(req.url);
  const novelSlug = url.searchParams.get("novelSlug")?.trim();
  if (!novelSlug) {
    return NextResponse.json({ error: "Missing novelSlug" }, { status: 400 });
  }
  try {
    const data = await listStudioPlansDb(novelSlug);
    return NextResponse.json(data);
  } catch (error) {
    console.error("GET /api/admin/factory/blueprints failed:", error);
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
      action?: "generate" | "save";
      novelSlug?: string;
      startChapter?: number;
      count?: number;
      provider?: FactoryProvider;
      chapterNumber?: number;
      arcId?: number | null;
      workingTitle?: string;
      sceneBeats?: SceneBeat[];
      mustIncludeHooks?: string;
      continuityNotes?: string;
      chapterRole?: ChapterRole;
      tensionScore?: number;
      pacingMode?: PacingMode;
      plotThreadIds?: string[];
      writingMode?: ChapterWritingMode;
      pinnedContextIds?: string[];
      excludedContextIds?: string[];
      status?: BlueprintStatus;
    };

    const novelSlug = body.novelSlug?.trim();
    if (!novelSlug) {
      return NextResponse.json({ error: "Missing novelSlug" }, { status: 400 });
    }

    if (body.action === "generate") {
      const count = Math.max(1, Math.min(5, Math.floor(Number(body.count) || 5)));
      const controller = new AbortController();
      const result = await generateBeatSheetsWithCloud({
        novelSlug,
        startChapter: body.startChapter ? Number(body.startChapter) : undefined,
        count,
        preferredProvider:
          body.provider === "gemini" || body.provider === "zai-api"
            ? body.provider
            : undefined,
        signal: controller.signal,
      });
      return NextResponse.json({ ok: true, ...result });
    }

    const chapterNumber = Math.max(1, Math.floor(Number(body.chapterNumber) || 1));
    const status = VALID_BLUEPRINT_STATUS.includes(body.status as BlueprintStatus)
      ? (body.status as BlueprintStatus)
      : "planned";

    const blueprint = await upsertChapterBlueprintDb({
      novelSlug,
      chapterNumber,
      arcId: body.arcId ?? null,
      workingTitle: body.workingTitle,
      sceneBeats: Array.isArray(body.sceneBeats) ? body.sceneBeats : [],
      mustIncludeHooks: body.mustIncludeHooks,
      continuityNotes: body.continuityNotes,
      chapterRole: body.chapterRole,
      tensionScore: body.tensionScore,
      pacingMode: body.pacingMode,
      ...(Array.isArray(body.plotThreadIds) ? { plotThreadIds: body.plotThreadIds } : {}),
      ...(body.writingMode === "scene-by-scene" || body.writingMode === "standard"
        ? { writingMode: body.writingMode }
        : {}),
      ...(Array.isArray(body.pinnedContextIds) ? { pinnedContextIds: body.pinnedContextIds } : {}),
      ...(Array.isArray(body.excludedContextIds) ? { excludedContextIds: body.excludedContextIds } : {}),
      status,
    });
    return NextResponse.json({ ok: true, blueprint });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Database error";
    console.error("POST /api/admin/factory/blueprints failed:", error);
    return NextResponse.json({ error: message }, { status: 500 });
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
      novelSlug?: string;
      chapterNumber?: number;
      arcId?: number | null;
      workingTitle?: string;
      sceneBeats?: SceneBeat[];
      mustIncludeHooks?: string;
      continuityNotes?: string;
      chapterRole?: ChapterRole;
      tensionScore?: number;
      pacingMode?: PacingMode;
      plotThreadIds?: string[];
      writingMode?: ChapterWritingMode;
      pinnedContextIds?: string[];
      excludedContextIds?: string[];
      status?: BlueprintStatus;
    };
    const novelSlug = body.novelSlug?.trim();
    const chapterNumber = Number(body.chapterNumber);
    if (!novelSlug || !Number.isInteger(chapterNumber) || chapterNumber <= 0) {
      return NextResponse.json(
        { error: "Thiếu novelSlug hoặc chapterNumber hợp lệ." },
        { status: 400 }
      );
    }
    const status = VALID_BLUEPRINT_STATUS.includes(body.status as BlueprintStatus)
      ? (body.status as BlueprintStatus)
      : "planned";
    const blueprint = await upsertChapterBlueprintDb({
      novelSlug,
      chapterNumber,
      arcId: body.arcId ?? null,
      workingTitle: body.workingTitle,
      sceneBeats: Array.isArray(body.sceneBeats) ? body.sceneBeats : [],
      mustIncludeHooks: body.mustIncludeHooks,
      continuityNotes: body.continuityNotes,
      chapterRole: body.chapterRole,
      tensionScore: body.tensionScore,
      pacingMode: body.pacingMode,
      ...(Array.isArray(body.plotThreadIds) ? { plotThreadIds: body.plotThreadIds } : {}),
      ...(body.writingMode === "scene-by-scene" || body.writingMode === "standard"
        ? { writingMode: body.writingMode }
        : {}),
      ...(Array.isArray(body.pinnedContextIds) ? { pinnedContextIds: body.pinnedContextIds } : {}),
      ...(Array.isArray(body.excludedContextIds) ? { excludedContextIds: body.excludedContextIds } : {}),
      status,
    });
    return NextResponse.json({ ok: true, blueprint });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Database error";
    console.error("PATCH /api/admin/factory/blueprints failed:", error);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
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
    const id = Number(url.searchParams.get("id"));
    if (!Number.isInteger(id) || id <= 0) {
      return NextResponse.json({ error: "Invalid blueprint id" }, { status: 400 });
    }
    const deleted = await deleteChapterBlueprintDb(id);
    if (!deleted) {
      return NextResponse.json({ error: "Blueprint not found" }, { status: 404 });
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("DELETE /api/admin/factory/blueprints failed:", error);
    return NextResponse.json({ error: "Database error" }, { status: 500 });
  }
}

