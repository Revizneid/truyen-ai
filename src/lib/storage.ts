import type { Novel, ReaderSettings, ReadingProgress } from "@/types/novel";

const SETTINGS_KEY = "mocvan_reader_settings_v1";
const PROGRESS_KEY = "mocvan_reading_progress_v1";
const BOOKMARKS_KEY = "mocvan_bookmarks_v1";
const ADMIN_CUSTOM_NOVELS_KEY = "mocvan_admin_custom_novels_v1";
const ADMIN_DELETED_SLUGS_KEY = "mocvan_admin_deleted_slugs_v1";

export const DEFAULT_READER_SETTINGS: ReaderSettings = {
  theme: "light",
  font: "serif",
  fontSize: 19,
  lineHeight: 1.8,
  width: "medium",
};

function isBrowser(): boolean {
  return typeof window !== "undefined" && typeof window.localStorage !== "undefined";
}

export function loadReaderSettings(): ReaderSettings {
  if (!isBrowser()) return DEFAULT_READER_SETTINGS;
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_READER_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<ReaderSettings>;
    return {
      theme: parsed.theme === "sepia" || parsed.theme === "dark" ? parsed.theme : "light",
      font: parsed.font === "sans" ? "sans" : "serif",
      fontSize:
        typeof parsed.fontSize === "number" &&
        parsed.fontSize >= 15 &&
        parsed.fontSize <= 28
          ? parsed.fontSize
          : DEFAULT_READER_SETTINGS.fontSize,
      lineHeight:
        parsed.lineHeight === 1.6 || parsed.lineHeight === 1.8 || parsed.lineHeight === 2.0
          ? parsed.lineHeight
          : DEFAULT_READER_SETTINGS.lineHeight,
      width:
        parsed.width === "narrow" || parsed.width === "wide" ? parsed.width : "medium",
    };
  } catch {
    return DEFAULT_READER_SETTINGS;
  }
}

export function saveReaderSettings(settings: ReaderSettings): void {
  if (!isBrowser()) return;
  try {
    window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadAllReadingProgress(): Record<string, ReadingProgress> {
  if (!isBrowser()) return {};
  try {
    const raw = window.localStorage.getItem(PROGRESS_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as Record<string, ReadingProgress>;
  } catch {
    return {};
  }
}

export function saveReadingProgress(progress: ReadingProgress): void {
  if (!isBrowser()) return;
  try {
    const current = loadAllReadingProgress();
    current[progress.slug] = progress;
    window.localStorage.setItem(PROGRESS_KEY, JSON.stringify(current));
  } catch {
    // Ignore storage quota errors
  }
}

export function removeReadingProgress(slug: string): void {
  if (!isBrowser()) return;
  try {
    const current = loadAllReadingProgress();
    delete current[slug];
    window.localStorage.setItem(PROGRESS_KEY, JSON.stringify(current));
  } catch {
    // Ignore
  }
}

export function loadBookmarks(): string[] {
  if (!isBrowser()) return [];
  try {
    const raw = window.localStorage.getItem(BOOKMARKS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export function toggleBookmark(slug: string): string[] {
  if (!isBrowser()) return [];
  const current = loadBookmarks();
  const exists = current.includes(slug);
  const next = exists ? current.filter((s) => s !== slug) : [slug, ...current];
  try {
    window.localStorage.setItem(BOOKMARKS_KEY, JSON.stringify(next));
  } catch {
    // Ignore
  }
  return next;
}

export function loadAdminStore(): {
  customNovels: Novel[];
  deletedSlugs: string[];
} {
  if (!isBrowser()) return { customNovels: [], deletedSlugs: [] };
  try {
    const rawNovels = window.localStorage.getItem(ADMIN_CUSTOM_NOVELS_KEY);
    const rawDeleted = window.localStorage.getItem(ADMIN_DELETED_SLUGS_KEY);
    const customNovels = rawNovels ? (JSON.parse(rawNovels) as Novel[]) : [];
    const deletedSlugs = rawDeleted
      ? (JSON.parse(rawDeleted) as string[])
      : [];
    return {
      customNovels: Array.isArray(customNovels) ? customNovels : [],
      deletedSlugs: Array.isArray(deletedSlugs) ? deletedSlugs : [],
    };
  } catch {
    return { customNovels: [], deletedSlugs: [] };
  }
}

export function saveAdminStore(
  customNovels: Novel[],
  deletedSlugs: string[]
): void {
  if (!isBrowser()) return;
  try {
    window.localStorage.setItem(
      ADMIN_CUSTOM_NOVELS_KEY,
      JSON.stringify(customNovels)
    );
    window.localStorage.setItem(
      ADMIN_DELETED_SLUGS_KEY,
      JSON.stringify(deletedSlugs)
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function clearAdminStore(): void {
  if (!isBrowser()) return;
  try {
    window.localStorage.removeItem(ADMIN_CUSTOM_NOVELS_KEY);
    window.localStorage.removeItem(ADMIN_DELETED_SLUGS_KEY);
  } catch {
    // Ignore
  }
}

