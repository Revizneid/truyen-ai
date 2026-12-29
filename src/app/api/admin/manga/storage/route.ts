import { NextResponse } from "next/server";
import { isAdminAuthenticated } from "@/lib/auth";
import {
  buildMangaMediaKey,
  mediaStorage,
  normalizeStoragePreference,
} from "@/lib/media-storage";
import { updateMangaCharacterSheetByIdDb } from "@/lib/manga-repo";
import { isDatabaseConfigured } from "@/lib/db";

// 1x1 transparent PNG for storage healthcheck
const TINY_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10MB

export async function GET() {
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  return NextResponse.json({
    ok: true,
    health: mediaStorage.getHealth(),
  });
}

export async function POST(req: Request) {
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const contentType = req.headers.get("content-type") || "";

  // Multipart upload for character reference image
  if (contentType.includes("multipart/form-data")) {
    try {
      const form = await req.formData();
      const file = form.get("file");
      const novelSlug = String(form.get("novelSlug") ?? "").trim();
      const entityId = String(form.get("entityId") ?? "ref").trim();
      const sheetIdRaw = form.get("sheetId");
      const preferredProvider = normalizeStoragePreference(
        String(form.get("storageProvider") ?? "auto")
      );

      if (!(file instanceof File) || !novelSlug) {
        return NextResponse.json(
          { error: "Missing file or novelSlug" },
          { status: 400 }
        );
      }
      if (!file.type.startsWith("image/")) {
        return NextResponse.json(
          { error: "Only image files are supported" },
          { status: 400 }
        );
      }
      if (file.size > MAX_UPLOAD_BYTES) {
        return NextResponse.json(
          { error: "File exceeds 10MB limit" },
          { status: 400 }
        );
      }

      const ext = file.type.split("/")[1]?.replace("jpeg", "jpg") || "png";
      const key = buildMangaMediaKey({
        novelSlug,
        kind: "character",
        identifier: entityId,
        ext,
      });
      const buffer = Buffer.from(await file.arrayBuffer());
      const uploaded = await mediaStorage.uploadImage({
        key,
        body: buffer,
        contentType: file.type,
        preferredProvider,
      });

      const sheetId = sheetIdRaw ? Number(sheetIdRaw) : NaN;
      if (Number.isInteger(sheetId) && sheetId > 0 && isDatabaseConfigured()) {
        await updateMangaCharacterSheetByIdDb({
          id: sheetId,
          novelSlug,
          referenceImageUrl: uploaded.url,
        });
      }

      return NextResponse.json({
        ok: true,
        url: uploaded.url,
        key: uploaded.key,
        provider: uploaded.provider,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Upload failed";
      return NextResponse.json({ error: message }, { status: 500 });
    }
  }

  // JSON body: live storage healthcheck (upload + delete tiny PNG)
  try {
    const body = (await req.json().catch(() => ({}))) as {
      action?: string;
      novelSlug?: string;
      preferredProvider?: string;
    };

    if (body.action !== "healthcheck") {
      return NextResponse.json({ error: "Unsupported action" }, { status: 400 });
    }

    const key = buildMangaMediaKey({
      novelSlug: body.novelSlug || "studio-healthcheck",
      kind: "test",
      identifier: "ping",
      ext: "png",
    });

    const uploaded = await mediaStorage.uploadImage({
      key,
      body: Buffer.from(TINY_PNG_BASE64, "base64"),
      contentType: "image/png",
      preferredProvider: normalizeStoragePreference(body.preferredProvider),
    });

    await mediaStorage.deleteImage(uploaded.url, uploaded.provider);

    return NextResponse.json({
      ok: true,
      testedProvider: uploaded.provider,
      health: mediaStorage.getHealth(),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Storage check failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

