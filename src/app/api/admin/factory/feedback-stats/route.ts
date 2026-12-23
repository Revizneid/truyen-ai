import { NextResponse } from "next/server";
import { isAdminAuthenticated } from "@/lib/auth";
import { isDatabaseConfigured } from "@/lib/db";
import { getPromptFeedbackStatsDb } from "@/lib/factory-repo";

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
    const daysRaw = Number(new URL(req.url).searchParams.get("days") || "30");
    const stats = await getPromptFeedbackStatsDb(
      Number.isFinite(daysRaw) ? daysRaw : 30
    );
    return NextResponse.json({ ok: true, ...stats });
  } catch (error) {
    console.error(
      "GET /api/admin/factory/feedback-stats failed:",
      error instanceof Error ? error.message : "unknown error"
    );
    return NextResponse.json({ error: "Database error" }, { status: 500 });
  }
}

