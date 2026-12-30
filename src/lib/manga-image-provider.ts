import {
  getCandidatePoolKeys,
  recordAiUsageLogDb,
  recordKeyFailure,
  recordKeySuccess,
  type PoolCandidateKey,
} from "./key-pool-repo.ts";

import type { MangaColorMode } from "../types/manga.ts";

export interface MangaImageGenInput {
  prompt: string;
  aspectRatio?: string;
  colorMode?: MangaColorMode;
  referenceImageUrls?: string[];
  novelSlug?: string;
  taskType?: string;
  signal?: AbortSignal;
}

export interface MangaImageGenResult {
  buffer: Buffer;
  mimeType: string;
  model: string;
  keyLabel: string;
}

export interface MangaImageGenerator {
  generatePanelImage(input: MangaImageGenInput): Promise<MangaImageGenResult>;
}

const DEFAULT_GEMINI_IMAGE_MODELS = [
  process.env.GEMINI_IMAGE_MODEL?.trim() || "gemini-2.5-flash-image",
  "gemini-3.1-flash-lite-image",
  "gemini-3.1-flash-image",
];

function geminiApiBaseUrl(): string {
  return (
    process.env.GEMINI_API_BASE_URL?.trim() ||
    "https://generativelanguage.googleapis.com/v1beta"
  ).replace(/\/+$/, "");
}

async function fetchImageAsInlinePart(
  url: string,
  signal?: AbortSignal
): Promise<{ inlineData: { mimeType: string; data: string } } | null> {
  try {
    const res = await fetch(url, {
      signal: signal
        ? AbortSignal.any([signal, AbortSignal.timeout(10_000)])
        : AbortSignal.timeout(10_000),
    });
    if (!res.ok) return null;
    const mimeType = res.headers.get("content-type") || "image/png";
    if (!mimeType.startsWith("image/")) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > 5 * 1024 * 1024) return null;
    return {
      inlineData: {
        mimeType,
        data: buf.toString("base64"),
      },
    };
  } catch {
    return null;
  }
}

async function callGeminiImageEndpoint(params: {
  apiKey: string;
  model: string;
  prompt: string;
  referenceParts: Array<{ inlineData: { mimeType: string; data: string } }>;
  signal?: AbortSignal;
}): Promise<{ buffer: Buffer; mimeType: string; totalTokens: number }> {
  const parts: Array<Record<string, unknown>> = [
    ...params.referenceParts,
    { text: params.prompt },
  ];

  const res = await fetch(
    `${geminiApiBaseUrl()}/models/${encodeURIComponent(params.model)}:generateContent`,
    {
      method: "POST",
      headers: {
        "x-goog-api-key": params.apiKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        contents: [{ role: "user", parts }],
        generationConfig: {
          responseModalities: ["IMAGE"],
        },
      }),
      signal: params.signal
        ? AbortSignal.any([params.signal, AbortSignal.timeout(55_000)])
        : AbortSignal.timeout(55_000),
    }
  );

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    const err = new Error(
      `Gemini Image API ${res.status}: ${errText.slice(0, 240)}`
    ) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }

  const payload = (await res.json()) as {
    candidates?: Array<{
      content?: {
        parts?: Array<{
          inlineData?: { mimeType?: string; data?: string };
        }>;
      };
    }>;
    usageMetadata?: { totalTokenCount?: number };
  };

  const imagePart = payload.candidates?.[0]?.content?.parts?.find(
    (p) => p.inlineData?.data
  );
  if (!imagePart?.inlineData?.data) {
    throw new Error("Gemini Image API did not return inline image data");
  }

  return {
    buffer: Buffer.from(imagePart.inlineData.data, "base64"),
    mimeType: imagePart.inlineData.mimeType || "image/png",
    totalTokens: Number(payload.usageMetadata?.totalTokenCount ?? 0),
  };
}

