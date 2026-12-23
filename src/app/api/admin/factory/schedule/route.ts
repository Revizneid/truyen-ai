import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { isAdminAuthenticated } from "@/lib/auth";
import { isDatabaseConfigured } from "@/lib/db";
import {
  FactoryJobConflictError,
  getFactoryScheduleDb,
  updateScheduledChapterDb,
  updateScheduledJobDb,
} from "@/lib/factory-repo";
import { parseVietnamLocalInput } from "@/lib/factory";

export async function GET(req: Request) {
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!isDatabaseConfigured()) {
    return NextResponse.json({ error: "DATABASE_URL is not configured" }, { status: 503 });
  }

  const url = new URL(req.url);
  const novelSlug = url.searchParams.get("novelSlug")?.trim();
  if (!novelSlug) {
    return NextResponse.json({ error: "Missing novelSlug" }, { status: 400 });
  }
  const daysRaw = Number(url.searchParams.get("days") || "14");
  const days = Number.isFinite(daysRaw) ? Math.max(1, Math.min(30, Math.floor(daysRaw))) : 14;

  try {
    const schedule = await getFactoryScheduleDb(novelSlug, new Date(), days);
    return NextResponse.json(schedule);
  } catch (error) {
    console.error("GET factory schedule failed:", error instanceof Error ? error.message : "unknown error");
    return NextResponse.json({ error: "Database error" }, { status: 500 });
  }
}

export async function PATCH(req: Request) {
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!isDatabaseConfigured()) {
    return NextResponse.json({ error: "DATABASE_URL is not configured" }, { status: 503 });
  }

  try {
    const body = await req.json() as {
      novelSlug?: string;
      chapterNumber?: number;
      jobId?: number;
      publishAt?: string;
    };
    if (typeof body.publishAt !== "string") {
      return NextResponse.json({ error: "Invalid publishAt" }, { status: 400 });
    }
    const normalized = parseVietnamLocalInput(body.publishAt);

    if (body.jobId !== undefined) {
      const jobId = Number(body.jobId);
      if (!Number.isInteger(jobId) || jobId <= 0) {
        return NextResponse.json({ error: "Invalid jobId" }, { status: 400 });
      }
      const updated = await updateScheduledJobDb(jobId, normalized);
      return NextResponse.json({ ok: true, ...updated });
    }

    if (!body.novelSlug?.trim()) {
      return NextResponse.json({ error: "Missing novelSlug" }, { status: 400 });
    }
    if (!Number.isInteger(body.chapterNumber) || (body.chapterNumber ?? 0) <= 0) {
      return NextResponse.json({ error: "Invalid chapterNumber" }, { status: 400 });
    }

    await updateScheduledChapterDb(body.novelSlug.trim(), body.chapterNumber!, normalized);
    revalidatePath("/");
    revalidatePath("/tu-sach");
    revalidatePath(`/truyen/${body.novelSlug.trim()}`);
    revalidatePath(`/truyen/${body.novelSlug.trim()}/${body.chapterNumber}`);

    return NextResponse.json({ ok: true, publishAt: normalized });
  } catch (error) {
    if (error instanceof FactoryJobConflictError) {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }
    if (error instanceof Error && error.message.includes("publishAt")) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    console.error("PATCH factory schedule failed:", error instanceof Error ? error.message : "unknown error");
    return NextResponse.json({ error: "Database error" }, { status: 500 });
  }
}
