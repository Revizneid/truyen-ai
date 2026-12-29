import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildAutoScenePlan,
  buildChapterOutlinePrompt,
  buildChapterSummaryPrompt,
  buildDraftPolishPrompt,
  buildFactoryPrompt,
  buildSceneExpansionPrompt,
  buildStoryBibleSyncPrompt,
  buildWordCountRevisionPrompt,
  calibrateWordTargetForPrompt,
  cleanGeneratedProse,
  computeChapterMaxOutputTokens,
  computeScheduledPublishAt,
  assertFactoryJobTransition,
  computeNextPublishSlot,
  CURRENT_PROMPT_VERSION,
  detectChapterStructureHint,
  evaluateChapterQuality,
  evaluateWordCountDiscipline,
  isCorruptedChapterSummary,
  isValidFactoryJobTransition,
  LEGACY_PROMPT_VERSION,
  mergeDraftQaJson,
  normalizeFactoryChapterOutput,
  parseChapterSummaryOutput,
  parseFactoryChapter,
  parseStoryBibleSyncOutput,
  reassembleSectionsToChapter,
  splitDraftIntoSections,
  stripRecentFullChaptersSection,
  formatVietnamDateKey,
  parseVietnamLocalInput,
} from "../src/lib/factory.ts";

describe("story factory helpers", () => {
  it("builds a rich prompt with story bible and summaries", () => {
    const prompt = buildFactoryPrompt({
      novelTitle: "Huyền Sử Gia Tộc",
      targetChapter: 8,
      bible: {
        novelSlug: "vox-famiglia",
        worldRules: "Gia Định thế kỷ XXI, tồn tại LẠC và Long địa.",
        characters: "Tuệ Minh, Hạo Nhiên, LẠC",
        plotOutline: "Khám phá bí mật dưới Long địa.",
        styleGuide: "Tối giản, tiết chế tính từ.",
        currentArc: "Phần 1: Gia Định yên tĩnh",
        targetWords: 2800,
        updatedAt: "2026-11-29T00:00:00Z",
      },
      recentSummaries: [
        {
          novelSlug: "vox-famiglia",
          chapterNumber: 7,
          summary: "Nhóm khảo sát xuống Long địa, Hạo Nhiên giấu đoạn 3 phút.",
          keyEvents: "",
          characterStates: "",
          createdAt: "2026-11-29T00:00:00Z",
        },
      ],
      previousChapterTail: "Giữa họ có một khoảng trống ba phút.",
    });

    assert.ok(prompt.includes("Chương 8"));
    assert.ok(prompt.includes("Huyền Sử Gia Tộc"));
    assert.ok(prompt.includes("3.220"));
    assert.ok(prompt.includes("Tuệ Minh, Hạo Nhiên, LẠC"));
    assert.ok(prompt.includes("khoảng trống ba phút"));
  });

  it("cleans chatbot intro and outro filler", () => {
    const raw = `Dưới đây là chương tiếp theo:\n\n# Chương 8: Dư âm\n\nNội dung chính.\n\nBạn có muốn tôi viết tiếp không?`;
    const cleaned = cleanGeneratedProse(raw);
    assert.equal(cleaned, `# Chương 8: Dư âm\n\nNội dung chính.`);
  });

  it("computes legacy scheduled publish timestamps", () => {
    const base = new Date("2026-11-29T10:00:00.000Z");
    assert.equal(computeScheduledPublishAt(base, 0, 0), null);
    assert.equal(computeScheduledPublishAt(base, 0, 24), "2026-11-30T10:00:00.000Z");
    assert.equal(computeScheduledPublishAt(base, 1, 24), "2026-12-01T10:00:00.000Z");
  });

  it("asserts factory job transition", () => {
    assert.doesNotThrow(() =>
      assertFactoryJobTransition("pending", "running")
    );
    assert.throws(() =>
      assertFactoryJobTransition("completed", "pending")
    );
  });

  it("validates factory job transition", () => {
    assert.equal(isValidFactoryJobTransition("pending", "running"), true);
    assert.equal(isValidFactoryJobTransition("completed", "pending"), false);
  });

  it("parses factory chapter", () => {
    const parsed = parseFactoryChapter(
      "# Chương 8: Dư âm\n\nNội dung chính.",
      8
    );

    assert.ok(parsed);
    assert.equal(parsed.title, "Dư âm");
    assert.deepEqual(parsed.content, ["Nội dung chính."]);
    assert.equal(parsed.number, 8);
  });

  it("computes next publish slot", () => {
    const base = new Date("2026-11-29T10:00:00.000Z");
    assert.equal(
      computeNextPublishSlot({ now: base, publishTimeLocal: "20:00", intervalHours: 24 }),
      "2026-11-29T13:00:00.000Z"
    );
  });

  it("evaluates chapter quality", () => {
    const result = evaluateChapterQuality({
      title: "# Chương 8: Dư âm",
      content: "Nội dung chương chất lượng cao.",
      summary: "Tóm tắt chương có nội dung rõ ràng và đủ ý.",
      expectedNumber: 8,
      minWords: 10,
      maxWords: 100,
    });

    assert.equal(result.hardErrors.length, 0);
  });
});

