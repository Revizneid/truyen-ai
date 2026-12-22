import { describe, it } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { KeyPoolGeminiProvider, ZaiLlmProvider } from "../src/lib/llm-provider.ts";

describe("telemetry task_type and provider coverage", () => {
  it("forwards per-call taskType and promptVersion through KeyPoolGeminiProvider", async () => {
    const logged: Array<{ taskType: string; promptVersion?: string; keyLabel: string }> = [];

    const server = http.createServer((_req, res) => {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          candidates: [
            {
              finishReason: "STOP",
              content: { parts: [{ text: "Kết quả thử nghiệm." }] },
            },
          ],
          usageMetadata: { promptTokenCount: 120, candidatesTokenCount: 45 },
        })
      );
    });

    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
    const addr = server.address();
    const port = typeof addr === "object" && addr ? addr.port : 0;
    const prevBase = process.env.GEMINI_API_BASE_URL;
    process.env.GEMINI_API_BASE_URL = `http://127.0.0.1:${port}/v1beta`;

    try {
      const provider = new KeyPoolGeminiProvider(
        {
          model: "gemini-3.5-flash-lite",
          taskType: "utility",
          novelSlug: "vox-famiglia",
          jobId: 99,
          promptVersion: "v1.1",
        },
        {
          getCandidates: async () => [
            {
              id: null,
              source: "env",
              label: "env:GEMINI_API_KEY",
              apiKey: "fake-env-key",
              tier: "free",
              priority: 500,
              requestsToday: 0,
            },
          ],
          onSuccess: async (opts) => {
            logged.push({
              taskType: opts.taskType,
              promptVersion: opts.promptVersion,
              keyLabel: opts.candidate.label,
            });
          },
          onFailure: async () => {},
        }
      );

      const ac = new AbortController();
      await provider.generate("Outline prompt", {
        signal: ac.signal,
        timeoutMs: 5000,
        taskType: "outline",
        promptVersion: "v1.1",
      });
      await provider.generate("Summary prompt", {
        signal: ac.signal,
        timeoutMs: 5000,
        taskType: "summary",
        promptVersion: "v1.1",
      });

      assert.deepEqual(logged, [
        { taskType: "outline", promptVersion: "v1.1", keyLabel: "env:GEMINI_API_KEY" },
        { taskType: "summary", promptVersion: "v1.1", keyLabel: "env:GEMINI_API_KEY" },
      ]);
    } finally {
      if (prevBase === undefined) delete process.env.GEMINI_API_BASE_URL;
      else process.env.GEMINI_API_BASE_URL = prevBase;
      server.close();
    }
  });

  it("executes ZaiLlmProvider cleanly with telemetry context and stub endpoint", async () => {
    const server = http.createServer((_req, res) => {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          choices: [{ message: { content: "# Chương 1: Khởi đầu\n\nNội dung mẫu." } }],
          usage: { prompt_tokens: 210, completion_tokens: 80 },
        })
      );
    });

    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
    const addr = server.address();
    const port = typeof addr === "object" && addr ? addr.port : 0;
    const prevBase = process.env.ZAI_API_BASE_URL;
    process.env.ZAI_API_BASE_URL = `http://127.0.0.1:${port}/api/paas/v4`;

    try {
      const zai = new ZaiLlmProvider("fake-zai-key", "glm-5.3", {
        taskType: "writer",
        novelSlug: "vox-famiglia",
        jobId: 101,
        promptVersion: "v1.1",
        recordDirectUsage: true,
      });
      const text = await zai.generate("Prompt", {
        signal: new AbortController().signal,
        timeoutMs: 5000,
        taskType: "writer",
        promptVersion: "v1.1",
      });
      assert.ok(text.includes("# Chương 1"));
    } finally {
      if (prevBase === undefined) delete process.env.ZAI_API_BASE_URL;
      else process.env.ZAI_API_BASE_URL = prevBase;
      server.close();
    }
  });
});

