import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildFactoryPrompt } from "../src/lib/factory.ts";
import {
  createOrReuseGeminiContextCache,
  GeminiLlmProvider,
} from "../src/lib/llm-provider.ts";
import {
  buildWeeklyStudioAnalytics,
  estimateLlmCostUsd,
} from "../src/lib/studio-analytics.ts";

describe("sprint 5 scale, caching, and analytics helpers", () => {
  it("compacts timeline summaries cleanly when novel exceeds 30 earlier chapters", () => {
    const earlierSummaries = Array.from({ length: 42 }, (_, idx) => ({
      novelSlug: "long-epic",
      chapterNumber: idx + 1,
      summary: `Tóm tắt chi tiết chương ${idx + 1} với nhiều tình tiết phụ kéo dài ${"rất dài ".repeat(20)}`,
      keyEvents: `Sự kiện quan trọng số ${idx + 1}`,
      characterStates: "",
      createdAt: "2026-12-01T00:00:00Z",
    }));

    const prompt = buildFactoryPrompt({
      novelTitle: "Trường Thiên 100 Chương",
      targetChapter: 50,
      earlierSummaries,
      recentSummaries: [],
    });

    assert.ok(prompt.includes("Tóm lược nén các chương đầu (Ch. 1–12)"));
    assert.ok(!prompt.includes("(Sự kiện quan trọng số 1)"));
    assert.ok(prompt.includes("(Sự kiện quan trọng số 42)"));
  });

  it("computes weekly analytics distinguishing free tier savings and paid estimates", () => {
    const now = new Date("2026-12-14T10:00:00.000Z");
    const analytics = buildWeeklyStudioAnalytics({
      now,
      days: 7,
      keyTierById: new Map([
        [1, "free"],
        [2, "paid"],
      ]),
      logs: [
        {
          keyId: 1,
          model: "gemini-3.5-flash-lite",
          novelSlug: "vox-famiglia",
          statusCode: 200,
          promptTokens: 100_000,
          outputTokens: 10_000,
          durationMs: 1200,
          createdAt: "2026-12-14T05:00:00.000Z",
        },
        {
          keyId: 2,
          model: "gemini-3.5-flash",
          novelSlug: "vox-famiglia",
          statusCode: 200,
          promptTokens: 50_000,
          outputTokens: 10_000,
          durationMs: 1500,
          createdAt: "2026-12-13T05:00:00.000Z",
        },
        {
          keyId: 1,
          model: "gemini-3.5-flash-lite",
          novelSlug: "vox-famiglia",
          statusCode: 429,
          promptTokens: 0,
          outputTokens: 0,
          durationMs: 300,
          createdAt: "2026-12-13T06:00:00.000Z",
        },
      ],
      jobs: [
        {
          novelSlug: "vox-famiglia",
          status: "completed",
          qaScore: 94,
          finishedAt: "2026-12-14T05:01:00.000Z",
        },
      ],
    });

    assert.equal(analytics.days, 7);
    assert.equal(analytics.daily.length, 7);
    assert.equal(analytics.totals.totalRequests, 3);
    assert.equal(analytics.totals.successRate, 67);
    assert.equal(analytics.totals.totalChapters, 1);
    assert.equal(analytics.totals.avgQaScore, 94);
    assert.ok(analytics.totals.totalFreeTierSavedUsd > 0);
    assert.ok(analytics.totals.totalEstimatedUsd > 0);
    assert.equal(analytics.byNovel[0].novelSlug, "vox-famiglia");
    assert.ok(estimateLlmCostUsd("gemini-3.5-flash-lite", 1_000_000, 1_000_000) > 0);
  });

  it("creates/reuses Gemini context cache and falls back cleanly on stale handle", async () => {
    const originalFetch = globalThis.fetch;
    const requests: Array<{ url: string; body: Record<string, unknown> }> = [];
    let cacheCreateCount = 0;

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const parsedBody = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
      requests.push({ url, body: parsedBody });

      if (url.includes("/cachedContents")) {
        cacheCreateCount += 1;
        return new Response(
          JSON.stringify({
            name: "cachedContents/test-handle-1",
            expireTime: new Date(Date.now() + 3600_000).toISOString(),
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }

      if (parsedBody.cachedContent === "cachedContents/expired-handle") {
        return new Response(
          JSON.stringify({ error: { message: "Cache expired" } }),
          { status: 404, headers: { "Content-Type": "application/json" } }
        );
      }

      return new Response(
        JSON.stringify({
          usageMetadata: { promptTokenCount: 120, candidatesTokenCount: 45 },
          candidates: [
            {
              finishReason: "STOP",
              content: { parts: [{ text: "# Chương 101: Phản Hồi\n\nNội dung chuẩn." }] },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }) as typeof fetch;

    try {
      const longPrefix = "Bối cảnh trường thiên ".repeat(400);
      const handle1 = await createOrReuseGeminiContextCache({
        apiKey: "fake-key-cache",
        model: "gemini-3.5-flash-lite",
        contextText: longPrefix,
        systemInstruction: "Viết tiểu thuyết.",
      });
      const handle2 = await createOrReuseGeminiContextCache({
        apiKey: "fake-key-cache",
        model: "gemini-3.5-flash-lite",
        contextText: longPrefix,
        systemInstruction: "Viết tiểu thuyết.",
      });

      assert.equal(handle1, "cachedContents/test-handle-1");
      assert.equal(handle2, "cachedContents/test-handle-1");
      assert.equal(cacheCreateCount, 1);

      const provider = new GeminiLlmProvider("fake-key-cache", "gemini-3.5-flash-lite");
      const controller = new AbortController();
      const text = await provider.generateSingleModel("gemini-3.5-flash-lite", "Dynamic suffix", {
        signal: controller.signal,
        timeoutMs: 5000,
        systemInstruction: "Viết tiểu thuyết.",
        cachedContent: "cachedContents/expired-handle",
        fallbackUncachedPrompt: "Full fallback prompt",
      });

      assert.ok(text.includes("Chương 101"));
      const lastReq = requests[requests.length - 1];
      assert.equal(lastReq.body.cachedContent, undefined);
      assert.ok(lastReq.body.systemInstruction);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

