import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { NOVELS } from "../src/data/novels.ts";
import {
  countWords,
  estimateReadingMinutes,
  filterNovels,
  formatParagraphs,
  generateMonogram,
  getAdjacentChapters,
  getChapter,
  getNovelBySlug,
  mergeCatalog,
  normalizeVietnamese,
  parseParagraphs,
  slugifyTitle,
} from "../src/lib/novels.ts";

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
});

