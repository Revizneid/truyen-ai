import { NextResponse } from "next/server";
import { isAdminAuthenticated } from "@/lib/auth";
import { isDatabaseConfigured } from "@/lib/db";
import {
  buildDefaultMangaConfig,
  getMangaConfigDb,
  upsertMangaConfigDb,
} from "@/lib/manga-repo";
import type {
  MangaColorMode,
  MangaImageProvider,
  MangaReadingFormat,
  MediaStoragePreference,
} from "@/types/manga";

export async function GET(req: Request) {
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { searchParams } = new URL(req.url);
  const novelSlug = searchParams.get("novelSlug")?.trim() ?? "";
  if (!novelSlug) {
    return NextResponse.json({ error: "Missing novelSlug" }, { status: 400 });
  }
  if (!isDatabaseConfigured()) {
    return NextResponse.json({
      config: buildDefaultMangaConfig(novelSlug),
      dbConnected: false,
    });
  }
  try {
    const config = await getMangaConfigDb(novelSlug);
    return NextResponse.json({
      config: config ?? buildDefaultMangaConfig(novelSlug),
      dbConnected: true,
    });
  } catch (err) {
    console.error("GET /api/admin/manga/config failed:", err);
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
      enabled?: boolean;
      colorMode?: MangaColorMode;
      readingFormat?: MangaReadingFormat;
      artStylePrompt?: string;
      imageProvider?: MangaImageProvider;
      storageProvider?: MediaStoragePreference;
      defaultPanelsPerEpisode?: number;
    };

    const novelSlug = body.novelSlug?.trim();
    if (!novelSlug) {
      return NextResponse.json({ error: "Missing novelSlug" }, { status: 400 });
    }

    const config = await upsertMangaConfigDb({
      novelSlug,
      enabled: body.enabled,
      colorMode: body.colorMode,
      readingFormat: body.readingFormat,
      artStylePrompt: body.artStylePrompt,
      imageProvider: body.imageProvider,
      storageProvider: body.storageProvider,
      defaultPanelsPerEpisode: body.defaultPanelsPerEpisode,
    });

    return NextResponse.json({ ok: true, config });
  } catch (err) {
    console.error("POST /api/admin/manga/config failed:", err);
    return NextResponse.json({ error: "Database error" }, { status: 500 });
  }
}

