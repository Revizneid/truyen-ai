import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  BUILTIN_CORPUS_SEEDS,
  BUILTIN_REFERENCE_PATTERNS,
  buildCorpusDiscoveryPrompt,
  buildPatternDistillPrompt,
  formatReferencePatternsForPrompt,
  parseCorpusDiscoveryOutput,
  parsePatternDistillOutput,
  stripHtmlToReadableText,
} from "../src/lib/reference-corpus.ts";

describe("Reference Pattern Corpus helpers", () => {
  it("provides built-in starter works and patterns across genres", () => {
    assert.ok(BUILTIN_CORPUS_SEEDS.length >= 4);
    assert.ok(BUILTIN_REFERENCE_PATTERNS.length >= 5);
    assert.ok(
      BUILTIN_REFERENCE_PATTERNS.some((p) => p.kind === "pacing_pattern")
    );
    assert.ok(
      BUILTIN_REFERENCE_PATTERNS.some((p) => p.kind === "character_archetype")
    );
  });

  it("builds and parses AI top-novel discovery prompts cleanly", () => {
    const prompt = buildCorpusDiscoveryPrompt({
      genre: "Huyền Huyễn",
      focus: "nhịp chậm chắc",
      count: 4,
    });
    assert.equal(prompt.includes("Huyền Huyễn"), true);
    assert.equal(prompt.includes("nhịp chậm chắc"), true);

    const parsed = parseCorpusDiscoveryOutput(
      JSON.stringify({
        works: [
          {
            title: "Phàm Nhân Tu Tiên",
            authorOrSource: "Vong Ngữ",
            genre: "Huyền Huyễn",
            tags: ["cẩn trọng", "tích lũy"],
            whyAcclaimed: "Xây dựng thế giới chặt chẽ.",
            reviewHighlights: "Độc giả khen nhịp tu luyện thực tế.",
            pacingStructure: "Tích lũy 4 chương, bùng nổ 1 chương.",
            characterDynamics: "Nhân vật chính thận trọng, ít tin người.",
            worldMotifs: "Pháp bảo và đan dược khan hiếm.",
            proseStyle: "Mộc mạc, rõ ràng.",
          },
        ],
      }),
      "Huyền Huyễn"
    );

    assert.equal(parsed.length, 1);
    assert.equal(parsed[0].title, "Phàm Nhân Tu Tiên");
    assert.deepEqual(parsed[0].tags, ["cẩn trọng", "tích lũy"]);
  });

  it("builds and parses distilled pattern cards without keeping raw text", () => {
    const prompt = buildPatternDistillPrompt({
      title: "Tru Tiên",
      authorOrSource: "Tiêu Đỉnh",
      genre: "Huyền Huyễn",
      rawText: "Đoạn phân tích cấu trúc và tâm lý nhân vật...",
    });
    assert.equal(prompt.includes("Tru Tiên"), true);

    const distilled = parsePatternDistillOutput(`\`\`\`json
{
  "summaryNotes": "Nhịp bi tráng, khắc họa nội tâm sâu.",
  "tags": ["bi tráng", "tâm lý"],
  "patterns": [
    {
      "kind": "pacing_pattern",
      "title": "Nhịp Tĩnh – Động xen kẽ",
      "description": "Đan xen cảnh sinh hoạt để làm nổi bật biến cố lớn.",
      "structuredPayload": { "tensionCurve": [3, 5, 8, 4] },
      "qualityRating": 5
    },
    {
      "kind": "invalid_kind",
      "title": "Should be skipped"
    }
  ]
}
\`\`\``);

    assert.equal(distilled.patterns.length, 1);
    assert.equal(distilled.patterns[0].kind, "pacing_pattern");
    assert.equal(distilled.patterns[0].qualityRating, 5);
  });

  it("strips HTML safely and formats patterns for prompts", () => {
    const readable = stripHtmlToReadableText(
      "<html><head><style>.x{}</style></head><body><h1>Review</h1><p>Hay &amp; chặt chẽ.</p><script>bad()</script></body></html>"
    );
    assert.equal(readable.includes("Review"), true);
    assert.equal(readable.includes("Hay & chặt chẽ."), true);
    assert.equal(readable.includes("bad()"), false);

    const formatted = formatReferencePatternsForPrompt(
      BUILTIN_REFERENCE_PATTERNS.slice(0, 2)
    );
    assert.equal(formatted.includes("Mẫu Cấu Trúc Tham Chiếu"), true);
  });
});

