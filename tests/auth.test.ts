import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  hashPassword,
  isWorkerAuthenticated,
  signSessionToken,
  verifyPasswordMatch,
  verifySessionToken,
  verifyStoredPassword,
} from "../src/lib/auth-token.ts";
import { assertAdminPageAccess } from "../src/lib/studio-auth.ts";

describe("admin auth helpers", () => {
  it("verifies matching passwords safely", () => {
    assert.equal(verifyPasswordMatch("secret123", "secret123"), true);
    assert.equal(verifyPasswordMatch("secret124", "secret123"), false);
    assert.equal(verifyPasswordMatch("short", "secret123"), false);
  });

  it("signs and verifies valid session tokens", () => {
    const secret = "test-signing-secret";
    const now = 1_700_000_000_000;
    const token = signSessionToken(secret, now);
    assert.equal(verifySessionToken(token, secret, now + 1000), true);
    assert.equal(verifySessionToken(token, "wrong-secret", now + 1000), false);
    assert.equal(
      verifySessionToken(token, secret, now + 8 * 24 * 60 * 60 * 1000),
      false
    );
    assert.equal(verifySessionToken("malformed", secret, now), false);
  });

  it("hashes and verifies stored passwords", () => {
    const credential = hashPassword("admin-new-secret");
    assert.equal(
      verifyStoredPassword("admin-new-secret", credential.hash, credential.salt),
      true
    );
    assert.equal(
      verifyStoredPassword("wrong-secret", credential.hash, credential.salt),
      false
    );
  });
});

describe("worker auth helpers", () => {
  it("returns missing-config, unauthorized, and authorized states", () => {
    const oldToken = process.env.FACTORY_WORKER_TOKEN;
    try {
      delete process.env.FACTORY_WORKER_TOKEN;
      assert.deepEqual(
        isWorkerAuthenticated(
          new Request("http://localhost/api/worker/factory/claim")
        ),
        { ok: false, reason: "missing-config" }
      );

      process.env.FACTORY_WORKER_TOKEN = "worker-secret";
      assert.deepEqual(
        isWorkerAuthenticated(
          new Request("http://localhost/api/worker/factory/claim")
        ),
        { ok: false, reason: "unauthorized" }
      );
      assert.deepEqual(
        isWorkerAuthenticated(
          new Request("http://localhost/api/worker/factory/claim", {
            headers: { Authorization: "Bearer wrong" },
          })
        ),
        { ok: false, reason: "unauthorized" }
      );
      assert.deepEqual(
        isWorkerAuthenticated(
          new Request("http://localhost/api/worker/factory/claim", {
            headers: { Authorization: "Bearer worker-secret" },
          })
        ),
        { ok: true }
      );
    } finally {
      if (oldToken === undefined) delete process.env.FACTORY_WORKER_TOKEN;
      else process.env.FACTORY_WORKER_TOKEN = oldToken;
    }
  });
});

describe("Studio server-side page access guard", () => {
  it("redirects unauthenticated requests before any data load executes", async () => {
    await assert.rejects(
      () =>
        assertAdminPageAccess({
          isAuthEnabled: () => true,
          isAuthenticated: async () => false,
          onRedirect: (path) => {
            throw new Error(`REDIRECT:${path}`);
          },
        }),
      /REDIRECT:\/admin\/login/
    );

    const allowed = await assertAdminPageAccess({
      isAuthEnabled: () => true,
      isAuthenticated: async () => true,
      onRedirect: () => {
        throw new Error("Should not redirect");
      },
    });
    assert.deepEqual(allowed, { authEnabled: true });
  });
});
