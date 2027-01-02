"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  BookOpen,
  CheckCircle2,
  Download,
  Eye,
  LayoutGrid,
  MessageSquarePlus,
  Plus,
  RefreshCw,
  Save,
  Scissors,
  Sparkles,
  Trash2,
} from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";
import { exportEpisodeAsStitchedPng } from "@/lib/manga-export";
import { lintMangaStoryboard } from "@/lib/manga-linter";
import { MangaBubbleOverlay } from "@/components/studio/MangaBubbleOverlay";
import type {
  MangaBubble,
  MangaBubbleTailDirection,
  MangaBubbleType,
  MangaCameraAngle,
  MangaCharacterSheet,
  MangaConfig,
  MangaEpisode,
  MangaEpisodeStatus,
  MangaPanel,
  MangaPanelLayoutType,
  MangaPanelTransitionType,
} from "@/types/manga";
import type { Chapter } from "@/types/novel";

const LAYOUT_OPTIONS: Array<{ value: MangaPanelLayoutType; label: string }> = [
  { value: "wide", label: "Khung Ngang (Wide)" },
  { value: "half", label: "Khung Vừa (Half)" },
  { value: "tall", label: "Khung Dọc (Tall)" },
  { value: "full", label: "Toàn Trang (Full)" },
  { value: "splash", label: "Cao Trào (Splash)" },
];

const CAMERA_OPTIONS: Array<{ value: MangaCameraAngle; label: string }> = [
  { value: "wide_establishing", label: "Toàn cảnh (Establishing)" },
  { value: "medium", label: "Trung cảnh (Medium)" },
  { value: "close_up", label: "Cận cảnh (Close-up)" },
  { value: "over_the_shoulder", label: "Qua vai (OTS)" },
  { value: "low_angle", label: "Góc thấp (Low-angle)" },
  { value: "high_angle", label: "Góc cao (High-angle)" },
  { value: "dutch_angle", label: "Góc nghiêng (Dutch)" },
];

const BUBBLE_TYPES: Array<{ value: MangaBubbleType; label: string }> = [
  { value: "speech", label: "Lời thoại" },
  { value: "thought", label: "Suy nghĩ" },
  { value: "narration", label: "Dẫn truyện" },
  { value: "sfx", label: "SFX / Tượng thanh" },
];

const TAIL_OPTIONS: Array<{ value: MangaBubbleTailDirection; label: string }> = [
  { value: "none", label: "Không đuôi" },
  { value: "bottom-left", label: "Dưới-Trái" },
  { value: "bottom-right", label: "Dưới-Phải" },
  { value: "top-left", label: "Trên-Trái" },
  { value: "top-right", label: "Trên-Phải" },
  { value: "left", label: "Trái" },
  { value: "right", label: "Phải" },
];

const TRANSITION_OPTIONS: Array<{
  value: MangaPanelTransitionType;
  label: string;
}> = [
  { value: "action-to-action", label: "Tiếp diễn hành động (Action-to-Action)" },
  { value: "subject-to-subject", label: "Đổi góc nhìn cùng cảnh (Subject-to-Subject)" },
  { value: "moment-to-moment", label: "Khoảnh khắc chậm (Moment-to-Moment)" },
  { value: "aspect-to-aspect", label: "Lia không khí cảnh (Aspect-to-Aspect)" },
  { value: "scene-to-scene", label: "Chuyển cảnh / Thời gian mới (Scene-to-Scene)" },
];

