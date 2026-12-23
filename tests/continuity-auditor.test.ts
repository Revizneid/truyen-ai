import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  applyParagraphReplacements,
  buildAuditFixPrompt,
  buildDeepContinuityAuditPrompt,
  computeAuditScoreFromIssues,
  findRelevantParagraphIndices,
  parseAuditFixOutput,
  parseDeepContinuityAuditOutput,
  runStaticContinuityAudit,
} from "../src/lib/continuity-auditor.ts";
import { buildContinuityCriticPrompt } from "../src/lib/factory-critic.ts";
import type { ChapterSummary, StoryBible } from "../src/types/novel.ts";

describe("Story Continuity Auditor (2-tier)", () => {
  it("flags deceased character reappearing outside flashback context and ignores flashbacks", () => {
    const bible: StoryBible = {
      novelSlug: "audit-test",
      worldRules: "",
      characters: "",
      plotOutline: "",
      styleGuide: "",
      currentArc: "",
      structuredEntities: [
        {
          id: "e1",
          name: "Trần Minh",
          role: "Sư phụ",
          currentState: "Đã mất ở Ch.2",
          status: "deceased",
        },
      ],
      targetWords: 2000,
      updatedAt: "2026-12-01T00:00:00Z",
    };
    const filler = "Ngọn gió đêm thổi qua mái ngói cũ ngoài sân vắng. ".repeat(45);
    const result = runStaticContinuityAudit({
      bible,
      summaries: [],
      startChapter: 1,
      endChapter: 4,
      chapters: [
        { number: 1, title: "Khởi đầu", content: ["Trần Minh dạy đồ đệ kiếm pháp. " + filler] },
        { number: 2, title: "Biệt ly", content: ["Trần Minh qua đời trong đêm mưa. " + filler] },
        {
          number: 3,
          title: "Hồi ức",
          content: ["Lâm Khải nhớ lại lời Trần Minh từng dặn trước khi đi xa. " + filler],
        },
        {
          number: 4,
          title: "Bất ngờ",
          content: ["Trần Minh đẩy cửa bước vào phòng họp và ngồi xuống ghế chủ tọa. " + filler],
        },
      ],
    });

    const deadIssues = result.issues.filter((i) => i.category === "dead_character");
    assert.equal(deadIssues.length, 1);
    assert.equal(deadIssues[0].severity, "high");
    assert.deepEqual(deadIssues[0].chapterNumbers, [2, 4]);
  });

  it("detects pronoun drift, stale hooks, missing/corrupted memory, structure gaps, and glossary mismatch", () => {
    const bible: StoryBible = {
      novelSlug: "audit-test",
      worldRules: "",
      characters: "",
      plotOutline: "",
      styleGuide: "",
      loreGlossary: "Trường Sơn Phủ: đại bản doanh phía bắc",
      pronounMatrix: [
        {
          id: "p1",
          from: "Lâm Khải",
          to: "Cô Sáu",
          selfAs: "cháu",
          callAs: "cô",
          context: "gia tộc",
        },
      ],
      continuityLedger: [
        {
          id: "h1",
          kind: "item",
          title: "Chìa khóa đồng",
          status: "open",
          introducedChapter: 1,
        },
      ],
      targetWords: 2000,
      updatedAt: "2026-12-01T00:00:00Z",
    };

    const filler = "Không gian lặng yên dưới ánh đèn vàng nhạt bên hiên nhà cổ. ".repeat(45);
    const summaries: ChapterSummary[] = [
      {
        novelSlug: "audit-test",
        chapterNumber: 1,
        summary: "Lâm Khải nhặt được chìa khóa đồng ở cổng phủ.",
        keyEvents: "Chìa khóa đồng",
        characterStates: "Bình ổn",
        createdAt: "2026-12-01T00:00:00Z",
      },
      {
        novelSlug: "audit-test",
        chapterNumber: 2,
        summary: '{"summary": "corrupted json without closing brace',
        keyEvents: "",
        characterStates: "",
        createdAt: "2026-12-01T00:00:00Z",
      },
    ];

    const result = runStaticContinuityAudit({
      bible,
      summaries,
      startChapter: 1,
      endChapter: 20,
      staleHookGap: 15,
      chapters: [
        { number: 1, title: "Bí mật", content: ["Chìa khóa đồng nằm trên bàn gỗ. " + filler] },
        {
          number: 2,
          title: "Bí mật",
          content: [
            `Lâm Khải nhìn Cô Sáu rồi quát: "Mày không biết chuyện ở Truong Son Phu đâu!" ${filler}`,
          ],
        },
        { number: 20, title: "Khép lại", content: ["Đoạn ngắn."] },
      ],
    });

    assert.ok(result.issues.some((i) => i.category === "structure_gap" && i.chapterNumbers.includes(20)));
    assert.ok(result.issues.some((i) => i.category === "structure_gap" && i.message.includes("trùng tiêu đề")));
    assert.ok(result.issues.some((i) => i.category === "missing_memory" && i.message.includes("Thiếu tóm tắt")));
    assert.ok(result.issues.some((i) => i.category === "missing_memory" && i.message.includes("JSON")));
    assert.ok(result.issues.some((i) => i.category === "pronoun_drift"));
    assert.ok(result.issues.some((i) => i.category === "stale_hook"));
    assert.ok(result.issues.some((i) => i.category === "glossary_mismatch"));
    assert.ok(computeAuditScoreFromIssues(result.issues) < 100);
  });

  it("builds and parses deep continuity audit prompts with seams and injects Bible structures into Critic", () => {
    const bible: StoryBible = {
      novelSlug: "audit-test",
      worldRules: "Không được hồi sinh người chết.",
      characters: "Lâm Khải: nhân vật chính.",
      plotOutline: "Truy tìm di thư.",
      styleGuide: "Gọn.",
      currentArc: "Arc 1",
      structuredEntities: [{ id: "e1", name: "Lão Tam", status: "deceased", currentState: "Chết Ch.1" }],
      pronounMatrix: [{ id: "p1", from: "Lâm Khải", to: "Cô Sáu", selfAs: "cháu", callAs: "cô" }],
      continuityLedger: [{ id: "l1", kind: "hook", title: "Vết sẹo cổ", status: "open", introducedChapter: 1 }],
      targetWords: 2000,
      updatedAt: "2026-12-01T00:00:00Z",
    };

    const deepPrompt = buildDeepContinuityAuditPrompt({
      novelTitle: "Huyền Sử",
      startChapter: 1,
      endChapter: 2,
      bible,
      arcs: [],
      summaries: [
        {
          novelSlug: "audit-test",
          chapterNumber: 1,
          summary: "Lão Tam qua đời.",
          keyEvents: "Chết",
          characterStates: "Lão Tam chết",
          createdAt: "2026-12-01T00:00:00Z",
        },
      ],
      chapters: [
        { number: 1, title: "Một", content: ["Đoạn kết chương một tại bến sông."] },
        { number: 2, title: "Hai", content: ["Đoạn mở chương hai ở trên núi."] },
      ],
      includeSeams: true,
    });

    assert.ok(deepPrompt.includes("Lão Tam"));
    assert.ok(deepPrompt.includes("Ma trận xưng hô"));
    assert.ok(deepPrompt.includes("Vết sẹo cổ"));
    assert.ok(deepPrompt.includes("Nối mạch Ch.1 → Ch.2"));

    const parsed = parseDeepContinuityAuditOutput(
      '```json\n{"overallScore": 72, "summary": "Có 1 mâu thuẫn lớn.", "issues": [{"category": "dead_character", "severity": "high", "chapterNumbers": [1, 2, 1], "evidence": "Xuất hiện ở Ch.2", "message": "Lão Tam tái xuất vô lý", "suggestion": "Đổi thành cảnh hồi ức"}]}\n```'
    );
    assert.ok(parsed);
    assert.equal(parsed.overallScore, 72);
    assert.equal(parsed.issues.length, 1);
    assert.equal(parsed.issues[0].source, "llm");
    assert.deepEqual(parsed.issues[0].chapterNumbers, [1, 2]);

    const criticPrompt = buildContinuityCriticPrompt({
      novelTitle: "Huyền Sử",
      targetChapter: 3,
      bible,
      draftTitle: "Chương 3",
      paragraphs: ["Đoạn văn kiểm tra."],
    });
    assert.ok(criticPrompt.includes("Thực thể có cấu trúc"));
    assert.ok(criticPrompt.includes("DECEASED"));
    assert.ok(criticPrompt.includes("Ma trận xưng hô bắt buộc"));
    assert.ok(criticPrompt.includes("Vết sẹo cổ"));
  });

  it("matches relevant paragraphs and applies surgical AI fix replacements safely", () => {
    const paragraphs = [
      "Mở đầu buổi sáng trên đỉnh Thanh Vân, sương mù còn giăng kín lối đá.",
      "Đạo Huyền Chân Nhân nhắc lại quyết định dời lịch Thất Mạch Hội Võ sớm mười năm.",
      "Điền Bất Dịch quay sang dặn dò đệ tử chuẩn bị cho kỳ tỉ thí nội bộ sắp tới.",
      "Trương Tiểu Phàm lặng lẽ bước ra sau bếp củi nhóm lửa.",
    ];

    const matched = findRelevantParagraphIndices(
      paragraphs,
      "Chương 8 lặp lại thông báo dời lịch Thất Mạch Hội Võ sớm mười năm của Đạo Huyền Chân Nhân."
    );
    assert.equal(matched[0], 1);

    const fixPrompt = buildAuditFixPrompt({
      novelTitle: "Tru Tiên Test",
      chapterNumber: 8,
      chapterTitle: "Tỉ thí nội bộ",
      paragraphs,
      issue: {
        category: "timeline_conflict",
        severity: "medium",
        chapterNumbers: [7, 8],
        evidence: "Lặp lại thông báo dời lịch Thất Mạch Hội Võ.",
        message: "Trùng thông báo từ Chương 7.",
        suggestion: "Tinh chỉnh lại đoạn 2 để tập trung vào tỉ thí nội bộ.",
      },
      focusParagraphIndices: matched,
    });
    assert.ok(fixPrompt.includes("[Đoạn 2] [ƯU TIÊN]"));
    assert.ok(fixPrompt.includes("Tinh chỉnh lại đoạn 2"));

    const parsed = parseAuditFixOutput(
      '```json\n{"explanation": "Cắt lặp thông báo dời lịch.", "replacements": [{"paragraphIndex": 2, "newText": "[Đoạn 2] Không khí chuẩn bị tại Đại Trúc Phong trở nên căng thẳng hơn trước ngày tỉ thí."}, {"paragraphIndex": 2, "newText": "Duplicate ignored"}]}\n```'
    );
    assert.ok(parsed);
    assert.equal(parsed.replacements.length, 1);
    assert.equal(parsed.replacements[0].paragraphIndex, 2);
    assert.ok(!parsed.replacements[0].newText.startsWith("[Đoạn"));

    const applied = applyParagraphReplacements(paragraphs, parsed.replacements);
    assert.equal(applied.appliedCount, 1);
    assert.equal(applied.nextParagraphs[0], paragraphs[0]);
    assert.equal(applied.nextParagraphs[1], "Không khí chuẩn bị tại Đại Trúc Phong trở nên căng thẳng hơn trước ngày tỉ thí.");
    assert.equal(applied.nextParagraphs[2], paragraphs[2]);
  });

  it("builds lens-specific Publishing House editor prompts and parses full Editorial Letter JSON", () => {
    const devPrompt = buildDeepContinuityAuditPrompt({
      novelTitle: "Tru Tiên Test",
      startChapter: 7,
      endChapter: 19,
      lens: "developmental",
      bible: null,
      arcs: [],
      summaries: [
        {
          novelSlug: "tru-tien-test",
          chapterNumber: 7,
          summary: "Thông báo dời lịch Thất Mạch Hội Võ.",
          keyEvents: "Dời lịch",
          characterStates: "Chuẩn bị",
          createdAt: "2026-12-01T00:00:00Z",
        },
      ],
      chapters: [{ number: 7, title: "Dời lịch", content: ["Nội dung chương bảy."] }],
    });
    assert.ok(devPrompt.includes("Tổng biên tập"));
    assert.ok(devPrompt.includes("pacing_drag"));
    assert.ok(devPrompt.includes("scorecard"));

    const parsed = parseDeepContinuityAuditOutput(`\`\`\`json
{
  "overallScore": 76,
  "verdict": "major_revision",
  "summary": "Nhịp truyện đoạn Ch.7–19 bị chùng.",
  "editorialMemo": "Thế giới dựng tốt nhưng xung đột nhân vật chưa leo thang rõ.",
  "scorecard": {
    "logic": 90,
    "pacing": 68,
    "character": 74,
    "stakes": 70,
    "prose": 80,
    "retention": 72
  },
  "strengths": ["Không khí cổ phong đặc trưng."],
  "readerDropRisks": ["Ch.14–19 lặp cảm xúc hoài nghi chưa có bước ngoặt."],
  "proposals": [
    {
      "priority": "high",
      "title": "Đẩy sớm cao trào nghi kỵ",
      "rationale": "Giữ lực kéo độc giả trước khi xuống núi.",
      "actionPlan": "Thêm 1 cuộc đối chất trực diện ở Ch.19.",
      "chapterNumbers": [14, 19]
    }
  ],
  "issues": [
    {
      "category": "pacing_drag",
      "severity": "medium",
      "chapterNumbers": [7, 8],
      "evidence": "Lặp thông báo dời lịch ở cả 2 chương.",
      "message": "Chức năng cảnh Ch.8 trùng Ch.7.",
      "rationale": "Làm giảm cảm giác tiến triển cốt truyện.",
      "suggestion": "Cắt lặp ở Ch.8, tập trung tỉ thí nội bộ.",
      "options": [
        "Nhẹ: rút ngắn lời nhắc lại ở Ch.8.",
        "Cân bằng: mở Ch.8 bằng hành động luyện tập.",
        "Táo bạo: chèn một biến cố nhỏ trong sân luyện."
      ]
    }
  ]
}
\`\`\``);

    assert.ok(parsed);
    assert.ok(parsed.editorialLetter);
    assert.equal(parsed.editorialLetter.verdict, "major_revision");
    assert.equal(parsed.editorialLetter.scorecard.logic, 90);
    assert.equal(parsed.editorialLetter.scorecard.pacing, 68);
    assert.equal(parsed.editorialLetter.strengths.length, 1);
    assert.equal(parsed.editorialLetter.readerDropRisks.length, 1);
    assert.equal(parsed.editorialLetter.proposals.length, 1);
    assert.equal(parsed.editorialLetter.proposals[0].priority, "high");
    assert.equal(parsed.issues[0].category, "pacing_drag");
    assert.ok(parsed.issues[0].rationale?.includes("tiến triển"));
    assert.equal(parsed.issues[0].options?.length, 3);
  });
});

