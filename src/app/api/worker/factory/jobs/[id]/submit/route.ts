import { NextResponse } from "next/server";
import { isWorkerAuthenticated } from "@/lib/auth";
import { FactoryJobConflictError, submitJobResultDb } from "@/lib/factory-repo";
import { revalidatePath } from "next/cache";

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
      title?: string;
      content?: string;
      summary?: string;
      keyEvents?: string;
      characterStates?: string;
    };
    if (!Number.isInteger(jobId) || jobId <= 0) {
      return NextResponse.json({ error: "Invalid job id" }, { status: 400 });
    }
    if (!body.workerId || body.workerId.length > 120) {
      return NextResponse.json({ error: "Invalid workerId" }, { status: 400 });
    }
    if (typeof body.content !== "string" || body.content.length > 300_000) {
      return NextResponse.json({ error: "Invalid content" }, { status: 400 });
    }
    if (body.title !== undefined && (typeof body.title !== "string" || body.title.length > 300)) {
      return NextResponse.json({ error: "Invalid title" }, { status: 400 });
    }
    if (body.summary !== undefined && (typeof body.summary !== "string" || body.summary.length > 2_000)) {
      return NextResponse.json({ error: "Invalid summary" }, { status: 400 });
    }
    if (body.keyEvents !== undefined && (typeof body.keyEvents !== "string" || body.keyEvents.length > 2_000)) {
      return NextResponse.json({ error: "Invalid keyEvents" }, { status: 400 });
    }
    if (body.characterStates !== undefined && (typeof body.characterStates !== "string" || body.characterStates.length > 2_000)) {
      return NextResponse.json({ error: "Invalid characterStates" }, { status: 400 });
    }

    const result = await submitJobResultDb(jobId, {
      workerId: body.workerId,
      title: body.title,
      content: body.content,
      summary: body.summary,
      keyEvents: body.keyEvents,
      characterStates: body.characterStates,
    });
    revalidatePath(`/catalog/${jobId}`);
    revalidatePath(`/chapter/${jobId}`);
    revalidatePath("/");
    revalidatePath("/tu-sach");
    revalidatePath("/truyen/[slug]", "page");
    revalidatePath("/truyen/[slug]/[chapter]", "page");
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    if (error instanceof FactoryJobConflictError) {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }
    console.error("Worker submit failed:", error instanceof Error ? error.message : "unknown error");
    return NextResponse.json({ error: "Submit failed" }, { status: 500 });
  }
}
