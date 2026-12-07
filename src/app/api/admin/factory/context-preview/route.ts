import { NextResponse } from "next/server";
import { isAdminAuthenticated } from "@/lib/auth";
import { isDatabaseConfigured } from "@/lib/db";
import { getFactoryContextPreviewDb } from "@/lib/factory-repo";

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

