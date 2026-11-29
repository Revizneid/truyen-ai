import { NextResponse } from "next/server";
import { isAdminAuthenticated } from "@/lib/auth";
import { isDatabaseConfigured } from "@/lib/db";
import {
  addGenreDb,
  deleteGenreDb,
  listGenresFromStore,
} from "@/lib/novel-repo";

export async function GET() {
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const genres = await listGenresFromStore();
  return NextResponse.json({ genres });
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
    const body = (await req.json()) as { name?: string };
    const name = body.name?.trim();
    if (!name) {
      return NextResponse.json({ error: "Invalid genre name" }, { status: 400 });
    }
    await addGenreDb(name);
    const genres = await listGenresFromStore();
    return NextResponse.json({ ok: true, genres });
  } catch (err) {
    console.error("POST /api/admin/genres failed:", err);
    return NextResponse.json({ error: "Database error" }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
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
    const body = (await req.json()) as { name?: string };
    const name = body.name?.trim();
    if (!name) {
      return NextResponse.json({ error: "Invalid genre name" }, { status: 400 });
    }
    await deleteGenreDb(name);
    const genres = await listGenresFromStore();
    return NextResponse.json({ ok: true, genres });
  } catch (err) {
    console.error("DELETE /api/admin/genres failed:", err);
    return NextResponse.json({ error: "Database error" }, { status: 500 });
  }
}