export class GeminiMangaImageProvider implements MangaImageGenerator {
  async generatePanelImage(
    input: MangaImageGenInput
  ): Promise<MangaImageGenResult> {
    const referenceParts: Array<{
      inlineData: { mimeType: string; data: string };
    }> = [];
    for (const url of (input.referenceImageUrls ?? []).slice(0, 3)) {
      const part = await fetchImageAsInlinePart(url, input.signal);
      if (part) referenceParts.push(part);
    }

    const models = Array.from(new Set(DEFAULT_GEMINI_IMAGE_MODELS));
    const errors: string[] = [];

    for (const model of models) {
      const poolKeys = await getCandidatePoolKeys("gemini", model).catch(
        () => []
      );
      const envKey = process.env.GEMINI_API_KEY?.trim();

      const candidates: Array<{
        poolCandidate: PoolCandidateKey | null;
        label: string;
        apiKey: string;
      }> = poolKeys.map((k) => ({
        poolCandidate: k,
        label: k.label,
        apiKey: k.apiKey,
      }));

      if (candidates.length === 0 && envKey) {
        candidates.push({
          poolCandidate: null,
          label: "GEMINI_API_KEY",
          apiKey: envKey,
        });
      }

      for (const candidate of candidates) {
        const startedAt = Date.now();
        const taskType = input.taskType ?? "manga_panel";
        try {
          const result = await callGeminiImageEndpoint({
            apiKey: candidate.apiKey,
            model,
            prompt: input.prompt,
            referenceParts,
            signal: input.signal,
          });
          const durationMs = Date.now() - startedAt;

          if (candidate.poolCandidate) {
            await recordKeySuccess({
              candidate: candidate.poolCandidate,
              model,
              taskType,
              novelSlug: input.novelSlug,
              promptTokens: 0,
              outputTokens: result.totalTokens,
              durationMs,
            }).catch(() => {});
          } else {
            await recordAiUsageLogDb({
              keyId: null,
              keyLabel: candidate.label,
              provider: "gemini",
              model,
              taskType,
              novelSlug: input.novelSlug,
              statusCode: 200,
              promptTokens: 0,
              outputTokens: result.totalTokens,
              durationMs,
            }).catch(() => {});
          }

          return {
            buffer: result.buffer,
            mimeType: result.mimeType,
            model,
            keyLabel: candidate.label,
          };
        } catch (err) {
          const status = (err as { status?: number })?.status ?? 500;
          const message = err instanceof Error ? err.message : String(err);
          const durationMs = Date.now() - startedAt;
          errors.push(`${model}/${candidate.label}: ${message}`);
          if (candidate.poolCandidate) {
            await recordKeyFailure({
              candidate: candidate.poolCandidate,
              model,
              taskType,
              novelSlug: input.novelSlug,
              statusCode: status,
              errorMessage: message.slice(0, 240),
              isDailyQuota: status === 429,
              isInvalidKey: status === 401 || status === 403,
              durationMs,
            }).catch(() => {});
          } else {
            await recordAiUsageLogDb({
              keyId: null,
              keyLabel: candidate.label,
              provider: "gemini",
              model,
              taskType,
              novelSlug: input.novelSlug,
              statusCode: status,
              durationMs,
              errorMessage: message.slice(0, 240),
            }).catch(() => {});
          }
        }
      }
    }

    const allQuota429 =
      errors.length > 0 && errors.every((e) => e.includes("429"));
    if (allQuota429) {
      throw new Error(
        "Tất cả Gemini API key đều báo hết quota (429): Gemini Free Tier không cấp quota miễn phí cho model sinh ảnh. Hãy bật Billing (Pay-As-You-Go) trên Google AI Studio, hoặc chuyển Nguồn sinh ảnh sang Cloudflare Workers AI (Free) / Pollinations trong tab Manga Studio."
      );
    }

    throw new Error(
      errors.length > 0
        ? `Không thể sinh ảnh Manga (${errors.slice(0, 3).join(" | ")})`
        : "Chưa cấu hình GEMINI_API_KEY hoặc Key Pool cho sinh ảnh."
    );
  }
}

