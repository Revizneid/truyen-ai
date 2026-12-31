import { NextResponse } from "next/server";
import { isAdminAuthenticated } from "@/lib/auth";
import { isDatabaseConfigured } from "@/lib/db";
import {
  getMangaEpisodeWithPanelsDb,
  saveMangaStoryboardDb,
} from "@/lib/manga-repo";
import type {
  MangaBubble,
  MangaCameraAngle,
  MangaEpisodeStatus,
  MangaPanelLayoutType,
  MangaPanelTransitionType,
} from "@/types/manga";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { id } = await context.params;
  const episodeId = Number(id);
  const { searchParams } = new URL(req.url);
  const novelSlug = searchParams.get("novelSlug")?.trim() ?? "";

  if (!Number.isInteger(episodeId) || episodeId <= 0 || !novelSlug) {
    return NextResponse.json(
      { error: "Invalid episode id or novelSlug" },
      { status: 400 }
    );
  }

  try {
    const data = await getMangaEpisodeWithPanelsDb(episodeId, novelSlug);
    if (!data) {
      return NextResponse.json({ error: "Episode not found" }, { status: 404 });
    }
    return NextResponse.json(data);
  } catch (err) {
    console.error("GET /api/admin/manga/episodes/[id] failed:", err);
    return NextResponse.json({ error: "Database error" }, { status: 500 });
  }
}

export async function PATCH(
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
      title?: string;
      status?: MangaEpisodeStatus;
      panels?: Array<{
        id?: number;
        layoutType: MangaPanelLayoutType;
        cameraAngle: MangaCameraAngle;
        aspectRatio: string;
        storyBeat?: string;
        transitionType?: MangaPanelTransitionType;
        sceneLocation?: string;
        visualPrompt: string;
        characterIds: string[];
        bubblesJson: MangaBubble[];
      }>;
    };

    const novelSlug = body.novelSlug?.trim();
    if (!novelSlug || !Array.isArray(body.panels)) {
      return NextResponse.json(
        { error: "Missing novelSlug or panels array" },
        { status: 400 }
      );
    }

    const updated = await saveMangaStoryboardDb({
      episodeId,
      novelSlug,
      title: body.title,
      status: body.status,
      panels: body.panels,
    });

    if (!updated) {
      return NextResponse.json({ error: "Episode not found" }, { status: 404 });
    }

    return NextResponse.json({ ok: true, ...updated });
  } catch (err) {
    console.error("PATCH /api/admin/manga/episodes/[id] failed:", err);
    return NextResponse.json({ error: "Database error" }, { status: 500 });
  }
}

