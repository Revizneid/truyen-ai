import { NextResponse } from "next/server";
import { isAdminAuthenticated } from "@/lib/auth";
import { isDatabaseConfigured } from "@/lib/db";
import { bulkUpsertChaptersDb } from "@/lib/novel-repo";
import type { Chapter } from "@/types/novel";

export async function POST(
  req: Request,
  context: { params: Promise<{ slug: string }> }
) {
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
    const { slug } = await context.params;
    const body = (await req.json()) as { chapters?: Chapter[] };
    if (!Array.isArray(body.chapters) || body.chapters.length === 0) {
      return NextResponse.json(
        { error: "Invalid chapters array" },
        { status: 400 }
      );
    }
    await bulkUpsertChaptersDb(slug, body.chapters);
    return NextResponse.json({ ok: true, count: body.chapters.length });
  } catch (err) {
    console.error("Bulk chapter upsert failed:", err);
    return NextResponse.json({ error: "Database error" }, { status: 500 });
  }
}

