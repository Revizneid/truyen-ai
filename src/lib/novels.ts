import type {
  Chapter,
  Genre,
  Novel,
  NovelStatus,
  QualityIssue,
} from "../types/novel.ts";

/**
 * Normalize Vietnamese text for diacritic-insensitive search.
 */
export function normalizeVietnamese(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase()
    .trim();
}

export function isChapterVisible(
  chapter: Chapter,
  nowMs = Date.now()
): boolean {
  if (chapter.isPublished === false) return false;
  if (chapter.publishAt) {
    const publishMs = Date.parse(chapter.publishAt);
    if (Number.isFinite(publishMs) && publishMs > nowMs) {
      return false;
    }
  }
  return true;
}

export function getVisibleChapters(
  chapters: Chapter[],
  nowMs = Date.now()
): Chapter[] {
  return chapters
    .filter((ch) => isChapterVisible(ch, nowMs))
    .sort((a, b) => a.number - b.number);
}

export function filterNovels(
  novels: Novel[],
  options: {
    query?: string;
    genre?: Genre | "Tất cả";
    status?: NovelStatus | "Tất cả";
  }
): Novel[] {
  const { query = "", genre = "Tất cả", status = "Tất cả" } = options;
  const normalizedQuery = normalizeVietnamese(query);

  return novels.filter((novel) => {
    if (genre !== "Tất cả" && novel.genre !== genre) {
      return false;
    }
    if (status !== "Tất cả" && novel.status !== status) {
      return false;
    }
    if (normalizedQuery) {
      const tagsText = (novel.tags ?? []).join(" ");
      const haystack = normalizeVietnamese(
        `${novel.title} ${novel.author} ${novel.genre} ${tagsText} ${novel.synopsis}`
      );
      return haystack.includes(normalizedQuery);
    }
    return true;
  });
}

export function getNovelBySlug(novels: Novel[], slug: string): Novel | undefined {
  return novels.find((novel) => novel.slug === slug);
}

export function getChapter(
  novel: Novel,
  chapterNumber: number
): Chapter | undefined {
  return novel.chapters.find((c) => c.number === chapterNumber);
}

export function getAdjacentChapters(
  novel: Novel,
  chapterNumber: number,
  onlyVisible = false
): {
  prev: Chapter | undefined;
  next: Chapter | undefined;
} {
  const base = onlyVisible
    ? getVisibleChapters(novel.chapters)
    : [...novel.chapters].sort((a, b) => a.number - b.number);
  const idx = base.findIndex((c) => c.number === chapterNumber);
  if (idx === -1) {
    return { prev: undefined, next: undefined };
  }
  return {
    prev: idx > 0 ? base[idx - 1] : undefined,
    next: idx < base.length - 1 ? base[idx + 1] : undefined,
  };
}

export function countWords(paragraphs: string[]): number {
  return paragraphs.reduce((total, p) => {
    const trimmed = p.trim();
    if (!trimmed) return total;
    return total + trimmed.split(/\s+/).length;
  }, 0);
}

export function estimateReadingMinutes(wordCount: number, wpm = 220): number {
  return Math.max(1, Math.ceil(wordCount / wpm));
}

export const GENRE_OPTIONS: Genre[] = [
  "Kiếm Hiệp",
  "Tiên Hiệp",
  "Đô Thị",
  "Trinh Thám",
  "Khoa Huyễn",
  "Huyền Huyễn",
];

export const ALL_GENRES: Array<Genre | "Tất cả"> = ["Tất cả", ...GENRE_OPTIONS];

export const ACCENT_TONES: string[] = [
  "#44403C",
  "#57534E",
  "#3F4A3C",
  "#334155",
  "#1E293B",
  "#4B5563",
  "#5C4033",
  "#2F3E46",
];

