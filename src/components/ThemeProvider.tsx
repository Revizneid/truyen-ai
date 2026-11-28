"use client";

import React, {
  createContext,
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
} from "react";
import type { ReaderSettings, ReadingProgress, ThemeMode } from "@/types/novel";
import {
  DEFAULT_READER_SETTINGS,
  loadAllReadingProgress,
  loadBookmarks,
  loadReaderSettings,
  removeReadingProgress,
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
  recordProgress: (slug: string, chapterNumber: number, scrollPercent: number) => void;
  deleteProgress: (slug: string) => void;
}

const ReaderContext = createContext<ReaderContextValue | null>(null);

const THEME_ORDER: ThemeMode[] = ["light", "sepia", "dark"];

const emptySubscribe = () => () => {};

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [settings, setSettings] = useState<ReaderSettings>(DEFAULT_READER_SETTINGS);
  const [bookmarks, setBookmarks] = useState<string[]>([]);
  const [progressMap, setProgressMap] = useState<Record<string, ReadingProgress>>({});
  const hydrated = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );

  useEffect(() => {
    const loadedSettings = loadReaderSettings();
    document.documentElement.setAttribute("data-theme", loadedSettings.theme);
    queueMicrotask(() => {
      setSettings(loadedSettings);
      setBookmarks(loadBookmarks());
      setProgressMap(loadAllReadingProgress());
    });
  }, []);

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

  const recordProgress = (slug: string, chapterNumber: number, scrollPercent: number) => {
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

