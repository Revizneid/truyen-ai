import { NextResponse } from "next/server";
import { isWorkerAuthenticated } from "@/lib/auth";
import { isDatabaseConfigured } from "@/lib/db";
import { claimFactoryJobDb } from "@/lib/factory-repo";

export async function POST(req: Request) {
  const auth = isWorkerAuthenticated(req);
  if (!auth.ok) {
    return NextResponse.json(
      { error: auth.reason === "missing-config" ? "Worker authentication is not configured" : "Unauthorized" },
      { status: auth.reason === "missing-config" ? 503 : 401 }
    );
  }
  if (!isDatabaseConfigured()) {
    return NextResponse.json({ error: "DATABASE_URL is not configured" }, { status: 503 });
  }

  try {
    const body = (await req.json().catch(() => ({}))) as { workerId?: string; runner?: "local" | "cloud" };
    if (!body.workerId || body.workerId.length > 120) {
      return NextResponse.json({ error: "Invalid workerId" }, { status: 400 });
    }
    if (body.runner !== "local" && body.runner !== "cloud") {
      return NextResponse.json({ error: "Invalid runner" }, { status: 400 });
    }
    const job = await claimFactoryJobDb(body.runner, body.workerId);
    return NextResponse.json({ ok: true, job });
  } catch (error) {
    console.error("Worker claim failed:", error instanceof Error ? error.message : "unknown error");
    return NextResponse.json({ error: "Worker claim failed" }, { status: 500 });
  }
}
