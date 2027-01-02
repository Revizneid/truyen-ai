import { NextResponse } from "next/server";
import { isAdminAuthenticated } from "@/lib/auth";
import { isDatabaseConfigured } from "@/lib/db";
import {
  buildMangaPanelImagePrompt,
  collectCharacterReferenceUrls,
} from "@/lib/manga-context";
import {
  cloudflareWorkersAiImageProvider,
  geminiMangaImageProvider,
  pollinationsImageProvider,
} from "@/lib/manga-image-provider";
import {
  buildDefaultMangaConfig,
  getMangaConfigDb,
  getMangaEpisodeWithPanelsDb,
  listMangaCharacterSheetsDb,
  updateMangaEpisodeStatusDb,
  updateMangaPanelImageResultDb,
} from "@/lib/manga-repo";
import { buildMangaMediaKey, mediaStorage } from "@/lib/media-storage";
import type { MangaPanel } from "@/types/manga";

export const maxDuration = 60;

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
    const body = (await req.json()) as {
      novelSlug?: string;
      panelId?: number;
      batchSize?: number;
    };

    const novelSlug = body.novelSlug?.trim();
    if (!novelSlug) {
      return NextResponse.json({ error: "Missing novelSlug" }, { status: 400 });
    }

    const [episodeData, configRaw, characterSheets] = await Promise.all([
      getMangaEpisodeWithPanelsDb(episodeId, novelSlug),
      getMangaConfigDb(novelSlug),
      listMangaCharacterSheetsDb(novelSlug),
    ]);

    if (!episodeData) {
      return NextResponse.json({ error: "Episode not found" }, { status: 404 });
    }

    const config = configRaw ?? buildDefaultMangaConfig(novelSlug);
    const targetPanelId =
      body.panelId !== undefined ? Number(body.panelId) : null;

    // Gate 1 & Gate 2 guard: block image generation if any target panel has no visualPrompt
    const candidatePanels = targetPanelId
      ? episodeData.panels.filter((p) => p.id === targetPanelId)
      : episodeData.panels.filter((p) => p.imageStatus !== "done");
    const missingPromptPanels = candidatePanels.filter(
      (p) => !p.visualPrompt || !p.visualPrompt.trim()
    );
    if (missingPromptPanels.length > 0) {
      const sampleOrders = missingPromptPanels
        .slice(0, 5)
        .map((p) => `#${p.panelOrder}`)
        .join(", ");
      return NextResponse.json(
        {
          error: `Chưa có Visual Prompt ở khung ${sampleOrders}. Hãy hoàn tất Cửa 1 (Duyệt mạch truyện) và Cửa 2 (Sinh & sửa Visual Prompt) trước khi bấm sinh ảnh ở Cửa 3.`,
        },
        { status: 400 }
      );
    }

    if (config.imageProvider === "comfyui-worker") {
      const toQueue = targetPanelId
        ? episodeData.panels.filter((p) => p.id === targetPanelId)
        : episodeData.panels.filter(
            (p) => p.imageStatus === "failed" || p.imageStatus === "generating"
          );

      for (const p of toQueue) {
        await updateMangaPanelImageResultDb({
          panelId: p.id,
          episodeId,
          imageStatus: "pending",
          errorMessage: "",
        });
      }
      const refreshed = await getMangaEpisodeWithPanelsDb(episodeId, novelSlug);
      const updatedEpisode = await updateMangaEpisodeStatusDb({
        episodeId,
        novelSlug,
        status: "generating",
      });
      const totalPending =
        refreshed?.panels.filter((p) => p.imageStatus === "pending").length ?? 0;
      return NextResponse.json({
        ok: true,
        queuedForWorker: totalPending,
        generatedCount: 0,
        remainingPending: totalPending,
        episode: updatedEpisode ?? refreshed?.episode ?? episodeData.episode,
        panels: refreshed?.panels ?? episodeData.panels,
      });
    }

    const batchSize = Math.max(1, Math.min(3, Number(body.batchSize) || 1));

    const targets: MangaPanel[] = targetPanelId
      ? episodeData.panels.filter((p) => p.id === targetPanelId)
      : episodeData.panels
          .filter((p) => p.imageStatus === "pending" || p.imageStatus === "failed")
          .slice(0, batchSize);

    if (targets.length === 0) {
      return NextResponse.json({
        ok: true,
        generatedCount: 0,
        remainingPending: 0,
        episode: episodeData.episode,
        panels: episodeData.panels,
      });
    }

    await updateMangaEpisodeStatusDb({
      episodeId,
      novelSlug,
      status: "generating",
    });

    let generatedCount = 0;
    const errors: string[] = [];

    for (const panel of targets) {
      await updateMangaPanelImageResultDb({
        panelId: panel.id,
        episodeId,
        imageStatus: "generating",
        errorMessage: "",
      });

      try {
        const prompt = buildMangaPanelImagePrompt({
          panel,
          config,
          characterSheets,
        });
        const referenceImageUrls = collectCharacterReferenceUrls(
          panel,
          characterSheets
        );

        const provider =
          config.imageProvider === "cloudflare-workers-ai"
            ? cloudflareWorkersAiImageProvider
            : config.imageProvider === "pollinations"
              ? pollinationsImageProvider
              : geminiMangaImageProvider;

        const generated = await provider.generatePanelImage({
          prompt,
          aspectRatio: panel.aspectRatio,
          colorMode: config.colorMode,
          referenceImageUrls,
          novelSlug,
          taskType: "manga_panel",
          signal: req.signal,
        });

        const ext =
          generated.mimeType.split("/")[1]?.replace("jpeg", "jpg") || "png";
        const key = buildMangaMediaKey({
          novelSlug,
          kind: "panel",
          identifier: `ep${episodeData.episode.episodeNumber}-p${panel.panelOrder}`,
          ext,
        });

        const uploaded = await mediaStorage.uploadImage({
          key,
          body: generated.buffer,
          contentType: generated.mimeType,
          preferredProvider: config.storageProvider,
        });

        await updateMangaPanelImageResultDb({
          panelId: panel.id,
          episodeId,
          imageUrl: uploaded.url,
          storageProvider: uploaded.provider,
          imageStatus: "done",
          errorMessage: "",
        });
        generatedCount++;
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        errors.push(`Khung #${panel.panelOrder}: ${message}`);
        await updateMangaPanelImageResultDb({
          panelId: panel.id,
          episodeId,
          imageStatus: "failed",
          errorMessage: message.slice(0, 300),
        });
      }
    }

    const refreshed = await getMangaEpisodeWithPanelsDb(episodeId, novelSlug);
    const remainingPending =
      refreshed?.panels.filter(
        (p) => p.imageStatus === "pending" || p.imageStatus === "generating"
      ).length ?? 0;
    const anyFailed =
      refreshed?.panels.some((p) => p.imageStatus === "failed") ?? false;

    const nextEpisodeStatus =
      remainingPending === 0 && !anyFailed
        ? "qa_review"
        : remainingPending === 0 && anyFailed
          ? "failed"
          : "generating";

    const updatedEpisode = await updateMangaEpisodeStatusDb({
      episodeId,
      novelSlug,
      status: nextEpisodeStatus,
    });

    return NextResponse.json({
      ok: true,
      generatedCount,
      remainingPending,
      errors,
      episode: updatedEpisode ?? refreshed?.episode ?? episodeData.episode,
      panels: refreshed?.panels ?? episodeData.panels,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Image generation failed";
    console.error("POST /api/admin/manga/episodes/[id]/generate failed:", err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

