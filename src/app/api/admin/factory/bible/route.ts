import { NextResponse } from "next/server";
import { isAdminAuthenticated } from "@/lib/auth";
import { isDatabaseConfigured } from "@/lib/db";
import { upsertStoryBibleDb } from "@/lib/factory-repo";
import type { StoryBible } from "@/types/novel";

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
      loreGlossary: body.loreGlossary ?? "",
      ...(body.structuredEntities !== undefined
        ? { structuredEntities: body.structuredEntities }
        : {}),
      ...(body.pronounMatrix !== undefined
        ? { pronounMatrix: body.pronounMatrix }
        : {}),
      ...(body.continuityLedger !== undefined
        ? { continuityLedger: body.continuityLedger }
        : {}),
      ...(body.plotThreads !== undefined
        ? { plotThreads: body.plotThreads }
        : {}),
      ...(body.referencePatternIds !== undefined
        ? { referencePatternIds: body.referencePatternIds }
        : {}),
      ...(body.stylePack !== undefined ? { stylePack: body.stylePack } : {}),
      targetWords: Number(body.targetWords) || 2500,
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("POST /api/admin/factory/bible failed:", err);
    return NextResponse.json({ error: "Database error" }, { status: 500 });
  }
}


