import { NextResponse } from "next/server";
import { isAdminAuthenticated } from "@/lib/auth";
import { isDatabaseConfigured } from "@/lib/db";
import {
  approveFactoryDraftDb,
  FactoryJobConflictError,
  getFactoryDraftContextDb,
  rejectFactoryDraftDb,
  rewriteFactoryDraftDb,
} from "@/lib/factory-repo";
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
    const result = await getFactoryDraftContextDb(jobId);
    if (!result) {
      return NextResponse.json({ draft: null }, { status: 404 });
    }
    return NextResponse.json({
      draft: result.draft,
      context: {
        novelSlug: result.context.novelSlug,
        novelTitle: result.context.novelTitle,
        targetChapter: result.context.targetChapter,
        status: result.context.status,
        previousEnding: result.context.previousEnding,
        targetWords: result.context.targetWords,
        minWords: result.context.minWords,
        maxWords: result.context.maxWords,
        blueprint: result.context.blueprint,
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
      decisionReasons?: string[];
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
        decisionReasons: Array.isArray(body.decisionReasons)
          ? body.decisionReasons
          : undefined,
        publishNow: body.publishNow === true,
      });
      revalidatePath("/");
      revalidatePath("/tu-sach");
      revalidatePath(`/truyen/[slug]`, "page");
      revalidatePath(`/truyen/[slug]/[chapter]`, "page");
      revalidatePath("/admin/studio", "layout");
      revalidatePath("/admin/studio/[slug]/queue", "page");
      return NextResponse.json({ ok: true, ...result });
    }

    if (body.action === "rewrite") {
      await rewriteFactoryDraftDb(
        jobId,
        body.note,
        Array.isArray(body.decisionReasons) ? body.decisionReasons : undefined
      );
      revalidatePath("/admin/studio", "layout");
      revalidatePath("/admin/studio/[slug]/queue", "page");
      return NextResponse.json({ ok: true });
    }

    await rejectFactoryDraftDb(
      jobId,
      body.note,
      Array.isArray(body.decisionReasons) ? body.decisionReasons : undefined
    );
    revalidatePath("/admin/studio", "layout");
    revalidatePath("/admin/studio/[slug]/queue", "page");
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof FactoryJobConflictError) {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }
    console.error("PATCH factory draft failed:", error instanceof Error ? error.message : "unknown error");
    return NextResponse.json({ error: "Database error" }, { status: 500 });
  }
}
