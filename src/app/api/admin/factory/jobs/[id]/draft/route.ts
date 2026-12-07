import { NextResponse } from "next/server";
import { isAdminAuthenticated } from "@/lib/auth";
import { ensureSchema, getSql, isDatabaseConfigured } from "@/lib/db";
import { approveFactoryDraftDb, rejectFactoryDraftDb, rewriteFactoryDraftDb, FactoryJobConflictError } from "@/lib/factory-repo";
import { revalidatePath } from "next/cache";

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  if (!(await isAdminAuthenticated())) {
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
    await ensureSchema();
    const sql = getSql();
    const [draft] = await sql<
      Array<{
        job_id: number;
        title: string;
        content: string[] | string;
        summary: string;
        qa_json: string | Record<string, unknown>;
        created_at: Date | string;
        updated_at: Date | string;
      }>
    >`SELECT * FROM factory_job_drafts WHERE job_id = ${jobId}`;

    if (!draft) {
      return NextResponse.json({ draft: null }, { status: 404 });
    }

    let content: string[] = [];
    if (Array.isArray(draft.content)) content = draft.content;
    else {
      try {
        const parsed = JSON.parse(draft.content);
        content = Array.isArray(parsed) ? parsed : [];
      } catch {
        content = [];
      }
    }

    const qa = typeof draft.qa_json === "string" ? JSON.parse(draft.qa_json) : draft.qa_json;
    return NextResponse.json({
      draft: {
        jobId: draft.job_id,
        title: draft.title,
        content,
        summary: draft.summary,
        qaJson: qa,
        createdAt: draft.created_at instanceof Date ? draft.created_at.toISOString() : String(draft.created_at),
        updatedAt: draft.updated_at instanceof Date ? draft.updated_at.toISOString() : String(draft.updated_at),
      },
    });
  } catch (error) {
    console.error("GET factory draft failed:", error instanceof Error ? error.message : "unknown error");
    return NextResponse.json({ error: "Database error" }, { status: 500 });
  }
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  if (!(await isAdminAuthenticated())) {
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

    const body = await req.json() as {
      action?: string;
      title?: string;
      content?: string[];
      summary?: string;
      keyEvents?: string;
      characterStates?: string;
      note?: string;
      publishNow?: boolean;
    };

    if (!body || !["approve", "rewrite", "reject"].includes(body.action ?? "")) {
      return NextResponse.json({ error: "Invalid action" }, { status: 400 });
    }
    if (body.note !== undefined && (typeof body.note !== "string" || body.note.length > 2000)) {
      return NextResponse.json({ error: "Invalid note" }, { status: 400 });
    }

    if (body.action === "approve") {
      if (body.title !== undefined && (typeof body.title !== "string" || body.title.trim().length > 200)) {
        return NextResponse.json({ error: "Invalid title" }, { status: 400 });
      }
      if (body.summary !== undefined && (typeof body.summary !== "string" || body.summary.length > 5000)) {
        return NextResponse.json({ error: "Invalid summary" }, { status: 400 });
      }
      if (body.keyEvents !== undefined && (typeof body.keyEvents !== "string" || body.keyEvents.length > 2000)) {
        return NextResponse.json({ error: "Invalid keyEvents" }, { status: 400 });
      }
      if (body.characterStates !== undefined && (typeof body.characterStates !== "string" || body.characterStates.length > 2000)) {
        return NextResponse.json({ error: "Invalid characterStates" }, { status: 400 });
      }
      if (body.content !== undefined) {
        if (!Array.isArray(body.content) || body.content.length > 2000) {
          return NextResponse.json({ error: "Invalid content" }, { status: 400 });
        }
        if (body.content.some((part) => typeof part !== "string" || part.length > 20_000)) {
          return NextResponse.json({ error: "Invalid content" }, { status: 400 });
        }
      }

      const result = await approveFactoryDraftDb(jobId, {
        title: body.title,
        content: body.content,
        summary: body.summary,
        keyEvents: body.keyEvents,
        characterStates: body.characterStates,
        publishNow: body.publishNow === true,
      });
      revalidatePath("/");
      revalidatePath("/tu-sach");
      revalidatePath(`/truyen/[slug]`, "page");
      revalidatePath(`/truyen/[slug]/[chapter]`, "page");
      return NextResponse.json({ ok: true, ...result });
    }

    if (body.action === "rewrite") {
      await rewriteFactoryDraftDb(jobId, body.note);
      return NextResponse.json({ ok: true });
    }

    await rejectFactoryDraftDb(jobId, body.note);
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof FactoryJobConflictError) {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }
    console.error("PATCH factory draft failed:", error instanceof Error ? error.message : "unknown error");
    return NextResponse.json({ error: "Database error" }, { status: 500 });
  }
}
