import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  decryptApiKey,
  encryptApiKey,
  fingerprintApiKey,
  getPacificDateKey,
  maskApiKey,
  parseEnvGeminiKeys,
} from "../src/lib/crypto-keys.ts";

describe("API key encryption and pool parsing helpers", () => {
  it("encrypts and decrypts API keys safely using AES-256-GCM", () => {
    const secret = "test-encryption-secret-32-chars!";
    const plain = "AIzaSyExampleKeyForUnitTest123456";
    const enc1 = encryptApiKey(plain, secret);
    const enc2 = encryptApiKey(plain, secret);

    assert.notEqual(enc1.iv, enc2.iv);
    assert.notEqual(enc1.encryptedKey, enc2.encryptedKey);
    assert.equal(decryptApiKey(enc1, secret), plain);
    assert.equal(decryptApiKey(enc2, secret), plain);

    assert.throws(() =>
      decryptApiKey({ ...enc1, authTag: Buffer.from("tampered-tag-1234").toString("base64") }, secret)
    );
  });

  it("masks, fingerprints, and formats Pacific date keys consistently", () => {
    assert.equal(maskApiKey("AIzaSy1234567890WXYZ"), "AIza••••WXYZ");
    assert.equal(maskApiKey("short"), "••••");
    assert.equal(
      fingerprintApiKey(" AIzaSyABC "),
      fingerprintApiKey("AIzaSyABC")
    );
    assert.match(getPacificDateKey(new Date("2026-12-07T07:59:59Z")), /^2026-12-06$/);
    assert.match(getPacificDateKey(new Date("2026-12-07T08:00:00Z")), /^2026-12-07$/);
  });

  it("parses GEMINI_API_KEYS formats and deduplicates against GEMINI_API_KEY", () => {
    const parsedDelimiters = parseEnvGeminiKeys(
      "Gmail 2 | AIzaKeyTwo12345\nGmail 3 | AIzaKeyThree6789\nAIzaKeyOne0000",
      "AIzaKeyOne0000"
    );
    assert.equal(parsedDelimiters.length, 3);
    assert.equal(parsedDelimiters[0].label, "Env GEMINI_API_KEY");
    assert.equal(parsedDelimiters[1].label, "Gmail 2");
    assert.equal(parsedDelimiters[2].label, "Gmail 3");

    const parsedJson = parseEnvGeminiKeys(
      JSON.stringify([
        { label: "Acc A", key: "AIzaJsonKeyA111" },
        { label: "Acc B", key: "AIzaJsonKeyB222" },
      ]),
      ""
    );
    assert.equal(parsedJson.length, 2);
    assert.equal(parsedJson[0].label, "Acc A");
    assert.equal(parsedJson[1].preview, "AIza••••B222");
  });
});

