import { NextResponse } from "next/server";
import { isWorkerAuthenticated } from "@/lib/auth";
import { isDatabaseConfigured } from "@/lib/db";
import {
  buildDefaultMangaConfig,
  getMangaCharacterSheetByIdDb,
  getMangaConfigDb,
  updateMangaCharacterSheetByIdDb,
} from "@/lib/manga-repo";
import { buildMangaMediaKey, mediaStorage } from "@/lib/media-storage";

const MAX_BYTES = 15 * 1024 * 1024;

export async function POST(
  req: Request,
  context: { params: Promise<{ sheetId: string }> }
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

  const { sheetId: rawId } = await context.params;
  const sheetId = Number(rawId);
  if (!Number.isInteger(sheetId) || sheetId <= 0) {
    return NextResponse.json({ error: "Invalid sheetId" }, { status: 400 });
  }

  try {
    const sheet = await getMangaCharacterSheetByIdDb(sheetId);
    if (!sheet) {
      return NextResponse.json(
        { error: "Character sheet not found" },
        { status: 404 }
      );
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
      if (buffer.byteLength === 0 || buffer.byteLength > MAX_BYTES) {
        return NextResponse.json(
          { error: "Invalid image size" },
          { status: 400 }
        );
      }
    }

    const config =
      (await getMangaConfigDb(sheet.novelSlug)) ??
      buildDefaultMangaConfig(sheet.novelSlug);

    const ext = mimeType.split("/")[1]?.replace("jpeg", "jpg") || "png";
    const key = buildMangaMediaKey({
      novelSlug: sheet.novelSlug,
      kind: "character",
      identifier: sheet.entityId,
      ext,
    });

    const uploaded = await mediaStorage.uploadImage({
      key,
      body: buffer,
      contentType: mimeType,
      preferredProvider: config.storageProvider,
    });

    const seed = sheet.seed ?? Math.floor(100000 + Math.random() * 899999);
    const updated = await updateMangaCharacterSheetByIdDb({
      id: sheet.id,
      novelSlug: sheet.novelSlug,
      referenceImageUrl: uploaded.url,
      seed,
    });

    return NextResponse.json({
      ok: true,
      url: uploaded.url,
      storageProvider: uploaded.provider,
      sheet: updated,
    });
  } catch (err) {
    console.error("POST /api/worker/manga/characters/[sheetId]/submit failed:", err);
    return NextResponse.json(
      { error: "Submit character sheet failed" },
      { status: 500 }
    );
  }
}

