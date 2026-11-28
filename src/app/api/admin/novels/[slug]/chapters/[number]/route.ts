import { NextResponse } from "next/server";
import { isAdminAuthenticated } from "@/lib/auth";
import { isDatabaseConfigured } from "@/lib/db";
import { deleteChapterDb } from "@/lib/novel-repo";

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ slug: string; number: string }> }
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
    const { slug, number } = await context.params;
    const chapterNumber = Number(number);
    if (!Number.isInteger(chapterNumber)) {
      return NextResponse.json({ error: "Invalid chapter number" }, { status: 400 });
    }
    await deleteChapterDb(slug, chapterNumber);
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("DELETE chapter failed:", err);
    return NextResponse.json({ error: "Database error" }, { status: 500 });
  }
}

