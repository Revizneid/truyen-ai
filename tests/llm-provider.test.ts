import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { GeminiLlmProvider, ZaiLlmProvider } from "../src/lib/llm-provider.ts";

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
});
