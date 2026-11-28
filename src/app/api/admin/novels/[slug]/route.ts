import { NextResponse } from "next/server";
import { isAdminAuthenticated } from "@/lib/auth";
import { isDatabaseConfigured } from "@/lib/db";
import { deleteNovelDb } from "@/lib/novel-repo";

export async function DELETE(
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
    await deleteNovelDb(slug);
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("DELETE /api/admin/novels/[slug] failed:", err);
    return NextResponse.json({ error: "Database error" }, { status: 500 });
  }
}