describe("factory job state and worker helpers", () => {
  it("allows only declared status transitions", () => {
    assert.equal(isValidFactoryJobTransition("pending", "running"), true);
    assert.equal(isValidFactoryJobTransition("running", "pending"), true);
    assert.equal(isValidFactoryJobTransition("qa_review", "completed"), true);
    assert.equal(isValidFactoryJobTransition("failed", "pending"), true);
    assert.equal(isValidFactoryJobTransition("completed", "pending"), false);
    assert.throws(
      () => assertFactoryJobTransition("completed", "running"),
      /Invalid factory job transition/
    );
  });

  it("parses a strict factory chapter heading", () => {
    const parsed = parseFactoryChapter(
      "# Chương 8: Dư âm Long địa\n\nSáng hôm sau trời quang.",
      8
    );
    assert.ok(parsed);
    assert.equal(parsed.title, "Dư âm Long địa");
    assert.deepEqual(parsed.content, ["Sáng hôm sau trời quang."]);
    assert.equal(parsed.number, 8);
  });

  it("rejects missing or mismatched chapter heading", () => {
    assert.equal(parseFactoryChapter("Chương 8\nNội dung.", 8), null);
    const result = evaluateChapterQuality({
      title: "# Chương 9: Sai số",
      content: "Nội dung chương dài đủ câu. ".repeat(60),
      summary: "Tóm tắt.".repeat(40),
      expectedNumber: 8,
      minWords: 100,
      maxWords: 400,
    });
    assert.ok(result.hardErrors.some((issue) => issue.includes("không khớp")));
  });

  it("passes a complete Vietnamese chapter in range", () => {
    const body = Array.from({ length: 12 }, (_, i) =>
      `Câu kể thứ ${i + 1} của Tuệ Minh trong căn phòng yên tĩnh."`
    ).join(" ");
    const summary = Array.from({ length: 180 }, (_, i) => `ý${i + 1}`).join(" ");
    const result = evaluateChapterQuality({
      title: "# Chương 8: Dư âm",
      content: body,
      summary,
      expectedNumber: 8,
      minWords: 100,
      maxWords: 400,
    });
    assert.equal(result.hardErrors.length, 0);
  });

  it("flags truncation and chatbot refusal", () => {
    const truncated = evaluateChapterQuality({
      title: "# Chương 8: Dư âm",
      content: "Tuệ Minh bước tới cửa và dừng lại trước khi " + "một câu chưa hoàn chỉnh ".repeat(20),
      summary: "Tóm tắt".repeat(180),
      expectedNumber: 8,
      minWords: 100,
      maxWords: 400,
    });
    assert.ok(truncated.hardErrors.length > 0);

    const refused = evaluateChapterQuality({
      title: "# Chương 8: Dư âm",
      content: "Xin lỗi, tôi không thể viết chương truyện này.",
      summary: "Tóm tắt",
      expectedNumber: 8,
      minWords: 100,
      maxWords: 400,
    });
    assert.ok(refused.hardErrors.some((issue) => issue.includes("từ chối")));
  });

  it("warns for short, long, duplicate or missing summary content", () => {
    const result = evaluateChapterQuality({
      title: "# Chương 8: Dư âm",
      content: "Dòng lặp lại. Dòng lặp lại.",
      summary: "",
      expectedNumber: 8,
      minWords: 150,
      maxWords: 400,
      previousEnding: "Dòng lặp lại.",
    });
    assert.ok(result.softWarnings.some((issue) => issue.includes("Số chữ")));
    assert.ok(result.softWarnings.some((issue) => issue.includes("tóm tắt")));

    const characterResult = evaluateChapterQuality({
      title: "# Chương 8: Dư âm",
      content: "Một chương có nội dung đủ dài để kiểm tra quy tắc tóm tắt theo ký tự.",
      summary: "Tóm tắt ngắn",
      expectedNumber: 8,
      minWords: 1,
      maxWords: 400,
    });
    assert.ok(characterResult.softWarnings.some((issue) => issue.includes("ký tự") && issue.includes("150-250")));
  });

  it("schedules 20:00 Vietnam time and avoids busy slots", () => {
    const morning = computeNextPublishSlot({
      now: new Date("2026-11-30T03:00:00.000Z"),
      publishTimeLocal: "20:00",
    });
    assert.equal(morning, "2026-11-30T13:00:00.000Z");

    const busy = computeNextPublishSlot({
      now: new Date("2026-11-30T03:00:00.000Z"),
      lastBusyAt: "2026-11-30T13:00:00.000Z",
      existingPublishAt: ["2026-11-30T13:00:00.000Z"],
      publishTimeLocal: "20:00",
    });
    assert.equal(busy, "2026-12-01T13:00:00.000Z");
  });

  it("keeps legacy interval-hour scheduling", () => {
    const slot = computeNextPublishSlot({
      now: new Date("2026-11-30T10:00:00.000Z"),
      intervalHours: 24,
      publishTimeLocal: "20:00",
    });
    assert.equal(slot, "2026-11-30T13:00:00.000Z");
  });

  it("formats Vietnam dates and parses local schedule inputs", () => {
    assert.equal(formatVietnamDateKey("2026-11-30T13:00:00.000Z"), "2026-11-30");
    assert.equal(parseVietnamLocalInput("2026-11-30T20:00"), "2026-11-30T13:00:00.000Z");
    assert.throws(() => parseVietnamLocalInput("invalid"), /publishAt/);
  });

  it("includes cross-provider continuity metadata in buildFactoryPrompt", () => {
    const prompt = buildFactoryPrompt({
      novelTitle: "Huyền Sử Gia Tộc",
      novelSynopsis: "Gia tộc giữ ký ức Long địa.",
      targetChapter: 21,
      recentSummaries: [
        {
          novelSlug: "vox-famiglia",
          chapterNumber: 20,
          summary: "Bốn người xuống giếng khô dưới Long địa.",
          keyEvents: "Phát hiện khối đá ghi âm thanh.",
          characterStates: "Lam giữ lời hứa với Kiên Định.",
          createdAt: "2026-12-07T00:00:00Z",
        },
      ],
      recentMissingSummaries: [
        {
          number: 19,
          title: "Đêm trước giếng khô",
          snippet: "Cả đội chuẩn bị dây thừng và đèn đo.",
        },
      ],
      previousChapterNumber: 20,
      previousChapterTitle: "Ba nguồn",
      previousChapterTail: "Tiếng ghi ấy đang chờ ai đó đặt tai xuống.",
    });

    assert.ok(prompt.includes("Gia tộc giữ ký ức Long địa."));
    assert.ok(prompt.includes("Phát hiện khối đá ghi âm thanh."));
    assert.ok(prompt.includes("Lam giữ lời hứa với Kiên Định."));
    assert.ok(prompt.includes("Chương 19 (Đêm trước giếng khô)"));
    assert.ok(prompt.includes('Chương 20: "Ba nguồn"'));
  });

  it("builds and parses structured chapter summary and bible sync outputs", () => {
    const summaryPrompt = buildChapterSummaryPrompt({
      chapterNumber: 20,
      title: "Ba nguồn",
      chapterText: "Nội dung chương 20 đầy đủ.",
      previousSummary: "Chương 19 chuẩn bị xuống giếng.",
    });
    assert.ok(summaryPrompt.includes("Nội dung chương 20 đầy đủ."));
    assert.ok(summaryPrompt.includes("Chương 19 chuẩn bị xuống giếng."));

    const parsedJson = parseChapterSummaryOutput(
      '```json\n{"summary":"Tóm tắt ngắn.","keyEvents":"Sự kiện A.","characterStates":"Lam bình tĩnh."}\n```'
    );
    assert.deepEqual(parsedJson, {
      summary: "Tóm tắt ngắn.",
      keyEvents: "Sự kiện A.",
      characterStates: "Lam bình tĩnh.",
    });

    const fallback = parseChapterSummaryOutput("Tóm tắt thuần không phải JSON.");
    assert.equal(fallback.summary, "Tóm tắt thuần không phải JSON.");
    assert.equal(fallback.keyEvents, "");

    const biblePrompt = buildStoryBibleSyncPrompt({
      novelTitle: "Huyền Sử Gia Tộc",
      chapterDigests: [{ number: 20, title: "Ba nguồn", excerpt: "Xuống giếng Long địa." }],
    });
    assert.ok(biblePrompt.includes("Xuống giếng Long địa."));
    const parsedBible = parseStoryBibleSyncOutput(
      '{"worldRules":"Có Long địa","characters":"Lam, Kiên Định","currentArc":"Khảo sát giếng"}'
    );
    assert.equal(parsedBible?.worldRules, "Có Long địa");
    assert.equal(parsedBible?.currentArc, "Khảo sát giếng");
  });

  it("normalizes chapter heading when model omits markdown hash", () => {
    const normalized = normalizeFactoryChapterOutput(
      "2527 chữ — đúng mục tiêu.\n\nChương 20: Ba nguồn\n\nGiếng khô nằm giữa Long địa.",
      20
    );
    assert.equal(normalized, "# Chương 20: Ba nguồn\n\nGiếng khô nằm giữa Long địa.");
    const parsed = parseFactoryChapter(normalized, 20);
    assert.ok(parsed);
    assert.equal(parsed.title, "Ba nguồn");

    const movedMarker = normalizeFactoryChapterOutput(
      "## 1\n# Chương 21: Thử nghiệm\n\nBốn người bước lên.",
      21
    );
    assert.equal(movedMarker, "# Chương 21: Thử nghiệm\n## 1\n\nBốn người bước lên.");
  });

  it("detects corrupted summaries and refuses to save truncated JSON", () => {
    assert.equal(isCorruptedChapterSummary('{\n  "summary": "Hội đồng gia tộc'), true);
    assert.equal(isCorruptedChapterSummary("48 chars.\nSum: 70 +"), true);
    assert.equal(isCorruptedChapterSummary("Tuệ Minh nhận bản đồ giếng khô từ cô Sáu."), false);

    const broken = parseChapterSummaryOutput('{\n  "summary": "Bị cắt giữa chừng');
    assert.equal(broken.summary, "");
  });

  it("detects chapter structure hints and builds 4-tier deep context & 2-step prompts", () => {
    const structureGuide = detectChapterStructureHint([
      { number: 18, title: "Gia phả", content: ["## 1", "Đoạn mở đầu.", "## 2", "Đoạn hai."] },
      { number: 19, title: "Giếng khô", content: ["## 1", "Cô Sáu đến.", "## 2", "Bản đồ cũ."] },
    ]);
    assert.ok(structureGuide.includes("## 1"));

    const prompt = buildFactoryPrompt({
      novelTitle: "Huyền Sử Gia Tộc",
      targetChapter: 21,
      earlierSummaries: [
        {
          novelSlug: "vox-famiglia",
          chapterNumber: 1,
          summary: "Mở đầu tại Gia Định.",
          keyEvents: "Phát hiện LẠC.",
          characterStates: "",
          createdAt: "2026-12-01T00:00:00Z",
        },
        {
          novelSlug: "vox-famiglia",
          chapterNumber: 2,
          summary: '{"summary":"rác cắt cụt',
          keyEvents: "",
          characterStates: "",
          createdAt: "2026-12-01T00:00:00Z",
        },
      ],
      recentFullChapters: [
        { number: 20, title: "Ba nguồn", content: ["## 1", "Bốn người xuống giếng khô."] },
      ],
      structureGuide,
      minWords: 1500,
      maxWords: 4000,
    });

    assert.ok(prompt.includes("Ch. 1: Mở đầu tại Gia Định."));
    assert.equal(prompt.includes("rác cắt cụt"), false);
    assert.ok(prompt.includes("Nguyên văn các chương gần nhất"));
    assert.ok(prompt.includes("Bốn người xuống giếng khô."));
    assert.ok(prompt.includes("4.000"));

    const outlinePrompt = buildChapterOutlinePrompt({
      novelTitle: "Huyền Sử Gia Tộc",
      targetChapter: 21,
      targetWords: 2500,
      minWords: 1500,
      maxWords: 4000,
      structureGuide,
      contextPrompt: prompt,
    });
    assert.ok(outlinePrompt.includes("DÀN Ý PHÂN CẢNH"));

    const revisionPrompt = buildWordCountRevisionPrompt({
      targetChapter: 21,
      currentWordCount: 5258,
      targetWords: 2500,
      minWords: 1500,
      maxWords: 4000,
      draftText: "# Chương 21: Thử\n\nNội dung.",
    });
    assert.ok(revisionPrompt.includes("5.258"));
    assert.ok(revisionPrompt.includes("4.000"));
  });

  it("builds targeted draft polish prompts with bible and previous ending", () => {
    const prompt = buildDraftPolishPrompt({
      novelTitle: "Huyền Sử Gia Tộc",
      targetChapter: 22,
      targetWords: 2500,
      minWords: 1500,
      maxWords: 4000,
      instruction: "Sửa xưng hô giữa Tuệ Minh và LẠC ở đoạn cuối.",
      currentTitle: "# Chương 22: Dấu vết cũ",
      currentContent: "Đoạn một.\n\nĐoạn hai.",
      bible: {
        novelSlug: "vox-famiglia",
        worldRules: "Long địa ghi ký ức.",
        characters: "Tuệ Minh, LẠC",
        plotOutline: "",
        styleGuide: "Tiết chế tính từ.",
        currentArc: "Khảo sát giếng",
        targetWords: 2500,
        updatedAt: "2026-12-07T00:00:00Z",
      },
      previousEnding: "Ánh đèn tắt lịm dưới đáy giếng.",
    });

    assert.ok(prompt.includes("Chương 22"));
    assert.ok(prompt.includes("Sửa xưng hô giữa Tuệ Minh và LẠC ở đoạn cuối."));
    assert.ok(prompt.includes("Long địa ghi ký ức."));
    assert.ok(prompt.includes("Ánh đèn tắt lịm dưới đáy giếng."));
    assert.ok(prompt.includes("# Chương 22: Dấu vết cũ"));
  });

  it("preserves criticReport and revisionHistory through mergeDraftQaJson (Polish & Approve regression)", () => {
    const criticReport = {
      overallScore: 8.2,
      verdict: "approve",
      summary: "Nhịp ổn, giữ được không khí.",
      dimensions: {
        pacing: 8,
        characterConsistency: 9,
        proseQuality: 8,
        hookAndTension: 8,
      },
      issues: [
        {
          severity: "minor",
          location: "Đoạn 4",
          description: "Hơi lặp từ 'bóng tối'.",
          suggestion: "Đổi thành 'khoảng mờ'.",
        },
      ],
      checkedAt: "2026-12-10T10:00:00.000Z",
    };

    const existingQaJson: Record<string, unknown> = {
      passed: true,
      wordCount: 2450,
      criticReport,
      customField: "keep-me",
    };

    const qa = evaluateChapterQuality({
      title: "# Chương 22: Dấu vết cũ",
      expectedNumber: 22,
      content: "Đoạn một đủ dài. ".repeat(120),
      summary: "Tóm tắt chương thử nghiệm.",
      minWords: 100,
      maxWords: 3000,
    });

    const afterPolish = mergeDraftQaJson({
      previousQaJson: existingQaJson,
      qa,
      keyEvents: "Tìm thấy nhật ký cũ.",
      characterStates: "Tuệ Minh thận trọng.",
      revisionHistory: [{ at: "2026-12-10T10:05:00.000Z", instruction: "Gọt lại đoạn mở" }],
    });

    assert.deepEqual(afterPolish.criticReport, criticReport);
    assert.equal(afterPolish.keyEvents, "Tìm thấy nhật ký cũ.");
    assert.equal(afterPolish.customField, "keep-me");
    assert.equal(Array.isArray(afterPolish.revisionHistory), true);

    const afterApprove = mergeDraftQaJson({
      previousQaJson: afterPolish,
      qa,
      keyEvents: "Tìm thấy nhật ký cũ (đã duyệt).",
      characterStates: "Tuệ Minh thận trọng.",
    });

    assert.deepEqual(afterApprove.criticReport, criticReport);
    assert.equal(afterApprove.keyEvents, "Tìm thấy nhật ký cũ (đã duyệt).");
    assert.equal(Array.isArray(afterApprove.revisionHistory), true);
  });

  it("Prompt v1.1 strips recent full chapters from Outline while keeping Writer identical except target word calibration", () => {
    const fullBody = "Đoạn văn mẫu đủ dài để mô phỏng chương gần nhất. ".repeat(180);
    const sharedOpts = {
      novelTitle: "Bàn Long",
      targetChapter: 25,
      bible: {
        novelSlug: "ban-long",
        worldRules: "Quy tắc tu luyện.",
        characters: "Lâm Phong, Lão Sư",
        plotOutline: "Cốt truyện chính.",
        styleGuide: "Nhịp chắc, ít tính từ.",
        currentArc: "Arc Thử Luyện",
        targetWords: 2500,
        updatedAt: "2026-12-07T00:00:00Z",
      },
      recentSummaries: [
        {
          novelSlug: "ban-long",
          chapterNumber: 24,
          summary: "Lâm Phong rời học viện.",
          keyEvents: "Nhận mật thư.",
          characterStates: "Cảnh giác.",
          createdAt: "2026-12-07T00:00:00Z",
        },
      ],
      recentFullChapters: [
        { number: 23, title: "Chương 23", content: [fullBody] },
        { number: 24, title: "Chương 24", content: [fullBody] },
      ],
      targetWords: 2500,
      minWords: 1500,
      maxWords: 4000,
    };

    const writerV1 = buildFactoryPrompt({
      ...sharedOpts,
      promptVersion: LEGACY_PROMPT_VERSION,
    });
    const writerV11 = buildFactoryPrompt({
      ...sharedOpts,
      promptVersion: CURRENT_PROMPT_VERSION,
    });

    // Only the [Mở đầu & Mục tiêu chữ] line (index 1) should differ between Writer v1 and v1.1
    const v1Rest = writerV1.split("\n\n").slice(2).join("\n\n");
    const v11Rest = writerV11.split("\n\n").slice(2).join("\n\n");
    assert.equal(v11Rest, v1Rest);
    assert.ok(writerV11.includes("2.875"));

    const outlineV1 = buildChapterOutlinePrompt({
      novelTitle: "Bàn Long",
      targetChapter: 25,
      targetWords: 2500,
      minWords: 1500,
      maxWords: 4000,
      contextPrompt: writerV1,
      includeRecentFullChapters: true,
    });
    const outlineV11 = buildChapterOutlinePrompt({
      novelTitle: "Bàn Long",
      targetChapter: 25,
      targetWords: 2500,
      minWords: 1500,
      maxWords: 4000,
      contextPrompt: writerV11,
      previousChapterTail: "Đoạn kết Chương 24.",
    });

    assert.equal(outlineV1.includes("## Nguyên văn các chương gần nhất"), true);
    assert.equal(outlineV11.includes("## Nguyên văn các chương gần nhất"), false);
    assert.equal(outlineV11.includes("Đoạn kết Chương 24."), true);
    const savedChars = outlineV1.length - outlineV11.length;
    assert.ok(savedChars > 10_000, `Expected >10k chars saved, got ${savedChars}`);
  });

  it("applies ±10% configurable word count tolerance before triggering word_count revision", () => {
    const insideTolerance = evaluateWordCountDiscipline({
      wordCount: 1380,
      minWords: 1500,
      maxWords: 4000,
      toleranceRatio: 0.1,
    });
    assert.equal(insideTolerance.shouldRevise, false);
    assert.equal(insideTolerance.softMinWords, 1350);
    assert.ok(insideTolerance.softWarning?.includes("±10%"));

    const outsideTolerance = evaluateWordCountDiscipline({
      wordCount: 1250,
      minWords: 1500,
      maxWords: 4000,
      toleranceRatio: 0.1,
    });
    assert.equal(outsideTolerance.shouldRevise, true);

    const stripped = stripRecentFullChaptersSection(
      "A\n\n## Nguyên văn các chương gần nhất\nNôi dung dài\n\n## 2\nCảnh hai trong truyện\n\n## Hồ sơ Arc & Beat Sheet dẫn hướng\nArc 1"
    );
    assert.equal(stripped.includes("Nôi dung dài"), false);
    assert.equal(stripped.includes("Cảnh hai trong truyện"), false);
    assert.ok(stripped.includes("## Hồ sơ Arc"));
    assert.equal(
      calibrateWordTargetForPrompt({ targetWords: 2500, minWords: 1500, maxWords: 4000 })
        .promptTargetWords,
      2875
    );
  });

  it("enforces strict floor by default and scales auto-scene chunking for 3000-5000+ words", () => {
    const strict3000 = evaluateWordCountDiscipline({
      wordCount: 2600,
      minWords: 2700,
      maxWords: 3600,
      targetWords: 3000,
    });
    assert.equal(strict3000.softMinWords, 2700);
    assert.equal(strict3000.shouldRevise, true);

    const cal5000 = calibrateWordTargetForPrompt({
      targetWords: 5000,
      minWords: 4500,
      maxWords: 5200,
    });
    assert.equal(cal5000.promptTargetWords, 6000);
    assert.equal(computeChapterMaxOutputTokens(5000), 16048);

    const scenes3000 = buildAutoScenePlan({ targetWords: 3000 });
    assert.equal(scenes3000.length, 3);

    const scenes5000 = buildAutoScenePlan({
      targetWords: 5000,
      outline: "## 1: Mở đầu\nGặp lại cố nhân.\n## 2: Xung đột\nGiao đấu.\n## 3: Lật kèo\nPhản đòn.\n## 4: Kết\nRời đi.",
    });
    assert.equal(scenes5000.length, 4);
    const totalBudget = scenes5000.reduce((sum, s) => sum + s.targetWords, 0);
    assert.ok(totalBudget >= 5000);

    const sampleChapter = "# Chương 10: Bão đêm\n\n## 1\n\nĐoạn một ngắn.\n\n## 2\n\nĐoạn hai dài hơn một chút để kiểm tra tách cảnh.";
    const split = splitDraftIntoSections(sampleChapter);
    assert.equal(split.headingLine, "# Chương 10: Bão đêm");
    assert.equal(split.sections.length, 2);
    const rebuilt = reassembleSectionsToChapter(split.headingLine, split.sections);
    assert.equal(rebuilt.includes("## 1"), true);
    assert.equal(rebuilt.includes("## 2"), true);

    const expPrompt = buildSceneExpansionPrompt({
      targetChapter: 10,
      sectionMarker: "## 1",
      sectionText: "Đoạn một ngắn.",
      currentSectionWords: 4,
      desiredSectionWords: 1200,
    });
    assert.equal(expPrompt.includes("1.200"), true);
  });
});

