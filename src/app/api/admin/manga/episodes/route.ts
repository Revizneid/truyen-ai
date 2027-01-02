import { NextResponse } from "next/server";
import { isAdminAuthenticated } from "@/lib/auth";
import { isDatabaseConfigured } from "@/lib/db";
import { getFactoryOverviewFromStore } from "@/lib/factory-repo";
import { resolveCloudProviderWithPool } from "@/lib/llm-provider";
import {
  beatsToPanelDrafts,
  buildFallbackBeatsOnly,
  buildFallbackStoryboard,
  buildMangaStoryboardPrompt,
  buildNarrativeBreakdownPrompt,
  parseMangaStoryboardOutput,
  parseNarrativeBreakdownOutput,
  type NarrativeBeat,
} from "@/lib/manga-adapter";
import {
  buildDefaultMangaConfig,
  createMangaEpisodeWithPanelsDb,
  deleteMangaEpisodeDb,
  getMangaConfigDb,
  listMangaCharacterSheetsDb,
  listMangaEpisodesDb,
} from "@/lib/manga-repo";
import { getNovelFromStore } from "@/lib/novel-repo";
import { listStudioPlansDb } from "@/lib/studio-repo";

export async function GET(req: Request) {
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { searchParams } = new URL(req.url);
  const novelSlug = searchParams.get("novelSlug")?.trim() ?? "";
  if (!novelSlug) {
    return NextResponse.json({ error: "Missing novelSlug" }, { status: 400 });
  }
  try {
    const episodes = await listMangaEpisodesDb(novelSlug);
    return NextResponse.json({ episodes });
  } catch (err) {
    console.error("GET /api/admin/manga/episodes failed:", err);
    return NextResponse.json({ error: "Database error" }, { status: 500 });
  }
}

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
      chapterFrom?: number;
      chapterTo?: number;
      title?: string;
      targetPanels?: number;
      useLlm?: boolean;
      stage?: "beats_only" | "full_storyboard";
    };

    const stage = body.stage ?? "beats_only";

    const novelSlug = body.novelSlug?.trim();
    const chapterFrom = Number(body.chapterFrom);
    const chapterTo = Number(body.chapterTo ?? body.chapterFrom);
    if (
      !novelSlug ||
      !Number.isInteger(chapterFrom) ||
      chapterFrom <= 0 ||
      !Number.isInteger(chapterTo) ||
      chapterTo < chapterFrom
    ) {
      return NextResponse.json(
        { error: "Invalid novelSlug or chapter range" },
        { status: 400 }
      );
    }

    if (chapterTo - chapterFrom > 3) {
      return NextResponse.json(
        { error: "Mỗi tập Manga chỉ nên chuyển thể tối đa 3 chương một lần." },
        { status: 400 }
      );
    }

    const [novelRes, overview, mangaConfig, characterSheets, plans] =
      await Promise.all([
        getNovelFromStore(novelSlug),
        getFactoryOverviewFromStore({ novelSlug, jobLimit: 1 }),
        getMangaConfigDb(novelSlug),
        listMangaCharacterSheetsDb(novelSlug),
        listStudioPlansDb(novelSlug).catch(() => ({ arcs: [], blueprints: [] })),
      ]);

    const novel = novelRes.novel;
    if (!novel) {
      return NextResponse.json({ error: "Novel not found" }, { status: 404 });
    }

    const selectedChapters = novel.chapters
      .filter((ch) => ch.number >= chapterFrom && ch.number <= chapterTo)
      .sort((a, b) => a.number - b.number);

    if (selectedChapters.length === 0) {
      return NextResponse.json(
        { error: "Không tìm thấy chương nào trong khoảng đã chọn." },
        { status: 404 }
      );
    }

    const cfg = mangaConfig ?? buildDefaultMangaConfig(novelSlug);
    const rawTarget = Number(body.targetPanels);
    const targetPanels =
      Number.isFinite(rawTarget) && rawTarget > 0
        ? Math.max(4, Math.min(48, rawTarget))
        : 0; // 0 = AI adaptive panel count based on chapter density

    const relevantBlueprints = plans.blueprints.filter(
      (bp) => bp.chapterNumber >= chapterFrom && bp.chapterNumber <= chapterTo
    );

    let panels =
      stage === "beats_only"
        ? buildFallbackBeatsOnly({
            chapters: selectedChapters,
            characterSheets,
            targetPanels,
          })
        : buildFallbackStoryboard({
            chapters: selectedChapters,
            characterSheets,
            targetPanels,
          });
    let generationMode: "llm" | "fallback" = "fallback";

    if (body.useLlm !== false) {
      const providerPref =
        overview.pipelines.find((p) => p.novelSlug === novelSlug)?.provider ??
        "gemini";
      const llm = await resolveCloudProviderWithPool(
        providerPref === "zai-web" ? "gemini" : providerPref,
        {
          role: "writer",
          taskType: "manga_storyboard",
          novelSlug,
        }
      );

      if (llm) {
        const validIds = characterSheets.map((c) => c.entityId);
        // Gate 1: Narrative Scene Breakdown (Story Beats)
        let storyBeats: NarrativeBeat[] = [];
        try {
          const breakdownPrompt = buildNarrativeBreakdownPrompt({
            novelTitle: novel.title,
            genre: novel.genre,
            targetPanels,
            chapters: selectedChapters,
            characterSheets,
            blueprints: relevantBlueprints,
          });
          const breakdownRaw = await llm.generate(breakdownPrompt, {
            signal: new AbortController().signal,
            timeoutMs: 50_000,
            temperature: 0.4,
            maxOutputTokens: 8192,
            responseMimeType: "application/json",
            taskType: "manga_storyboard",
          });
          storyBeats = parseNarrativeBreakdownOutput(breakdownRaw, validIds);
        } catch {
          storyBeats = [];
        }

        if (stage === "beats_only" && storyBeats.length > 0) {
          panels = beatsToPanelDrafts(storyBeats);
          generationMode = "llm";
        } else {
          // Stage 2: Visual Director Storyboard + Shot-by-Shot Prompts
          const prompt = buildMangaStoryboardPrompt({
            novelTitle: novel.title,
            genre: novel.genre,
            artStylePrompt: cfg.artStylePrompt,
            targetPanels,
            chapters: selectedChapters,
            characterSheets,
            blueprints: relevantBlueprints,
            storyBeats,
          });
          const controller = new AbortController();
          const rawText = await llm.generate(prompt, {
            signal: controller.signal,
            timeoutMs: 55_000,
            temperature: 0.5,
            maxOutputTokens: 8192,
            responseMimeType: "application/json",
            taskType: "manga_storyboard",
          });
          panels = parseMangaStoryboardOutput(rawText, validIds);
          generationMode = "llm";
        }
      }
    }

    const defaultTitle =
      body.title?.trim() ||
      (selectedChapters.length === 1
        ? `Ch. ${selectedChapters[0].number}: ${selectedChapters[0].title}`
        : `Ch. ${chapterFrom}–${chapterTo}`);

    const created = await createMangaEpisodeWithPanelsDb({
      novelSlug,
      sourceChapterFrom: chapterFrom,
      sourceChapterTo: chapterTo,
      title: defaultTitle,
      status: stage === "beats_only" ? "beats_draft" : "storyboard_draft",
      panels,
    });

    return NextResponse.json({
      ok: true,
      mode: generationMode,
      episode: created.episode,
      panels: created.panels,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Storyboard error";
    console.error("POST /api/admin/manga/episodes failed:", err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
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
    const { searchParams } = new URL(req.url);
    const id = Number(searchParams.get("id"));
    const novelSlug = searchParams.get("novelSlug")?.trim() ?? "";
    if (!Number.isInteger(id) || id <= 0 || !novelSlug) {
      return NextResponse.json(
        { error: "Missing id or novelSlug" },
        { status: 400 }
      );
    }
    const deleted = await deleteMangaEpisodeDb(id, novelSlug);
    return NextResponse.json({ ok: true, deleted });
  } catch (err) {
    console.error("DELETE /api/admin/manga/episodes failed:", err);
    return NextResponse.json({ error: "Database error" }, { status: 500 });
  }
}

