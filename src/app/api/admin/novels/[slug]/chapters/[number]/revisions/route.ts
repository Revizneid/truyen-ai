import { NextResponse } from "next/server";
import { isAdminAuthenticated } from "@/lib/auth";
import { listChapterRevisionsDb } from "@/lib/novel-repo";

export async function GET(
  _req: Request,
  context: { params: Promise<{ slug: string; number: string }> }
) {
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const { slug, number } = await context.params;
    const chapterNumber = Number(number);
    if (!Number.isInteger(chapterNumber)) {
      return NextResponse.json({ error: "Invalid chapter number" }, { status: 400 });
    }
    const revisions = await listChapterRevisionsDb(slug, chapterNumber);
    return NextResponse.json({ revisions });
  } catch (err) {
    console.error("GET chapter revisions failed:", err);
    return NextResponse.json({ error: "Database error" }, { status: 500 });
  }
}

