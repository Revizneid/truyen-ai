import { NextResponse } from "next/server";
import { isWorkerAuthenticated } from "@/lib/auth";
import { isDatabaseConfigured } from "@/lib/db";
import {
  getMangaPanelWithEpisodeDb,
  refreshMangaEpisodeGenerationStatusDb,
  updateMangaPanelImageResultDb,
} from "@/lib/manga-repo";

export async function POST(
  req: Request,
  context: { params: Promise<{ panelId: string }> }
) {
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

  const { panelId: rawId } = await context.params;
  const panelId = Number(rawId);
  if (!Number.isInteger(panelId) || panelId <= 0) {
    return NextResponse.json({ error: "Invalid panelId" }, { status: 400 });
  }

  try {
    const found = await getMangaPanelWithEpisodeDb(panelId);
    if (!found) {
      return NextResponse.json({ error: "Panel not found" }, { status: 404 });
    }

    const body = (await req.json().catch(() => ({}))) as {
      errorMessage?: string;
    };
    const errorMessage = String(body.errorMessage || "ComfyUI worker error").slice(
      0,
      300
    );

    await updateMangaPanelImageResultDb({
      panelId: found.panel.id,
      episodeId: found.episode.id,
      imageStatus: "failed",
      errorMessage,
    });

    const episode = await refreshMangaEpisodeGenerationStatusDb(
      found.episode.id,
      found.episode.novelSlug
    );

    return NextResponse.json({ ok: true, episode });
  } catch (err) {
    console.error("POST /api/worker/manga/panels/[panelId]/fail failed:", err);
    return NextResponse.json({ error: "Worker fail update error" }, { status: 500 });
  }
}

