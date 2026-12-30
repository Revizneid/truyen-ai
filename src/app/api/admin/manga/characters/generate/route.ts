import { NextResponse } from "next/server";
import { isAdminAuthenticated } from "@/lib/auth";
import { isDatabaseConfigured } from "@/lib/db";
import { buildCharacterSheetImagePrompt } from "@/lib/manga-characters";
import {
  cloudflareWorkersAiImageProvider,
  geminiMangaImageProvider,
  pollinationsImageProvider,
} from "@/lib/manga-image-provider";
import {
  buildDefaultMangaConfig,
  getMangaConfigDb,
  listMangaCharacterSheetsDb,
  updateMangaCharacterSheetByIdDb,
} from "@/lib/manga-repo";
import { buildMangaMediaKey, mediaStorage } from "@/lib/media-storage";

export const maxDuration = 60;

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
      sheetId?: number;
    };
    const novelSlug = body.novelSlug?.trim();
    if (!novelSlug) {
      return NextResponse.json({ error: "Missing novelSlug" }, { status: 400 });
    }

    const [configRaw, sheets] = await Promise.all([
      getMangaConfigDb(novelSlug),
      listMangaCharacterSheetsDb(novelSlug),
    ]);
    const config = configRaw ?? buildDefaultMangaConfig(novelSlug);

    if (config.imageProvider === "comfyui-worker") {
      return NextResponse.json(
        {
          error:
            "Đang cấu hình comfyui-worker; hãy chọn Cloudflare Workers AI, Gemini Image hoặc Pollinations để tạo ảnh tạo hình trên cloud.",
        },
        { status: 400 }
      );
    }

    const targetSheet = body.sheetId
      ? sheets.find((s) => s.id === Number(body.sheetId))
      : sheets.find((s) => !s.referenceImageUrl);

    if (!targetSheet) {
      return NextResponse.json({
        ok: true,
        generated: false,
        remainingWithoutImage: 0,
        sheets,
      });
    }

    const prompt = buildCharacterSheetImagePrompt({
      sheet: targetSheet,
      config,
    });

    const provider =
      config.imageProvider === "cloudflare-workers-ai"
        ? cloudflareWorkersAiImageProvider
        : config.imageProvider === "pollinations"
          ? pollinationsImageProvider
          : geminiMangaImageProvider;

    const generated = await provider.generatePanelImage({
      prompt,
      aspectRatio: "16:9",
      colorMode: config.colorMode,
      novelSlug,
      taskType: "manga_char_sheet",
      signal: req.signal,
    });

    const ext =
      generated.mimeType.split("/")[1]?.replace("jpeg", "jpg") || "png";
    const key = buildMangaMediaKey({
      novelSlug,
      kind: "character",
      identifier: targetSheet.entityId,
      ext,
    });

    const uploaded = await mediaStorage.uploadImage({
      key,
      body: generated.buffer,
      contentType: generated.mimeType,
      preferredProvider: config.storageProvider,
    });

    const seed =
      targetSheet.seed ?? Math.floor(100000 + Math.random() * 899999);

    const updated = await updateMangaCharacterSheetByIdDb({
      id: targetSheet.id,
      novelSlug,
      referenceImageUrl: uploaded.url,
      seed,
    });

    const refreshed = await listMangaCharacterSheetsDb(novelSlug);
    const remainingWithoutImage = refreshed.filter(
      (s) => !s.referenceImageUrl
    ).length;

    return NextResponse.json({
      ok: true,
      generated: true,
      sheet: updated,
      remainingWithoutImage,
      sheets: refreshed,
    });
  } catch (err) {
    const status = (err as { status?: number })?.status;
    const message =
      err instanceof Error ? err.message : "Tạo ảnh nhân vật thất bại";
    console.error("POST /api/admin/manga/characters/generate failed:", err);
    return NextResponse.json(
      { error: message },
      { status: status === 429 ? 429 : 500 }
    );
  }
}

