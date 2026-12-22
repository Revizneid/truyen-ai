import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  ApiRequestError,
  apiFetch,
  formatApiErrorMessage,
} from "../src/lib/api-fetch.ts";

describe("apiFetch shared client helper", () => {
  it("parses JSON response when res.ok is true", async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ ok: true, count: 3 }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })) as typeof fetch;

    try {
      const data = await apiFetch<{ ok: boolean; count: number }>("/api/test");
      assert.deepEqual(data, { ok: true, count: 3 });
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("throws typed ApiRequestError with Vietnamese next action when res.ok is false", async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({ error: "Pipeline không tồn tại.", code: "NOT_FOUND" }),
        {
          status: 404,
          headers: { "Content-Type": "application/json" },
        }
      )) as typeof fetch;

    try {
      await assert.rejects(
        () => apiFetch("/api/admin/factory"),
        (err: unknown) => {
          assert.ok(err instanceof ApiRequestError);
          assert.equal(err.status, 404);
          assert.equal(err.code, "NOT_FOUND");
          assert.equal(err.message, "Pipeline không tồn tại.");
          assert.ok(err.nextAction && err.nextAction.length > 5);
          const formatted = formatApiErrorMessage(err);
          assert.ok(formatted.includes("Pipeline không tồn tại."));
          assert.ok(formatted.includes(err.nextAction!));
          return true;
        }
      );
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("throws NETWORK_ERROR ApiRequestError when fetch rejects", async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () => {
      throw new TypeError("Failed to fetch");
    }) as typeof fetch;

    try {
      await assert.rejects(
        () => apiFetch("/api/admin/factory"),
        (err: unknown) => {
          assert.ok(err instanceof ApiRequestError);
          assert.equal(err.status, 0);
          assert.equal(err.code, "NETWORK_ERROR");
          assert.ok(err.message.includes("Không thể kết nối"));
          return true;
        }
      );
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

