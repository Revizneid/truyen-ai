// Docs check 2026-12-07:
// Z.ai API: https://docs.z.ai/api-reference/introduction
// Z.ai chat completions: https://docs.z.ai/api-reference/introduction#call-examples
// Gemini REST/keys/rate limits: https://ai.google.com/gemini-api/docs/text-generation, https://ai.google.com/gemini-api/docs/thinking
// Vercel maxDuration: https://vercel.com/docs/functions/configuring-functions/duration

import type { FactoryProvider } from "../types/novel.ts";
import {
  getActivePoolCount,
  getCandidatePoolKeys,
  recordKeyFailure,
  recordKeySuccess,
  type PoolCandidateKey,
} from "./key-pool-repo.ts";

export interface LlmGenerateOptions {
  signal: AbortSignal;
  timeoutMs: number;
  systemInstruction?: string;
  temperature?: number;
  maxOutputTokens?: number;
  thinkingBudget?: number;
  responseMimeType?: string;
}

export interface LlmProvider {
  generate(prompt: string, options: LlmGenerateOptions): Promise<string>;
  getLastUsedModel?(): string;
  getLastUsedKeyLabel?(): string;
}

export interface CloudProviderStatus {
  geminiConfigured: boolean;
  zaiApiConfigured: boolean;
  geminiModel: string;
  geminiUtilityModel: string;
  zaiModel: string;
  geminiKeyCount: number;
  geminiActiveKeyCount: number;
}

export class LlmProviderError extends Error {
  readonly status?: number;
  readonly retryable: boolean;

  constructor(message: string, options?: { status?: number; retryable?: boolean }) {
    super(message);
    this.name = "LlmProviderError";
    this.status = options?.status;
    this.retryable = options?.retryable ?? false;
  }
}

function zaiApiBaseUrl(): string {
  return (process.env.ZAI_API_BASE_URL?.trim() || "https://api.z.ai/api/paas/v4").replace(/\/$/, "");
}

function geminiApiBaseUrl(): string {
  return (process.env.GEMINI_API_BASE_URL?.trim() || "https://generativelanguage.googleapis.com/v1beta").replace(/\/$/, "");
}

export function getDefaultGeminiModel(): string {
  return process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite";
}

export function getUtilityGeminiModel(): string {
  return process.env.GEMINI_UTILITY_MODEL?.trim() || "gemini-3.5-flash-lite";
}

const GEMINI_FALLBACK_MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-3.5-flash",
  "gemini-3.6-flash",
] as const;

export function getDefaultZaiModel(): string {
  return process.env.ZAI_MODEL?.trim() || "glm-5.3";
}

export function getCloudProviderStatus(): CloudProviderStatus {
  return {
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim() || process.env.GEMINI_API_KEYS?.trim()),
    zaiApiConfigured: Boolean(process.env.ZAI_API_KEY?.trim()),
    geminiModel: getDefaultGeminiModel(),
    geminiUtilityModel: getUtilityGeminiModel(),
    zaiModel: getDefaultZaiModel(),
    geminiKeyCount: 0,
    geminiActiveKeyCount: 0,
  };
}

export async function getCloudProviderStatusAsync(): Promise<CloudProviderStatus> {
  const poolStats = await getActivePoolCount("gemini").catch(() => ({
    totalKeys: 0,
    activeKeys: 0,
  }));
  const envConfigured = Boolean(
    process.env.GEMINI_API_KEY?.trim() || process.env.GEMINI_API_KEYS?.trim()
  );
  return {
    geminiConfigured: poolStats.activeKeys > 0 || envConfigured,
    zaiApiConfigured: Boolean(process.env.ZAI_API_KEY?.trim()),
    geminiModel: getDefaultGeminiModel(),
    geminiUtilityModel: getUtilityGeminiModel(),
    zaiModel: getDefaultZaiModel(),
    geminiKeyCount: poolStats.totalKeys,
    geminiActiveKeyCount: poolStats.activeKeys,
  };
}

export function resolveCloudProvider(
  provider: FactoryProvider,
  options?: { role?: "writer" | "utility" }
): LlmProvider | null {
  if (provider === "gemini") {
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    const model =
      options?.role === "utility" ? getUtilityGeminiModel() : getDefaultGeminiModel();
    return apiKey ? new GeminiLlmProvider(apiKey, model) : null;
  }
  if (provider === "zai-api") {
    const apiKey = process.env.ZAI_API_KEY?.trim();
    return apiKey ? new ZaiLlmProvider(apiKey) : null;
  }
  return null;
}

