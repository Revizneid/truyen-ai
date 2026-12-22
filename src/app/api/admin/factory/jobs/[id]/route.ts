import { NextResponse } from "next/server";
import { isAdminOrWorkerAuthenticated } from "@/lib/auth";
import { isDatabaseConfigured } from "@/lib/db";
import { getFactoryJobByIdDb } from "@/lib/factory-repo";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  if (!(await isAdminOrWorkerAuthenticated(req))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!isDatabaseConfigured()) {
    return NextResponse.json({ error: "DATABASE_URL is not configured" }, { status: 503 });
  }

  try {
    const { id } = await context.params;
    const jobId = Number(id);
    if (!Number.isInteger(jobId) || jobId <= 0) {
      return NextResponse.json({ error: "Invalid job id" }, { status: 400 });
    }
    const job = await getFactoryJobByIdDb(jobId);
    if (!job) {
      return NextResponse.json({ error: "Job không tồn tại." }, { status: 404 });
    }
    return NextResponse.json({ job });
  } catch (error) {
    console.error(
      "GET /api/admin/factory/jobs/[id] failed:",
      error instanceof Error ? error.message : "unknown error"
    );
    return NextResponse.json({ error: "Database error" }, { status: 500 });
  }
}

