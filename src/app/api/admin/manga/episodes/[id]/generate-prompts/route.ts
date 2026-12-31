import { NextResponse } from "next/server";
import { isAdminAuthenticated } from "@/lib/auth";
import { isDatabaseConfigured } from "@/lib/db";
import { getFactoryOverviewFromStore } from "@/lib/factory-repo";
import { resolveCloudProviderWithPool } from "@/lib/llm-provider";
import {
  buildBatchPromptsFromApprovedBeatsPrompt,
  defaultAspectRatioForLayout,
  parseBatchPromptsOutput,
} from "@/lib/manga-adapter";
import {
  buildDefaultMangaConfig,
  getMangaConfigDb,
  getMangaEpisodeWithPanelsDb,
  listMangaCharacterSheetsDb,
  saveMangaStoryboardDb,
} from "@/lib/manga-repo";
import { getNovelFromStore } from "@/lib/novel-repo";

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

  const { id } = await context.params;
  const episodeId = Number(id);
  if (!Number.isInteger(episodeId) || episodeId <= 0) {
    return NextResponse.json({ error: "Invalid episode id" }, { status: 400 });
  }

  try {
    const body = (await req.json()) as { novelSlug?: string };
    const novelSlug = body.novelSlug?.trim();
    if (!novelSlug) {
      return NextResponse.json({ error: "Missing novelSlug" }, { status: 400 });
    }

    const [novelRes, episodeData, overview, mangaConfig, characterSheets] =
      await Promise.all([
        getNovelFromStore(novelSlug),
        getMangaEpisodeWithPanelsDb(episodeId, novelSlug),
        getFactoryOverviewFromStore({ novelSlug, jobLimit: 1 }),
        getMangaConfigDb(novelSlug),
        listMangaCharacterSheetsDb(novelSlug),
      ]);

    const novel = novelRes.novel;
    if (!novel || !episodeData) {
      return NextResponse.json(
        { error: "Novel or Episode not found" },
        { status: 404 }
      );
    }

    const cfg = mangaConfig ?? buildDefaultMangaConfig(novelSlug);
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

    if (!llm) {
      return NextResponse.json(
        { error: "Chưa cấu hình LLM provider để tạo prompt." },
        { status: 503 }
      );
    }

    const prompt = buildBatchPromptsFromApprovedBeatsPrompt({
      novelTitle: novel.title,
      genre: novel.genre,
      artStylePrompt: cfg.artStylePrompt,
      panels: episodeData.panels,
      characterSheets,
    });

    const rawText = await llm.generate(prompt, {
      signal: req.signal,
      timeoutMs: 50_000,
      temperature: 0.45,
      maxOutputTokens: 4096,
      responseMimeType: "application/json",
      taskType: "manga_storyboard",
    });

    const generated = parseBatchPromptsOutput(rawText);
    const byId = new Map(generated.map((g) => [g.id, g]));

    const updatedPanels = episodeData.panels.map((p) => {
      const match = byId.get(p.id);
      if (!match) return p;
      const nextLayout = match.layoutType ?? p.layoutType;
      return {
        id: p.id,
        layoutType: nextLayout,
        cameraAngle: match.cameraAngle ?? p.cameraAngle,
        aspectRatio:
          match.layoutType && match.layoutType !== p.layoutType
            ? defaultAspectRatioForLayout(nextLayout)
            : p.aspectRatio,
        storyBeat: p.storyBeat ?? "",
        transitionType: p.transitionType ?? "action-to-action",
        sceneLocation: p.sceneLocation ?? "",
        visualPrompt: match.visualPrompt,
        characterIds: p.characterIds,
        bubblesJson: p.bubblesJson,
      };
    });

    const saved = await saveMangaStoryboardDb({
      episodeId,
      novelSlug,
      status: "storyboard_draft",
      panels: updatedPanels,
    });

    return NextResponse.json({
      ok: true,
      updatedCount: generated.length,
      episode: saved?.episode ?? episodeData.episode,
      panels: saved?.panels ?? episodeData.panels,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Generate prompts failed";
    console.error(
      "POST /api/admin/manga/episodes/[id]/generate-prompts failed:",
      err
    );
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

