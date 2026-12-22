import { NextResponse } from "next/server";
import { isAdminAuthenticated } from "@/lib/auth";
import { isDatabaseConfigured } from "@/lib/db";
import { getFactoryContextPreviewDb } from "@/lib/factory-repo";
import { updateBlueprintContextSelectionDb } from "@/lib/studio-repo";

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
    const url = new URL(req.url);
    const novelSlug = url.searchParams.get("novelSlug")?.trim();
    const runnerParam = url.searchParams.get("runner")?.trim();
    if (!novelSlug) {
      return NextResponse.json({ error: "Missing novelSlug" }, { status: 400 });
    }
    const runner =
      runnerParam === "local" || runnerParam === "cloud" ? runnerParam : undefined;
    const preview = await getFactoryContextPreviewDb(novelSlug, runner);
    return NextResponse.json({ ok: true, ...preview });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Context preview failed";
    return NextResponse.json({ error: message }, { status: 500 });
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
    const body = (await req.json().catch(() => ({}))) as {
      novelSlug?: string;
      chapterNumber?: number;
      pinnedContextIds?: string[];
      excludedContextIds?: string[];
    };
    const novelSlug = body.novelSlug?.trim();
    const chapterNumber = Number(body.chapterNumber);
    if (!novelSlug || !Number.isInteger(chapterNumber) || chapterNumber <= 0) {
      return NextResponse.json(
        { error: "Thiếu novelSlug hoặc chapterNumber hợp lệ." },
        { status: 400 }
      );
    }
    const pinnedContextIds = Array.isArray(body.pinnedContextIds)
      ? body.pinnedContextIds.map((s) => String(s).trim()).filter(Boolean).slice(0, 100)
      : [];
    const excludedContextIds = Array.isArray(body.excludedContextIds)
      ? body.excludedContextIds.map((s) => String(s).trim()).filter(Boolean).slice(0, 100)
      : [];

    await updateBlueprintContextSelectionDb({
      novelSlug,
      chapterNumber,
      pinnedContextIds,
      excludedContextIds,
    });
    const preview = await getFactoryContextPreviewDb(novelSlug);
    return NextResponse.json({ ok: true, ...preview });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Cập nhật Ghim/Bỏ ngữ cảnh thất bại.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

