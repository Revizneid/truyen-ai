export type NovelStatus = "Hoàn thành" | "Đang ra";

export type Genre =
  | "Kiếm Hiệp"
  | "Tiên Hiệp"
  | "Đô Thị"
  | "Trinh Thám"
  | "Khoa Huyễn"
  | "Huyền Huyễn";

export interface Chapter {
  number: number;
  title: string;
  content: string[]; // Array of paragraphs
  updatedAt: string;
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
  chapters: Chapter[];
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

