import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildFactoryPrompt,
  cleanGeneratedProse,
  computeScheduledPublishAt,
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
    assert.ok(prompt.includes("2.800"));
    assert.ok(prompt.includes("Tuệ Minh, Hạo Nhiên, LẠC"));
    assert.ok(prompt.includes("khoảng trống ba phút"));
  });

  it("cleans chatbot intro and outro filler", () => {
    const raw = `Dưới đây là chương tiếp theo:\n\n# Chương 8: Dư âm\n\nNội dung chính.\n\nBạn có muốn tôi viết tiếp không?`;
    const cleaned = cleanGeneratedProse(raw);
    assert.equal(cleaned, `# Chương 8: Dư âm\n\nNội dung chính.`);
  });

  it("computes scheduled publish timestamps", () => {
    const base = new Date("2026-11-29T10:00:00.000Z");
    assert.equal(computeScheduledPublishAt(base, 0, 0), null);
    assert.equal(
      computeScheduledPublishAt(base, 0, 24),
      "2026-11-30T10:00:00.000Z"
    );
    assert.equal(
      computeScheduledPublishAt(base, 1, 24),
      "2026-12-01T10:00:00.000Z"
    );
  });
});

