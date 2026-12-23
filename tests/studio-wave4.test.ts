import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  classifyHumanDecision,
  computeEditRatio,
  computeLinterScore,
  DECISION_REASON_TAGS,
  normalizeDecisionReasons,
} from "../src/lib/draft-feedback.ts";
import {
  getPromptVersionMeta,
  listPromptVersions,
  resolveEvalPromptVersion,
} from "../src/lib/prompt-versions.ts";
import {
  buildRegressionPromptForVersion,
  compareEvalMetrics,
} from "../src/lib/studio-regression.ts";
import type { ChapterSummary, StoryArc, StoryBible } from "../src/types/novel.ts";

describe("Studio V2 Wave 4 feedback & regression helpers", () => {
  it("computes edit_ratio accurately across identical, minor, major, and empty drafts", () => {
    assert.equal(computeEditRatio(["Đoạn một.", "Đoạn hai."], ["Đoạn một.", "Đoạn hai."]), 0);
    assert.equal(computeEditRatio([], ["Đoạn mới."]), 1);
    assert.equal(computeEditRatio(["Đoạn cũ."], []), 1);

    const base = Array.from(
      { length: 10 },
      (_, i) => `Đoạn văn số ${i + 1} kể về hành trình lặng lẽ qua khu phố cũ trong đêm mưa.`
    );
    const minorEdit = [...base];
    minorEdit[0] = minorEdit[0].replace("lặng lẽ", "chậm rãi");
    const minorRatio = computeEditRatio(base, minorEdit);
    assert.ok(minorRatio > 0 && minorRatio < 0.05, `Expected minor ratio < 0.05, got ${minorRatio}`);

    const majorEdit = [...base];
    majorEdit[1] = "Một đoạn hoàn toàn khác thay thế toàn bộ bối cảnh và đối thoại của nhân vật chính ở cảnh này.";
    majorEdit[2] = "Tiếp tục thay thế đoạn ba bằng diễn biến hoàn toàn mới chưa từng có trong bản AI gốc.";
    majorEdit[3] = "Đoạn bốn cũng được biên tập viên viết lại sâu để đảm bảo nhịp truyện và giọng văn nhất quán.";
    const majorRatio = computeEditRatio(base, majorEdit);
    assert.ok(majorRatio > 0.15, `Expected major ratio > 0.15, got ${majorRatio}`);
  });

  it("classifies all 6 human_decision states and sanitizes reason tags", () => {
    assert.equal(classifyHumanDecision({ action: "reject", editRatio: 0, polishCount: 0 }), "rejected");
    assert.equal(classifyHumanDecision({ action: "rewrite", editRatio: 0, polishCount: 0 }), "rewrite_requested");
    assert.equal(classifyHumanDecision({ action: "approve", editRatio: 0.25, polishCount: 2 }), "major_rewrite");
    assert.equal(classifyHumanDecision({ action: "approve", editRatio: 0.05, polishCount: 1 }), "ai_polished");
    assert.equal(classifyHumanDecision({ action: "approve", editRatio: 0.01, polishCount: 0 }), "approved_as_is");
    assert.equal(classifyHumanDecision({ action: "approve", editRatio: 0.08, polishCount: 0 }), "minor_manual_edit");

    assert.ok(DECISION_REASON_TAGS.includes("sai xưng hô"));
    assert.deepEqual(
      normalizeDecisionReasons(["sai xưng hô", "sai xưng hô", "  ", 42, "sáo ngữ", "lạc Beat Sheet"]),
      ["sai xưng hô", "sáo ngữ", "lạc Beat Sheet"]
    );
  });

  it("scores ProseLinter issues deterministically with floor at 0", () => {
    assert.equal(computeLinterScore([]), 100);
    assert.equal(
      computeLinterScore([
        { ruleId: "ai-cliche", severity: "warning", paragraphIndex: 0, snippet: "x", message: "m" },
        { ruleId: "repeated-opening", severity: "info", paragraphIndex: 1, snippet: "y", message: "m" },
      ]),
      92
    );
    const many = Array.from({ length: 30 }, () => ({
      ruleId: "ai-cliche" as const,
      severity: "warning" as const,
      paragraphIndex: 0,
      snippet: "x",
      message: "m",
    }));
    assert.equal(computeLinterScore(many), 0);
  });

  it("exposes prompt registry and cuts >=50% tokens in dry-run v2.0 vs v1-legacy at Chapter 100", () => {
    const versions = listPromptVersions();
    assert.equal(versions.length, 2);
    assert.ok(getPromptVersionMeta("v1-legacy"));
    assert.ok(getPromptVersionMeta("v2.0"));
    assert.equal(resolveEvalPromptVersion("v1"), "v1-legacy");
    assert.equal(resolveEvalPromptVersion("anything-else"), "v2.0");

    const chapters = Array.from({ length: 99 }, (_, i) => ({
      number: i + 1,
      title: `Chương ${i + 1}`,
      content: [
        "Ngọn đèn dầu chao đảo trên bàn gỗ lim trong gian từ đường cũ, gió đêm thổi qua hiên vắng. ".repeat(18),
        "Lâm Khải bước chậm xuống bậc đá và kiểm tra ổ khóa đồng vừa xuất hiện dấu vết mới. ".repeat(18),
      ],
    }));
    const summaries: ChapterSummary[] = Array.from({ length: 99 }, (_, i) => ({
      novelSlug: "ban-long-test",
      chapterNumber: i + 1,
      summary: `Tóm tắt chi tiết chương ${i + 1}: nhân vật chính điều tra chuỗi biến cố tại phủ cũ và thu thập thêm manh mối quan trọng để chuẩn bị cho arc kế tiếp. `.repeat(3),
      keyEvents: `Sự kiện chương ${i + 1}; manh mối đồng cổ`,
      characterStates: `Lâm Khải thận trọng giữ bí mật ở chương ${i + 1}`,
      createdAt: "2026-12-01T00:00:00Z",
    }));
    const arcs: StoryArc[] = [
      {
        id: 1,
        novelSlug: "ban-long-test",
        arcIndex: 1,
        title: "Khởi nguồn",
        startChapter: 1,
        endChapter: 50,
        goal: "Tìm manh mối đầu tiên",
        keyConflicts: "Xung đột gia tộc",
        resolutionTarget: "Mở kho lưu trữ",
        status: "completed",
        createdAt: "2026-12-01T00:00:00Z",
        updatedAt: "2026-12-01T00:00:00Z",
      },
      {
        id: 2,
        novelSlug: "ban-long-test",
        arcIndex: 2,
        title: "Sóng ngầm",
        startChapter: 51,
        endChapter: 100,
        goal: "Lật mở bí mật",
        keyConflicts: "Phản diện lộ diện",
        resolutionTarget: "Đối chất cuối",
        status: "active",
        createdAt: "2026-12-01T00:00:00Z",
        updatedAt: "2026-12-01T00:00:00Z",
      },
    ];
    const bible: StoryBible = {
      novelSlug: "ban-long-test",
      worldRules: "Thế giới cổ phong thực tế.",
      characters: "Lâm Khải: nhân vật chính.",
      plotOutline: "Truy tìm nguồn gốc ổ khóa đồng.",
      styleGuide: "Tiết chế tính từ.",
      currentArc: "Sóng ngầm",
      structuredEntities: [
        { id: "e1", name: "Lâm Khải", role: "Chính", currentState: "Cẩn trọng", status: "active" },
      ],
      pronounMatrix: [
        { id: "p1", from: "Lâm Khải", to: "Cô Sáu", callAs: "cô", selfAs: "cháu" },
      ],
      continuityLedger: [
        { id: "l1", kind: "item", title: "Chìa khóa đồng", status: "open", introducedChapter: 12 },
      ],
      stylePack: {
        exemplars: ["Gió đêm luồn qua khe cửa, mang theo mùi nhang cũ và tiếng chuông đồng xa xăm."],
        bannedPhrases: ["không khỏi hít một hơi khí lạnh"],
        characterVoices: [{ character: "Lâm Khải", voice: "Ngắn gọn, dè dặt." }],
      },
      targetWords: 2500,
      updatedAt: "2026-12-01T00:00:00Z",
    };

    const v1 = buildRegressionPromptForVersion({
      version: "v1-legacy",
      novelTitle: "Bàn Long Test",
      chapters,
      targetChapter: 100,
      bible,
      summaries,
      arcs,
    });
    const v2 = buildRegressionPromptForVersion({
      version: "v2.0",
      novelTitle: "Bàn Long Test",
      chapters,
      targetChapter: 100,
      bible,
      summaries,
      arcs,
    });

    const cmp = compareEvalMetrics(
      { promptVersion: "v1-legacy", promptTokens: v1.estimatedTokens, outputTokens: 0, llmCalls: 0, linterScore: 80, criticScore: null },
      { promptVersion: "v2.0", promptTokens: v2.estimatedTokens, outputTokens: 0, llmCalls: 0, linterScore: 92, criticScore: null }
    );
    assert.ok(
      cmp.tokenDeltaPct <= -50,
      `Expected >=50% token reduction on Ch.100, got ${cmp.tokenDeltaPct}% (v1=${v1.estimatedTokens}, v2=${v2.estimatedTokens})`
    );
    assert.equal(cmp.linterScoreDelta, 12);
    assert.equal(cmp.criticScoreDelta, null);
  });
});