export function MangaStoryboardEditor({
  novelSlug,
  novelTitle,
  initialEpisode,
  initialPanels,
  sourceChapters,
  characterSheets,
  mangaConfig,
  dbConnected,
}: {
  novelSlug: string;
  novelTitle: string;
  initialEpisode: MangaEpisode;
  initialPanels: MangaPanel[];
  sourceChapters: Chapter[];
  characterSheets: MangaCharacterSheet[];
  mangaConfig: MangaConfig;
  dbConnected: boolean;
}) {
  const [episodeStatus, setEpisodeStatus] = useState<MangaEpisodeStatus>(
    initialEpisode.status
  );
  const [title, setTitle] = useState(initialEpisode.title);
  const [panels, setPanels] = useState<MangaPanel[]>(initialPanels);
  const [viewMode, setViewMode] = useState<"storyboard" | "workbench">(
    initialPanels.some((p) => Boolean(p.imageUrl)) ? "workbench" : "storyboard"
  );
  const [selectedBubbles, setSelectedBubbles] = useState<Record<number, string>>(
    {}
  );
  const [saving, setSaving] = useState(false);
  const [generatingAll, setGeneratingAll] = useState(false);
  const [generatingPrompts, setGeneratingPrompts] = useState(false);
  const [generatingPanelId, setGeneratingPanelId] = useState<number | null>(null);
  const [repromptingIdx, setRepromptingIdx] = useState<number | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [exportingPng, setExportingPng] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  function movePanel(index: number, delta: -1 | 1) {
    const target = index + delta;
    if (target < 0 || target >= panels.length) return;
    setPanels((prev) => {
      const next = [...prev];
      const [item] = next.splice(index, 1);
      next.splice(target, 0, item);
      return next.map((p, idx) => ({ ...p, panelOrder: idx + 1 }));
    });
  }

  function addPanelAfter(index: number) {
    const prev = panels[index];
    const inGate1 = !prev?.visualPrompt?.trim();
    const newPanel: MangaPanel = {
      id: -Date.now() - Math.floor(Math.random() * 1000),
      episodeId: initialEpisode.id,
      panelOrder: index + 2,
      layoutType: "half",
      cameraAngle: "medium",
      aspectRatio: "3:4",
      storyBeat: "",
      transitionType: "action-to-action",
      sceneLocation: prev?.sceneLocation ?? "",
      visualPrompt: inGate1 ? "" : "manga scene, character reaction, atmospheric lighting",
      characterIds: prev?.characterIds ? [...prev.characterIds] : [],
      imageUrl: "",
      storageProvider: "",
      imageStatus: "pending",
      errorMessage: "",
      bubblesJson: [],
      updatedAt: new Date().toISOString(),
    };
    setPanels((prev) => {
      const next = [...prev];
      next.splice(index + 1, 0, newPanel);
      return next.map((p, idx) => ({ ...p, panelOrder: idx + 1 }));
    });
  }

  function splitPanel(index: number) {
    const source = panels[index];
    if (!source) return;
    const mid = Math.ceil(source.bubblesJson.length / 2);
    const firstBubbles = source.bubblesJson.slice(0, mid);
    const secondBubbles = source.bubblesJson.slice(mid);

    const cloned: MangaPanel = {
      ...source,
      id: -Date.now() - Math.floor(Math.random() * 1000),
      imageUrl: "",
      imageStatus: "pending",
      bubblesJson: secondBubbles,
    };

    setPanels((prev) => {
      const next = prev.map((p, idx) =>
        idx === index ? { ...p, bubblesJson: firstBubbles } : p
      );
      next.splice(index + 1, 0, cloned);
      return next.map((p, idx) => ({ ...p, panelOrder: idx + 1 }));
    });
  }

  function deletePanel(index: number) {
    if (panels.length <= 1) return;
    setPanels((prev) =>
      prev
        .filter((_, idx) => idx !== index)
        .map((p, idx) => ({ ...p, panelOrder: idx + 1 }))
    );
  }

  function updatePanel(index: number, patch: Partial<MangaPanel>) {
    setPanels((prev) =>
      prev.map((p, idx) => (idx === index ? { ...p, ...patch } : p))
    );
  }

  function toggleCharacter(panelIndex: number, entityId: string) {
    const panel = panels[panelIndex];
    if (!panel) return;
    const exists = panel.characterIds.includes(entityId);
    const nextIds = exists
      ? panel.characterIds.filter((id) => id !== entityId)
      : [...panel.characterIds, entityId];
    updatePanel(panelIndex, { characterIds: nextIds });
  }

  function addBubble(panelIndex: number) {
    const panel = panels[panelIndex];
    if (!panel) return;
    const newBubble: MangaBubble = {
      id: `b-${Date.now().toString(36)}`,
      type: "speech",
      text: "",
      speaker: "",
      x: 10,
      y: 10,
      w: 40,
      h: 18,
      tailDirection: "bottom-left",
    };
    updatePanel(panelIndex, {
      bubblesJson: [...panel.bubblesJson, newBubble],
    });
  }

  function updateBubble(
    panelIndex: number,
    bubbleIdx: number,
    patch: Partial<MangaBubble>
  ) {
    const panel = panels[panelIndex];
    if (!panel) return;
    const nextBubbles = panel.bubblesJson.map((b, i) =>
      i === bubbleIdx ? { ...b, ...patch } : b
    );
    updatePanel(panelIndex, { bubblesJson: nextBubbles });
  }

  function removeBubble(panelIndex: number, bubbleIdx: number) {
    const panel = panels[panelIndex];
    if (!panel) return;
    updatePanel(panelIndex, {
      bubblesJson: panel.bubblesJson.filter((_, i) => i !== bubbleIdx),
    });
  }

  async function handleSaveStoryboard() {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const data = await apiFetch<{
        episode: MangaEpisode;
        panels: MangaPanel[];
      }>(`/api/admin/manga/episodes/${initialEpisode.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          novelSlug,
          title,
          panels: panels.map((p) => ({
            id: p.id > 0 ? p.id : undefined,
            layoutType: p.layoutType,
            cameraAngle: p.cameraAngle,
            aspectRatio: p.aspectRatio,
            storyBeat: p.storyBeat ?? "",
            transitionType: p.transitionType ?? "action-to-action",
            sceneLocation: p.sceneLocation ?? "",
            visualPrompt: p.visualPrompt,
            characterIds: p.characterIds,
            bubblesJson: p.bubblesJson.filter((b) => b.text.trim().length > 0),
          })),
        }),
      });
      setTitle(data.episode.title);
      setEpisodeStatus(data.episode.status);
      setPanels(data.panels);
      setNotice(`Đã lưu Storyboard (${data.panels.length} khung tranh).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Lỗi lưu Storyboard");
    } finally {
      setSaving(false);
    }
  }

  async function handleGeneratePromptsFromBeats() {
    setGeneratingPrompts(true);
    setError(null);
    setNotice(null);
    try {
      await handleSaveStoryboard();
      const data = await apiFetch<{
        updatedCount: number;
        episode: MangaEpisode;
        panels: MangaPanel[];
      }>(`/api/admin/manga/episodes/${initialEpisode.id}/generate-prompts`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ novelSlug }),
      });
      setEpisodeStatus(data.episode.status);
      setPanels(data.panels);
      setNotice(
        `Đã tạo xong Prompt liền mạch cho ${data.updatedCount}/${data.panels.length} khung tranh! Hãy rà soát trước khi bấm Sinh ảnh.`
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Lỗi tạo Prompt từ Mạch truyện"
      );
    } finally {
      setGeneratingPrompts(false);
    }
  }

  async function handleGenerateAllPending() {
    const missingPrompts = panels.filter((p) => !p.visualPrompt?.trim()).length;
    if (missingPrompts > 0) {
      setError(
        `Còn ${missingPrompts} khung chưa có Visual Prompt. Hãy bấm "2. Tạo Prompt Khung ảnh" để duyệt trước khi sinh ảnh.`
      );
      return;
    }
    setGeneratingAll(true);
    setError(null);
    setNotice(null);
    try {
      // Save any unsaved edits first so DB prompts are up to date
      await handleSaveStoryboard();
      let remaining = panels.filter(
        (p) => p.imageStatus === "pending" || p.imageStatus === "failed"
      ).length;

      let safetyLoops = 0;
      while (remaining > 0 && safetyLoops < 40) {
        safetyLoops++;
        const data = await apiFetch<{
          generatedCount: number;
          remainingPending: number;
          errors?: string[];
          episode: MangaEpisode;
          panels: MangaPanel[];
        }>(`/api/admin/manga/episodes/${initialEpisode.id}/generate`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ novelSlug, batchSize: 1 }),
        });
        setEpisodeStatus(data.episode.status);
        setPanels(data.panels);
        remaining = data.remainingPending;

        if (data.errors && data.errors.length > 0) {
          setError(data.errors.join(" | "));
          break;
        }
        if (data.generatedCount === 0) break;
      }
      setViewMode("workbench");
      setNotice("Đã hoàn tất lượt sinh ảnh Manga đen trắng.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Lỗi sinh ảnh toàn tập");
    } finally {
      setGeneratingAll(false);
    }
  }

  async function handleRegenerateSinglePanel(panel: MangaPanel) {
    if (panel.id <= 0) {
      setError("Hãy bấm Lưu Storyboard trước khi sinh ảnh cho khung mới thêm.");
      return;
    }
    setGeneratingPanelId(panel.id);
    setError(null);
    setNotice(null);
    try {
      await handleSaveStoryboard();
      const data = await apiFetch<{
        errors?: string[];
        episode: MangaEpisode;
        panels: MangaPanel[];
      }>(`/api/admin/manga/episodes/${initialEpisode.id}/generate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ novelSlug, panelId: panel.id }),
      });
      setEpisodeStatus(data.episode.status);
      setPanels(data.panels);
      if (data.errors && data.errors.length > 0) {
        setError(data.errors.join(" | "));
      } else {
        setNotice(`Đã vẽ lại Khung #${panel.panelOrder}.`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Lỗi vẽ lại khung");
    } finally {
      setGeneratingPanelId(null);
    }
  }

  async function handlePublishEpisode(status: MangaEpisodeStatus) {
    setPublishing(true);
    setError(null);
    setNotice(null);
    try {
      await handleSaveStoryboard();
      const data = await apiFetch<{ episode: MangaEpisode }>(
        `/api/admin/manga/episodes/${initialEpisode.id}/publish`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ novelSlug, status }),
        }
      );
      setEpisodeStatus(data.episode.status);
      setNotice(
        status === "published"
          ? "Đã xuất bản tập Manga!"
          : "Đã cập nhật trạng thái tập Manga."
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Lỗi cập nhật trạng thái");
    } finally {
      setPublishing(false);
    }
  }

  async function handleExportFlattenedPng() {
    setExportingPng(true);
    setError(null);
    try {
      const blob = await exportEpisodeAsStitchedPng({
        title,
        panels,
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${novelSlug}-manga-tap-${initialEpisode.episodeNumber}.png`;
      a.click();
      URL.revokeObjectURL(url);
      setNotice("Đã xuất file PNG gộp (ảnh + bong bóng thoại).");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Xuất PNG gộp lỗi");
    } finally {
      setExportingPng(false);
    }
  }

  async function handleRepromptFromStoryBeat(index: number) {
    const panel = panels[index];
    if (!panel) return;
    if (!panel.storyBeat?.trim()) {
      setError("Hãy nhập nội dung Mạch truyện (Story Beat) trước khi tạo lại prompt.");
      return;
    }
    setRepromptingIdx(index);
    setError(null);
    try {
      const dialoguePreview = panel.bubblesJson
        .map((b) => b.text)
        .filter(Boolean)
        .join(" / ");
      const data = await apiFetch<{ visualPrompt: string }>(
        `/api/admin/manga/episodes/${initialEpisode.id}/reprompt`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            novelSlug,
            storyBeat: panel.storyBeat,
            cameraAngle: panel.cameraAngle,
            layoutType: panel.layoutType,
            characterIds: panel.characterIds,
            dialoguePreview,
          }),
        }
      );
      updatePanel(index, { visualPrompt: data.visualPrompt });
      setNotice(`Đã tạo lại Visual Prompt cho Khung #${index + 1} từ Story Beat.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể tạo lại prompt");
    } finally {
      setRepromptingIdx(null);
    }
  }

  const doneCount = panels.filter((p) => p.imageStatus === "done").length;
  const promptReadyCount = panels.filter(
    (p) => Boolean(p.visualPrompt?.trim())
  ).length;
  const lintIssues = useMemo(() => lintMangaStoryboard(panels), [panels]);

  return (
    <div className="mx-auto w-full max-w-7xl space-y-4 px-4 py-5 sm:px-6">
      {/* Top Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-hairline bg-surface/70 p-3">
        <div className="flex flex-wrap items-center gap-3 min-w-0">
          <Link
            href={`/admin/studio/${encodeURIComponent(novelSlug)}/manga`}
            className="inline-flex items-center gap-1.5 rounded border border-hairline bg-page px-2.5 py-1.5 text-xs text-muted hover:text-ink"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Manga Studio</span>
          </Link>
          <div className="min-w-0">
            <div className="text-[11px] text-muted">
              {novelTitle} • Tập {initialEpisode.episodeNumber} (Nguồn: Ch.{" "}
              {initialEpisode.sourceChapterFrom}
              {initialEpisode.sourceChapterTo > initialEpisode.sourceChapterFrom
                ? `–${initialEpisode.sourceChapterTo}`
                : ""}
              ) • {mangaConfig.colorMode === "monochrome" ? "Đen trắng" : "Màu"}
            </div>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="mt-0.5 w-full max-w-md rounded border border-hairline bg-page px-2 py-1 text-sm font-semibold text-ink"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded border border-hairline bg-page p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setViewMode("storyboard")}
              className={`inline-flex items-center gap-1 rounded px-2.5 py-1 font-medium ${
                viewMode === "storyboard"
                  ? "bg-accent text-accent-contrast"
                  : "text-muted hover:text-ink"
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              <span>Storyboard</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode("workbench")}
              className={`inline-flex items-center gap-1 rounded px-2.5 py-1 font-medium ${
                viewMode === "workbench"
                  ? "bg-accent text-accent-contrast"
                  : "text-muted hover:text-ink"
              }`}
            >
              <Eye className="h-3.5 w-3.5" />
              <span>Workbench ({doneCount}/{panels.length})</span>
            </button>
          </div>

          <button
            type="button"
            onClick={handleGeneratePromptsFromBeats}
            disabled={generatingPrompts || generatingAll || !dbConnected}
            className="inline-flex items-center gap-1.5 rounded border border-hairline bg-page px-3 py-1.5 text-xs font-medium text-ink hover:bg-elevated disabled:opacity-50"
          >
            <Sparkles
              className={`h-3.5 w-3.5 ${generatingPrompts ? "animate-spin" : ""}`}
            />
            <span>
              {generatingPrompts
                ? "Đang tạo Prompt..."
                : `2. Tạo Prompt (${promptReadyCount}/${panels.length})`}
            </span>
          </button>

          <button
            type="button"
            onClick={handleGenerateAllPending}
            disabled={generatingAll || generatingPrompts || !dbConnected}
            className="inline-flex items-center gap-1.5 rounded border border-hairline bg-page px-3 py-1.5 text-xs font-medium text-ink hover:bg-elevated disabled:opacity-50"
          >
            <Sparkles
              className={`h-3.5 w-3.5 ${generatingAll ? "animate-spin" : ""}`}
            />
            <span>
              {generatingAll
                ? `Đang vẽ (${doneCount}/${panels.length})...`
                : `3. Sinh ảnh (${doneCount}/${panels.length})`}
            </span>
          </button>

          <button
            type="button"
            onClick={handleSaveStoryboard}
            disabled={saving || !dbConnected}
            className="inline-flex items-center gap-1.5 rounded border border-hairline bg-page px-3 py-1.5 text-xs font-medium text-ink hover:bg-elevated disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" />
            <span>{saving ? "Đang lưu..." : "Lưu"}</span>
          </button>

          <button
            type="button"
            onClick={handleExportFlattenedPng}
            disabled={exportingPng || doneCount === 0}
            title="Gộp toàn bộ ảnh và bong bóng thoại thành 1 file PNG"
            className="inline-flex items-center gap-1.5 rounded border border-hairline bg-page px-3 py-1.5 text-xs font-medium text-ink hover:bg-elevated disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" />
            <span>{exportingPng ? "Đang xuất..." : "Xuất PNG gộp"}</span>
          </button>

          <button
            type="button"
            onClick={() =>
              handlePublishEpisode(
                episodeStatus === "published" ? "qa_review" : "published"
              )
            }
            disabled={publishing || !dbConnected}
            className="inline-flex items-center gap-1.5 rounded bg-accent px-3.5 py-1.5 text-xs font-medium text-accent-contrast hover:opacity-90 disabled:opacity-50"
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            <span>
              {episodeStatus === "published" ? "Đã xuất bản (Gỡ)" : "Xuất bản"}
            </span>
          </button>
        </div>
      </div>

      {/* 3-Gate Workflow Progress & 0-Token Continuity Linter */}
      <div className="rounded-lg border border-hairline bg-surface/60 p-3 space-y-2 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`rounded px-2 py-0.5 font-medium ${
                episodeStatus === "beats_draft"
                  ? "bg-accent text-accent-contrast"
                  : "border border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
              }`}
            >
              Cửa 1: Duyệt Mạch truyện ({panels.filter((p) => p.storyBeat?.trim()).length}/{panels.length})
            </span>
            <span className="text-muted">→</span>
            <span
              className={`rounded px-2 py-0.5 font-medium ${
                episodeStatus === "storyboard_draft"
                  ? "bg-accent text-accent-contrast"
                  : promptReadyCount === panels.length
                    ? "border border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                    : "border border-hairline bg-page text-muted"
              }`}
            >
              Cửa 2: Duyệt Prompt ({promptReadyCount}/{panels.length})
            </span>
            <span className="text-muted">→</span>
            <span
              className={`rounded px-2 py-0.5 font-medium ${
                doneCount === panels.length && panels.length > 0
                  ? "border border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                  : "border border-hairline bg-page text-muted"
              }`}
            >
              Cửa 3: Sinh ảnh ({doneCount}/{panels.length})
            </span>
          </div>
          <span className="font-mono text-[11px] text-muted">
            Trạng thái: {episodeStatus}
          </span>
        </div>

        {lintIssues.length > 0 && (
          <div className="rounded border border-amber-500/40 bg-amber-500/10 px-2.5 py-2 text-[11px] text-amber-800 dark:text-amber-300">
            <div className="flex items-center gap-1.5 font-semibold">
              <AlertTriangle className="h-3.5 w-3.5" />
              <span>Kiểm tra Liền mạch (0-token Linter): {lintIssues.length} lưu ý</span>
            </div>
            <ul className="mt-1 list-disc space-y-0.5 pl-4">
              {lintIssues.slice(0, 5).map((issue, i) => (
                <li key={i}>{issue.message}</li>
              ))}
              {lintIssues.length > 5 && (
                <li>...và {lintIssues.length - 5} lưu ý khác.</li>
              )}
            </ul>
          </div>
        )}
      </div>

      {notice && (
        <div className="rounded-md border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-800 dark:text-emerald-300">
          {notice}
        </div>
      )}
      {error && (
        <div className="rounded-md border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {/* Main Split View: Source Text (Left) + Panels (Right) */}
      <div className="grid gap-4 lg:grid-cols-12">
        {/* Left: Source Chapters & Character Sheets */}
        <aside className="space-y-4 lg:col-span-4">
          <div className="rounded-lg border border-hairline bg-surface/60 p-3 space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
              <BookOpen className="h-3.5 w-3.5" />
              <span>Truyện chữ gốc ({sourceChapters.length} chương)</span>
            </div>
            <div className="max-h-[460px] space-y-3 overflow-y-auto pr-1 text-xs leading-relaxed text-ink/90">
              {sourceChapters.map((ch) => (
                <div key={ch.number} className="space-y-1.5">
                  <div className="sticky top-0 bg-surface/95 py-1 font-semibold text-ink">
                    Chương {ch.number}: {ch.title}
                  </div>
                  {ch.content.map((para, idx) => (
                    <p key={idx} className="text-muted">
                      {para}
                    </p>
                  ))}
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-lg border border-hairline bg-surface/60 p-3 space-y-2">
            <div className="text-xs font-semibold text-ink">
              Nhân vật có Visual Sheet ({characterSheets.length})
            </div>
            <div className="space-y-1.5 text-[11px]">
              {characterSheets.map((c) => (
                <div
                  key={c.id}
                  className="rounded border border-hairline bg-page px-2 py-1.5"
                >
                  <div className="font-medium text-ink">
                    {c.characterName}{" "}
                    <span className="font-mono text-[10px] text-muted">
                      ({c.entityId})
                    </span>
                  </div>
                  <div className="truncate font-mono text-[10px] text-muted">
                    {c.appearancePrompt}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </aside>

        {/* Right: Panel List (Storyboard or Visual Workbench) */}
        <main className="space-y-3 lg:col-span-8">
          {panels.map((panel, idx) => {
            const selectedBubbleId = selectedBubbles[panel.id] ?? null;
            const selectedBubbleIdx = panel.bubblesJson.findIndex(
              (b) => b.id === selectedBubbleId
            );
            const activeBubble =
              selectedBubbleIdx >= 0
                ? panel.bubblesJson[selectedBubbleIdx]
                : null;

            const prevLocation = idx > 0 ? (panels[idx - 1]?.sceneLocation || "").trim() : "";
            const currLocation = (panel.sceneLocation || "").trim();
            const showSceneHeader =
              currLocation && (idx === 0 || currLocation !== prevLocation);

            return (
              <div key={panel.id} className="space-y-1.5">
                {showSceneHeader ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-hairline bg-elevated/60 px-3 py-1.5 text-[11px]">
                    <span className="font-medium text-ink">
                      Cảnh: {currLocation}
                    </span>
                    {idx > 0 && panel.transitionType !== "scene-to-scene" ? (
                      <span className="text-amber-600 dark:text-amber-400">
                        Đổi bối cảnh nhưng transition chưa phải scene-to-scene
                      </span>
                    ) : null}
                  </div>
                ) : null}
                <div className="rounded-lg border border-hairline bg-surface/60 p-3.5 space-y-3">
                {/* Panel Header */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-2">
                  <div className="flex items-center gap-2">
                    <span className="rounded bg-accent px-2 py-0.5 font-mono text-[11px] font-semibold text-accent-contrast">
                      Khung #{idx + 1}
                    </span>
                    <span className="font-mono text-[11px] text-muted">
                      {panel.aspectRatio}
                    </span>
                    <span
                      className={`rounded border px-1.5 py-0.5 font-mono text-[10px] ${
                        panel.imageStatus === "done"
                          ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                          : panel.imageStatus === "failed"
                            ? "border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-300"
                            : "border-hairline bg-page text-muted"
                      }`}
                    >
                      {panel.imageStatus}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1">
                    <button
                      type="button"
                      onClick={() => handleRegenerateSinglePanel(panel)}
                      disabled={
                        generatingPanelId === panel.id ||
                        generatingAll ||
                        !dbConnected
                      }
                      className="inline-flex items-center gap-1 rounded border border-hairline bg-page px-2 py-1 text-[11px] font-medium text-ink hover:bg-elevated disabled:opacity-50"
                      title="Sinh lại ảnh cho khung này"
                    >
                      <RefreshCw
                        className={`h-3 w-3 ${
                          generatingPanelId === panel.id ? "animate-spin" : ""
                        }`}
                      />
                      <span>Vẽ lại</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => movePanel(idx, -1)}
                      disabled={idx === 0}
                      className="rounded border border-hairline bg-page p-1 text-muted hover:text-ink disabled:opacity-40"
                      title="Lên"
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => movePanel(idx, 1)}
                      disabled={idx === panels.length - 1}
                      className="rounded border border-hairline bg-page p-1 text-muted hover:text-ink disabled:opacity-40"
                      title="Xuống"
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => splitPanel(idx)}
                      className="inline-flex items-center gap-1 rounded border border-hairline bg-page px-2 py-1 text-[11px] text-muted hover:text-ink"
                      title="Tách đôi khung"
                    >
                      <Scissors className="h-3 w-3" />
                      <span>Tách</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => addPanelAfter(idx)}
                      className="inline-flex items-center gap-1 rounded border border-hairline bg-page px-2 py-1 text-[11px] text-muted hover:text-ink"
                      title="Chèn khung mới bên dưới"
                    >
                      <Plus className="h-3 w-3" />
                      <span>Chèn</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => deletePanel(idx)}
                      disabled={panels.length <= 1}
                      className="rounded border border-red-500/30 p-1 text-red-600 hover:bg-red-500/10 disabled:opacity-40 dark:text-red-400"
                      title="Xóa khung"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {panel.errorMessage && (
                  <div className="rounded border border-red-500/30 bg-red-500/10 px-2.5 py-1.5 text-[11px] text-red-700 dark:text-red-300">
                    {panel.errorMessage}
                  </div>
                )}

                {viewMode === "workbench" ? (
                  <div className="grid gap-4 md:grid-cols-12">
                    <div className="md:col-span-7">
                      <MangaBubbleOverlay
                        imageUrl={panel.imageUrl}
                        aspectRatio={panel.aspectRatio}
                        bubbles={panel.bubblesJson}
                        editable
                        selectedBubbleId={selectedBubbleId}
                        onSelectBubble={(bId) =>
                          setSelectedBubbles((prev) => ({
                            ...prev,
                            [panel.id]: bId,
                          }))
                        }
                        onChangeBubbles={(nextBubbles) =>
                          updatePanel(idx, { bubblesJson: nextBubbles })
                        }
                      />
                    </div>

                    <div className="space-y-3 md:col-span-5">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-medium text-muted">
                          Kéo thả bong bóng trên ảnh để đổi vị trí
                        </span>
                        <button
                          type="button"
                          onClick={() => addBubble(idx)}
                          className="inline-flex items-center gap-1 rounded border border-hairline bg-page px-2 py-1 text-[11px] text-ink hover:bg-elevated"
                        >
                          <MessageSquarePlus className="h-3 w-3" />
                          <span>Thêm thoại</span>
                        </button>
                      </div>

                      {activeBubble && selectedBubbleIdx >= 0 ? (
                        <div className="space-y-2 rounded border border-hairline bg-page p-2.5 text-[11px]">
                          <div className="font-semibold text-ink">
                            Chỉnh bong bóng đang chọn
                          </div>
                          <div className="grid grid-cols-2 gap-2">
                            <select
                              value={activeBubble.type}
                              onChange={(e) =>
                                updateBubble(idx, selectedBubbleIdx, {
                                  type: e.target.value as MangaBubbleType,
                                })
                              }
                              className="rounded border border-hairline bg-surface px-2 py-1 text-ink"
                            >
                              {BUBBLE_TYPES.map((bt) => (
                                <option key={bt.value} value={bt.value}>
                                  {bt.label}
                                </option>
                              ))}
                            </select>
                            <select
                              value={activeBubble.tailDirection ?? "none"}
                              onChange={(e) =>
                                updateBubble(idx, selectedBubbleIdx, {
                                  tailDirection: e.target
                                    .value as MangaBubbleTailDirection,
                                })
                              }
                              className="rounded border border-hairline bg-surface px-2 py-1 text-ink"
                            >
                              {TAIL_OPTIONS.map((t) => (
                                <option key={t.value} value={t.value}>
                                  Đuôi: {t.label}
                                </option>
                              ))}
                            </select>
                          </div>

                          <textarea
                            rows={2}
                            value={activeBubble.text}
                            onChange={(e) =>
                              updateBubble(idx, selectedBubbleIdx, {
                                text: e.target.value,
                              })
                            }
                            className="w-full rounded border border-hairline bg-surface p-1.5 text-xs text-ink"
                          />

                          <div className="grid grid-cols-3 gap-2">
                            <label className="block space-y-0.5">
                              <span className="text-muted">Rộng (%)</span>
                              <input
                                type="number"
                                min={12}
                                max={95}
                                value={activeBubble.w}
                                onChange={(e) =>
                                  updateBubble(idx, selectedBubbleIdx, {
                                    w: Number(e.target.value) || 35,
                                  })
                                }
                                className="w-full rounded border border-hairline bg-surface px-1.5 py-1 text-ink"
                              />
                            </label>
                            <label className="block space-y-0.5">
                              <span className="text-muted">Cao (%)</span>
                              <input
                                type="number"
                                min={8}
                                max={80}
                                value={activeBubble.h}
                                onChange={(e) =>
                                  updateBubble(idx, selectedBubbleIdx, {
                                    h: Number(e.target.value) || 18,
                                  })
                                }
                                className="w-full rounded border border-hairline bg-surface px-1.5 py-1 text-ink"
                              />
                            </label>
                            <label className="block space-y-0.5">
                              <span className="text-muted">Cỡ chữ</span>
                              <input
                                type="number"
                                min={9}
                                max={28}
                                value={activeBubble.fontSize ?? 12}
                                onChange={(e) =>
                                  updateBubble(idx, selectedBubbleIdx, {
                                    fontSize: Number(e.target.value) || 12,
                                  })
                                }
                                className="w-full rounded border border-hairline bg-surface px-1.5 py-1 text-ink"
                              />
                            </label>
                          </div>

                          <button
                            type="button"
                            onClick={() => removeBubble(idx, selectedBubbleIdx)}
                            className="inline-flex items-center gap-1 rounded border border-red-500/30 px-2 py-1 text-red-600 hover:bg-red-500/10 dark:text-red-400"
                          >
                            <Trash2 className="h-3 w-3" />
                            <span>Xóa bong bóng này</span>
                          </button>
                        </div>
                      ) : (
                        <div className="rounded border border-dashed border-hairline bg-page p-3 text-[11px] text-muted">
                          Bấm vào một bong bóng thoại trên ảnh để chỉnh sửa nội
                          dung, kích thước và hướng đuôi.
                        </div>
                      )}

                      <label className="block space-y-1 text-[11px]">
                        <span className="text-muted">Mạch truyện (Story Beat)</span>
                        <input
                          type="text"
                          placeholder="Tóm tắt tình tiết cảnh này..."
                          value={panel.storyBeat ?? ""}
                          onChange={(e) =>
                            updatePanel(idx, { storyBeat: e.target.value })
                          }
                          className="w-full rounded border border-hairline bg-page px-2 py-1 text-xs text-ink"
                        />
                      </label>

                      <div className="space-y-1 text-[11px]">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-muted">
                            Sửa nhanh Visual Prompt trước khi vẽ lại
                          </span>
                          <button
                            type="button"
                            onClick={() => handleRepromptFromStoryBeat(idx)}
                            disabled={repromptingIdx === idx || !dbConnected}
                            className="inline-flex items-center gap-1 rounded border border-hairline bg-surface px-2 py-0.5 text-[10px] font-medium text-ink hover:bg-elevated disabled:opacity-50"
                          >
                            <Sparkles className="h-2.5 w-2.5" />
                            <span>
                              {repromptingIdx === idx ? "Đang tạo..." : "Từ Story Beat"}
                            </span>
                          </button>
                        </div>
                        <textarea
                          rows={3}
                          value={panel.visualPrompt}
                          onChange={(e) =>
                            updatePanel(idx, { visualPrompt: e.target.value })
                          }
                          className="w-full rounded border border-hairline bg-page p-2 font-mono text-[11px] text-ink"
                        />
                      </div>
                    </div>
                  </div>
                ) : (
                  <>
                    {/* Story Beat & Scene Continuity */}
                    <div className="grid gap-2 sm:grid-cols-12">
                      <label className="block space-y-1 text-[11px] sm:col-span-6">
                        <span className="text-muted">
                          Mạch truyện (Story Beat — tình tiết gốc của chương)
                        </span>
                        <input
                          type="text"
                          placeholder="Ví dụ: Hoàng đế đứng bên cửa sổ nhìn mưa, tay nắm chặt ngọc bội..."
                          value={panel.storyBeat ?? ""}
                          onChange={(e) =>
                            updatePanel(idx, { storyBeat: e.target.value })
                          }
                          className="w-full rounded border border-hairline bg-page px-2.5 py-1.5 text-xs text-ink"
                        />
                      </label>

                      <label className="block space-y-1 text-[11px] sm:col-span-3">
                        <span className="text-muted">Chuyển cảnh (McCloud)</span>
                        <select
                          value={panel.transitionType ?? "action-to-action"}
                          onChange={(e) =>
                            updatePanel(idx, {
                              transitionType: e.target
                                .value as MangaPanelTransitionType,
                            })
                          }
                          className="w-full rounded border border-hairline bg-page px-2 py-1.5 text-xs text-ink"
                        >
                          {TRANSITION_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label className="block space-y-1 text-[11px] sm:col-span-3">
                        <span className="text-muted">Bối cảnh & Ánh sáng</span>
                        <input
                          type="text"
                          placeholder="Thư phòng, ánh nến vàng..."
                          value={panel.sceneLocation ?? ""}
                          onChange={(e) =>
                            updatePanel(idx, { sceneLocation: e.target.value })
                          }
                          className="w-full rounded border border-hairline bg-page px-2 py-1.5 text-xs text-ink"
                        />
                      </label>
                    </div>

                    {/* Layout & Camera */}
                    <div className="grid gap-2 sm:grid-cols-3">
                      <label className="block space-y-1 text-[11px]">
                        <span className="text-muted">Bố cục khung</span>
                        <select
                          value={panel.layoutType}
                          onChange={(e) =>
                            updatePanel(idx, {
                              layoutType: e.target.value as MangaPanelLayoutType,
                            })
                          }
                          className="w-full rounded border border-hairline bg-page px-2 py-1 text-xs text-ink"
                        >
                          {LAYOUT_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label className="block space-y-1 text-[11px]">
                        <span className="text-muted">Góc máy</span>
                        <select
                          value={panel.cameraAngle}
                          onChange={(e) =>
                            updatePanel(idx, {
                              cameraAngle: e.target.value as MangaCameraAngle,
                            })
                          }
                          className="w-full rounded border border-hairline bg-page px-2 py-1 text-xs text-ink"
                        >
                          {CAMERA_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label className="block space-y-1 text-[11px]">
                        <span className="text-muted">Tỷ lệ khung</span>
                        <input
                          type="text"
                          value={panel.aspectRatio}
                          onChange={(e) =>
                            updatePanel(idx, { aspectRatio: e.target.value })
                          }
                          className="w-full rounded border border-hairline bg-page px-2 py-1 font-mono text-xs text-ink"
                        />
                      </label>
                    </div>

                    {/* Visual Prompt */}
                    <div className="space-y-1 text-[11px]">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-muted">
                          Visual Prompt (tiếng Anh — hành động & bối cảnh, không chữ)
                        </span>
                        <button
                          type="button"
                          onClick={() => handleRepromptFromStoryBeat(idx)}
                          disabled={repromptingIdx === idx || !dbConnected}
                          className="inline-flex items-center gap-1 rounded border border-hairline bg-page px-2 py-0.5 text-[11px] font-medium text-ink hover:bg-elevated disabled:opacity-50"
                        >
                          <Sparkles className="h-3 w-3" />
                          <span>
                            {repromptingIdx === idx
                              ? "Đang tạo prompt..."
                              : "Tạo lại Prompt từ Story Beat"}
                          </span>
                        </button>
                      </div>
                      <textarea
                        rows={2}
                        value={panel.visualPrompt}
                        onChange={(e) =>
                          updatePanel(idx, { visualPrompt: e.target.value })
                        }
                        className="w-full rounded border border-hairline bg-page p-2 font-mono text-xs text-ink"
                      />
                    </div>

                    {/* Character Tagging */}
                    {characterSheets.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span className="text-muted">Nhân vật trong khung:</span>
                        {characterSheets.map((c) => {
                          const active = panel.characterIds.includes(c.entityId);
                          return (
                            <button
                              key={c.entityId}
                              type="button"
                              onClick={() => toggleCharacter(idx, c.entityId)}
                              className={`rounded border px-2 py-0.5 text-[11px] transition-colors ${
                                active
                                  ? "border-ink bg-accent text-accent-contrast"
                                  : "border-hairline bg-page text-muted hover:text-ink"
                              }`}
                            >
                              {c.characterName}
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {/* Bubbles */}
                    <div className="space-y-2 rounded border border-hairline bg-page p-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-medium text-muted">
                          Bong bóng thoại / Dẫn truyện / SFX (
                          {panel.bubblesJson.length})
                        </span>
                        <button
                          type="button"
                          onClick={() => addBubble(idx)}
                          className="inline-flex items-center gap-1 rounded border border-hairline bg-surface px-2 py-0.5 text-[11px] text-ink hover:bg-elevated"
                        >
                          <MessageSquarePlus className="h-3 w-3" />
                          <span>Thêm thoại</span>
                        </button>
                      </div>

                      {panel.bubblesJson.map((b, bIdx) => (
                        <div
                          key={b.id}
                          className="grid gap-2 rounded border border-hairline bg-surface p-2 sm:grid-cols-12"
                        >
                          <select
                            value={b.type}
                            onChange={(e) =>
                              updateBubble(idx, bIdx, {
                                type: e.target.value as MangaBubbleType,
                              })
                            }
                            className="rounded border border-hairline bg-page px-2 py-1 text-[11px] text-ink sm:col-span-3"
                          >
                            {BUBBLE_TYPES.map((bt) => (
                              <option key={bt.value} value={bt.value}>
                                {bt.label}
                              </option>
                            ))}
                          </select>
                          <input
                            type="text"
                            placeholder="Người nói..."
                            value={b.speaker ?? ""}
                            onChange={(e) =>
                              updateBubble(idx, bIdx, { speaker: e.target.value })
                            }
                            className="rounded border border-hairline bg-page px-2 py-1 text-[11px] text-ink sm:col-span-2"
                          />
                          <input
                            type="text"
                            placeholder="Nội dung tiếng Việt..."
                            value={b.text}
                            onChange={(e) =>
                              updateBubble(idx, bIdx, { text: e.target.value })
                            }
                            className="rounded border border-hairline bg-page px-2 py-1 text-xs text-ink sm:col-span-6"
                          />
                          <button
                            type="button"
                            onClick={() => removeBubble(idx, bIdx)}
                            className="flex items-center justify-center rounded border border-red-500/30 p-1 text-red-600 hover:bg-red-500/10 dark:text-red-400 sm:col-span-1"
                            title="Xóa thoại"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </>
                )}
                </div>
              </div>
            );
          })}
        </main>
      </div>
    </div>
  );
}

