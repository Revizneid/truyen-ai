import type { Chapter, Genre, Novel, NovelStatus } from "@/types/novel";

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
      const haystack = normalizeVietnamese(
        `${novel.title} ${novel.author} ${novel.genre} ${novel.synopsis}`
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

export function getAdjacentChapters(novel: Novel, chapterNumber: number): {
  prev: Chapter | undefined;
  next: Chapter | undefined;
} {
  const sorted = [...novel.chapters].sort((a, b) => a.number - b.number);
  const idx = sorted.findIndex((c) => c.number === chapterNumber);
  if (idx === -1) {
    return { prev: undefined, next: undefined };
  }
  return {
    prev: idx > 0 ? sorted[idx - 1] : undefined,
    next: idx < sorted.length - 1 ? sorted[idx + 1] : undefined,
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

