import { NextResponse } from "next/server";
import { isWorkerAuthenticated } from "@/lib/auth";
import { heartbeatFactoryJobDb } from "@/lib/factory-repo";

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
    const body = (await req.json()) as { workerId?: string };
    if (!Number.isInteger(jobId) || jobId <= 0 || !body.workerId || body.workerId.length > 120) {
      return NextResponse.json({ error: "Invalid heartbeat payload" }, { status: 400 });
    }
    const ok = await heartbeatFactoryJobDb(jobId, body.workerId);
    if (!ok) return NextResponse.json({ error: "Worker lease không khớp" }, { status: 409 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("Worker heartbeat failed:", error instanceof Error ? error.message : "unknown error");
    return NextResponse.json({ error: "Heartbeat failed" }, { status: 500 });
  }
}
