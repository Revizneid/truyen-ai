import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildFactoryPrompt } from "../src/lib/factory.ts";
import {
  buildBeatSheetBatchPrompt,
  buildProjectWizardPrompt,
  buildStoryArcRefinePrompt,
  formatBlueprintForWriterPrompt,
  mapChapterBlueprintRow,
  mapStoryArcRow,
  normalizeSceneBeats,
  parseBeatSheetBatchOutput,
  parseProjectWizardOutput,
  parseStoryArcRefineOutput,
  suggestArcPlanForChapters,
} from "../src/lib/studio.ts";

describe("story studio helpers", () => {
  it("builds and parses Project Wizard proposals with Story Bible and Arc roadmap", () => {
    const prompt = buildProjectWizardPrompt({
      titleHint: "Dấu Ấn Long Mạch",
      genre: "Kỳ Ảo",
      premise: "Một kỹ sư trắc địa phát hiện chuỗi giếng cổ dưới lòng Sài Gòn lưu giữ ký ức gia tộc.",
      mainCharacters: "Tuệ Minh, Kiên Định",
      plannedChapters: 30,
      targetWords: 2600,
      structureTemplate: "## 1, ## 2, ## 3",
    });

    assert.ok(prompt.includes("Dấu Ấn Long Mạch"));
    assert.ok(prompt.includes("30 chương"));
    assert.ok(prompt.includes("## 1, ## 2, ## 3"));

    const parsed = parseProjectWizardOutput(
      `\`\`\`json
{
  "title": "Dấu Ấn Long Mạch",
  "synopsis": "Văn án ngắn gọn.",
  "tags": ["kỳ ảo", "gia tộc"],
  "worldRules": "Long địa ghi lại giọng nói cổ.",
  "characters": "Tuệ Minh: kỹ sư; Kiên Định: chú họ.",
  "plotOutline": "3 hồi giải mã di tích.",
  "styleGuide": "Văn phong tối giản, chia ## 1, ## 2, ## 3.",
  "currentArc": "Mở đầu tại giếng khô.",
  "arcs": [
    {
      "arcIndex": 2,
      "title": "Mạch Ngầm Chuyển Động",
      "startChapter": 11,
      "endChapter": 22,
      "goal": "Tìm bản đồ gốc",
      "keyConflicts": "Tranh chấp gia phả",
      "resolutionTarget": "Mở cửa hầm số 2"
    },
    {
      "arcIndex": 1,
      "title": "Khởi Đầu Giếng Khô",
      "startChapter": 1,
      "endChapter": 10,
      "goal": "Khám phá âm thanh dưới đáy giếng",
      "keyConflicts": "Nghi ngờ nội bộ",
      "resolutionTarget": "Giải mã đoạn ghi âm đầu"
    }
  ]
}
\`\`\``,
      30
    );

    assert.ok(parsed);
    assert.equal(parsed.title, "Dấu Ấn Long Mạch");
    assert.equal(parsed.arcs.length, 2);
    assert.equal(parsed.arcs[0].arcIndex, 1);
    assert.equal(parsed.arcs[0].title, "Khởi Đầu Giếng Khô");
    assert.equal(parsed.arcs[1].arcIndex, 2);
    assert.equal(parseProjectWizardOutput("not json at all"), null);
  });

  it("builds and parses multi-chapter Beat Sheet plans cleanly", () => {
    const prompt = buildBeatSheetBatchPrompt({
      novelTitle: "Dấu Ấn Long Mạch",
      bible: {
        novelSlug: "dau-an-long-mach",
        worldRules: "Long địa phản hồi âm thanh.",
        characters: "Tuệ Minh, Kiên Định",
        plotOutline: "Truy tìm ký ức thất lạc.",
        styleGuide: "Tiết chế tính từ.",
        currentArc: "Arc 1",
        targetWords: 2500,
        updatedAt: "2026-12-07T00:00:00Z",
      },
      recentSummaries: [
        {
          chapterNumber: 3,
          title: "Âm Vang Đá Cổ",
          summary: "Cả nhóm xuống tầng 1.",
          keyEvents: "Thu âm tiếng vọng lạ.",
        },
      ],
      startChapter: 4,
      count: 2,
      targetWords: 2500,
    });

    assert.ok(prompt.includes("Chương 4 đến Chương 5"));
    assert.ok(prompt.includes("Long địa phản hồi âm thanh."));

    const blueprints = parseBeatSheetBatchOutput(
      JSON.stringify({
        blueprints: [
          {
            chapterNumber: 5,
            workingTitle: "Bản Đồ Chìm",
            sceneBeats: [
              { sceneNumber: 2, title: "Lần theo rãnh nước", summary: "Gặp dấu khắc cổ.", targetWords: 900 },
              { sceneNumber: 1, title: "Rạng sáng tại xưởng", summary: "Tuệ Minh phân tích phổ âm.", targetWords: 800 },
            ],
            mustIncludeHooks: "Chiếc la bàn đồng lệch 3 độ.",
            continuityNotes: "Giữ cách xưng hô chú-cháu.",
          },
          {
            chapterNumber: 4,
            workingTitle: "Dấu Vết Trên Vách",
            sceneBeats: [
              { sceneNumber: 1, title: "Soi đèn", summary: "Phát hiện ký hiệu gia tộc.", targetWords: 850 },
            ],
            mustIncludeHooks: "Ký tự cổ giống con dấu của ông nội.",
            continuityNotes: "Nối tiếp ngay sau khi tắt máy ghi âm.",
          },
        ],
      }),
      4,
      2
    );

    assert.equal(blueprints.length, 2);
    assert.equal(blueprints[0].chapterNumber, 4);
    assert.equal(blueprints[1].chapterNumber, 5);
    assert.equal(blueprints[1].sceneBeats[0].sceneNumber, 1);
    assert.equal(blueprints[1].sceneBeats[1].sceneNumber, 2);
    assert.equal(normalizeSceneBeats(null).length, 0);
  });

  it("injects Story Arc and Beat Sheet into buildFactoryPrompt and maps DB rows", () => {
    const arc = mapStoryArcRow({
      id: 10,
      novel_slug: "dau-an-long-mach",
      arc_index: 1,
      title: "Khởi Đầu Giếng Khô",
      start_chapter: 1,
      end_chapter: 10,
      goal: "Tìm hiểu nguồn phát sóng dưới giếng",
      key_conflicts: "Thiếu thiết bị & ngăn cản từ trưởng tộc",
      resolution_target: "Chạm tới buồng đá đầu tiên",
      status: "active",
      created_at: new Date("2026-12-07T00:00:00Z"),
      updated_at: new Date("2026-12-07T00:00:00Z"),
    });

    const bp = mapChapterBlueprintRow({
      id: 25,
      novel_slug: "dau-an-long-mach",
      chapter_number: 4,
      arc_id: 10,
      working_title: "Dấu Vết Trên Vách",
      scene_beats: JSON.stringify([
        { sceneNumber: 1, title: "Mở cảnh", summary: "Kiểm tra máy đo.", targetWords: 900 },
        { sceneNumber: 2, title: "Phát hiện", summary: "Thấy ký tự khắc chìm.", targetWords: 1100 },
      ]),
      must_include_hooks: "Con dấu gia tộc bằng đồng.",
      continuity_notes: "Giữ không khí tĩnh lặng.",
      status: "planned",
      created_at: "2026-12-07T00:00:00Z",
      updated_at: "2026-12-07T00:00:00Z",
    });

    const formatted = formatBlueprintForWriterPrompt({ blueprint: bp, activeArc: arc });
    assert.ok(formatted.includes("Arc 1: Khởi Đầu Giếng Khô"));
    assert.ok(formatted.includes("Con dấu gia tộc bằng đồng."));

    const fullPrompt = buildFactoryPrompt({
      novelTitle: "Dấu Ấn Long Mạch",
      targetChapter: 4,
      activeArc: arc,
      chapterBlueprint: bp,
    });
    assert.ok(fullPrompt.includes("Hồ sơ Arc & Beat Sheet dẫn hướng"));
    assert.ok(fullPrompt.includes("Dấu Vết Trên Vách"));
    assert.ok(fullPrompt.includes("Thấy ký tự khắc chìm."));
  });

  it("scales Project Wizard Arc count dynamically for 30, 100, 300, 1000, and 3000 chapters", () => {
    assert.equal(suggestArcPlanForChapters(15).arcCount, 2);
    assert.equal(suggestArcPlanForChapters(30).arcCount, 3);
    assert.equal(suggestArcPlanForChapters(100).arcCount, 6);
    assert.equal(suggestArcPlanForChapters(300).arcCount, 10);
    assert.equal(suggestArcPlanForChapters(1000).arcCount, 18);
    assert.equal(suggestArcPlanForChapters(3000).arcCount, 30);
    assert.equal(suggestArcPlanForChapters(9999).plannedChapters, 5000);
    assert.equal(suggestArcPlanForChapters(9999).arcCount, 40);

    const prompt300 = buildProjectWizardPrompt({
      genre: "Khoa Huyễn",
      premise: "Tu luyện tinh hải vượt qua đại nạn quái thú trên Địa Cầu.",
      plannedChapters: 300,
      targetWords: 2500,
    });
    assert.ok(prompt300.includes("ĐÚNG 10 Arc"));
    assert.ok(prompt300.includes("Chương 300"));

    const prompt1000 = buildProjectWizardPrompt({
      genre: "Huyền Huyễn",
      premise: "Hành trình vươn tới đỉnh cao chư thiên của một đệ tử ngoại môn.",
      plannedChapters: 1000,
      targetWords: 2500,
    });
    assert.ok(prompt1000.includes("1.000 chương"));
    assert.ok(prompt1000.includes("ĐÚNG 18 Arc"));

    const promptCustom = buildProjectWizardPrompt({
      genre: "Huyền Huyễn",
      premise: "Bản trường ca xuyên qua vạn giới cổ đại.",
      plannedChapters: 3000,
      desiredArcCount: 25,
      targetWords: 2500,
    });
    assert.ok(promptCustom.includes("3.000 chương"));
    assert.ok(promptCustom.includes("ĐÚNG 25 Arc"));
  });

  it("builds and parses Story Arc AI completion prompts with continuity context", () => {
    const prompt = buildStoryArcRefinePrompt({
      novelTitle: "Tinh Hải Du Ký",
      novelSynopsis: "Hành trình từ Địa Cầu ra vũ trụ.",
      bible: {
        novelSlug: "tinh-hai",
        worldRules: "Hệ thống cảnh giới tinh không.",
        characters: "Lâm Viễn.",
        plotOutline: "Tiến hóa lên đỉnh cao.",
        styleGuide: "Hào sảng.",
        currentArc: "Arc 5",
        targetWords: 2500,
        updatedAt: "2026-12-01T00:00:00Z",
      },
      existingArcs: [
        {
          id: 1,
          novelSlug: "tinh-hai",
          arcIndex: 5,
          title: "Quy Tông Vĩnh Hằng",
          startChapter: 241,
          endChapter: 300,
          goal: "Chinh phục Vũ Trụ Chi Chủ",
          keyConflicts: "Nguyên Thủy Vũ Trụ",
          resolutionTarget: "Phá giải nguồn gốc thôn phệ",
          status: "active",
          createdAt: "2026-12-01T00:00:00Z",
          updatedAt: "2026-12-01T00:00:00Z",
        },
      ],
      recentSummaries: [
        {
          chapterNumber: 300,
          summary: "Lâm Viễn mở ra cánh cửa hải ngoại tinh vực.",
          keyEvents: "Khai mở thông đạo mới.",
        },
      ],
      draft: {
        arcIndex: 6,
        startChapter: 301,
        endChapter: 360,
        title: "Hải Ngoại Tinh Vực",
        goal: "Khám phá nền văn minh cổ ngoài rìa vũ trụ",
      },
    });

    assert.ok(prompt.includes("Arc 6 (Chương 301–360)"));
    assert.ok(prompt.includes("Hải Ngoại Tinh Vực"));
    assert.ok(prompt.includes("Quy Tông Vĩnh Hằng"));
    assert.ok(prompt.includes("Khai mở thông đạo mới."));

    const parsed = parseStoryArcRefineOutput(
      '```json\n{"title": "Hải Ngoại Tinh Vực: Tàn Tích Cổ", "goal": "Khám phá tàn tích.", "keyConflicts": "Thế lực ngoại vực.", "resolutionTarget": "Thu hồi lõi cổ."}\n```'
    );
    assert.ok(parsed);
    assert.equal(parsed.title, "Hải Ngoại Tinh Vực: Tàn Tích Cổ");
    assert.equal(parsed.resolutionTarget, "Thu hồi lõi cổ.");
    assert.equal(parseStoryArcRefineOutput("invalid json"), null);
  });
});

