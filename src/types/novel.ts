export type NovelStatus = "Hoàn thành" | "Đang ra";

export type Genre = string;

export interface Chapter {
  number: number;
  title: string;
  content: string[]; // Array of paragraphs
  updatedAt: string;
  isPublished?: boolean; // undefined or true = published
  publishAt?: string | null; // ISO datetime for scheduled publishing
  views?: number;
}

export interface Novel {
  slug: string;
  title: string;
  author: string;
  genre: Genre;
  status: NovelStatus;
  year: number;
  synopsis: string;
  monogram: string; // 2-character minimalist spine monogram
  accentTone: string; // Subtle muted stone/earth tone for minimalist book spine
  tags?: string[];
  views?: number;
  chapters: Chapter[];
}

export interface ChapterRevision {
  id: number;
  novelSlug: string;
  chapterNumber: number;
  title: string;
  content: string[];
  savedAt: string;
}

export interface QualityIssue {
  slug: string;
  novelTitle: string;
  level: "warning" | "info";
  message: string;
}

export type ThemeMode = "light" | "sepia" | "dark";
export type ReaderFont = "serif" | "sans";
export type ContentWidth = "narrow" | "medium" | "wide";

export interface ReaderSettings {
  theme: ThemeMode;
  font: ReaderFont;
  fontSize: number; // 16 - 26
  lineHeight: number; // 1.6 | 1.8 | 2.0
  width: ContentWidth;
}

export interface ReadingProgress {
  slug: string;
  chapterNumber: number;
  scrollPercent: number;
  updatedAt: number;
}
