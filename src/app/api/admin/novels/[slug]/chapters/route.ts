import { NextResponse } from "next/server";
import { isAdminAuthenticated } from "@/lib/auth";
import { isDatabaseConfigured } from "@/lib/db";
import { upsertChapterDb } from "@/lib/novel-repo";
import type { Chapter } from "@/types/novel";
import { revalidatePath } from "next/cache";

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
    const body = (await req.json()) as {
      chapter?: Chapter;
      originalNumber?: number;
    };
    if (!body.chapter || !body.chapter.title || !Array.isArray(body.chapter.content)) {
      return NextResponse.json({ error: "Invalid chapter payload" }, { status: 400 });
    }
    await upsertChapterDb(slug, body.chapter, body.originalNumber);
    revalidatePath("/");
    revalidatePath("/tu-sach");
    revalidatePath(`/truyen/${slug}`, "page");
    revalidatePath(`/truyen/${slug}/${body.chapter.number}`, "page");
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("POST /api/admin/novels/[slug]/chapters failed:", err);
    return NextResponse.json({ error: "Database error" }, { status: 500 });
  }
}

