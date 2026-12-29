import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { isAdminAuthenticated } from "@/lib/auth";
import { isDatabaseConfigured } from "@/lib/db";
import {
  createNovelFromWizardDb,
  generateProjectWizardDraftWithCloud,
} from "@/lib/studio-repo";
import {
  MAX_PLANNED_CHAPTERS,
  MAX_WIZARD_ARC_COUNT,
  MIN_PLANNED_CHAPTERS,
  MIN_WIZARD_ARC_COUNT,
  type GeneratedStoryArcPlan,
} from "@/lib/studio";
import type { FactoryProductionMode, FactoryProvider } from "@/types/novel";

export const maxDuration = 180;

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
    const body = (await req.json().catch(() => ({}))) as {
      action?: "generate" | "create";
      titleHint?: string;
      title?: string;
      slug?: string;
      author?: string;
      genre?: string;
      premise?: string;
      synopsis?: string;
      tags?: string[];
      mainCharacters?: string;
      tone?: string;
      worldRules?: string;
      characters?: string;
      plotOutline?: string;
      styleGuide?: string;
      currentArc?: string;
      plannedChapters?: number;
      desiredArcCount?: number;
      targetWords?: number;
      minWords?: number;
      maxWords?: number;
      structureTemplate?: string;
      provider?: FactoryProvider;
      productionMode?: FactoryProductionMode;
      bannedPhrases?: string[];
      referencePatternIds?: number[];
      arcs?: GeneratedStoryArcPlan[];
    };

    const action = body.action === "create" ? "create" : "generate";

    if (action === "generate") {
      const premise = typeof body.premise === "string" ? body.premise.trim() : "";
      if (premise.length < 10) {
        return NextResponse.json(
          { error: "Vui lòng mô tả ý tưởng cốt lõi ít nhất 10 ký tự." },
          { status: 400 }
        );
      }
      const plannedChapters = Math.max(
        MIN_PLANNED_CHAPTERS,
        Math.min(MAX_PLANNED_CHAPTERS, Number(body.plannedChapters) || 30)
      );
      const rawDesiredArc = Number(body.desiredArcCount);
      const desiredArcCount =
        body.desiredArcCount !== undefined && Number.isFinite(rawDesiredArc)
          ? Math.max(MIN_WIZARD_ARC_COUNT, Math.min(MAX_WIZARD_ARC_COUNT, Math.floor(rawDesiredArc)))
          : undefined;
      const controller = new AbortController();
      const result = await generateProjectWizardDraftWithCloud({
        titleHint: body.titleHint,
        genre: body.genre?.trim() || "Kỳ Ảo",
        premise: premise.slice(0, 4000),
        mainCharacters: body.mainCharacters?.slice(0, 2000),
        tone: body.tone?.slice(0, 500),
        plannedChapters,
        desiredArcCount,
        targetWords: Math.max(800, Math.min(6000, Number(body.targetWords) || 2500)),
        structureTemplate: body.structureTemplate?.slice(0, 500),
        referencePatternIds: Array.isArray(body.referencePatternIds)
          ? body.referencePatternIds.map((id) => Number(id)).filter((id) => Number.isInteger(id) && id !== 0)
          : undefined,
        preferredProvider:
          body.provider === "gemini" || body.provider === "zai-api"
            ? body.provider
            : undefined,
        signal: controller.signal,
      });
      return NextResponse.json({ ok: true, ...result });
    }

    const title = typeof body.title === "string" ? body.title.trim() : "";
    if (!title) {
      return NextResponse.json(
        { error: "Tên truyện không được để trống." },
        { status: 400 }
      );
    }

    const created = await createNovelFromWizardDb({
      title,
      slug: body.slug,
      author: body.author,
      genre: body.genre?.trim() || "Kỳ Ảo",
      synopsis: body.synopsis ?? "",
      tags: Array.isArray(body.tags) ? body.tags : [],
      worldRules: body.worldRules ?? "",
      characters: body.characters ?? "",
      plotOutline: body.plotOutline ?? "",
      styleGuide: body.styleGuide ?? "",
      currentArc: body.currentArc ?? "",
      plannedChapters: Math.max(0, Math.min(MAX_PLANNED_CHAPTERS, Number(body.plannedChapters) || 30)),
      targetWords: Math.max(500, Math.min(8000, Number(body.targetWords) || 2500)),
      minWords: Math.max(300, Math.min(6000, Number(body.minWords) || 1500)),
      maxWords: Math.max(500, Math.min(10000, Number(body.maxWords) || 4000)),
      structureTemplate: body.structureTemplate,
      provider: body.provider,
      productionMode: body.productionMode,
      bannedPhrases: Array.isArray(body.bannedPhrases)
        ? body.bannedPhrases.map((p) => String(p ?? "").trim()).filter(Boolean)
        : undefined,
      referencePatternIds: Array.isArray(body.referencePatternIds)
        ? body.referencePatternIds.map((id) => Number(id)).filter((id) => Number.isInteger(id) && id !== 0)
        : undefined,
      arcs: Array.isArray(body.arcs) ? body.arcs : [],
    });

    revalidatePath("/");
    revalidatePath("/admin");
    return NextResponse.json({ ok: true, ...created });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Studio Wizard error";
    console.error("POST /api/admin/factory/wizard failed:", error);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

