import { NextResponse } from "next/server";
import { isAdminAuthenticated } from "@/lib/auth";
import { isDatabaseConfigured } from "@/lib/db";
import { upsertFactoryPipelineDb } from "@/lib/factory-repo";
import type { FactoryPipeline, FactoryProductionMode, FactoryProvider } from "@/types/novel";

const VALID_PROVIDERS: readonly FactoryProvider[] = ["zai-web", "zai-api", "gemini"];
const VALID_MODES: readonly FactoryProductionMode[] = ["economy", "studio-quality"];

export async function POST(req: Request) {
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
    const body = (await req.json()) as Omit<FactoryPipeline, "updatedAt"> & {
      syncPendingRunner?: boolean;
    };
    if (!body?.novelSlug) {
      return NextResponse.json({ error: "Missing novelSlug" }, { status: 400 });
    }
    const provider: FactoryProvider = VALID_PROVIDERS.includes(body.provider)
      ? body.provider
      : "zai-web";
    const productionMode: FactoryProductionMode = VALID_MODES.includes(
      body.productionMode as FactoryProductionMode
    )
      ? (body.productionMode as FactoryProductionMode)
      : "economy";

    const result = await upsertFactoryPipelineDb(
      {
        novelSlug: body.novelSlug,
        enabled: Boolean(body.enabled),
        provider,
        chatUrl: body.chatUrl ?? "",
        autoPublish: body.autoPublish ?? false,
        publishIntervalHours: Number(body.publishIntervalHours) || 0,
        publishTimeLocal: typeof body.publishTimeLocal === "string" ? body.publishTimeLocal : "20:00",
        minWords: Number(body.minWords) || 1500,
        maxWords: Number(body.maxWords) || 4000,
        productionMode,
        plannedChapters: Math.max(0, Math.floor(Number(body.plannedChapters) || 0)),
        structureTemplate:
          typeof body.structureTemplate === "string" ? body.structureTemplate.trim() : "",
        enableCritic: Boolean(body.enableCritic),
        enableContextCache: Boolean(body.enableContextCache),
        ...(body.lintConfig ? { lintConfig: body.lintConfig } : {}),
        ...(body.recentChaptersMode
          ? { recentChaptersMode: body.recentChaptersMode }
          : {}),
      },
      { syncPendingRunner: Boolean(body.syncPendingRunner) }
    );
    return NextResponse.json({ ok: true, updatedPendingJobs: result.updatedPendingJobs });
  } catch (err) {
    console.error("POST /api/admin/factory/pipeline failed:", err);
    return NextResponse.json({ error: "Database error" }, { status: 500 });
  }
}