export async function resolveCloudProviderWithPool(
  provider: FactoryProvider,
  options?: {
    role?: "writer" | "utility";
    taskType?: string;
    novelSlug?: string;
    jobId?: number;
  }
): Promise<LlmProvider | null> {
  if (provider === "gemini") {
    const model =
      options?.role === "utility" ? getUtilityGeminiModel() : getDefaultGeminiModel();
    const candidates = await getCandidatePoolKeys("gemini", model).catch(() => []);
    if (candidates.length === 0) {
      // Check if any model in fallback chain has keys before returning null.
      for (const fallback of GEMINI_FALLBACK_MODELS) {
        const alt = await getCandidatePoolKeys("gemini", fallback).catch(() => []);
        if (alt.length > 0) {
          return new KeyPoolGeminiProvider({
            model,
            taskType: options?.taskType ?? options?.role ?? "writer",
            novelSlug: options?.novelSlug,
            jobId: options?.jobId,
          });
        }
      }
      return resolveCloudProvider("gemini", { role: options?.role });
    }
    return new KeyPoolGeminiProvider({
      model,
      taskType: options?.taskType ?? options?.role ?? "writer",
      novelSlug: options?.novelSlug,
      jobId: options?.jobId,
    });
  }
  return resolveCloudProvider(provider, options);
}

async function fetchWithRetry(
  url: string,
  init: RequestInit,
  options: { signal?: AbortSignal; timeoutMs: number }
): Promise<Response> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (options.signal?.aborted) {
      throw new LlmProviderError("LLM request aborted", { retryable: false });
    }
    const timeoutController = new AbortController();
    const timer = setTimeout(() => timeoutController.abort(), options.timeoutMs);
    const combinedSignal = options.signal
      ? AbortSignal.any([options.signal, timeoutController.signal])
      : timeoutController.signal;

    try {
      const response = await fetch(url, { ...init, signal: combinedSignal });
      if (response.status === 429) {
        const bodySample = await response.clone().text().catch(() => "");
        const isDailyQuota = /free_tier_requests|per day|limit:\s*0|retry in \d+[hm]/i.test(
          bodySample
        );
        if (isDailyQuota || attempt >= 2) {
          return response;
        }
        lastError = new LlmProviderError(`LLM HTTP 429`, {
          status: 429,
          retryable: true,
        });
      } else if (response.status >= 500 && attempt < 2) {
        lastError = new LlmProviderError(`LLM HTTP ${response.status}`, {
          status: response.status,
          retryable: true,
        });
      } else {
        return response;
      }
    } catch (error) {
      if (options.signal?.aborted) {
        throw new LlmProviderError("LLM request aborted", { retryable: false });
      }
      lastError = error;
    } finally {
      clearTimeout(timer);
    }

    if (attempt < 2) {
      await new Promise((resolve) => setTimeout(resolve, 500 * 2 ** attempt));
    }
  }
  throw lastError instanceof Error ? lastError : new Error("LLM request failed");
}

async function readErrorDetail(response: Response): Promise<string> {
  try {
    const payload = (await response.json()) as {
      error?: { message?: string } | string;
      message?: string;
    };
    if (typeof payload?.error === "string") return payload.error;
    if (payload?.error?.message) return payload.error.message;
    if (payload?.message) return payload.message;
  } catch {
    // Ignore non-JSON error bodies.
  }
  return "";
}

export class ZaiLlmProvider implements LlmProvider {
  private apiKey: string;
  private model: string;

  constructor(apiKey: string, model = getDefaultZaiModel()) {
    this.apiKey = apiKey;
    this.model = model;
  }

  getLastUsedModel(): string {
    return this.model;
  }

  async generate(prompt: string, options: LlmGenerateOptions): Promise<string> {
    const messages: Array<{ role: "system" | "user"; content: string }> = [];
    if (options.systemInstruction?.trim()) {
      messages.push({ role: "system", content: options.systemInstruction.trim() });
    }
    messages.push({ role: "user", content: prompt });

    const response = await fetchWithRetry(
      `${zaiApiBaseUrl()}/chat/completions`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: this.model,
          messages,
          thinking: { type: "disabled" },
          max_tokens: options.maxOutputTokens ?? 8192,
          temperature: options.temperature ?? 0.7,
        }),
      },
      { signal: options.signal, timeoutMs: options.timeoutMs }
    );

    if (!response.ok) {
      const detail = await readErrorDetail(response);
      throw new LlmProviderError(
        detail ? `Z.ai HTTP ${response.status}: ${detail}` : `Z.ai HTTP ${response.status}`,
        { status: response.status, retryable: response.status === 429 || response.status >= 500 }
      );
    }

    const data = (await response.json()) as {
      choices?: Array<{ message?: { content?: string }; finish_reason?: string }>;
    };
    return data.choices?.[0]?.message?.content?.trim() ?? "";
  }
}

