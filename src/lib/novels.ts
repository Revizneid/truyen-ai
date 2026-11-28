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

export const ALL_GENRES: Array<Genre | "Tất cả"> = [
  "Tất cả",
  "Kiếm Hiệp",
  "Tiên Hiệp",
  "Đô Thị",
  "Trinh Thám",
  "Khoa Huyễn",
  "Huyền Huyễn",
];

