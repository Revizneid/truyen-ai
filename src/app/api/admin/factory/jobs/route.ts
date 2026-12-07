import { NextResponse } from "next/server";
import { isAdminAuthenticated, isAdminOrWorkerAuthenticated } from "@/lib/auth";
import { isDatabaseConfigured } from "@/lib/db";
import {
  deleteFactoryJobDb,
  enqueueFactoryJobsDb,
  FactoryJobConflictError,
  updateFactoryJobDb,
} from "@/lib/factory-repo";
import type { FactoryJobStatus } from "@/types/novel";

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
    const body = (await req.json()) as {
      novelSlug?: string;
      count?: number;
      runner?: "local" | "cloud";
    };
    if (!body?.novelSlug) {
      return NextResponse.json({ error: "Missing novelSlug" }, { status: 400 });
    }
    if (body.runner && body.runner !== "local" && body.runner !== "cloud") {
      return NextResponse.json({ error: "Invalid runner" }, { status: 400 });
    }
    const count = Math.min(20, Math.max(1, Number(body.count) || 1));
    const jobs = await enqueueFactoryJobsDb(body.novelSlug, count, body.runner);
    return NextResponse.json({ ok: true, jobs });
  } catch (err) {
    console.error("POST /api/admin/factory/jobs failed:", err);
    return NextResponse.json({ error: "Database error" }, { status: 500 });
  }
}

export async function PATCH(req: Request) {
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
    const body = (await req.json()) as {
      id?: number;
      status?: FactoryJobStatus;
      runner?: "local" | "cloud";
      qaScore?: number | null;
      qaNotes?: string | null;
      attempts?: number;
      errorLog?: string | null;
    };
    if (!body?.id) {
      return NextResponse.json({ error: "Missing job id" }, { status: 400 });
    }
    if (body.runner !== undefined && body.runner !== "local" && body.runner !== "cloud") {
      return NextResponse.json({ error: "Invalid runner" }, { status: 400 });
    }
    await updateFactoryJobDb(body.id, body);
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("PATCH /api/admin/factory/jobs failed:", err);
    if (err instanceof FactoryJobConflictError) {
      return NextResponse.json({ error: err.message }, { status: 409 });
    }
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
    const body = (await req.json()) as { id?: number };
    if (!body?.id) {
      return NextResponse.json({ error: "Missing job id" }, { status: 400 });
    }
    await deleteFactoryJobDb(body.id);
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("DELETE /api/admin/factory/jobs failed:", err);
    return NextResponse.json({ error: "Database error" }, { status: 500 });
  }
}

