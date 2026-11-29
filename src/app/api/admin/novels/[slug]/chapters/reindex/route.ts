import { NextResponse } from "next/server";
import { isAdminAuthenticated } from "@/lib/auth";
import { isDatabaseConfigured } from "@/lib/db";
import { reindexChaptersDb } from "@/lib/novel-repo";

export async function POST(
  _req: Request,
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
    const chapters = await reindexChaptersDb(slug);
    return NextResponse.json({ ok: true, chapters });
  } catch (err) {
    console.error("Reindex chapters failed:", err);
    return NextResponse.json({ error: "Database error" }, { status: 500 });
  }
}

