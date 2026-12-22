import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  diffChapterParagraphs,
  diffParagraphInline,
} from "../src/lib/workbench-diff.ts";

describe("Workbench paragraph & inline diff helpers", () => {
  it("detects unchanged, modified, added, and removed paragraphs accurately", () => {
    const base = [
      "## 1",
      "Lâm Khải bước qua ngưỡng cửa gỗ cũ.",
      "Đoạn này sẽ bị xóa sau khi biên tập.",
      "Cuối phòng có ngọn đèn dầu leo lét.",
    ];
    const current = [
      "## 1",
      "Lâm Khải chậm rãi bước qua ngưỡng cửa gỗ cũ.",
      "Cuối phòng có ngọn đèn dầu leo lét.",
      "Ngoài sân gió thu thổi xào xạc.",
    ];

    const result = diffChapterParagraphs(base, current);
    assert.equal(result.stats.unchanged, 2);
    assert.equal(result.stats.modified, 1);
    assert.equal(result.stats.removed, 1);
    assert.equal(result.stats.added, 1);

    const mod = result.entries.find((e) => e.kind === "modified");
    assert.ok(mod?.segments);
    assert.equal(
      mod.segments.some((s) => s.type === "add" && s.text.includes("chậm")),
      true
    );
  });

  it("handles inline Vietnamese word-level replacement cleanly", () => {
    const segments = diffParagraphInline(
      "Hắn rút thanh kiếm sắt ra khỏi vỏ.",
      "Hắn rút thanh trường kiếm bạc ra khỏi vỏ."
    );
    assert.equal(
      segments.some((s) => s.type === "remove" && s.text.includes("sắt")),
      true
    );
    assert.equal(
      segments.some((s) => s.type === "add" && s.text.includes("trường")),
      true
    );
    assert.equal(
      segments.some((s) => s.type === "add" && s.text.includes("bạc")),
      true
    );
    assert.equal(
      segments.some((s) => s.type === "equal" && s.text.includes("kiếm")),
      true
    );
  });
});
