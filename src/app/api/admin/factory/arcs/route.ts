import { NextResponse } from "next/server";
import { isAdminAuthenticated } from "@/lib/auth";
import { isDatabaseConfigured } from "@/lib/db";
import {
  deleteStoryArcDb,
  listStudioPlansDb,
  upsertStoryArcDb,
} from "@/lib/studio-repo";
import type { StoryArcStatus } from "@/types/novel";

const VALID_ARC_STATUS: readonly StoryArcStatus[] = ["planned", "active", "completed"];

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
    console.error("GET /api/admin/factory/arcs failed:", error);
    return NextResponse.json({ error: "Database error" }, { status: 500 });
  }
}

async function handleSaveArc(req: Request) {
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
      id?: number;
      novelSlug?: string;
      arcIndex?: number;
      title?: string;
      startChapter?: number;
      endChapter?: number;
      goal?: string;
      keyConflicts?: string;
      resolutionTarget?: string;
      status?: StoryArcStatus;
    };
    const novelSlug = body.novelSlug?.trim();
    const title = body.title?.trim();
    if (!novelSlug || !title) {
      return NextResponse.json(
        { error: "Thiếu novelSlug hoặc tiêu đề Arc." },
        { status: 400 }
      );
    }
    const status = VALID_ARC_STATUS.includes(body.status as StoryArcStatus)
      ? (body.status as StoryArcStatus)
      : "planned";
    const arc = await upsertStoryArcDb({
      id: body.id ? Number(body.id) : undefined,
      novelSlug,
      arcIndex: Number(body.arcIndex) || 1,
      title,
      startChapter: Number(body.startChapter) || 1,
      endChapter: Number(body.endChapter) || 10,
      goal: body.goal,
      keyConflicts: body.keyConflicts,
      resolutionTarget: body.resolutionTarget,
      status,
    });
    return NextResponse.json({ ok: true, arc });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Database error";
    console.error("Save story arc failed:", error);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(req: Request) {
  return handleSaveArc(req);
}

export async function PATCH(req: Request) {
  return handleSaveArc(req);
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
      return NextResponse.json({ error: "Invalid arc id" }, { status: 400 });
    }
    const deleted = await deleteStoryArcDb(id);
    if (!deleted) {
      return NextResponse.json({ error: "Arc not found" }, { status: 404 });
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("DELETE /api/admin/factory/arcs failed:", error);
    return NextResponse.json({ error: "Database error" }, { status: 500 });
  }
}

