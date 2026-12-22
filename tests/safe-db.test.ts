import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  assertSafeDatabase,
  extractDbHostname,
  isProtectedDbHost,
  maskDbHostname,
} from "../src/lib/safe-db.ts";

describe("safe-db guard helpers", () => {
  it("extracts and masks Neon endpoint hostnames without leaking credentials", () => {
    const url =
      "postgresql://neondb_owner:super_secret_password@ep-wispy-cell-12345678-pooler.c-15.us-east-1.aws.neon.tech/neondb?sslmode=require";
    const host = extractDbHostname(url);
    assert.equal(
      host,
      "ep-wispy-cell-12345678-pooler.c-15.us-east-1.aws.neon.tech"
    );
    const masked = maskDbHostname(host);
    assert.equal(
      masked,
      "ep-wispy-cell-********-pooler.c-15.us-east-1.aws.neon.tech"
    );
    assert.ok(!masked.includes("12345678"));
    assert.ok(!masked.includes("super_secret_password"));
  });

  it("matches PROTECTED_DB_HOSTS across comma, semicolon, and whitespace lists", () => {
    const prodHost = "ep-wispy-cell-99887766-pooler.c-15.us-east-1.aws.neon.tech";
    assert.equal(isProtectedDbHost(prodHost, "other-host.db, ep-wispy-cell-99887766-pooler.c-15.us-east-1.aws.neon.tech"), true);
    assert.equal(isProtectedDbHost(prodHost, "ep-wispy-cell-99887766"), true);
    assert.equal(isProtectedDbHost(prodHost, "ep-dev-branch-11223344-pooler.c-15.us-east-1.aws.neon.tech"), false);
  });

  it("throws when target database matches PROTECTED_DB_HOSTS and succeeds otherwise", () => {
    const prodUrl =
      "postgresql://user:pass@ep-wispy-cell-99887766-pooler.c-15.us-east-1.aws.neon.tech/neondb";
    assert.throws(
      () =>
        assertSafeDatabase(
          prodUrl,
          "ep-wispy-cell-99887766-pooler.c-15.us-east-1.aws.neon.tech"
        ),
      /REFUSED:.*PROTECTED_DB_HOSTS/
    );

    const devUrl =
      "postgresql://user:pass@ep-dev-branch-11223344-pooler.c-15.us-east-1.aws.neon.tech/neondb";
    const ok = assertSafeDatabase(
      devUrl,
      "ep-wispy-cell-99887766-pooler.c-15.us-east-1.aws.neon.tech"
    );
    assert.equal(
      ok.maskedHostname,
      "ep-dev-branch-********-pooler.c-15.us-east-1.aws.neon.tech"
    );
  });

  it("rejects empty or invalid database URLs", () => {
    assert.throws(() => extractDbHostname(""), /empty/i);
    assert.throws(() => extractDbHostname("not-a-valid-url"), /Invalid/i);
  });
});

