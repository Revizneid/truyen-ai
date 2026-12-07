import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { isAdminAuthenticated } from "@/lib/auth";
import { isDatabaseConfigured } from "@/lib/db";
import { runContinuityCriticWithCloud } from "@/lib/factory-cloud";
import { FactoryJobConflictError } from "@/lib/factory-repo";
import type { FactoryProvider } from "@/types/novel";

export const maxDuration = 120;

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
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
    const { id } = await context.params;
    const jobId = Number(id);
    if (!Number.isInteger(jobId) || jobId <= 0) {
      return NextResponse.json({ error: "Invalid job id" }, { status: 400 });
    }

    const body = (await req.json().catch(() => ({}))) as {
      provider?: FactoryProvider;
    };
    const preferredProvider: FactoryProvider | undefined =
      body.provider === "gemini" || body.provider === "zai-api"
        ? body.provider
        : undefined;

    const controller = new AbortController();
    const result = await runContinuityCriticWithCloud({
      jobId,
      preferredProvider,
      signal: controller.signal,
    });

    revalidatePath("/admin");
    return NextResponse.json({
      ok: true,
      report: result.report,
      qaJson: result.qaJson,
      providerUsed: result.providerUsed,
      modelUsed: result.modelUsed,
      keyUsed: result.keyUsed,
    });
  } catch (error) {
    if (error instanceof FactoryJobConflictError) {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }
    const message = error instanceof Error ? error.message : "Critic failed";
    console.error("POST /api/admin/factory/jobs/[id]/critic failed:", error);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

