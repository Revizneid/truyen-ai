import { NextResponse } from "next/server";
import { isWorkerAuthenticated } from "@/lib/auth";
import { failFactoryJobInfraDb } from "@/lib/factory-repo";

const INFRA_CODES = new Set([
  "CDP_UNAVAILABLE",
  "LOGIN_REQUIRED",
  "RATE_LIMITED",
  "TRUNCATED",
  "EMPTY_RESPONSE",
  "TIMEOUT",
]);

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = isWorkerAuthenticated(req);
  if (!auth.ok) {
    return NextResponse.json(
      { error: auth.reason === "missing-config" ? "Worker authentication is not configured" : "Unauthorized" },
      { status: auth.reason === "missing-config" ? 503 : 401 }
    );
  }

  try {
    const { id } = await context.params;
    const jobId = Number(id);
    const body = (await req.json()) as {
      workerId?: string;
      code?: string;
      message?: string;
      infra?: boolean;
    };
    if (!Number.isInteger(jobId) || jobId <= 0) {
      return NextResponse.json({ error: "Invalid job id" }, { status: 400 });
    }
    if (!body.workerId || body.workerId.length > 120) {
      return NextResponse.json({ error: "Invalid workerId" }, { status: 400 });
    }
    if (!body.infra || !body.code || !INFRA_CODES.has(body.code)) {
      return NextResponse.json({ error: "Invalid infra error payload" }, { status: 400 });
    }
    if (!body.message || body.message.length > 500) {
      return NextResponse.json({ error: "Invalid error message" }, { status: 400 });
    }

    const ok = await failFactoryJobInfraDb(jobId, {
      workerId: body.workerId,
      code: body.code,
      message: body.message,
    });
    if (!ok) return NextResponse.json({ error: "Worker lease không khớp" }, { status: 409 });
    return NextResponse.json({ ok: true, status: "pending" });
  } catch (error) {
    console.error("Worker fail handler failed:", error instanceof Error ? error.message : "unknown error");
    return NextResponse.json({ error: "Fail handler failed" }, { status: 500 });
  }
}
