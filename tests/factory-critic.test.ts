import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildFactoryPrompt } from "../src/lib/factory.ts";
import {
  buildContinuityCriticPrompt,
  buildNovelExportMarkdown,
  buildNovelExportPayload,
  parseContinuityCriticOutput,
} from "../src/lib/factory-critic.ts";

describe("continuity critic, lore glossary, and export helpers", () => {
  it("injects Lore Glossary into buildFactoryPrompt", () => {
    const prompt = buildFactoryPrompt({
      novelTitle: "Huyền Sử Gia Tộc",
      targetChapter: 25,
      bible: {
        novelSlug: "vox-famiglia",
        worldRules: "Long địa phản hồi âm thanh.",
        characters: "Tuệ Minh, Kiên Định",
        plotOutline: "Khảo sát tầng hầm.",
        styleGuide: "Tối giản.",
        currentArc: "Arc 2",
        loreGlossary: "LẠC: thiết bị ghi âm thạch anh cổ; Giếng Nam: cửa vào tầng 2.",
        targetWords: 2500,
        updatedAt: "2026-12-07T00:00:00Z",
      },
    });

    assert.ok(prompt.includes("Lore Glossary"));
    assert.ok(prompt.includes("LẠC: thiết bị ghi âm thạch anh cổ"));
  });

  it("builds critic prompt with numbered paragraphs and parses planted continuity errors", () => {
    const prompt = buildContinuityCriticPrompt({
      novelTitle: "Huyền Sử Gia Tộc",
      targetChapter: 25,
      bible: {
        novelSlug: "vox-famiglia",
        worldRules: "Nghiêm cấm bật đèn flash trong hầm đá.",
        characters: "Tuệ Minh gọi Kiên Định là chú.",
        plotOutline: "",
        styleGuide: "Tối giản.",
        currentArc: "Arc 2",
        loreGlossary: "Hầm Nam chỉ mở bằng chìa đồng.",
        targetWords: 2500,
        updatedAt: "2026-12-07T00:00:00Z",
      },
      draftTitle: "# Chương 25: Thử Lửa",
      paragraphs: [
        "Tuệ Minh bước vào hầm tối.",
        "Cậu gọi Kiên Định bằng 'anh' rồi giơ máy ảnh bật flash sáng chói.",
      ],
    });

    assert.ok(prompt.includes("[Đoạn 1] Tuệ Minh bước vào hầm tối."));
    assert.ok(prompt.includes("[Đoạn 2] Cậu gọi Kiên Định"));
    assert.ok(prompt.includes("Hầm Nam chỉ mở bằng chìa đồng."));

    const parsed = parseContinuityCriticOutput(`\`\`\`json
{
  "overallScore": 64,
  "verdict": "pass",
  "summary": "Phát hiện lỗi xưng hô và vi phạm quy tắc ánh sáng.",
  "issues": [
    {
      "category": "character_name",
      "severity": "high",
      "paragraphIndex": 2,
      "message": "Tuệ Minh gọi Kiên Định là 'anh' thay vì 'chú'.",
      "suggestion": "Sửa 'anh' thành 'chú' ở đoạn 2."
    },
    {
      "category": "world_rule",
      "severity": "high",
      "paragraphIndex": 2,
      "message": "Bật flash trong hầm đá vi phạm World Rules.",
      "suggestion": "Thay bằng đèn dầu ánh sáng yếu."
    }
  ]
}
\`\`\``);

    assert.ok(parsed);
    assert.equal(parsed.overallScore, 64);
    assert.equal(parsed.verdict, "needs_polish");
    assert.equal(parsed.issues.length, 2);
    assert.equal(parsed.issues[0].paragraphIndex, 2);
    assert.equal(parseContinuityCriticOutput("invalid json"), null);
  });

  it("exports clean JSON bundle and Markdown archive with sorted chapters", () => {
    const bundle = buildNovelExportPayload({
      novel: {
        slug: "test-novel",
        title: "Thử Nghiệm Studio",
        author: "Mộc Văn Studio",
        genre: "Kỳ Ảo",
        status: "Hoàn thành",
        year: 2026,
        synopsis: "Văn án thử nghiệm.",
        monogram: "TS",
        accentTone: "#4B5563",
        tags: ["kỳ ảo"],
        chapters: [
          {
            number: 2,
            title: "Chương Hai",
            content: ["Đoạn kết truyện."],
            updatedAt: "2026-12-07T00:00:00Z",
          },
          {
            number: 1,
            title: "Chương Một",
            content: ["Đoạn mở đầu."],
            updatedAt: "2026-12-07T00:00:00Z",
          },
        ],
      },
      bible: {
        novelSlug: "test-novel",
        worldRules: "Quy tắc A",
        characters: "Nhân vật B",
        plotOutline: "Cốt truyện C",
        styleGuide: "Tối giản",
        currentArc: "Arc 1",
        loreGlossary: "Thuật ngữ X: giải thích X",
        targetWords: 2000,
        updatedAt: "2026-12-07T00:00:00Z",
      },
      arcs: [],
      blueprints: [],
      summaries: [
        {
          novelSlug: "test-novel",
          chapterNumber: 1,
          summary: "Mở đầu.",
          keyEvents: "Gặp X",
          characterStates: "",
          createdAt: "2026-12-07T00:00:00Z",
        },
      ],
    });

    assert.equal(bundle.novel.totalChapters, 2);
    assert.equal(bundle.chapters[0].number, 1);
    assert.equal(bundle.chapters[1].number, 2);

    const md = buildNovelExportMarkdown(bundle);
    assert.ok(md.includes("# Thử Nghiệm Studio"));
    assert.ok(md.includes("Thuật ngữ X: giải thích X"));
    assert.ok(md.includes("### Chương 1: Chương Một"));
    assert.ok(md.indexOf("### Chương 1:") < md.indexOf("### Chương 2:"));
  });
});

