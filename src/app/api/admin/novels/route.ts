import { NextResponse } from "next/server";
import { isAdminAuthenticated } from "@/lib/auth";
import { isDatabaseConfigured } from "@/lib/db";
import {
  listAllNovelsFromStore,
  listAllNovelsMetaFromStore,
  replaceAllNovelsDb,
  upsertNovelDb,
} from "@/lib/novel-repo";
import type { Novel } from "@/types/novel";

export async function GET(req: Request) {
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { searchParams } = new URL(req.url);
  const data =
    searchParams.get("meta") === "1"
      ? await listAllNovelsMetaFromStore()
      : await listAllNovelsFromStore();
  return NextResponse.json(data);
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
    const novel = (await req.json()) as Novel;
    if (!novel?.slug || !novel?.title) {
      return NextResponse.json({ error: "Invalid novel payload" }, { status: 400 });
    }
    await upsertNovelDb(novel);
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("POST /api/admin/novels failed:", err);
    return NextResponse.json({ error: "Database error" }, { status: 500 });
  }
}

export async function PUT(req: Request) {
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
    const body = (await req.json()) as { novels?: Novel[] };
    if (!Array.isArray(body.novels)) {
      return NextResponse.json({ error: "Invalid novels array" }, { status: 400 });
    }
    await replaceAllNovelsDb(body.novels);
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("PUT /api/admin/novels failed:", err);
    return NextResponse.json({ error: "Database error" }, { status: 500 });
  }
}

