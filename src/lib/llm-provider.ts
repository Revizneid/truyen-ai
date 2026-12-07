// Docs check 2026-12-07:
// Z.ai API: https://docs.z.ai/api-reference/introduction
// Z.ai chat completions: https://docs.z.ai/api-reference/introduction#call-examples
// Gemini REST/keys/rate limits: https://ai.google.com/gemini-api/docs/text-generation, https://ai.google.com/gemini-api/docs/thinking
// Vercel maxDuration: https://vercel.com/docs/functions/configuring-functions/duration

import type { FactoryProvider } from "../types/novel.ts";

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
}

export interface CloudProviderStatus {
  geminiConfigured: boolean;
  zaiApiConfigured: boolean;
  geminiModel: string;
  zaiModel: string;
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
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
    zaiApiConfigured: Boolean(process.env.ZAI_API_KEY?.trim()),
    geminiModel: getDefaultGeminiModel(),
    zaiModel: getDefaultZaiModel(),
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

  constructor(apiKey: string, model = getDefaultGeminiModel()) {
    this.apiKey = apiKey;
    this.model = model;
    this.lastModel = model;
  }

  getLastUsedModel(): string {
    return this.lastModel;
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
      candidates?: Array<{
        finishReason?: string;
        content?: { parts?: Array<{ text?: string; thought?: boolean }> };
      }>;
    };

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
