import { NextResponse } from "next/server";
import { isAdminAuthenticated } from "@/lib/auth";
import { isDatabaseConfigured } from "@/lib/db";
import { syncNovelMemoryWithCloud } from "@/lib/factory-cloud";
import type { FactoryProvider } from "@/types/novel";

export const maxDuration = 300;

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
    const body = (await req.json()) as {
      novelSlug?: string;
      provider?: FactoryProvider;
      maxMissingChapters?: number;
      syncBible?: boolean;
    };
    const novelSlug = body?.novelSlug?.trim();
    if (!novelSlug) {
      return NextResponse.json({ error: "Missing novelSlug" }, { status: 400 });
    }
    if (body.provider && body.provider !== "gemini" && body.provider !== "zai-api") {
      return NextResponse.json(
        { error: "Chỉ hỗ trợ đồng bộ trí nhớ bằng gemini hoặc zai-api." },
        { status: 400 }
      );
    }

    const maxMissingChapters = Math.min(8, Math.max(1, Number(body.maxMissingChapters) || 5));
    const result = await syncNovelMemoryWithCloud({
      novelSlug,
      providerOverride: body.provider,
      maxMissingChapters,
      syncBible: body.syncBible !== false,
    });

    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Sync memory failed";
    console.error("POST /api/admin/factory/sync-memory failed:", message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

