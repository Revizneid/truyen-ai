import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { isAdminAuthenticated } from "@/lib/auth";
import { isDatabaseConfigured } from "@/lib/db";
import { polishJobDraftWithCloud } from "@/lib/factory-cloud";
import { FactoryJobConflictError } from "@/lib/factory-repo";
import type { FactoryProvider } from "@/types/novel";

export const maxDuration = 300;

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

    const body = (await req.json().catch(() => ({}))) as {
      instruction?: string;
      currentTitle?: string;
      currentContent?: string[];
      provider?: FactoryProvider;
    };

    const instruction = typeof body.instruction === "string" ? body.instruction.trim() : "";
    if (!instruction) {
      return NextResponse.json(
        { error: "Vui lòng nhập chỉ dẫn biên tập cho AI." },
        { status: 400 }
      );
    }
    if (instruction.length > 2000) {
      return NextResponse.json(
        { error: "Chỉ dẫn biên tập tối đa 2.000 ký tự." },
        { status: 400 }
      );
    }

    const preferredProvider: FactoryProvider | undefined =
      body.provider === "gemini" || body.provider === "zai-api"
        ? body.provider
        : undefined;

    const controller = new AbortController();
    const result = await polishJobDraftWithCloud({
      jobId,
      instruction,
      currentTitle: body.currentTitle,
      currentContent: Array.isArray(body.currentContent) ? body.currentContent : undefined,
      preferredProvider,
      signal: controller.signal,
    });

    revalidatePath("/admin");
    return NextResponse.json({
      ok: true,
      draft: {
        jobId,
        title: result.title,
        content: result.content,
        summary: result.summary,
        qaJson: result.qaJson,
      },
      qaScore: result.qaScore,
      qaNotes: result.qaNotes,
      providerUsed: result.providerUsed,
      modelUsed: result.modelUsed,
      keyUsed: result.keyUsed,
    });
  } catch (error) {
    if (error instanceof FactoryJobConflictError) {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }
    const message = error instanceof Error ? error.message : "Database error";
    console.error("PATCH /api/admin/factory/jobs/[id]/polish failed:", error);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

