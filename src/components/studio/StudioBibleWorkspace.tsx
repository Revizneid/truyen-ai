"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Eye, Plus, RefreshCw, Save, Sparkles } from "lucide-react";
import { apiFetch, formatApiErrorMessage } from "@/lib/api-fetch";
import { isCorruptedChapterSummary } from "@/lib/factory";
import { useStudioToast } from "@/components/studio/StudioToastProvider";
import type { ChapterSummary, FactoryProvider, StoryBible } from "@/types/novel";

export function StudioBibleWorkspace({
  novelSlug,
  initialBible,
  initialSummaries,
  provider,
  dbConnected,
}: {
  novelSlug: string;
  initialBible: StoryBible | null;
  initialSummaries: ChapterSummary[];
  provider: FactoryProvider;
  dbConnected: boolean;
}) {
  const router = useRouter();
  const { showNotice } = useStudioToast();
  const [busy, setBusy] = useState(false);

  const [worldRules, setWorldRules] = useState(initialBible?.worldRules ?? "");
  const [loreGlossary, setLoreGlossary] = useState(initialBible?.loreGlossary ?? "");
  const [characters, setCharacters] = useState(initialBible?.characters ?? "");
  const [plotOutline, setPlotOutline] = useState(initialBible?.plotOutline ?? "");
  const [styleGuide, setStyleGuide] = useState(initialBible?.styleGuide ?? "");
  const [currentArc, setCurrentArc] = useState(initialBible?.currentArc ?? "");
  const [targetWords, setTargetWords] = useState(initialBible?.targetWords ?? 2500);

  const [summaries, setSummaries] = useState<ChapterSummary[]>(initialSummaries);
  const [sumChapter, setSumChapter] = useState(
    (initialSummaries[initialSummaries.length - 1]?.chapterNumber ?? 0) + 1
  );
  const [sumText, setSumText] = useState("");
  const [sumKeyEvents, setSumKeyEvents] = useState("");
  const [sumStates, setSumStates] = useState("");

  const [contextPreview, setContextPreview] = useState<{
    estimatedTokens: number;
    promptPreview: string;
  } | null>(null);

  const handleSaveBible = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dbConnected) return;
    setBusy(true);
    try {
      await apiFetch("/api/admin/factory/bible", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          novelSlug,
          worldRules,
          loreGlossary,
          characters,
          plotOutline,
          styleGuide,
          currentArc,
          targetWords: Number(targetWords) || 2500,
        }),
      });
      showNotice("Đã lưu Story Bible & Lore Glossary.");
      router.refresh();
    } catch (error) {
      showNotice(formatApiErrorMessage(error), "error");
    } finally {
      setBusy(false);
    }
  };

  const handleLoadPreview = async () => {
    setBusy(true);
    try {
      const data = await apiFetch<{
        estimatedTokens: number;
        promptPreview: string;
      }>(`/api/admin/factory/context-preview?novelSlug=${encodeURIComponent(novelSlug)}`);
      setContextPreview(data);
    } catch (error) {
      showNotice(formatApiErrorMessage(error), "error");
    } finally {
      setBusy(false);
    }
  };

  const handleSyncMemory = async () => {
    if (!dbConnected) return;
    setBusy(true);
    try {
      const data = await apiFetch<{ summariesCreated: number }>(
        "/api/admin/factory/sync-memory",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            novelSlug,
            provider: provider === "zai-api" ? "zai-api" : "gemini",
            maxMissingChapters: 3,
          }),
        }
      );
      showNotice(`Đã đồng bộ thêm ${data.summariesCreated} tóm tắt chương.`);
      router.refresh();
    } catch (error) {
      showNotice(formatApiErrorMessage(error), "error");
    } finally {
      setBusy(false);
    }
  };

  const handleSaveSummary = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sumText.trim()) {
      showNotice("Vui lòng nhập nội dung tóm tắt.", "error");
      return;
    }
    setBusy(true);
    try {
      await apiFetch("/api/admin/factory/summaries", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          novelSlug,
          chapterNumber: sumChapter,
          summary: sumText.trim(),
          keyEvents: sumKeyEvents.trim(),
          characterStates: sumStates.trim(),
        }),
      });
      setSummaries((prev) => {
        const next = prev.filter((s) => s.chapterNumber !== sumChapter);
        next.push({
          novelSlug,
          chapterNumber: sumChapter,
          summary: sumText.trim(),
          keyEvents: sumKeyEvents.trim(),
          characterStates: sumStates.trim(),
          createdAt: new Date().toISOString(),
        });
        return next.sort((a, b) => a.chapterNumber - b.chapterNumber);
      });
      setSumText("");
      setSumKeyEvents("");
      setSumStates("");
      showNotice(`Đã lưu tóm tắt Chương ${sumChapter}.`);
    } catch (error) {
      showNotice(formatApiErrorMessage(error), "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6 text-xs">
      <form
        onSubmit={handleSaveBible}
        className="space-y-4 rounded-lg border border-hairline bg-elevated/60 p-4 sm:p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-serif text-base font-semibold text-ink">
            Story Bible & Lore Glossary
          </h2>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void handleLoadPreview()}
              disabled={busy}
              className="inline-flex items-center gap-1 rounded border border-hairline bg-page px-3 py-1.5 text-ink hover:bg-surface cursor-pointer"
            >
              <Eye className="h-3.5 w-3.5" />
              <span>Xem trước ngữ cảnh</span>
            </button>
            <button
              type="submit"
              disabled={busy || !dbConnected}
              className="inline-flex items-center gap-1.5 rounded bg-accent px-3.5 py-1.5 font-medium text-accent-contrast hover:opacity-90 disabled:opacity-50 cursor-pointer"
            >
              <Save className="h-3.5 w-3.5" />
              <span>Lưu Bible</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <div>
            <label className="mb-1 block font-medium text-ink">Quy tắc thế giới</label>
            <textarea
              rows={4}
              value={worldRules}
              onChange={(e) => setWorldRules(e.target.value)}
              className="w-full rounded border border-hairline bg-page p-2.5 text-ink"
            />
          </div>
          <div>
            <label className="mb-1 block font-medium text-ink">Nhân vật & Xưng hô</label>
            <textarea
              rows={4}
              value={characters}
              onChange={(e) => setCharacters(e.target.value)}
              className="w-full rounded border border-hairline bg-page p-2.5 text-ink"
            />
          </div>
          <div>
            <label className="mb-1 block font-medium text-ink">
              Lore Glossary (Tên riêng, Địa danh cố định — dùng cho Linter)
            </label>
            <textarea
              rows={3}
              value={loreGlossary}
              onChange={(e) => setLoreGlossary(e.target.value)}
              placeholder="- Tên riêng: mô tả ngắn"
              className="w-full rounded border border-hairline bg-page p-2.5 text-ink"
            />
          </div>
          <div>
            <label className="mb-1 block font-medium text-ink">Văn phong & Giọng kể</label>
            <textarea
              rows={3}
              value={styleGuide}
              onChange={(e) => setStyleGuide(e.target.value)}
              className="w-full rounded border border-hairline bg-page p-2.5 text-ink"
            />
          </div>
          <div>
            <label className="mb-1 block font-medium text-ink">Mạch cốt truyện tổng thể</label>
            <textarea
              rows={3}
              value={plotOutline}
              onChange={(e) => setPlotOutline(e.target.value)}
              className="w-full rounded border border-hairline bg-page p-2.5 text-ink"
            />
          </div>
          <div className="space-y-3">
            <div>
              <label className="mb-1 block font-medium text-ink">Arc hiện tại</label>
              <input
                type="text"
                value={currentArc}
                onChange={(e) => setCurrentArc(e.target.value)}
                className="w-full rounded border border-hairline bg-page px-3 py-2 text-ink"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-ink">Số chữ mục tiêu / chương</label>
              <input
                type="number"
                min={500}
                max={8000}
                value={targetWords}
                onChange={(e) => setTargetWords(Number(e.target.value) || 2500)}
                className="w-36 rounded border border-hairline bg-page px-3 py-1.5 text-ink"
              />
            </div>
          </div>
        </div>
      </form>

      {contextPreview && (
        <section className="rounded-lg border border-hairline bg-elevated/60 p-4">
          <div className="mb-2 flex items-center justify-between">
            <span className="font-medium text-ink">
              Ước lượng gói Prompt kế tiếp: ~{contextPreview.estimatedTokens.toLocaleString("vi-VN")} tokens
            </span>
            <button
              type="button"
              onClick={() => setContextPreview(null)}
              className="text-muted hover:text-ink cursor-pointer"
            >
              Đóng
            </button>
          </div>
          <pre className="max-h-60 overflow-y-auto whitespace-pre-wrap rounded border border-hairline bg-page p-3 font-mono text-[11px] text-muted">
            {contextPreview.promptPreview}
          </pre>
        </section>
      )}

      {/* Chapter Summaries & Sync Memory */}
      <section className="space-y-4 rounded-lg border border-hairline bg-elevated/60 p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-serif text-base font-semibold text-ink">
            Trí nhớ & Tóm tắt chương ({summaries.length})
          </h2>
          <button
            type="button"
            disabled={busy || !dbConnected}
            onClick={() => void handleSyncMemory()}
            className="inline-flex items-center gap-1.5 rounded border border-hairline bg-page px-3 py-1.5 font-medium text-ink hover:bg-surface disabled:opacity-50 cursor-pointer"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>Đồng bộ trí nhớ (AI)</span>
          </button>
        </div>

        <form onSubmit={handleSaveSummary} className="space-y-2 rounded border border-hairline bg-page p-3">
          <div className="flex flex-wrap gap-2">
            <input
              type="number"
              min={1}
              value={sumChapter}
              onChange={(e) => setSumChapter(Math.max(1, Number(e.target.value) || 1))}
              className="w-20 rounded border border-hairline bg-surface px-2 py-1.5 text-ink"
            />
            <input
              type="text"
              value={sumText}
              onChange={(e) => setSumText(e.target.value)}
              placeholder="Tóm tắt diễn biến chính..."
              className="flex-1 rounded border border-hairline bg-surface px-3 py-1.5 text-ink"
            />
            <button
              type="submit"
              disabled={busy || !dbConnected}
              className="inline-flex items-center gap-1 rounded border border-hairline bg-elevated px-3 py-1.5 font-medium text-ink hover:bg-surface cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Lưu</span>
            </button>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <input
              type="text"
              value={sumKeyEvents}
              onChange={(e) => setSumKeyEvents(e.target.value)}
              placeholder="Sự kiện chính (tuỳ chọn)"
              className="rounded border border-hairline bg-surface px-3 py-1.5 text-ink"
            />
            <input
              type="text"
              value={sumStates}
              onChange={(e) => setSumStates(e.target.value)}
              placeholder="Trạng thái nhân vật (tuỳ chọn)"
              className="rounded border border-hairline bg-surface px-3 py-1.5 text-ink"
            />
          </div>
        </form>

        <ul className="max-h-96 divide-y divide-hairline overflow-y-auto rounded border border-hairline bg-page">
          {summaries.map((s) => (
            <li key={s.chapterNumber} className="space-y-1 p-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono font-semibold text-ink">
                  Ch.{s.chapterNumber}
                </span>
                {isCorruptedChapterSummary(s.summary) && (
                  <span className="inline-flex items-center gap-1 rounded bg-amber-500/20 px-1.5 py-0.5 font-mono text-[10px] text-amber-800 dark:text-amber-300">
                    <RefreshCw className="h-2.5 w-2.5" />
                    Cần đồng bộ lại
                  </span>
                )}
                <span className="text-muted">{s.summary}</span>
              </div>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

