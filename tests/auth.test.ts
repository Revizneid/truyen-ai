import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  signSessionToken,
  verifyPasswordMatch,
  verifySessionToken,
} from "../src/lib/auth-token.ts";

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
});
