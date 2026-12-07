import { NextResponse } from "next/server";
import { isAdminAuthenticated } from "@/lib/auth";
import { isDatabaseConfigured } from "@/lib/db";
import { buildNovelExportMarkdown } from "@/lib/factory-critic";
import { FactoryJobConflictError, getNovelExportBundleDb } from "@/lib/factory-repo";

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

  const url = new URL(req.url);
  const novelSlug = url.searchParams.get("novelSlug")?.trim();
  const format = url.searchParams.get("format") === "json" ? "json" : "markdown";
  if (!novelSlug) {
    return NextResponse.json({ error: "Missing novelSlug" }, { status: 400 });
  }

  try {
    const bundle = await getNovelExportBundleDb(novelSlug);
    const safeFileSlug = novelSlug.replace(/[^a-z0-9-_]/gi, "-") || "novel";

    if (format === "json") {
      return new NextResponse(JSON.stringify(bundle, null, 2), {
        status: 200,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Content-Disposition": `attachment; filename="${safeFileSlug}-mocvan.json"`,
        },
      });
    }

    const markdown = buildNovelExportMarkdown(bundle);
    return new NextResponse(markdown, {
      status: 200,
      headers: {
        "Content-Type": "text/markdown; charset=utf-8",
        "Content-Disposition": `attachment; filename="${safeFileSlug}-mocvan.md"`,
      },
    });
  } catch (error) {
    if (error instanceof FactoryJobConflictError) {
      return NextResponse.json({ error: error.message }, { status: 404 });
    }
    console.error("GET /api/admin/factory/export failed:", error);
    return NextResponse.json({ error: "Database error" }, { status: 500 });
  }
}

