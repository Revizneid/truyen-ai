import { NextResponse } from "next/server";
import { isAdminOrWorkerAuthenticated } from "@/lib/auth";
import { isDatabaseConfigured } from "@/lib/db";
import { upsertChapterSummaryDb } from "@/lib/factory-repo";
import type { ChapterSummary } from "@/types/novel";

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
    const body = (await req.json()) as Omit<ChapterSummary, "createdAt">;
    if (!body?.novelSlug || !body?.chapterNumber || !body?.summary) {
      return NextResponse.json({ error: "Invalid summary payload" }, { status: 400 });
    }
    await upsertChapterSummaryDb({
      novelSlug: body.novelSlug,
      chapterNumber: Number(body.chapterNumber),
      summary: body.summary,
      keyEvents: body.keyEvents ?? "",
      characterStates: body.characterStates ?? "",
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("POST /api/admin/factory/summaries failed:", err);
    return NextResponse.json({ error: "Database error" }, { status: 500 });
  }
}

