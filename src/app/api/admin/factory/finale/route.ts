import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { isAdminAuthenticated } from "@/lib/auth";
import { isDatabaseConfigured } from "@/lib/db";
import {
  FactoryJobConflictError,
  getFinaleChecklistDb,
  markNovelStatusDb,
} from "@/lib/factory-repo";
import type { NovelStatus } from "@/types/novel";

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

  try {
    const novelSlug = new URL(req.url).searchParams.get("novelSlug")?.trim();
    if (!novelSlug) {
      return NextResponse.json({ error: "Missing novelSlug" }, { status: 400 });
    }
    const data = await getFinaleChecklistDb(novelSlug);
    return NextResponse.json({ ok: true, ...data });
  } catch (error) {
    if (error instanceof FactoryJobConflictError) {
      return NextResponse.json({ error: error.message }, { status: 404 });
    }
    console.error("GET /api/admin/factory/finale failed:", error);
    return NextResponse.json({ error: "Database error" }, { status: 500 });
  }
}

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
    const body = (await req.json().catch(() => ({}))) as {
      novelSlug?: string;
      status?: NovelStatus;
    };
    const novelSlug = body.novelSlug?.trim();
    if (!novelSlug) {
      return NextResponse.json({ error: "Missing novelSlug" }, { status: 400 });
    }
    const nextStatus: NovelStatus =
      body.status === "Đang ra" ? "Đang ra" : "Hoàn thành";

    const updated = await markNovelStatusDb(novelSlug, nextStatus);
    revalidatePath("/");
    revalidatePath("/tu-sach");
    revalidatePath(`/truyen/${novelSlug}`);
    revalidatePath("/admin");

    return NextResponse.json({ ok: true, ...updated });
  } catch (error) {
    if (error instanceof FactoryJobConflictError) {
      return NextResponse.json({ error: error.message }, { status: 404 });
    }
    console.error("POST /api/admin/factory/finale failed:", error);
    return NextResponse.json({ error: "Database error" }, { status: 500 });
  }
}