export function slugifyTitle(title: string): string {
  return normalizeVietnamese(title)
    .replace(/[^a-z0-9\s-]/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

export function generateMonogram(title: string): string {
  const words = normalizeVietnamese(title)
    .toUpperCase()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return "MV";
  if (words.length === 1) return words[0].slice(0, 2);
  return `${words[0][0]}${words[1][0]}`;
}

export function parseParagraphs(rawText: string): string[] {
  return rawText
    .split(/\n\s*\n|\n/)
    .map((p) => p.trim())
    .filter(Boolean);
}

export function formatParagraphs(paragraphs: string[]): string {
  return paragraphs.join("\n\n");
}

const CHAPTER_HEADING_RE =
  /^\s*(?:#{1,3}\s*)?(?:chương|chuong|hồi|hoi|chapter)\s+(\d+)\s*(?:[:.\-–—]\s*(.+))?$/i;

/**
 * Split a long raw text into multiple chapters using common Vietnamese/English headings.
 */
export function splitBulkChapters(
  rawText: string,
  startNumber = 1,
  options: { isPublished?: boolean; publishAt?: string | null } = {}
): Chapter[] {
  const lines = rawText.replace(/\r\n/g, "\n").split("\n");
  const today = new Date().toISOString().slice(0, 10);
  const chapters: Array<{ number: number; title: string; bodyLines: string[] }> =
    [];

  let current: { number: number; title: string; bodyLines: string[] } | null =
    null;

  for (const line of lines) {
    const match = line.match(CHAPTER_HEADING_RE);
    if (match) {
      if (current) {
        chapters.push(current);
      }
      const parsedNum = Number(match[1]);
      const parsedTitle = match[2]?.trim() || `Chương ${parsedNum}`;
      current = {
        number: Number.isFinite(parsedNum) && parsedNum > 0 ? parsedNum : startNumber + chapters.length,
        title: parsedTitle,
        bodyLines: [],
      };
    } else if (current) {
      current.bodyLines.push(line);
    } else if (line.trim()) {
      current = {
        number: startNumber,
        title: `Chương ${startNumber}`,
        bodyLines: [line],
      };
    }
  }

  if (current) {
    chapters.push(current);
  }

  return chapters
    .map((ch) => ({
      number: ch.number,
      title: ch.title,
      content: parseParagraphs(ch.bodyLines.join("\n")),
      updatedAt: today,
      isPublished: options.isPublished ?? true,
      publishAt: options.publishAt ?? null,
    }))
    .filter((ch) => ch.content.length > 0);
}

export function reindexChapters(chapters: Chapter[]): Chapter[] {
  return [...chapters]
    .sort((a, b) => a.number - b.number)
    .map((ch, idx) => ({
      ...ch,
      number: idx + 1,
    }));
}

export function parseGeneratedChapter(
  rawText: string,
  fallbackNumber: number,
  options: { isPublished?: boolean } = {}
): Chapter | null {
  const cleaned = rawText.replace(/\r\n/g, "\n").trim();
  if (!cleaned) return null;

  const lines = cleaned.split("\n");
  let title = `Chương ${fallbackNumber}`;
  let number = fallbackNumber;
  let bodyStartIndex = 0;

  for (let i = 0; i < Math.min(lines.length, 5); i++) {
    const line = lines[i].trim();
    if (!line) continue;
    const match = line.match(CHAPTER_HEADING_RE);
    if (match) {
      const parsedNum = Number(match[1]);
      if (Number.isFinite(parsedNum) && parsedNum > 0) {
        number = parsedNum;
      }
      title = match[2]?.trim() || title;
      bodyStartIndex = i + 1;
      break;
    }
    if (line.startsWith("#")) {
      title = line.replace(/^#+\s*/, "").trim() || title;
      bodyStartIndex = i + 1;
      break;
    }
  }

  const content = parseParagraphs(lines.slice(bodyStartIndex).join("\n"));
  if (content.length === 0) return null;

  return {
    number,
    title,
    content,
    updatedAt: new Date().toISOString().slice(0, 10),
    isPublished: options.isPublished ?? true,
    publishAt: null,
  };
}

export function getChapterWordCount(chapter: Pick<Chapter, "content" | "wordCount">): number {
  if (chapter.content.length > 0) return countWords(chapter.content);
  return chapter.wordCount ?? 0;
}

export function analyzeLibraryQuality(novels: Novel[]): QualityIssue[] {
  const issues: QualityIssue[] = [];

  for (const novel of novels) {
    if (novel.chapters.length === 0) {
      issues.push({
        slug: novel.slug,
        novelTitle: novel.title,
        level: "warning",
        message: "Truyện chưa có chương nào.",
      });
      continue;
    }

    const sorted = [...novel.chapters].sort((a, b) => a.number - b.number);
    for (let i = 0; i < sorted.length; i++) {
      const ch = sorted[i];
      const expected = i + 1;
      if (ch.number !== expected) {
        issues.push({
          slug: novel.slug,
          novelTitle: novel.title,
          level: "info",
          message: `Thứ tự chương bị nhảy/lệch (gặp Ch.${ch.number}, kỳ vọng Ch.${expected}). Có thể dùng nút Đánh lại số.`,
        });
        break;
      }
    }

    const shortChapters = sorted.filter((c) => getChapterWordCount(c) < 80);
    if (shortChapters.length > 0) {
      issues.push({
        slug: novel.slug,
        novelTitle: novel.title,
        level: "info",
        message: `${shortChapters.length} chương có dưới 80 chữ.`,
      });
    }

    const drafts = sorted.filter((c) => c.isPublished === false);
    if (drafts.length > 0) {
      issues.push({
        slug: novel.slug,
        novelTitle: novel.title,
        level: "info",
        message: `Có ${drafts.length} chương đang ở trạng thái Nháp.`,
      });
    }
  }

  return issues;
}

export function mergeCatalog(
  baseNovels: Novel[],
  customNovels: Novel[],
  deletedSlugs: string[]
): Novel[] {
  const deletedSet = new Set(deletedSlugs);
  const customMap = new Map(customNovels.map((n) => [n.slug, n]));
  const baseSlugs = new Set(baseNovels.map((n) => n.slug));

  const newCustomNovels = customNovels.filter(
    (n) => !baseSlugs.has(n.slug) && !deletedSet.has(n.slug)
  );

  const mergedBase = baseNovels
    .filter((n) => !deletedSet.has(n.slug))
    .map((n) => customMap.get(n.slug) ?? n);

  return [...newCustomNovels, ...mergedBase];
}

export type PublicDownloadFormat = "txt" | "md";

export function buildPublicNovelDownloadText(
  novel: Novel,
  format: PublicDownloadFormat = "txt",
  nowMs = Date.now()
): {
  content: string;
  filename: string;
  chapterCount: number;
} {
  const visibleChapters = getVisibleChapters(novel.chapters, nowMs);
  const safeSlug =
    novel.slug
      .toLowerCase()
      .replace(/[^a-z0-9-_]+/g, "-")
      .replace(/^-+|-+$/g, "") || "truyen";

  if (format === "md") {
    const lines: string[] = [
      `# ${novel.title}`,
      "",
      `- Tác giả: ${novel.author}`,
      `- Thể loại: ${novel.genre}`,
      `- Trạng thái: ${novel.status}`,
      `- Số chương công khai: ${visibleChapters.length}`,
      "",
      novel.synopsis.trim(),
      "",
      "---",
      "",
    ];

    for (const ch of visibleChapters) {
      lines.push(`## Chương ${ch.number}: ${ch.title}`);
      lines.push("");
      for (const para of ch.content) {
        const trimmed = para.trim();
        if (trimmed) {
          lines.push(trimmed);
          lines.push("");
        }
      }
    }

    return {
      content: `${lines.join("\n").trim()}\n`,
      filename: `${safeSlug}.md`,
      chapterCount: visibleChapters.length,
    };
  }

  const divider = "========================================";
  const lines: string[] = [
    novel.title.toUpperCase(),
    `Tác giả: ${novel.author}`,
    `Thể loại: ${novel.genre} | Trạng thái: ${novel.status}`,
    `Số chương: ${visibleChapters.length}`,
    divider,
    novel.synopsis.trim(),
    "",
  ];

  for (const ch of visibleChapters) {
    lines.push("");
    lines.push(divider);
    lines.push(`Chương ${ch.number}: ${ch.title}`);
    lines.push(divider);
    lines.push("");
    for (const para of ch.content) {
      const trimmed = para.trim();
      if (trimmed) {
        lines.push(trimmed);
        lines.push("");
      }
    }
  }

  return {
    content: `${lines.join("\n").trim()}\n`,
    filename: `${safeSlug}.txt`,
    chapterCount: visibleChapters.length,
  };
}
