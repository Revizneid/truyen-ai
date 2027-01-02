import { NextResponse } from "next/server";
import { isWorkerAuthenticated } from "@/lib/auth";
import { isDatabaseConfigured } from "@/lib/db";
import { buildCharacterSheetImagePrompt } from "@/lib/manga-characters";
import {
  buildMangaPanelImagePrompt,
  buildNegativePromptForPanel,
  collectCharacterReferenceUrls,
} from "@/lib/manga-context";
import {
  claimPendingMangaCharacterSheetDb,
  claimPendingMangaPanelDb,
} from "@/lib/manga-repo";

export async function POST(req: Request) {
  const auth = isWorkerAuthenticated(req);
  if (!auth.ok) {
    return NextResponse.json(
      {
        error:
          auth.reason === "missing-config"
            ? "Worker authentication is not configured"
            : "Unauthorized",
      },
      { status: auth.reason === "missing-config" ? 503 : 401 }
    );
  }
  if (!isDatabaseConfigured()) {
    return NextResponse.json(
      { error: "DATABASE_URL is not configured" },
      { status: 503 }
    );
  }

  try {
    const body = (await req.json().catch(() => ({}))) as {
      novelSlug?: string;
    };
    const targetNovelSlug = body.novelSlug?.trim() || undefined;

    // Prioritize character sheets so panels can use their reference portraits
    const claimedChar = await claimPendingMangaCharacterSheetDb(targetNovelSlug);
    if (claimedChar) {
      const prompt = buildCharacterSheetImagePrompt({
        sheet: claimedChar.sheet,
        config: claimedChar.config,
      });
      return NextResponse.json({
        ok: true,
        job: {
          jobType: "character_sheet",
          sheetId: claimedChar.sheet.id,
          characterName: claimedChar.sheet.characterName,
          novelSlug: claimedChar.sheet.novelSlug,
          aspectRatio: "16:9",
          colorMode: claimedChar.config.colorMode,
          prompt,
          negativePrompt:
            "lowres, bad anatomy, bad hands, missing fingers, extra digit, fewer digits, worst quality, low quality, jpeg artifacts, deformed face, ugly, duplicate, text, name label, title, grid lines, speech bubble, watermark, signature, blurry",
        },
      });
    }

    const claimed = await claimPendingMangaPanelDb(targetNovelSlug);
    if (!claimed) {
      return NextResponse.json({ ok: true, job: null });
    }

    const prompt = buildMangaPanelImagePrompt({
      panel: claimed.panel,
      config: claimed.config,
      characterSheets: claimed.characterSheets,
    });
    const negativePrompt = buildNegativePromptForPanel(claimed.panel);
    const referenceImageUrls = collectCharacterReferenceUrls(
      claimed.panel,
      claimed.characterSheets
    );

    return NextResponse.json({
      ok: true,
      job: {
        jobType: "panel",
        panelId: claimed.panel.id,
        episodeId: claimed.episode.id,
        episodeNumber: claimed.episode.episodeNumber,
        novelSlug: claimed.episode.novelSlug,
        panelOrder: claimed.panel.panelOrder,
        aspectRatio: claimed.panel.aspectRatio,
        colorMode: claimed.config.colorMode,
        prompt,
        negativePrompt,
        referenceImageUrls,
      },
    });
  } catch (err) {
    console.error("POST /api/worker/manga/claim failed:", err);
    return NextResponse.json({ error: "Worker claim failed" }, { status: 500 });
  }
}