function dimensionsForAspectRatio(aspectRatio?: string): {
  width: number;
  height: number;
} {
  switch (aspectRatio) {
    case "16:9":
      return { width: 1024, height: 576 };
    case "9:16":
      return { width: 576, height: 1024 };
    case "1:1":
      return { width: 768, height: 768 };
    case "3:4":
    default:
      return { width: 768, height: 1024 };
  }
}

const SAFETY_REPLACEMENTS: Array<[RegExp, string]> = [
  [/\b(nude|naked|undressed|bare\s+skin|topless|lingerie|underwear|swimsuit|bikini)\b/gi, "fully clothed"],
  [/\b(sexy|seductive|sensual|provocative|revealing|cleavage|bust|chest)\b/gi, "composed"],
  [/\b(blood|bloody|bleeding|gore|gory)\b/gi, "dramatic"],
  [/\b(corpse|dead\s+body|murder|kill|killing|slaughter)\b/gi, "fallen"],
  [/\b(young\s+girl|little\s+girl|schoolgirl|teen\s+girl|child|kid)\b/gi, "female character"],
  [/\b(young\s+boy|little\s+boy|schoolboy|teen\s+boy)\b/gi, "male character"],
  [/\b(thigh|thighs|hips|waist)\b/gi, "silhouette"],
];

export function sanitizePromptForFluxSafety(prompt: string): string {
  let out = prompt;
  for (const [pattern, replacement] of SAFETY_REPLACEMENTS) {
    out = out.replace(pattern, replacement);
  }
  return out;
}

export class CloudflareWorkersAiImageProvider implements MangaImageGenerator {
  private async invokeEndpoint(params: {
    endpoint: string;
    authToken: string;
    useGateway: boolean;
    model: string;
    prompt: string;
    signal?: AbortSignal;
  }): Promise<MangaImageGenResult> {
    const res = await fetch(params.endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${params.authToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        ...(params.useGateway ? { model: params.model } : {}),
        prompt: params.prompt.slice(0, 2048),
        steps: 4,
      }),
      signal: params.signal
        ? AbortSignal.any([params.signal, AbortSignal.timeout(55_000)])
        : AbortSignal.timeout(55_000),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      if (errText.includes("4006") || errText.includes("10,000 neurons")) {
        const err = new Error(
          "Cloudflare Workers AI đã hết hạn mức 10.000 neurons miễn phí hôm nay (reset lúc 07:00 sáng giờ Việt Nam). Bạn có thể chuyển sang Pollinations.ai, Gemini Image (có Billing), hoặc dùng ComfyUI local."
        ) as Error & { status?: number; rawBody?: string };
        err.status = 429;
        err.rawBody = errText;
        throw err;
      }
      const err = new Error(
        `Cloudflare Workers AI ${res.status}: ${errText.slice(0, 240)}`
      ) as Error & { status?: number; rawBody?: string };
      err.status = res.status;
      err.rawBody = errText;
      throw err;
    }

    const contentType = res.headers.get("content-type") || "";
    if (contentType.includes("application/json")) {
      const payload = (await res.json()) as {
        result?: { image?: string };
        errors?: Array<{ message?: string }>;
      };
      const b64 = payload.result?.image;
      if (!b64) {
        throw new Error(
          payload.errors?.[0]?.message ||
            "Cloudflare Workers AI did not return image data"
        );
      }
      return {
        buffer: Buffer.from(b64, "base64"),
        mimeType: "image/png",
        model: params.model,
        keyLabel: "cloudflare-workers-ai",
      };
    }

