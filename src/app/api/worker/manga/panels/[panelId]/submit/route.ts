import { NextResponse } from "next/server";
import { isWorkerAuthenticated } from "@/lib/auth";
import { isDatabaseConfigured } from "@/lib/db";
import {
  getMangaPanelWithEpisodeDb,
  refreshMangaEpisodeGenerationStatusDb,
  updateMangaPanelImageResultDb,
} from "@/lib/manga-repo";
import { buildMangaMediaKey, mediaStorage } from "@/lib/media-storage";

const MAX_BYTES = 15 * 1024 * 1024;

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

    const contentType = req.headers.get("content-type") || "";
    let buffer: Buffer;
    let mimeType = "image/png";

    if (contentType.includes("multipart/form-data")) {
      const form = await req.formData();
      const file = form.get("file");
      if (!(file instanceof File) || !file.type.startsWith("image/")) {
        return NextResponse.json(
          { error: "Missing valid image file" },
          { status: 400 }
        );
      }
      if (file.size > MAX_BYTES) {
        return NextResponse.json(
          { error: "Image exceeds 15MB limit" },
          { status: 400 }
        );
      }
      mimeType = file.type;
      buffer = Buffer.from(await file.arrayBuffer());
    } else {
      const body = (await req.json()) as {
        imageBase64?: string;
        mimeType?: string;
      };
      if (!body.imageBase64 || typeof body.imageBase64 !== "string") {
        return NextResponse.json(
          { error: "Missing imageBase64" },
          { status: 400 }
        );
      }
      mimeType = body.mimeType?.startsWith("image/")
        ? body.mimeType
        : "image/png";
      buffer = Buffer.from(body.imageBase64, "base64");
      if (buffer.length > MAX_BYTES) {
        return NextResponse.json(
          { error: "Image exceeds 15MB limit" },
          { status: 400 }
        );
      }
    }

    const ext = mimeType.split("/")[1]?.replace("jpeg", "jpg") || "png";
    const key = buildMangaMediaKey({
      novelSlug: found.episode.novelSlug,
      kind: "panel",
      identifier: `ep${found.episode.episodeNumber}-p${found.panel.panelOrder}`,
      ext,
    });

    const uploaded = await mediaStorage.uploadImage({
      key,
      body: buffer,
      contentType: mimeType,
      preferredProvider: found.config.storageProvider,
    });

    const panel = await updateMangaPanelImageResultDb({
      panelId: found.panel.id,
      episodeId: found.episode.id,
      imageUrl: uploaded.url,
      storageProvider: uploaded.provider,
      imageStatus: "done",
      errorMessage: "",
    });

    const episode = await refreshMangaEpisodeGenerationStatusDb(
      found.episode.id,
      found.episode.novelSlug
    );

    return NextResponse.json({
      ok: true,
      url: uploaded.url,
      provider: uploaded.provider,
      panel,
      episode,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Submit failed";
    console.error("POST /api/worker/manga/panels/[panelId]/submit failed:", err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

