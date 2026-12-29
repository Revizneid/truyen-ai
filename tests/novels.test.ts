import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { NOVELS } from "../src/data/novels.ts";
import {
  analyzeLibraryQuality,
  buildPublicNovelDownloadText,
  countWords,
  estimateReadingMinutes,
  filterNovels,
  formatParagraphs,
  generateMonogram,
  getAdjacentChapters,
  getChapter,
  getNovelBySlug,
  isChapterVisible,
  mergeCatalog,
  normalizeVietnamese,
  parseGeneratedChapter,
  parseParagraphs,
  reindexChapters,
  slugifyTitle,
  splitBulkChapters,
} from "../src/lib/novels.ts";
import { normalizePostgresUrl } from "../src/lib/db.ts";

describe("normalizeVietnamese", () => {
  it("strips Vietnamese diacritics and lowercases text", () => {
    assert.equal(normalizeVietnamese("Vô Ngôn Kiếm Phổ"), "vo ngon kiem pho");
    assert.equal(normalizeVietnamese("Đô Thị & Tản Văn"), "do thi & tan van");
  });
});

describe("filterNovels", () => {
  it("filters by diacritic-insensitive query", () => {
    const results = filterNovels(NOVELS, { query: "kiem pho" });
    assert.equal(results.length, 1);
    assert.equal(results[0].slug, "vo-ngon-kiem-pho");
  });

  it("filters by genre and status", () => {
    const results = filterNovels(NOVELS, {
      genre: "Tiên Hiệp",
      status: "Đang ra",
    });
    assert.equal(results.length, 1);
    assert.equal(results[0].slug, "thien-dao-tich-mich");
  });

  it("returns empty array when no match", () => {
    const results = filterNovels(NOVELS, { query: "khong ton tai xyz" });
    assert.equal(results.length, 0);
  });
});

describe("novel and chapter lookup", () => {
  it("finds novel and adjacent chapters accurately", () => {
    const novel = getNovelBySlug(NOVELS, "vo-ngon-kiem-pho");
    assert.ok(novel);
    const ch2 = getChapter(novel, 2);
    assert.ok(ch2);
    const { prev, next } = getAdjacentChapters(novel, 2);
    assert.equal(prev?.number, 1);
    assert.equal(next?.number, 3);
  });

  it("returns undefined prev for first chapter and undefined next for last", () => {
    const novel = NOVELS[0];
    const first = getAdjacentChapters(novel, 1);
    assert.equal(first.prev, undefined);
    assert.equal(first.next?.number, 2);

    const lastNum = novel.chapters[novel.chapters.length - 1].number;
    const last = getAdjacentChapters(novel, lastNum);
    assert.equal(last.next, undefined);
  });
});

describe("word count & dataset integrity", () => {
  it("calculates word count and reading time", () => {
    const words = countWords(["Một hai ba bốn năm", "Sáu bảy tám"]);
    assert.equal(words, 8);
    assert.equal(estimateReadingMinutes(words), 1);
  });

  it("ensures all novels have unique slugs and sequential chapters", () => {
    const slugs = new Set(NOVELS.map((n) => n.slug));
    assert.equal(slugs.size, NOVELS.length);
    for (const novel of NOVELS) {
      assert.ok(novel.chapters.length >= 3, `${novel.slug} needs >= 3 chapters`);
      novel.chapters.forEach((ch, idx) => {
        assert.equal(ch.number, idx + 1);
        assert.ok(ch.content.length > 0);
      });
    }
  });
});

