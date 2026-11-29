import { NextResponse } from "next/server";
import { isAdminOrWorkerAuthenticated } from "@/lib/auth";
import { isDatabaseConfigured } from "@/lib/db";
import { upsertStoryBibleDb } from "@/lib/factory-repo";
import type { StoryBible } from "@/types/novel";

export async function POST(req: Request) {
  if (!(await isAdminOrWorkerAuthenticated(req))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!isDatabaseConfigured()) {
    return NextResponse.json(
      { error: "DATABASE_URL is not configured" },
      { status: 503 }
    );
  }
  try {
    const body = (await req.json()) as Omit<StoryBible, "updatedAt">;
    if (!body?.novelSlug) {
      return NextResponse.json({ error: "Missing novelSlug" }, { status: 400 });
    }
    await upsertStoryBibleDb({
      novelSlug: body.novelSlug,
      worldRules: body.worldRules ?? "",
      characters: body.characters ?? "",
      plotOutline: body.plotOutline ?? "",
      styleGuide: body.styleGuide ?? "",
      currentArc: body.currentArc ?? "",
      targetWords: Number(body.targetWords) || 2500,
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("POST /api/admin/factory/bible failed:", err);
    return NextResponse.json({ error: "Database error" }, { status: 500 });
  }
}

