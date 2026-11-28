"use client";

import React, {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import type {
  Chapter,
  Novel,
  ReaderSettings,
  ReadingProgress,
  ThemeMode,
} from "@/types/novel";
import { NOVELS } from "@/data/novels";
import { mergeCatalog } from "@/lib/novels";
import {
  clearAdminStore,
  DEFAULT_READER_SETTINGS,
  loadAdminStore,
  loadAllReadingProgress,
  loadBookmarks,
  loadReaderSettings,
  removeReadingProgress,
  saveAdminStore,
  saveReaderSettings,
  saveReadingProgress,
  toggleBookmark,
} from "@/lib/storage";

interface ReaderContextValue {
  settings: ReaderSettings;
  hydrated: boolean;
  updateSettings: (patch: Partial<ReaderSettings>) => void;
  cycleTheme: () => void;
  bookmarks: string[];
  toggleNovelBookmark: (slug: string) => void;
  progressMap: Record<string, ReadingProgress>;
  recordProgress: (
    slug: string,
    chapterNumber: number,
    scrollPercent: number
  ) => void;
  deleteProgress: (slug: string) => void;
  novels: Novel[];
  customSlugs: Set<string>;
  upsertNovel: (novel: Novel) => void;
  deleteNovel: (slug: string) => void;
  upsertChapter: (slug: string, chapter: Chapter, originalNumber?: number) => void;
  deleteChapter: (slug: string, chapterNumber: number) => void;
  importNovels: (imported: Novel[]) => void;
  resetCatalog: () => void;
}

const ReaderContext = createContext<ReaderContextValue | null>(null);

const THEME_ORDER: ThemeMode[] = ["light", "sepia", "dark"];
const emptySubscribe = () => () => {};

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [settings, setSettings] = useState<ReaderSettings>(
    DEFAULT_READER_SETTINGS
  );
  const [bookmarks, setBookmarks] = useState<string[]>([]);
  const [progressMap, setProgressMap] = useState<
    Record<string, ReadingProgress>
  >({});
  const [customNovels, setCustomNovels] = useState<Novel[]>([]);
  const [deletedSlugs, setDeletedSlugs] = useState<string[]>([]);

  const hydrated = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );

  useEffect(() => {
    const loadedSettings = loadReaderSettings();
    const adminStore = loadAdminStore();
    document.documentElement.setAttribute("data-theme", loadedSettings.theme);
    queueMicrotask(() => {
      setSettings(loadedSettings);
      setBookmarks(loadBookmarks());
      setProgressMap(loadAllReadingProgress());
      setCustomNovels(adminStore.customNovels);
      setDeletedSlugs(adminStore.deletedSlugs);
    });
  }, []);

  const novels = useMemo(
    () => mergeCatalog(NOVELS, customNovels, deletedSlugs),
    [customNovels, deletedSlugs]
  );

  const customSlugs = useMemo(
    () => new Set(customNovels.map((n) => n.slug)),
    [customNovels]
  );

  const updateSettings = (patch: Partial<ReaderSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      saveReaderSettings(next);
      document.documentElement.setAttribute("data-theme", next.theme);
      return next;
    });
  };

  const cycleTheme = () => {
    const idx = THEME_ORDER.indexOf(settings.theme);
    const nextTheme = THEME_ORDER[(idx + 1) % THEME_ORDER.length];
    updateSettings({ theme: nextTheme });
  };

  const toggleNovelBookmark = (slug: string) => {
    const next = toggleBookmark(slug);
    setBookmarks(next);
  };

  const recordProgress = (
    slug: string,
    chapterNumber: number,
    scrollPercent: number
  ) => {
    const entry: ReadingProgress = {
      slug,
      chapterNumber,
      scrollPercent,
      updatedAt: Date.now(),
    };
    saveReadingProgress(entry);
    setProgressMap((prev) => ({ ...prev, [slug]: entry }));
  };

  const deleteProgress = (slug: string) => {
    removeReadingProgress(slug);
    setProgressMap((prev) => {
      const copy = { ...prev };
      delete copy[slug];
      return copy;
    });
  };

  const upsertNovel = (novel: Novel) => {
    const nextDeleted = deletedSlugs.filter((s) => s !== novel.slug);
    const exists = customNovels.some((n) => n.slug === novel.slug);
    const nextCustom = exists
      ? customNovels.map((n) => (n.slug === novel.slug ? novel : n))
      : [novel, ...customNovels];
    setCustomNovels(nextCustom);
    setDeletedSlugs(nextDeleted);
    saveAdminStore(nextCustom, nextDeleted);
  };

  const deleteNovel = (slug: string) => {
    const nextCustom = customNovels.filter((n) => n.slug !== slug);
    const isBuiltIn = NOVELS.some((n) => n.slug === slug);
    const nextDeleted = isBuiltIn
      ? Array.from(new Set([...deletedSlugs, slug]))
      : deletedSlugs;
    setCustomNovels(nextCustom);
    setDeletedSlugs(nextDeleted);
    saveAdminStore(nextCustom, nextDeleted);
  };

  const upsertChapter = (
    slug: string,
    chapter: Chapter,
    originalNumber?: number
  ) => {
    const target = novels.find((n) => n.slug === slug);
    if (!target) return;
    const targetNum = originalNumber ?? chapter.number;
    const filtered = target.chapters.filter((c) => c.number !== targetNum && c.number !== chapter.number);
    const nextChapters = [...filtered, chapter].sort(
      (a, b) => a.number - b.number
    );
    upsertNovel({ ...target, chapters: nextChapters });
  };

  const deleteChapter = (slug: string, chapterNumber: number) => {
    const target = novels.find((n) => n.slug === slug);
    if (!target) return;
    const nextChapters = target.chapters.filter(
      (c) => c.number !== chapterNumber
    );
    upsertNovel({ ...target, chapters: nextChapters });
  };

  const importNovels = (imported: Novel[]) => {
    setCustomNovels(imported);
    setDeletedSlugs([]);
    saveAdminStore(imported, []);
  };

  const resetCatalog = () => {
    clearAdminStore();
    setCustomNovels([]);
    setDeletedSlugs([]);
  };

  return (
    <ReaderContext.Provider
      value={{
        settings,
        hydrated,
        updateSettings,
        cycleTheme,
        bookmarks,
        toggleNovelBookmark,
        progressMap,
        recordProgress,
        deleteProgress,
        novels,
        customSlugs,
        upsertNovel,
        deleteNovel,
        upsertChapter,
        deleteChapter,
        importNovels,
        resetCatalog,
      }}
    >
      {children}
    </ReaderContext.Provider>
  );
}

export function useReader() {
  const ctx = useContext(ReaderContext);
  if (!ctx) {
    throw new Error("useReader must be used inside ThemeProvider");
  }
  return ctx;
}
