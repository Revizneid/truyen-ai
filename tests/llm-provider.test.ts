import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import {
  GeminiLlmProvider,
  getCloudProviderStatus,
  getDefaultGeminiModel,
  KeyPoolGeminiProvider,
  ZaiLlmProvider,
} from "../src/lib/llm-provider.ts";

async function withServer(handler: Parameters<typeof createServer>[0], run: (baseUrl: string) => Promise<void>) {
  const server: Server = createServer(handler);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  try {
    await run(`http://127.0.0.1:${address.port}`);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
}

describe("cloud LLM providers", () => {
  it("parses Z.ai OpenAI-compatible response", async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async (_url, init) => {
      const headers = init?.headers as Record<string, string>;
      assert.equal(headers.Authorization, "Bearer test-key");
      return new Response(JSON.stringify({ choices: [{ message: { content: "Nội dung Z.ai" } }] }), { status: 200 });
    };
    try {
      const provider = new ZaiLlmProvider("test-key");
      const text = await provider.generate("prompt", { signal: new AbortController().signal, timeoutMs: 1000 });
      assert.equal(text, "Nội dung Z.ai");
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("parses Gemini generateContent response", async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async (_url, init) => {
      const headers = init?.headers as Record<string, string>;
      assert.equal(headers["x-goog-api-key"], "test-key");
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "Nội dung Gemini" }] } }] }), { status: 200 });
    };
    try {
      const provider = new GeminiLlmProvider("test-key");
      const text = await provider.generate("prompt", { signal: new AbortController().signal, timeoutMs: 1000 });
      assert.equal(text, "Nội dung Gemini");
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("calls Z.ai through a local fake HTTP provider", async () => {
    const previous = process.env.ZAI_API_BASE_URL;
    await withServer((req, res) => {
      assert.equal(req.method, "POST");
      assert.equal(req.url, "/chat/completions");
      assert.equal(req.headers.authorization, "Bearer fake-key");
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ choices: [{ message: { content: "# Chương 1: Giả lập\n\nNội dung do provider giả sinh ra." } }] }));
    }, async (baseUrl) => {
      process.env.ZAI_API_BASE_URL = baseUrl;
      const provider = new ZaiLlmProvider("fake-key");
      const text = await provider.generate("prompt", { signal: new AbortController().signal, timeoutMs: 2000 });
      assert.match(text, /Chương 1/);
    });
    if (previous === undefined) delete process.env.ZAI_API_BASE_URL;
    else process.env.ZAI_API_BASE_URL = previous;
  });

  it("returns authentication errors without retrying", async () => {
    let calls = 0;
    await withServer((_req, res) => {
      calls += 1;
      res.writeHead(401, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: { message: "invalid api key" } }));
    }, async (baseUrl) => {
      process.env.ZAI_API_BASE_URL = baseUrl;
      const provider = new ZaiLlmProvider("bad-key");
      await assert.rejects(
        provider.generate("prompt", { signal: new AbortController().signal, timeoutMs: 2000 }),
        /Z.ai HTTP 401/
      );
      assert.equal(calls, 1);
      delete process.env.ZAI_API_BASE_URL;
    });
  });

  it("sends systemInstruction, thinkingConfig, and skips thought parts for Gemini", async () => {
    const originalFetch = globalThis.fetch;
    let capturedUrl = "";
    let capturedBody: Record<string, unknown> = {};
    globalThis.fetch = async (url, init) => {
      capturedUrl = String(url);
      capturedBody = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      return new Response(
        JSON.stringify({
          candidates: [
            {
              finishReason: "STOP",
              content: {
                parts: [
                  { text: "suy nghĩ nội bộ", thought: true },
                  { text: "# Chương 21: Ánh sáng\n\nNội dung chính." },
                ],
              },
            },
          ],
        }),
        { status: 200 }
      );
    };
    try {
      const provider = new GeminiLlmProvider("gem-key", "gemini-2.5-flash");
      const text = await provider.generate("Viết chương 21", {
        signal: new AbortController().signal,
        timeoutMs: 2000,
        systemInstruction: "Viết mạch lạc",
        thinkingBudget: 1024,
        maxOutputTokens: 12000,
      });
      assert.match(capturedUrl, /models\/gemini-2\.5-flash:generateContent$/);
      assert.deepEqual(capturedBody.systemInstruction, { parts: [{ text: "Viết mạch lạc" }] });
      assert.deepEqual(
        (capturedBody.generationConfig as Record<string, unknown>).thinkingConfig,
        { thinkingBudget: 1024 }
      );
      assert.equal(text, "# Chương 21: Ánh sáng\n\nNội dung chính.");
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("surfaces Gemini safety blocks and HTTP error messages cleanly", async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ candidates: [{ finishReason: "SAFETY" }] }), { status: 200 });
    try {
      const provider = new GeminiLlmProvider("gem-key");
      await assert.rejects(
        provider.generate("prompt", { signal: new AbortController().signal, timeoutMs: 1000 }),
        /SAFETY/
      );

      globalThis.fetch = async () =>
        new Response(JSON.stringify({ error: { message: "API key not valid" } }), { status: 400 });
      await assert.rejects(
        provider.generate("prompt", { signal: new AbortController().signal, timeoutMs: 1000 }),
        /Gemini HTTP 400: API key not valid/
      );
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("reports cloud provider configuration status without leaking secrets", () => {
    const prevGem = process.env.GEMINI_API_KEY;
    const prevModel = process.env.GEMINI_MODEL;
    process.env.GEMINI_API_KEY = "super-secret-value";
    process.env.GEMINI_MODEL = "gemini-2.5-pro";
    try {
      const status = getCloudProviderStatus();
      assert.equal(status.geminiConfigured, true);
      assert.equal(status.geminiModel, "gemini-2.5-pro");
      assert.equal(JSON.stringify(status).includes("super-secret-value"), false);
    } finally {
      if (prevGem === undefined) delete process.env.GEMINI_API_KEY;
      else process.env.GEMINI_API_KEY = prevGem;
      if (prevModel === undefined) delete process.env.GEMINI_MODEL;
      else process.env.GEMINI_MODEL = prevModel;
    }
  });

  it("falls back automatically from retired 404 Gemini model to gemini-3.5-flash", async () => {
    const originalFetch = globalThis.fetch;
    const calledModels: string[] = [];
    globalThis.fetch = async (url) => {
      const target = String(url);
      calledModels.push(target);
      if (target.includes("gemini-2.5-flash")) {
        return new Response(
          JSON.stringify({ error: { code: 404, message: "model not found" } }),
          { status: 404 }
        );
      }
      return new Response(
        JSON.stringify({
          candidates: [{ finishReason: "STOP", content: { parts: [{ text: "Nội dung fallback OK" }] } }],
        }),
        { status: 200 }
      );
    };
    try {
      const provider = new GeminiLlmProvider("gem-key", "gemini-2.5-flash");
      const text = await provider.generate("Viết chương", {
        signal: new AbortController().signal,
        timeoutMs: 2000,
      });
      assert.equal(text, "Nội dung fallback OK");
      assert.equal(calledModels.length, 2);
      assert.match(calledModels[0], /gemini-2\.5-flash/);
      assert.match(calledModels[1], /gemini-3\.5-flash/);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("retries without thinkingConfig on HTTP 400 and rejects truncated JSON on MAX_TOKENS", async () => {
    const originalFetch = globalThis.fetch;
    let attemptCount = 0;
    globalThis.fetch = async (_url, init) => {
      attemptCount += 1;
      const body = JSON.parse(String(init?.body ?? "{}")) as {
        generationConfig?: { thinkingConfig?: unknown };
      };
      if (attemptCount === 1) {
        assert.ok(body.generationConfig?.thinkingConfig !== undefined);
        return new Response(JSON.stringify({ error: { message: "invalid thinkingConfig" } }), {
          status: 400,
        });
      }
      assert.equal(body.generationConfig?.thinkingConfig, undefined);
      return new Response(
        JSON.stringify({
          candidates: [{ finishReason: "STOP", content: { parts: [{ text: '{"ok":true}' }] } }],
        }),
        { status: 200 }
      );
    };
    try {
      const provider = new GeminiLlmProvider("gem-key", "gemini-3.5-flash");
      const ok = await provider.generate("summary", {
        signal: new AbortController().signal,
        timeoutMs: 2000,
        thinkingBudget: 0,
        responseMimeType: "application/json",
      });
      assert.equal(ok, '{"ok":true}');
      assert.equal(attemptCount, 2);

      globalThis.fetch = async () =>
        new Response(
          JSON.stringify({
            candidates: [{ finishReason: "MAX_TOKENS", content: { parts: [{ text: '{"summary":"cut' }] } }],
          }),
          { status: 200 }
        );
      await assert.rejects(
        provider.generate("summary", {
          signal: new AbortController().signal,
          timeoutMs: 2000,
          responseMimeType: "application/json",
        }),
        /MAX_TOKENS/
      );
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("defaults Gemini to gemini-3.5-flash-lite and falls back immediately on 429 daily quota", async () => {
    const prevModel = process.env.GEMINI_MODEL;
    delete process.env.GEMINI_MODEL;
    assert.equal(getDefaultGeminiModel(), "gemini-3.5-flash-lite");

    const originalFetch = globalThis.fetch;
    const calledModels: string[] = [];
    globalThis.fetch = async (url) => {
      const target = String(url);
      calledModels.push(target);
      if (target.includes("gemini-3.6-flash")) {
        return new Response(
          JSON.stringify({
            error: {
              code: 429,
              message: "Quota exceeded for metric: generate_content_free_tier_requests, limit: 20",
            },
          }),
          { status: 429 }
        );
      }
      return new Response(
        JSON.stringify({
          candidates: [{ finishReason: "STOP", content: { parts: [{ text: "OK lite" }] } }],
        }),
        { status: 200 }
      );
    };
    try {
      const provider = new GeminiLlmProvider("gem-key", "gemini-3.6-flash");
      const text = await provider.generate("test", {
        signal: new AbortController().signal,
        timeoutMs: 2000,
      });
      assert.equal(text, "OK lite");
      assert.equal(provider.getLastUsedModel(), "gemini-3.5-flash-lite");
      assert.equal(calledModels.length, 2);
      assert.match(calledModels[0], /gemini-3\.6-flash/);
      assert.match(calledModels[1], /gemini-3\.5-flash-lite/);
    } finally {
      globalThis.fetch = originalFetch;
      if (prevModel !== undefined) process.env.GEMINI_MODEL = prevModel;
    }
  });

  it("rotates across multi-account Gemini keys on the same model before falling back", async () => {
    const originalFetch = globalThis.fetch;
    const calls: Array<{ url: string; key: string }> = [];
    const failures: Array<{ label: string; isDailyQuota: boolean; isInvalidKey: boolean }> = [];
    const successes: Array<{ label: string; model: string }> = [];

    globalThis.fetch = async (url, init) => {
      const key = (init?.headers as Record<string, string>)["x-goog-api-key"];
      calls.push({ url: String(url), key });
      if (key === "key-acc-1") {
        return new Response(
          JSON.stringify({
            error: { code: 429, message: "free_tier_requests, limit: 20" },
          }),
          { status: 429 }
        );
      }
      if (key === "key-acc-2") {
        return new Response(
          JSON.stringify({ error: { code: 401, message: "API key not valid" } }),
          { status: 401 }
        );
      }
      return new Response(
        JSON.stringify({
          usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 25 },
          candidates: [{ finishReason: "STOP", content: { parts: [{ text: "Chào từ Acc 3" }] } }],
        }),
        { status: 200 }
      );
    };

    try {
      const pool = new KeyPoolGeminiProvider(
        { model: "gemini-3.5-flash-lite", taskType: "writer" },
        {
          getCandidates: async () => [
            { id: 1, source: "db", label: "Gmail 1", apiKey: "key-acc-1", tier: "free", priority: 10, requestsToday: 0 },
            { id: 2, source: "db", label: "Gmail 2", apiKey: "key-acc-2", tier: "free", priority: 20, requestsToday: 0 },
            { id: 3, source: "db", label: "Gmail 3", apiKey: "key-acc-3", tier: "free", priority: 30, requestsToday: 0 },
          ],
          onFailure: async (opt) => {
            failures.push({
              label: opt.candidate.label,
              isDailyQuota: opt.isDailyQuota,
              isInvalidKey: opt.isInvalidKey,
            });
          },
          onSuccess: async (opt) => {
            successes.push({ label: opt.candidate.label, model: opt.model });
          },
        }
      );

      const text = await pool.generate("Viết đoạn mẫu", {
        signal: new AbortController().signal,
        timeoutMs: 2000,
      });
      assert.equal(text, "Chào từ Acc 3");
      assert.equal(pool.getLastUsedModel(), "gemini-3.5-flash-lite");
      assert.equal(pool.getLastUsedKeyLabel(), "Gmail 3");
      assert.equal(calls.length, 3);
      assert.ok(calls.every((c) => c.url.includes("gemini-3.5-flash-lite")));
      assert.deepEqual(failures, [
        { label: "Gmail 1", isDailyQuota: true, isInvalidKey: false },
        { label: "Gmail 2", isDailyQuota: false, isInvalidKey: true },
      ]);
      assert.deepEqual(successes, [{ label: "Gmail 3", model: "gemini-3.5-flash-lite" }]);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
