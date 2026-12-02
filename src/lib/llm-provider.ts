// Docs check 2026-11-30:
// Z.ai API: https://docs.z.ai/api-reference/introduction
// Z.ai chat completions: https://docs.z.ai/api-reference/introduction#call-examples
// Gemini REST/keys/rate limits: https://aistudio.google.com/docs/text-generation, https://aistudio.google.com/docs/api-key, https://aistudio.google.com/docs/rate-limits
// Vercel maxDuration: https://vercel.com/docs/functions/configuring-functions/duration

export interface LlmProvider {
  generate(prompt: string, options: { signal: AbortSignal; timeoutMs: number }): Promise<string>;
}

function zaiApiBaseUrl(): string {
  return (process.env.ZAI_API_BASE_URL?.trim() || "https://api.z.ai/api/paas/v4").replace(/\/$/, "");
}

function geminiApiBaseUrl(): string {
  return (process.env.GEMINI_API_BASE_URL?.trim() || "https://generativelanguage.googleapis.com/v1beta").replace(/\/$/, "");
}

async function fetchWithRetry(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(url, { ...init, signal: controller.signal });
      if (response.status === 429 || response.status >= 500) {
        lastError = new Error(`LLM HTTP ${response.status}`);
      } else {
        return response;
      }
    } catch (error) {
      lastError = error;
    } finally {
      clearTimeout(timer);
    }
    if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 500 * 2 ** attempt));
  }
  throw lastError instanceof Error ? lastError : new Error("LLM request failed");
}

export class ZaiLlmProvider implements LlmProvider {
  private apiKey: string;
  private model: string;
  constructor(apiKey: string, model = "glm-5.3") {
    this.apiKey = apiKey;
    this.model = model;
  }

  async generate(prompt: string, options: { signal: AbortSignal; timeoutMs: number }): Promise<string> {
    void options.signal;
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
          messages: [{ role: "user", content: prompt }],
          thinking: { type: "disabled" },
          max_tokens: 8192,
          temperature: 0.7,
        }),
      },
      options.timeoutMs
    );
    if (!response.ok) throw new Error(`Z.ai HTTP ${response.status}`);
    const data = await response.json() as { choices?: Array<{ message?: { content?: string } }> };
    return data.choices?.[0]?.message?.content?.trim() ?? "";
  }
}

export class GeminiLlmProvider implements LlmProvider {
  private apiKey: string;
  private model: string;
  constructor(apiKey: string, model = "gemini-2.5-flash") {
    this.apiKey = apiKey;
    this.model = model;
  }

  async generate(prompt: string, options: { signal: AbortSignal; timeoutMs: number }): Promise<string> {
    void options.signal;
    const url = `${geminiApiBaseUrl()}/models/${encodeURIComponent(this.model)}:generateContent`;
    const response = await fetchWithRetry(
      url,
      {
        method: "POST",
        headers: {
          "x-goog-api-key": this.apiKey,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0.7, maxOutputTokens: 8192 },
        }),
      },
      options.timeoutMs
    );
    if (!response.ok) throw new Error(`Gemini HTTP ${response.status}`);
    const data = await response.json() as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
    return data.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join("").trim() ?? "";
  }
}
