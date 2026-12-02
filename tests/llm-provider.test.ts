import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { GeminiLlmProvider, ZaiLlmProvider } from "../src/lib/llm-provider.ts";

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
});