describe("admin catalog helpers", () => {
  it("generates clean Vietnamese slugs and monograms", () => {
    assert.equal(slugifyTitle("Gió Qua Đồi Thông"), "gio-qua-doi-thong");
    assert.equal(generateMonogram("Gió Qua Đồi Thông"), "GQ");
    assert.equal(generateMonogram("Kiếm"), "KI");
  });

  it("parses and formats chapter paragraphs", () => {
    const paragraphs = parseParagraphs("Đoạn một.\n\nĐoạn hai.\nĐoạn ba.");
    assert.deepEqual(paragraphs, ["Đoạn một.", "Đoạn hai.", "Đoạn ba."]);
    assert.equal(
      formatParagraphs(paragraphs),
      "Đoạn một.\n\nĐoạn hai.\n\nĐoạn ba."
    );
  });

  it("merges custom, edited, and deleted novels cleanly", () => {
    const customNew = {
      ...NOVELS[0],
      slug: "truyen-moi-tao",
      title: "Truyện Mới Tạo",
    };
    const editedBase = {
      ...NOVELS[0],
      title: "Vô Ngôn Kiếm Phổ (Bản Sửa)",
    };
    const merged = mergeCatalog(
      NOVELS,
      [customNew, editedBase],
      [NOVELS[1].slug]
    );
    assert.equal(merged[0].slug, "truyen-moi-tao");
    assert.equal(
      merged.find((n) => n.slug === NOVELS[0].slug)?.title,
      "Vô Ngôn Kiếm Phổ (Bản Sửa)"
    );
    assert.equal(
      merged.find((n) => n.slug === NOVELS[1].slug),
      undefined
    );
  });

  it("checks chapter visibility for drafts and scheduled publishing", () => {
    const now = Date.parse("2026-11-29T10:00:00Z");
    assert.equal(
      isChapterVisible(
        { number: 1, title: "A", content: ["x"], updatedAt: "2026-11-29" },
        now
      ),
      true
    );
    assert.equal(
      isChapterVisible(
        {
          number: 2,
          title: "B",
          content: ["x"],
          updatedAt: "2026-11-29",
          isPublished: false,
        },
        now
      ),
      false
    );
    assert.equal(
      isChapterVisible(
        {
          number: 3,
          title: "C",
          content: ["x"],
          updatedAt: "2026-11-29",
          isPublished: true,
          publishAt: "2026-12-01T00:00:00Z",
        },
        now
      ),
      false
    );
    assert.equal(
      isChapterVisible(
        {
          number: 3,
          title: "C",
          content: ["x"],
          updatedAt: "2026-11-29",
          isPublished: true,
          publishAt: "2026-12-01T00:00:00Z",
        },
        Date.parse("2026-12-01T00:00:01Z")
      ),
      true
    );
  });

  it("splits bulk text into multiple chapters and reindexes cleanly", () => {
    const raw = `Chương 1: Khởi đầu\nĐoạn một.\n\nChương 5: Biến cố\nĐoạn hai.`;
    const chapters = splitBulkChapters(raw, 1);
    assert.equal(chapters.length, 2);
    assert.equal(chapters[0].number, 1);
    assert.equal(chapters[0].title, "Khởi đầu");
    assert.equal(chapters[1].number, 5);
    assert.equal(chapters[1].title, "Biến cố");

    const reindexed = reindexChapters(chapters);
    assert.equal(reindexed[0].number, 1);
    assert.equal(reindexed[1].number, 2);
  });

  it("analyzes library quality issues", () => {
    const sample = [
      { ...NOVELS[0], chapters: [] },
      {
        ...NOVELS[1],
        chapters: [
          {
            number: 1,
            title: "Ngắn",
            content: ["Ít chữ."],
            updatedAt: "2026-11-29",
            isPublished: false,
          },
        ],
      },
    ];
    const issues = analyzeLibraryQuality(sample);
    assert.ok(issues.some((i) => i.level === "warning"));
    assert.ok(issues.some((i) => i.message.includes("Nháp")));
  });

  it("parses generated chapter output cleanly", () => {
    const raw = `# Chương 8: Dư âm Long địa\n\nSáng hôm sau trời quang.\n\nHạo Nhiên mở cửa phòng máy.`;
    const ch = parseGeneratedChapter(raw, 8);
    assert.ok(ch);
    assert.equal(ch.number, 8);
    assert.equal(ch.title, "Dư âm Long địa");
    assert.deepEqual(ch.content, [
      "Sáng hôm sau trời quang.",
      "Hạo Nhiên mở cửa phòng máy.",
    ]);
  });
});

describe("PostgreSQL URL normalization", () => {
  it("removes unsupported channel_binding while preserving SSL mode", () => {
    const normalized = normalizePostgresUrl(
      "postgresql://user:pass@branch.example/db?sslmode=require&channel_binding=require"
    );
    assert.equal(normalized.includes("channel_binding"), false);
    assert.equal(normalized.includes("sslmode=require"), true);
  });
});