    const buffer = Buffer.from(await res.arrayBuffer());
    return {
      buffer,
      mimeType: contentType.startsWith("image/") ? contentType : "image/png",
      model: params.model,
      keyLabel: "cloudflare-workers-ai",
    };
  }

  async generatePanelImage(
    input: MangaImageGenInput
  ): Promise<MangaImageGenResult> {
    const gatewayUrl = (process.env.CLOUDFLARE_AI_GATEWAY_URL ?? "").trim();
    const gatewaySecret = (process.env.CLOUDFLARE_AI_GATEWAY_SECRET ?? "").trim();
    const accountId = (
      process.env.CLOUDFLARE_ACCOUNT_ID ??
      process.env.R2_ACCOUNT_ID ??
      ""
    ).trim();
    const apiToken = (process.env.CLOUDFLARE_API_TOKEN ?? "").trim();

    const useGateway = Boolean(gatewayUrl && gatewaySecret);
    if (!useGateway && (!accountId || !apiToken)) {
      throw new Error(
        "Chưa cấu hình CLOUDFLARE_AI_GATEWAY_URL / CLOUDFLARE_AI_GATEWAY_SECRET hoặc CLOUDFLARE_ACCOUNT_ID / CLOUDFLARE_API_TOKEN cho Cloudflare Workers AI."
      );
    }

    const model =
      process.env.CLOUDFLARE_IMAGE_MODEL?.trim() ||
      "@cf/black-forest-labs/flux-1-schnell";

    const endpoint = useGateway
      ? gatewayUrl
      : `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/ai/run/${model}`;
    const authToken = useGateway ? gatewaySecret : apiToken;

    const sanitizedPrompt = sanitizePromptForFluxSafety(input.prompt);
    try {
      return await this.invokeEndpoint({
        endpoint,
        authToken,
        useGateway,
        model,
        prompt: sanitizedPrompt,
        signal: input.signal,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes("8007") || msg.toLowerCase().includes("nsfw")) {
        const colorLead =
          input.colorMode === "full_color"
            ? "full-color vibrant digital webtoon illustration, rich colors, cel-shaded color palette"
            : "monochrome black and white manga, crisp black ink lineart, screentone shading, no color";
        const fallbackPrompt =
          input.taskType === "manga_char_sheet"
            ? `${colorLead}, character design reference sheet with turnaround views and facial expressions, fully clothed in traditional coat, neutral plain white background, clean artwork, no text`
            : `${colorLead}, dramatic atmospheric scene, fully clothed characters, clean artwork, no text`;
        return await this.invokeEndpoint({
          endpoint,
          authToken,
          useGateway,
          model,
          prompt: fallbackPrompt,
          signal: input.signal,
        });
      }
      throw err;
    }
  }
}

export class PollinationsImageProvider implements MangaImageGenerator {
  async generatePanelImage(
    input: MangaImageGenInput
  ): Promise<MangaImageGenResult> {
    const { width, height } = dimensionsForAspectRatio(input.aspectRatio);
    const prompt = encodeURIComponent(input.prompt.slice(0, 1200));
    const seed = Math.floor(Math.random() * 1_000_000);
    const apiKey = process.env.POLLINATIONS_API_KEY?.trim();

    const url = apiKey
      ? `https://gen.pollinations.ai/image/${prompt}?model=flux&width=${width}&height=${height}&seed=${seed}&nologo=true`
      : `https://image.pollinations.ai/prompt/${prompt}?model=flux&width=${width}&height=${height}&seed=${seed}&nologo=true`;

    const res = await fetch(url, {
      headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : undefined,
      signal: input.signal
        ? AbortSignal.any([input.signal, AbortSignal.timeout(55_000)])
        : AbortSignal.timeout(55_000),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      throw new Error(
        `Pollinations API ${res.status}: ${errText.slice(0, 200)}`
      );
    }

    const mimeType = res.headers.get("content-type") || "image/jpeg";
    if (!mimeType.startsWith("image/")) {
      throw new Error("Pollinations did not return an image");
    }

    return {
      buffer: Buffer.from(await res.arrayBuffer()),
      mimeType,
      model: "pollinations-flux",
      keyLabel: apiKey ? "pollinations-key" : "pollinations-public",
    };
  }
}

export const geminiMangaImageProvider = new GeminiMangaImageProvider();
export const cloudflareWorkersAiImageProvider =
  new CloudflareWorkersAiImageProvider();
export const pollinationsImageProvider = new PollinationsImageProvider();

