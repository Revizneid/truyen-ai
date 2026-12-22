import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  bootstrapStructuredBibleFromText,
  packStudioContext,
  sanitizeChapterExcerptMarkdown,
} from "../src/lib/context-packer.ts";
import { buildFactoryPrompt } from "../src/lib/factory.ts";
import type { ChapterBlueprint, ChapterSummary, StoryArc, StoryBible } from "../src/types/novel.ts";

describe("Studio V2 Context Packer & Structured Bible bootstrap", () => {
  it("demotes embedded ## scene headings so prompt top-level headings stay clean", () => {
    const cleaned = sanitizeChapterExcerptMarkdown("## 1\nĐoạn mở.\n\n## 2\nĐoạn hai.");
    assert.ok(cleaned.includes("### Phân cảnh 1"));
    assert.ok(cleaned.includes("### Phân cảnh 2"));
    assert.equal(/^##\s+\d+/m.test(cleaned), false);
  });

  it("bootstraps structured entities and open hooks from free-text Bible and summaries", () => {
    const bible: StoryBible = {
      novelSlug: "demo",
      worldRules: "Tu luyện 9 tầng.",
      characters: "- Lâm Khải (Nhân vật chính): Cảnh giới Luyện Khí tầng 3\n- Cô Sáu: Chủ tiệm thuốc cổ",
      plotOutline: "Truy tìm bí kíp.",
      styleGuide: "Nhịp chắc.",
      currentArc: "Arc 1",
      loreGlossary: "- Minh Nguyệt Đảo: hòn đảo sương mù phía nam",
      targetWords: 2500,
      updatedAt: "2026-12-20T00:00:00Z",
    };
    const summaries: ChapterSummary[] = [
      {
        novelSlug: "demo",
        chapterNumber: 5,
        summary: "Lâm Khải nhận được chiếc chìa khóa đồng.",
        keyEvents: "Chiếc chìa khóa đồng còn vết nứt; Lời hẹn ba ngày sau ở bến đò",
        characterStates: "Lâm Khải cảnh giác",
        createdAt: "2026-12-20T00:00:00Z",
      },
    ];

    const boot = bootstrapStructuredBibleFromText({ bible, summaries });
    assert.equal(boot.structuredEntities.length, 3);
    assert.equal(boot.structuredEntities[0].name, "Lâm Khải");
    assert.equal(boot.structuredEntities[2].name, "Minh Nguyệt Đảo");
    assert.equal(boot.continuityLedger.length, 2);
    assert.equal(boot.continuityLedger[0].status, "open");
  });

  it("reduces prompt size by >60% on Chapter 100 using Arc grouping, 8-chapter sliding window, and Style Pack", () => {
    const bible: StoryBible = {
      novelSlug: "ban-long-sim",
      worldRules: "Hệ thống đấu khí & ma pháp.",
      characters: "Lâm Phong, Bối Bối, Đức Lâm",
      plotOutline: "Từ gia tộc nhỏ vươn ra Ngọc Lan đại lục.",
      styleGuide: "Văn phong gọn, giàu nhịp hành động. ## 1, ## 2, ## 3.",
      currentArc: "Arc 5",
      structuredEntities: [
        {
          id: "lam-phong",
          name: "Lâm Phong",
          aliases: ["Lâm Lôi"],
          role: "Nhân vật chính",
          currentState: "Thánh Vực đỉnh phong",
          status: "active",
        },
        {
          id: "nhan-vat-phu-cu",
          name: "Trưởng Lão Làng Ô Sơn",
          role: "Nhân vật Arc 1",
          currentState: "Đã ở lại quê cũ",
          status: "inactive",
        },
      ],
      pronounMatrix: [
        {
          id: "p1",
          from: "Lâm Phong",
          to: "Bối Bối",
          callAs: "Bối Bối",
          selfAs: "ta",
        },
        {
          id: "p2",
          from: "Trưởng Lão Làng Ô Sơn",
          to: "Dân làng",
          callAs: "các ngươi",
          selfAs: "lão phu",
        },
      ],
      continuityLedger: [
        {
          id: "hook-ngoc-lan",
          kind: "item",
          title: "Nhẫn Bàn Long chưa giải phong ấn tầng 3",
          status: "open",
          introducedChapter: 2,
        },
        {
          id: "hook-da-xong",
          kind: "hook",
          title: "Ân oán với Huyết Sát Giáo đã kết thúc",
          status: "resolved",
          introducedChapter: 15,
          resolvedChapter: 45,
        },
      ],
      stylePack: {
        exemplars: [
          "Gió đêm rít qua kẽ đá. Lâm Phong siết chặt chuôi trọng kiếm Hắc Ngọc, từng đường đấu khí lạnh lẽo cuộn dọc kinh mạch.",
        ],
        bannedPhrases: ["một cảm giác khó tả", "khóe môi khẽ nhếch"],
        characterVoices: [{ character: "Lâm Phong", voice: "Điềm tĩnh, ngắn gọn, ít nói thừa" }],
      },
      targetWords: 2500,
      updatedAt: "2026-12-20T00:00:00Z",
    };

    const arcs: StoryArc[] = [
      {
        id: 1,
        novelSlug: "ban-long-sim",
        arcIndex: 1,
        title: "Khởi đầu Ô Sơn",
        startChapter: 1,
        endChapter: 25,
        goal: "Thức tỉnh huyết mạch.",
        keyConflicts: "Gia tộc sa sút",
        resolutionTarget: "Rời Ô Sơn tiến vào học viện.",
        status: "completed",
        createdAt: "",
        updatedAt: "",
      },
      {
        id: 2,
        novelSlug: "ban-long-sim",
        arcIndex: 2,
        title: "Học viện Ân Tư Đặc",
        startChapter: 26,
        endChapter: 60,
        goal: "Rèn luyện điêu khắc và ma pháp.",
        keyConflicts: "Áp lực hoàng thất",
        resolutionTarget: "Đột phá Thất cấp chiến sĩ.",
        status: "completed",
        createdAt: "",
        updatedAt: "",
      },
      {
        id: 3,
        novelSlug: "ban-long-sim",
        arcIndex: 3,
        title: "Ma Thú Sơn Mạch",
        startChapter: 61,
        endChapter: 92,
        goal: "Tìm kiếm ma tinh Thánh Vực.",
        keyConflicts: "Đụng độ Ma Thú vương",
        resolutionTarget: "Thu phục Bối Bối và tiến vào Đế đô.",
        status: "completed",
        createdAt: "",
        updatedAt: "",
      },
    ];

    const allSummaries: ChapterSummary[] = Array.from({ length: 99 }, (_, idx) => ({
      novelSlug: "ban-long-sim",
      chapterNumber: idx + 1,
      summary: `Tóm tắt chi tiết diễn biến quan trọng của chương ${idx + 1} trong hành trình dài kỳ qua nhiều vùng đất mới.`,
      keyEvents: `Sự kiện quan trọng chương ${idx + 1}; manh mối huyết mạch và thế lực ngầm.`,
      characterStates: `Nhân vật ở trạng thái tiến cấp tại chương ${idx + 1}.`,
      createdAt: "",
    }));

    const fullBody = "Đoạn văn mẫu dài để mô phỏng nguyên văn chương gần nhất. ".repeat(160);
    const recentFullChapters = [
      { number: 98, title: "Chương 98", content: [fullBody] },
      { number: 99, title: "Chương 99", content: [fullBody] },
    ];

    const blueprint: ChapterBlueprint = {
      id: 100,
      novelSlug: "ban-long-sim",
      chapterNumber: 100,
      arcId: 4,
      workingTitle: "Đỉnh Phong Hội Ngộ",
      sceneBeats: [
        {
          sceneNumber: 1,
          title: "Khởi hành",
          summary: "Lâm Phong cùng Bối Bối tiến vào cổ điện.",
          targetWords: 800,
        },
      ],
      mustIncludeHooks: "Nhẫn Bàn Long rung động.",
      continuityNotes: "Giữ giọng trầm ổn.",
      status: "planned",
      createdAt: "",
      updatedAt: "",
    };

    const legacyPrompt = buildFactoryPrompt({
      novelTitle: "Bàn Long",
      targetChapter: 100,
      bible,
      earlierSummaries: allSummaries.slice(0, 93),
      recentSummaries: allSummaries.slice(93),
      recentFullChapters,
      chapterBlueprint: blueprint,
      targetWords: 2500,
      minWords: 1500,
      maxWords: 4000,
      promptVersion: "v1.1",
    });

    const packed = packStudioContext({
      novelTitle: "Bàn Long",
      targetChapter: 100,
      bible,
      arcs,
      chapterBlueprint: blueprint,
      earlierSummaries: allSummaries.slice(0, 91),
      recentSummaries: allSummaries.slice(91),
      recentFullChapters,
      recentChaptersMode: "auto",
      previousChapterNumber: 99,
      previousChapterTitle: "Chương 99",
      previousChapterTail: "Ánh sáng xanh lóe lên từ chiếc nhẫn cổ.",
      targetWords: 2500,
      minWords: 1500,
      maxWords: 4000,
    });

    assert.ok(packed.promptUsed.length < legacyPrompt.length * 0.4);
    assert.ok(packed.estimatedTokens <= 10_000);
    assert.equal(packed.promptUsed.includes("Lâm Phong"), true);
    assert.equal(packed.promptUsed.includes("Nhẫn Bàn Long chưa giải phong ấn tầng 3"), true);
    assert.equal(packed.promptUsed.includes("Ân oán với Huyết Sát Giáo đã kết thúc"), false);
    assert.equal(packed.promptUsed.includes("Trưởng Lão Làng Ô Sơn"), false);
    assert.equal(packed.recentFullChaptersIncluded.length, 0);

    // Respects pin/exclude overrides and keep-2 switch
    const overridden = packStudioContext({
      novelTitle: "Bàn Long",
      targetChapter: 100,
      bible,
      arcs,
      chapterBlueprint: blueprint,
      earlierSummaries: allSummaries.slice(0, 91),
      recentSummaries: allSummaries.slice(91),
      recentFullChapters,
      recentChaptersMode: "keep-2",
      pinnedContextIds: ["entity:nhan-vat-phu-cu"],
      excludedContextIds: ["style-pack"],
    });
    assert.equal(overridden.promptUsed.includes("Trưởng Lão Làng Ô Sơn"), true);
    assert.equal(overridden.promptUsed.includes("## Style Pack"), false);
    assert.deepEqual(overridden.recentFullChaptersIncluded, [98, 99]);
  });
});

