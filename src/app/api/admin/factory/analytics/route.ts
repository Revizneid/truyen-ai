import { NextResponse } from "next/server";
import { isAdminAuthenticated } from "@/lib/auth";
import { isDatabaseConfigured } from "@/lib/db";
import { getStudioAnalyticsDb } from "@/lib/factory-repo";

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
  const days = Math.max(1, Math.min(30, Number(url.searchParams.get("days")) || 14));
  const novelSlug = url.searchParams.get("novelSlug")?.trim() || undefined;

  try {
    const analytics = await getStudioAnalyticsDb({ days, novelSlug });
    return NextResponse.json({ ok: true, analytics });
  } catch (error) {
    console.error("GET /api/admin/factory/analytics failed:", error);
    return NextResponse.json({ error: "Database error" }, { status: 500 });
  }
}