describe("buildPublicNovelDownloadText", () => {
  it("exports only visible published chapters in txt and md formats", () => {
    const now = Date.parse("2026-12-01T12:00:00Z");
    const sample = {
      ...NOVELS[0],
      slug: "truyen-thu-nghiem",
      title: "Truyện Thử Nghiệm",
      chapters: [
        {
          number: 1,
          title: "Khởi đầu",
          content: ["Đoạn một.", "Đoạn hai."],
          updatedAt: "2026-11-30",
          isPublished: true,
        },
        {
          number: 2,
          title: "Bản nháp ẩn",
          content: ["Nội dung nháp không được lộ."],
          updatedAt: "2026-11-30",
          isPublished: false,
        },
        {
          number: 3,
          title: "Hẹn giờ tương lai",
          content: ["Nội dung tương lai không được lộ."],
          updatedAt: "2026-11-30",
          isPublished: true,
          publishAt: "2026-12-02T12:00:00Z",
        },
      ],
    };

    const txt = buildPublicNovelDownloadText(sample, "txt", now);
    assert.equal(txt.filename, "truyen-thu-nghiem.txt");
    assert.equal(txt.chapterCount, 1);
    assert.equal(txt.content.includes("Chương 1: Khởi đầu"), true);
    assert.equal(txt.content.includes("Bản nháp ẩn"), false);
    assert.equal(txt.content.includes("Hẹn giờ tương lai"), false);

    const md = buildPublicNovelDownloadText(sample, "md", now);
    assert.equal(md.filename, "truyen-thu-nghiem.md");
    assert.equal(md.chapterCount, 1);
    assert.equal(md.content.includes("## Chương 1: Khởi đầu"), true);
    assert.equal(md.content.includes("Nội dung nháp"), false);
  });

  it("supports single chapter, range, selected chapters, and escaped HTML output", () => {
    const now = Date.parse("2026-12-01T12:00:00Z");
    const sample = {
      ...NOVELS[0],
      slug: "truyen-html",
      title: "Truyện <Kiểm> Thử",
      chapters: [
        {
          number: 1,
          title: "Chương Một",
          content: ["Đoạn <script>alert(1)</script> an toàn."],
          updatedAt: "2026-11-30",
          isPublished: true,
        },
        {
          number: 2,
          title: "Chương Hai",
          content: ["Nội dung chương hai."],
          updatedAt: "2026-11-30",
          isPublished: true,
        },
        {
          number: 3,
          title: "Chương Ba",
          content: ["Nội dung chương ba."],
          updatedAt: "2026-11-30",
          isPublished: true,
        },
        {
          number: 4,
          title: "Nháp Bốn",
          content: ["Không được lộ."],
          updatedAt: "2026-11-30",
          isPublished: false,
        },
      ],
    };

    const singleHtml = buildPublicNovelDownloadText(
      sample,
      { format: "html", chapterNumbers: [2] },
      now
    );
    assert.equal(singleHtml.filename, "truyen-html-chuong-2.html");
    assert.equal(singleHtml.chapterCount, 1);
    assert.equal(singleHtml.content.includes("<!DOCTYPE html>"), true);
    assert.equal(singleHtml.content.includes("Chương Hai"), true);
    assert.equal(singleHtml.content.includes("Chương Một"), false);

    const rangeHtml = buildPublicNovelDownloadText(
      sample,
      { format: "html", fromChapter: 1, toChapter: 4 },
      now
    );
    assert.equal(rangeHtml.filename, "truyen-html.html");
    assert.equal(rangeHtml.chapterCount, 3);
    assert.equal(rangeHtml.content.includes("<nav class=\"toc\""), true);
    assert.equal(rangeHtml.content.includes("&lt;script&gt;alert(1)&lt;/script&gt;"), true);
    assert.equal(rangeHtml.content.includes("<script>alert(1)</script>"), false);
    assert.equal(rangeHtml.content.includes("Nháp Bốn"), false);

    const selectedTxt = buildPublicNovelDownloadText(
      sample,
      { format: "txt", chapterNumbers: [1, 3] },
      now
    );
    assert.equal(selectedTxt.filename, "truyen-html-chuong-1-3.txt");
    assert.equal(selectedTxt.chapterCount, 2);
    assert.equal(selectedTxt.content.includes("Chương Hai"), false);
  });
});