export class GeminiLlmProvider implements LlmProvider {
  private apiKey: string;
  private model: string;
  private lastModel: string;
  private lastPromptTokens = 0;
  private lastOutputTokens = 0;

  constructor(apiKey: string, model = getDefaultGeminiModel()) {
    this.apiKey = apiKey;
    this.model = model;
    this.lastModel = model;
  }

  getLastUsedModel(): string {
    return this.lastModel;
  }

  getLastTokenUsage(): { promptTokens: number; outputTokens: number } {
    return {
      promptTokens: this.lastPromptTokens,
      outputTokens: this.lastOutputTokens,
    };
  }

  async generateSingleModel(
    model: string,
    prompt: string,
    options: LlmGenerateOptions
  ): Promise<string> {
    return this.generateWithModel(model, prompt, options);
  }

  private async generateWithModel(
    model: string,
    prompt: string,
    options: LlmGenerateOptions,
    disableThinkingConfig = false
  ): Promise<string> {
    const url = `${geminiApiBaseUrl()}/models/${encodeURIComponent(model)}:generateContent`;
    const generationConfig: Record<string, unknown> = {
      temperature: options.temperature ?? 0.7,
      maxOutputTokens: options.maxOutputTokens ?? 16384,
    };

    if (options.responseMimeType) {
      generationConfig.responseMimeType = options.responseMimeType;
    }

    const supportsThinkingBudget =
      !disableThinkingConfig &&
      !model.includes("lite") &&
      (model.startsWith("gemini-2.5") ||
        (model.startsWith("gemini-3.5") && options.thinkingBudget !== undefined));

    if (supportsThinkingBudget) {
      generationConfig.thinkingConfig = {
        thinkingBudget: options.thinkingBudget ?? 2048,
      };
    }

    const body: Record<string, unknown> = {
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig,
    };

    if (options.systemInstruction?.trim()) {
      body.systemInstruction = {
        parts: [{ text: options.systemInstruction.trim() }],
      };
    }

    const response = await fetchWithRetry(
      url,
      {
        method: "POST",
        headers: {
          "x-goog-api-key": this.apiKey,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      },
      { signal: options.signal, timeoutMs: options.timeoutMs }
    );

    if (!response.ok) {
      const detail = await readErrorDetail(response);
      if (response.status === 400 && supportsThinkingBudget) {
        return this.generateWithModel(model, prompt, options, true);
      }
      throw new LlmProviderError(
        detail ? `Gemini HTTP ${response.status}: ${detail}` : `Gemini HTTP ${response.status}`,
        { status: response.status, retryable: response.status === 429 || response.status >= 500 }
      );
    }

    const data = (await response.json()) as {
      promptFeedback?: { blockReason?: string };
      usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
      candidates?: Array<{
        finishReason?: string;
        content?: { parts?: Array<{ text?: string; thought?: boolean }> };
      }>;
    };

    this.lastPromptTokens = Number(data.usageMetadata?.promptTokenCount) || 0;
    this.lastOutputTokens = Number(data.usageMetadata?.candidatesTokenCount) || 0;

    if (data.promptFeedback?.blockReason) {
      throw new LlmProviderError(`Gemini blocked prompt: ${data.promptFeedback.blockReason}`, {
        retryable: false,
      });
    }

    const candidate = data.candidates?.[0];
    if (
      candidate?.finishReason &&
      ["SAFETY", "PROHIBITED_CONTENT", "RECITATION", "SPII", "BLOCKLIST"].includes(
        candidate.finishReason
      )
    ) {
      throw new LlmProviderError(`Gemini stopped response: ${candidate.finishReason}`, {
        retryable: false,
      });
    }

    if (
      candidate?.finishReason === "MAX_TOKENS" &&
      options.responseMimeType === "application/json"
    ) {
      throw new LlmProviderError("Gemini truncated JSON output (MAX_TOKENS)", {
        status: 502,
        retryable: true,
      });
    }

    return (
      candidate?.content?.parts
        ?.filter((part) => !part.thought)
        .map((part) => part.text ?? "")
        .join("")
        .trim() ?? ""
    );
  }

  async generate(prompt: string, options: LlmGenerateOptions): Promise<string> {
    const candidates = [
      this.model,
      ...GEMINI_FALLBACK_MODELS.filter((candidate) => candidate !== this.model),
    ];

    let lastError: unknown;
    for (let i = 0; i < candidates.length; i++) {
      const candidateModel = candidates[i];
      try {
        const text = await this.generateWithModel(candidateModel, prompt, options);
        this.lastModel = candidateModel;
        return text;
      } catch (error) {
        lastError = error;
        const status = error instanceof LlmProviderError ? error.status : undefined;
        const canFallback =
          (status === 404 || status === 503 || status === 429) &&
          i < candidates.length - 1;
        if (!canFallback) {
          throw error;
        }
      }
    }

    throw lastError instanceof Error ? lastError : new Error("Gemini generation failed");
  }
}

export function isGeminiDailyQuotaError(message: string): boolean {
  return /free_tier_requests|per day|limit:\s*0|retry in \d+[hm]/i.test(message);
}

export interface KeyPoolRouterDeps {
  getCandidates?: (
    provider: "gemini" | "zai-api",
    model: string
  ) => Promise<PoolCandidateKey[]>;
  onSuccess?: typeof recordKeySuccess;
  onFailure?: typeof recordKeyFailure;
}

export class KeyPoolGeminiProvider implements LlmProvider {
  private model: string;
  private taskType: string;
  private novelSlug?: string;
  private jobId?: number;
  private lastModel: string;
  private lastKeyLabel = "";
  private deps: KeyPoolRouterDeps;

