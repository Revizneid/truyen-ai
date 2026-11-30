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
  source?: "factory-job" | "factory-local-script" | "manual";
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

export type FactoryProvider = "zai-web" | "zai-api" | "gemini";

export type FactoryJobStatus =
  | "pending"
  | "running"
  | "qa_review"
  | "completed"
  | "failed";

export interface StoryBible {
  novelSlug: string;
  worldRules: string;
  characters: string;
  plotOutline: string;
  styleGuide: string;
  currentArc: string;
  targetWords: number;
  updatedAt: string;
}

export interface ChapterSummary {
  novelSlug: string;
  chapterNumber: number;
  summary: string;
  keyEvents: string;
  characterStates: string;
  createdAt: string;
}

export interface FactoryPipeline {
  novelSlug: string;
  enabled: boolean;
  provider: FactoryProvider;
  chatUrl: string;
  autoPublish: boolean;
  publishIntervalHours: number;
  publishTimeLocal: string;
  minWords: number;
  maxWords: number;
  updatedAt: string;
}

export interface FactoryJob {
  id: number;
  novelSlug: string;
  targetChapter: number;
  chapterNumber: number;
  status: FactoryJobStatus;
  promptUsed: string;
  qaScore: number | null;
  qaNotes: string | null;
  attempts: number;
  scheduledPublishAt: string | null;
  errorLog: string | null;
  lastError: string | null;
  nextRetryAt: string | null;
  runner: FactoryRunner;
  workerId: string | null;
  lockedAt: string | null;
  leaseExpiresAt: string | null;
  updatedAt: string;
  createdAt: string;
  finishedAt: string | null;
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

export type FactoryRunner = "local" | "cloud";

export interface FactoryJobDraft {
  jobId: number;
  title: string;
  content: string[];
  summary: string;
  qaJson: string;
  createdAt: string;
  updatedAt: string;
}
