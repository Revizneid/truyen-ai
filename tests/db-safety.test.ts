import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { buildPostgresClientOptions } from "../src/lib/db.ts";

describe("PostgreSQL prepared statement & schema drift safety", () => {
  it("disables postgres.js prepared statement cache to prevent cached plan result type errors after ALTER TABLE", () => {
    const prodOpts = buildPostgresClientOptions(
      "postgresql://user:pass@ep-example-pooler.us-east-1.aws.neon.tech/neondb?sslmode=require"
    );
    assert.equal(prodOpts.prepare, false);
    assert.equal(prodOpts.ssl, "require");

    const localOpts = buildPostgresClientOptions("postgresql://user:pass@localhost:5432/mocvan");
    assert.equal(localOpts.prepare, false);
    assert.equal(localOpts.ssl, false);
  });

  it("avoids wildcard SELECT * queries across repository modules", () => {
    const repoFiles = [
      "src/lib/factory-repo.ts",
      "src/lib/studio-repo.ts",
      "src/lib/studio-server.ts",
      "src/lib/key-pool-repo.ts",
      "src/lib/novel-repo.ts",
    ];
    for (const rel of repoFiles) {
      const content = fs.readFileSync(path.join(process.cwd(), rel), "utf8");
      assert.equal(
        /\bSELECT\s+\*/i.test(content),
        false,
        `Found wildcard SELECT * in ${rel}`
      );
    }
  });
});

