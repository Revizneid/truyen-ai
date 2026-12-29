import { del, put } from "@vercel/blob";
import {
  DeleteObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import type {
  MediaStorageBackend,
  MediaStorageHealth,
  MediaStoragePreference,
} from "../types/manga.ts";

export interface MediaUploadInput {
  key: string;
  body: Buffer | Uint8Array;
  contentType: string;
  preferredProvider?: MediaStoragePreference;
}

export interface MediaUploadResult {
  url: string;
  key: string;
  provider: MediaStorageBackend;
}

export interface MediaStorageDrivers {
  uploadVercelBlob: (
    key: string,
    body: Buffer | Uint8Array,
    contentType: string
  ) => Promise<{ url: string; key: string }>;
  deleteVercelBlob: (url: string) => Promise<void>;
  uploadR2: (
    key: string,
    body: Buffer | Uint8Array,
    contentType: string
  ) => Promise<{ url: string; key: string }>;
  deleteR2: (keyOrUrl: string) => Promise<void>;
}

export interface MediaStorageEnv {
  [key: string]: string | undefined;
  MEDIA_STORAGE_PROVIDER?: string;
  MEDIA_STORAGE_FALLBACK?: string;
  BLOB_READ_WRITE_TOKEN?: string;
  R2_ACCOUNT_ID?: string;
  CLOUDFLARE_ACCOUNT_ID?: string;
  R2_ACCESS_KEY_ID?: string;
  R2_SECRET_ACCESS_KEY?: string;
  R2_BUCKET_NAME?: string;
  R2_PUBLIC_URL?: string;
}

export function sanitizeMediaKey(rawKey: string): string {
  const cleaned = rawKey
    .replaceAll("\\", "/")
    .replace(/^\/+/, "")
    .replace(/\.\.+/g, ".")
    .replace(/[^a-zA-Z0-9/_\-.]/g, "-")
    .replace(/\/+/g, "/");
  if (!cleaned || cleaned === ".") {
    throw new Error("Invalid media storage key");
  }
  return cleaned;
}

export function buildMangaMediaKey(params: {
  novelSlug: string;
  kind: "character" | "panel" | "test";
  identifier: string;
  ext?: string;
}): string {
  const slug = sanitizeMediaKey(params.novelSlug).replaceAll("/", "-");
  const id = sanitizeMediaKey(params.identifier).replaceAll("/", "-");
  const ext = (params.ext ?? "png").replace(/[^a-zA-Z0-9]/g, "") || "png";
  const stamp = Date.now().toString(36);
  if (params.kind === "character") {
    return `manga/${slug}/characters/${id}-${stamp}.${ext}`;
  }
  if (params.kind === "test") {
    return `manga/${slug}/healthcheck/${id}-${stamp}.${ext}`;
  }
  return `manga/${slug}/panels/${id}-${stamp}.${ext}`;
}

export function getR2ConfigFromEnv(env: MediaStorageEnv = process.env) {
  const accountId = (env.R2_ACCOUNT_ID ?? env.CLOUDFLARE_ACCOUNT_ID ?? "").trim();
  const accessKeyId = (env.R2_ACCESS_KEY_ID ?? "").trim();
  const secretAccessKey = (env.R2_SECRET_ACCESS_KEY ?? "").trim();
  const bucketName = (env.R2_BUCKET_NAME ?? "").trim();
  const publicUrl = (env.R2_PUBLIC_URL ?? "").trim().replace(/\/+$/, "");

  const missing: string[] = [];
  if (!accountId) missing.push("R2_ACCOUNT_ID");
  if (!accessKeyId) missing.push("R2_ACCESS_KEY_ID");
  if (!secretAccessKey) missing.push("R2_SECRET_ACCESS_KEY");
  if (!bucketName) missing.push("R2_BUCKET_NAME");
  if (!publicUrl) missing.push("R2_PUBLIC_URL");

  return {
    configured: missing.length === 0,
    missing,
    accountId,
    accessKeyId,
    secretAccessKey,
    bucketName,
    publicUrl,
  };
}

export function normalizeStoragePreference(
  raw?: string | null
): MediaStoragePreference {
  if (raw === "vercel-blob" || raw === "cloudflare-r2") return raw;
  return "auto";
}

export function getMediaStorageHealth(
  env: MediaStorageEnv = process.env
): MediaStorageHealth {
  const vercelBlobConfigured = Boolean(env.BLOB_READ_WRITE_TOKEN?.trim());
  const r2 = getR2ConfigFromEnv(env);
  const configuredPreference = normalizeStoragePreference(
    env.MEDIA_STORAGE_PROVIDER?.trim()
  );

  let activeDefault: MediaStorageBackend | "none" = "none";
  if (configuredPreference === "vercel-blob" && vercelBlobConfigured) {
    activeDefault = "vercel-blob";
  } else if (configuredPreference === "cloudflare-r2" && r2.configured) {
    activeDefault = "cloudflare-r2";
  } else if (configuredPreference === "auto") {
    // Priority: Vercel Blob first, then Cloudflare R2
    if (vercelBlobConfigured) activeDefault = "vercel-blob";
    else if (r2.configured) activeDefault = "cloudflare-r2";
  }

  const rawFallback = env.MEDIA_STORAGE_FALLBACK?.trim();
  let fallbackBackend: MediaStorageBackend | "none" = "none";
  if (rawFallback === "cloudflare-r2" && r2.configured) {
    fallbackBackend = "cloudflare-r2";
  } else if (rawFallback === "vercel-blob" && vercelBlobConfigured) {
    fallbackBackend = "vercel-blob";
  } else if (!rawFallback && activeDefault === "vercel-blob" && r2.configured) {
    fallbackBackend = "cloudflare-r2";
  } else if (!rawFallback && activeDefault === "cloudflare-r2" && vercelBlobConfigured) {
    fallbackBackend = "vercel-blob";
  }

  return {
    activeDefault,
    configuredPreference,
    fallbackBackend,
    vercelBlobConfigured,
    r2Configured: r2.configured,
    r2MissingVars: r2.missing,
  };
}

export function resolveStorageOrder(
  preferredProvider: MediaStoragePreference | undefined,
  env: MediaStorageEnv = process.env
): MediaStorageBackend[] {
  const health = getMediaStorageHealth(env);
  const pref = preferredProvider ?? health.configuredPreference;
  const order: MediaStorageBackend[] = [];

  const pushIfAvailable = (backend: MediaStorageBackend) => {
    if (backend === "vercel-blob" && !health.vercelBlobConfigured) return;
    if (backend === "cloudflare-r2" && !health.r2Configured) return;
    if (!order.includes(backend)) order.push(backend);
  };

  const disableFallback = env.MEDIA_STORAGE_FALLBACK?.trim() === "none";

  if (pref === "vercel-blob") {
    pushIfAvailable("vercel-blob");
    if (!disableFallback) pushIfAvailable("cloudflare-r2");
  } else if (pref === "cloudflare-r2") {
    pushIfAvailable("cloudflare-r2");
    if (!disableFallback) pushIfAvailable("vercel-blob");
  } else {
    // auto: Vercel Blob prioritized, Cloudflare R2 parallel fallback
    pushIfAvailable("vercel-blob");
    if (!disableFallback) pushIfAvailable("cloudflare-r2");
  }

  return order;
}

function createDefaultDrivers(env: MediaStorageEnv = process.env): MediaStorageDrivers {
  const getS3 = () => {
    const r2 = getR2ConfigFromEnv(env);
    if (!r2.configured) {
      throw new Error(`Cloudflare R2 is not configured (missing: ${r2.missing.join(", ")})`);
    }
    const client = new S3Client({
      region: "auto",
      endpoint: `https://${r2.accountId}.r2.cloudflarestorage.com`,
      credentials: {
        accessKeyId: r2.accessKeyId,
        secretAccessKey: r2.secretAccessKey,
      },
    });
    return { client, r2 };
  };

  return {
    uploadVercelBlob: async (key, body, contentType) => {
      const token = env.BLOB_READ_WRITE_TOKEN?.trim();
      if (!token) {
        throw new Error("BLOB_READ_WRITE_TOKEN is not configured");
      }
      const blob = await put(key, Buffer.from(body), {
        access: "public",
        contentType,
        token,
        addRandomSuffix: false,
      });
      return { url: blob.url, key: blob.pathname || key };
    },
    deleteVercelBlob: async (url) => {
      const token = env.BLOB_READ_WRITE_TOKEN?.trim();
      if (!token) {
        throw new Error("BLOB_READ_WRITE_TOKEN is not configured");
      }
      await del(url, { token });
    },
    uploadR2: async (key, body, contentType) => {
      const { client, r2 } = getS3();
      await client.send(
        new PutObjectCommand({
          Bucket: r2.bucketName,
          Key: key,
          Body: Buffer.from(body),
          ContentType: contentType,
        })
      );
      return { url: `${r2.publicUrl}/${key}`, key };
    },
    deleteR2: async (keyOrUrl) => {
      const { client, r2 } = getS3();
      let key = keyOrUrl;
      if (keyOrUrl.startsWith(r2.publicUrl)) {
        key = keyOrUrl.slice(r2.publicUrl.length).replace(/^\/+/, "");
      }
      await client.send(
        new DeleteObjectCommand({
          Bucket: r2.bucketName,
          Key: sanitizeMediaKey(key),
        })
      );
    },
  };
}

export function createMediaStorageService(
  env: MediaStorageEnv = process.env,
  drivers?: MediaStorageDrivers
) {
  const activeDrivers = drivers ?? createDefaultDrivers(env);

  return {
    getHealth: () => getMediaStorageHealth(env),

    uploadImage: async (input: MediaUploadInput): Promise<MediaUploadResult> => {
      const safeKey = sanitizeMediaKey(input.key);
      const order = resolveStorageOrder(input.preferredProvider, env);
      if (order.length === 0) {
        throw new Error(
          "No media storage backend configured. Set BLOB_READ_WRITE_TOKEN (Vercel Blob) or R2_* environment variables."
        );
      }

      const errors: string[] = [];
      for (const backend of order) {
        try {
          if (backend === "vercel-blob") {
            const res = await activeDrivers.uploadVercelBlob(
              safeKey,
              input.body,
              input.contentType
            );
            return { url: res.url, key: res.key, provider: "vercel-blob" };
          }
          const res = await activeDrivers.uploadR2(
            safeKey,
            input.body,
            input.contentType
          );
          return { url: res.url, key: res.key, provider: "cloudflare-r2" };
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          errors.push(`${backend}: ${message}`);
        }
      }

      throw new Error(`All media storage uploads failed (${errors.join(" | ")})`);
    },

    deleteImage: async (
      urlOrKey: string,
      provider?: MediaStorageBackend
    ): Promise<void> => {
      if (!urlOrKey?.trim()) return;
      const inferred: MediaStorageBackend =
        provider ??
        (urlOrKey.includes(".public.blob.vercel-storage.com")
          ? "vercel-blob"
          : "cloudflare-r2");

      if (inferred === "vercel-blob") {
        await activeDrivers.deleteVercelBlob(urlOrKey);
      } else {
        await activeDrivers.deleteR2(urlOrKey);
      }
    },
  };
}

export const mediaStorage = createMediaStorageService();