  constructor(
    options?: {
      model?: string;
      taskType?: string;
      novelSlug?: string;
      jobId?: number;
    },
    deps?: KeyPoolRouterDeps
  ) {
    this.model = options?.model || getDefaultGeminiModel();
    this.taskType = options?.taskType || "writer";
    this.novelSlug = options?.novelSlug;
    this.jobId = options?.jobId;
    this.lastModel = this.model;
    this.deps = deps ?? {};
  }

  getLastUsedModel(): string {
    return this.lastModel;
  }

  getLastUsedKeyLabel(): string {
    return this.lastKeyLabel;
  }

  async generate(prompt: string, options: LlmGenerateOptions): Promise<string> {
    const getCandidates = this.deps.getCandidates ?? getCandidatePoolKeys;
    const onSuccess = this.deps.onSuccess ?? recordKeySuccess;
    const onFailure = this.deps.onFailure ?? recordKeyFailure;

    const candidateModels = [
      this.model,
      ...GEMINI_FALLBACK_MODELS.filter((candidate) => candidate !== this.model),
    ];

    let lastError: unknown;
    let triedAnyKey = false;

    for (let mIdx = 0; mIdx < candidateModels.length; mIdx++) {
      const targetModel = candidateModels[mIdx];
      const keys = await getCandidates("gemini", targetModel);
      if (keys.length === 0) continue;

      for (let kIdx = 0; kIdx < keys.length; kIdx++) {
        const candidate = keys[kIdx];
        triedAnyKey = true;
        const startedAt = Date.now();
        const client = new GeminiLlmProvider(candidate.apiKey, targetModel);

        try {
          const text = await client.generateSingleModel(targetModel, prompt, options);
          const usage = client.getLastTokenUsage();
          await onSuccess({
            candidate,
            model: targetModel,
            taskType: this.taskType,
            novelSlug: this.novelSlug,
            jobId: this.jobId,
            promptTokens: usage.promptTokens,
            outputTokens: usage.outputTokens,
            durationMs: Date.now() - startedAt,
          }).catch(() => {});

          this.lastModel = targetModel;
          this.lastKeyLabel = candidate.label;
          return text;
        } catch (error) {
          lastError = error;
          const message = error instanceof Error ? error.message : String(error);
          const status = error instanceof LlmProviderError ? error.status : undefined;
          const isDailyQuota = status === 429 && isGeminiDailyQuotaError(message);
          const isInvalidKey = status === 401 || status === 403 || /api key not valid/i.test(message);

          await onFailure({
            candidate,
            model: targetModel,
            taskType: this.taskType,
            novelSlug: this.novelSlug,
            jobId: this.jobId,
            statusCode: status ?? 500,
            errorMessage: message,
            isDailyQuota,
            isInvalidKey,
            durationMs: Date.now() - startedAt,
          }).catch(() => {});

          const canRotate =
            status === 429 || status === 404 || status === 503 || isInvalidKey;
          if (!canRotate) {
            throw error;
          }
        }
      }
    }

    if (!triedAnyKey) {
      throw new LlmProviderError(
        "Không có Gemini API key nào khả dụng trong Pool hoặc đã hết hạn mức hôm nay.",
        { status: 429, retryable: false }
      );
    }

    throw lastError instanceof Error ? lastError : new Error("Gemini Key Pool generation failed");
  }
}
