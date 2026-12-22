import { NextResponse } from "next/server";
import { isAdminAuthenticated } from "@/lib/auth";
import { isDatabaseConfigured } from "@/lib/db";
import {
  pruneOldStudioTelemetryDb,
  recoverExpiredFactoryLeasesDb,
} from "@/lib/factory-repo";

export async function POST() {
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
    const [recoveredLeases, maintenance] = await Promise.all([
      recoverExpiredFactoryLeasesDb(),
      pruneOldStudioTelemetryDb({
        usageLogRetentionDays: 30,
        jobPromptArchiveDays: 30,
      }),
    ]);

    return NextResponse.json({
      ok: true,
      recoveredLeases,
      deletedUsageLogs: maintenance.deletedUsageLogs,
      compactedJobPrompts: maintenance.compactedJobPrompts,
      clearedStagePayloads: maintenance.clearedStagePayloads,
    });
  } catch (error) {
    console.error("POST /api/admin/factory/maintenance failed:", error);
    return NextResponse.json({ error: "Database error" }, { status: 500 });
  }
}

