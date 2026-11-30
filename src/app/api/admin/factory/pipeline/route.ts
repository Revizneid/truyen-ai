import { NextResponse } from "next/server";
import { isAdminAuthenticated } from "@/lib/auth";
import { isDatabaseConfigured } from "@/lib/db";
import { upsertFactoryPipelineDb } from "@/lib/factory-repo";
import type { FactoryPipeline } from "@/types/novel";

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
    const body = (await req.json()) as Omit<FactoryPipeline, "updatedAt">;
    if (!body?.novelSlug) {
      return NextResponse.json({ error: "Missing novelSlug" }, { status: 400 });
    }
    await upsertFactoryPipelineDb({
      novelSlug: body.novelSlug,
      enabled: Boolean(body.enabled),
      provider: body.provider || "zai-web",
      chatUrl: body.chatUrl ?? "",
      autoPublish: body.autoPublish ?? false,
      publishIntervalHours: Number(body.publishIntervalHours) || 0,
      publishTimeLocal: typeof body.publishTimeLocal === "string" ? body.publishTimeLocal : "20:00",
      minWords: Number(body.minWords) || 1500,
      maxWords: Number(body.maxWords) || 4000,
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("POST /api/admin/factory/pipeline failed:", err);
    return NextResponse.json({ error: "Database error" }, { status: 500 });
  }
}


