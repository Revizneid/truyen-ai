import { NextResponse } from "next/server";
import { isAdminAuthenticated } from "@/lib/auth";
import { isDatabaseConfigured } from "@/lib/db";
import { getStudioCapacityDb } from "@/lib/factory-repo";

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
    const daysRaw = Number(url.searchParams.get("days") || "14");
    const rpdRaw = Number(url.searchParams.get("rpdPerKey") || "20");
    const report = await getStudioCapacityDb({
      days: Number.isFinite(daysRaw) ? daysRaw : 14,
      rpdPerKey: Number.isFinite(rpdRaw) ? rpdRaw : 20,
    });
    return NextResponse.json({ ok: true, ...report });
  } catch (error) {
    console.error(
      "GET /api/admin/factory/capacity failed:",
      error instanceof Error ? error.message : "unknown error"
    );
    return NextResponse.json({ error: "Database error" }, { status: 500 });
  }
}

