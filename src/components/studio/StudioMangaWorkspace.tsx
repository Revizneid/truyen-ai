"use client";

import Link from "next/link";
import { useState } from "react";
import {
  ArrowRight,
  CheckCircle2,
  Cloud,
  Film,
  HardDrive,
  Image as ImageIcon,
  Plus,
  RefreshCw,
  Save,
  Sparkles,
  Trash2,
  Upload,
  Users,
} from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";
import {
  FULL_COLOR_ART_STYLE_PRESETS,
  MANGA_ART_STYLE_PRESETS,
  type MangaCharacterSheet,
  type MangaColorMode,
  type MangaConfig,
  type MangaEpisode,
  type MangaImageProvider,
  type MangaReadingFormat,
  type MediaStorageHealth,
  type MediaStoragePreference,
} from "@/types/manga";

export function StudioMangaWorkspace({
  novelSlug,
  novelTitle,
  chapters,
  structuredEntityCount,
  initialConfig,
  initialCharacters,
  initialEpisodes,
  initialStorageHealth,
  dbConnected,
}: {
  novelSlug: string;
  novelTitle: string;
  chapters: Array<{ number: number; title: string }>;
  structuredEntityCount: number;
  initialConfig: MangaConfig;
  initialCharacters: MangaCharacterSheet[];
  initialEpisodes: MangaEpisode[];
  initialStorageHealth: MediaStorageHealth;
  dbConnected: boolean;
}) {
  const chapterCount = chapters.length;
  const [config, setConfig] = useState<MangaConfig>(initialConfig);
  const [characters, setCharacters] =
    useState<MangaCharacterSheet[]>(initialCharacters);
  const [episodes, setEpisodes] = useState<MangaEpisode[]>(initialEpisodes);
  const [storageHealth, setStorageHealth] =
    useState<MediaStorageHealth>(initialStorageHealth);

  const [chapterFrom, setChapterFrom] = useState<number>(
    chapters[0]?.number ?? 1
  );
  const [chapterTo, setChapterTo] = useState<number>(chapters[0]?.number ?? 1);
  const [panelCountMode, setPanelCountMode] = useState<"auto" | "fixed">("auto");
  const [targetPanels, setTargetPanels] = useState<number>(
    initialConfig.defaultPanelsPerEpisode || 24
  );
  const [generatingEp, setGeneratingEp] = useState(false);

  const [savingConfig, setSavingConfig] = useState(false);
  const [testingStorage, setTestingStorage] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const [generatingCharId, setGeneratingCharId] = useState<number | null>(null);
  const [generatingAllChars, setGeneratingAllChars] = useState(false);
  const [uploadingSheetId, setUploadingSheetId] = useState<number | null>(null);
  const [savingSheetId, setSavingSheetId] = useState<number | null>(null);

  const [newCharName, setNewCharName] = useState("");
  const [newCharAppearance, setNewCharAppearance] = useState("");
  const [newCharOutfit, setNewCharOutfit] = useState("");
  const [addingChar, setAddingChar] = useState(false);

  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [previewSheet, setPreviewSheet] = useState<MangaCharacterSheet | null>(
    null
  );

  const showNotice = (msg: string) => {
    setError(null);
    setNotice(msg);
  };
  const showError = (msg: string) => {
    setNotice(null);
    setError(msg);
  };

  async function handleSaveConfig() {
    setSavingConfig(true);
    try {
      const data = await apiFetch<{ config: MangaConfig }>(
        "/api/admin/manga/config",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            novelSlug,
            enabled: config.enabled,
            colorMode: config.colorMode,
            readingFormat: config.readingFormat,
            artStylePrompt: config.artStylePrompt,
            imageProvider: config.imageProvider,
            storageProvider: config.storageProvider,
            defaultPanelsPerEpisode: config.defaultPanelsPerEpisode,
          }),
        }
      );
      setConfig(data.config);
      showNotice("Đã lưu cấu hình Manga Studio.");
    } catch (err) {
      showError(err instanceof Error ? err.message : "Lỗi lưu cấu hình");
    } finally {
      setSavingConfig(false);
    }
  }

  async function handleTestStorage() {
    setTestingStorage(true);
    try {
      const data = await apiFetch<{
        testedProvider: string;
        health: MediaStorageHealth;
      }>("/api/admin/manga/storage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "healthcheck",
          novelSlug,
          preferredProvider: config.storageProvider,
        }),
      });
      setStorageHealth(data.health);
      showNotice(`Kiểm tra lưu trữ thành công qua ${data.testedProvider}.`);
    } catch (err) {
      showError(err instanceof Error ? err.message : "Kiểm tra lưu trữ thất bại");
    } finally {
      setTestingStorage(false);
    }
  }

  async function handleExtractCharacters(useLlm: boolean) {
    setExtracting(true);
    try {
      const data = await apiFetch<{
        extractionMode: string;
        count: number;
        sheets: MangaCharacterSheet[];
      }>("/api/admin/manga/characters", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "extract",
          novelSlug,
          useLlm,
        }),
      });
      setCharacters(data.sheets);
      showNotice(
        `Đã trích xuất ${data.count} Character Visual Sheets (${
          data.extractionMode === "llm" ? "AI" : "0-token"
        }).`
      );
    } catch (err) {
      showError(err instanceof Error ? err.message : "Trích xuất nhân vật lỗi");
    } finally {
      setExtracting(false);
    }
  }

  async function handleAddCharacter() {
    if (!newCharName.trim()) return;
    setAddingChar(true);
    try {
      const data = await apiFetch<{ sheet: MangaCharacterSheet }>(
        "/api/admin/manga/characters",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "upsert",
            novelSlug,
            characterName: newCharName.trim(),
            appearancePrompt: newCharAppearance.trim(),
            outfitPrompt: newCharOutfit.trim(),
          }),
        }
      );
      setCharacters((prev) => [...prev, data.sheet]);
      setNewCharName("");
      setNewCharAppearance("");
      setNewCharOutfit("");
      showNotice(`Đã thêm tạo hình nhân vật "${data.sheet.characterName}".`);
    } catch (err) {
      showError(err instanceof Error ? err.message : "Không thể thêm nhân vật");
    } finally {
      setAddingChar(false);
    }
  }

  async function handleUpdateSheet(sheet: MangaCharacterSheet) {
    setSavingSheetId(sheet.id);
    try {
      const data = await apiFetch<{ sheet: MangaCharacterSheet }>(
        "/api/admin/manga/characters",
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            id: sheet.id,
            novelSlug,
            characterName: sheet.characterName,
            appearancePrompt: sheet.appearancePrompt,
            outfitPrompt: sheet.outfitPrompt,
            referenceImageUrl: sheet.referenceImageUrl,
          }),
        }
      );
      setCharacters((prev) =>
        prev.map((c) => (c.id === sheet.id ? data.sheet : c))
      );
      showNotice(`Đã cập nhật tạo hình "${data.sheet.characterName}".`);
    } catch (err) {
      showError(err instanceof Error ? err.message : "Lỗi cập nhật nhân vật");
    } finally {
      setSavingSheetId(null);
    }
  }

  async function handleDeleteSheet(id: number) {
    try {
      await apiFetch(
        `/api/admin/manga/characters?id=${id}&novelSlug=${encodeURIComponent(novelSlug)}`,
        { method: "DELETE" }
      );
      setCharacters((prev) => prev.filter((c) => c.id !== id));
      showNotice("Đã xóa Character Visual Sheet.");
    } catch (err) {
      showError(err instanceof Error ? err.message : "Lỗi xóa nhân vật");
    }
  }

  async function handleGenerateCharacterPortrait(sheetId: number) {
    setGeneratingCharId(sheetId);
    try {
      const data = await apiFetch<{
        generated: boolean;
        queued?: boolean;
        sheets: MangaCharacterSheet[];
      }>("/api/admin/manga/characters/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ novelSlug, sheetId }),
      });
      setCharacters(data.sheets);
      showNotice(
        data.queued
          ? "Đã đưa tạo hình nhân vật vào hàng đợi ComfyUI Worker! Hãy chạy npm run auto:manga -- --watch trên máy local."
          : "Đã tạo ảnh tạo hình nhân vật để dùng nhất quán cho các tập Manga."
      );
    } catch (err) {
      showError(err instanceof Error ? err.message : "Tạo ảnh nhân vật lỗi");
    } finally {
      setGeneratingCharId(null);
    }
  }

  async function handleGenerateAllMissingPortraits() {
    setGeneratingAllChars(true);
    try {
      let remaining = characters.filter((c) => !c.referenceImageUrl).length;
      let loops = 0;
      let wasQueued = false;
      while (remaining > 0 && loops < 25) {
        loops++;
        const data = await apiFetch<{
          generated: boolean;
          queued?: boolean;
          remainingWithoutImage: number;
          sheets: MangaCharacterSheet[];
        }>("/api/admin/manga/characters/generate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ novelSlug }),
        });
        setCharacters(data.sheets);
        remaining = data.remainingWithoutImage;
        if (data.queued) {
          wasQueued = true;
          break;
        }
        if (!data.generated) break;
      }
      showNotice(
        wasQueued
          ? "Đã đưa các nhân vật thiếu ảnh vào hàng đợi ComfyUI Worker! Hãy chạy npm run auto:manga -- --watch trên máy local."
          : "Đã hoàn tất tạo ảnh tạo hình cho các nhân vật."
      );
    } catch (err) {
      showError(err instanceof Error ? err.message : "Tạo ảnh hàng loạt lỗi");
    } finally {
      setGeneratingAllChars(false);
    }
  }

  async function handleUploadReference(
    sheet: MangaCharacterSheet,
    file: File
  ) {
    setUploadingSheetId(sheet.id);
    try {
      const form = new FormData();
      form.append("file", file);
      form.append("novelSlug", novelSlug);
      form.append("entityId", sheet.entityId);
      form.append("sheetId", String(sheet.id));
      form.append("storageProvider", config.storageProvider);

      const res = await fetch("/api/admin/manga/storage", {
        method: "POST",
        body: form,
      });
      const data = (await res.json()) as {
        ok?: boolean;
        url?: string;
        provider?: string;
        error?: string;
      };
      if (!res.ok || !data.url) {
        throw new Error(data.error || "Upload ảnh thất bại");
      }
      setCharacters((prev) =>
        prev.map((c) =>
          c.id === sheet.id ? { ...c, referenceImageUrl: data.url! } : c
        )
      );
      showNotice(
        `Đã tải ảnh tham chiếu cho "${sheet.characterName}" lên ${data.provider}.`
      );
    } catch (err) {
      showError(err instanceof Error ? err.message : "Upload ảnh thất bại");
    } finally {
      setUploadingSheetId(null);
    }
  }

  async function handleGenerateEpisode(useLlm: boolean) {
    setGeneratingEp(true);
    try {
      const data = await apiFetch<{
        episode: MangaEpisode;
        mode: string;
      }>("/api/admin/manga/episodes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          novelSlug,
          chapterFrom,
          chapterTo: Math.max(chapterFrom, chapterTo),
          targetPanels: panelCountMode === "auto" ? 0 : targetPanels,
          useLlm,
        }),
      });
      setEpisodes((prev) => [...prev, data.episode]);
      showNotice(
        `Đã tạo Tập ${data.episode.episodeNumber}: "${data.episode.title}" (${
          data.mode === "llm" ? "Mạch truyện AI — Cửa 1" : "Nháp 0-token"
        }). Hãy mở Storyboard Editor để duyệt mạch truyện trước khi tạo prompt!`
      );
    } catch (err) {
      showError(err instanceof Error ? err.message : "Chuyển thể Storyboard lỗi");
    } finally {
      setGeneratingEp(false);
    }
  }

  async function handleDeleteEpisode(id: number) {
    try {
      await apiFetch(
        `/api/admin/manga/episodes?id=${id}&novelSlug=${encodeURIComponent(novelSlug)}`,
        { method: "DELETE" }
      );
      setEpisodes((prev) => prev.filter((ep) => ep.id !== id));
      showNotice("Đã xóa tập Manga.");
    } catch (err) {
      showError(err instanceof Error ? err.message : "Lỗi xóa tập Manga");
    }
  }

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6 px-4 py-6 sm:px-6">
      {/* Header & Notices */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-serif text-xl font-semibold text-ink">
            Manga Studio — {novelTitle}
          </h1>
          <p className="mt-1 text-xs text-muted">
            Chuyển thể truyện chữ ({chapterCount} chương) sang Manga đen trắng •
            Lưu trữ song song Vercel Blob (ưu tiên) & Cloudflare R2.
          </p>
        </div>
        <span className="rounded border border-hairline bg-surface px-2.5 py-1 font-mono text-[11px] text-muted">
          Giai đoạn 1: Storage & Visual Bible
        </span>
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

      {/* 1. Media Storage Health Card */}
      <section className="rounded-lg border border-hairline bg-surface/60 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <HardDrive className="h-4 w-4 text-ink" />
            <h2 className="text-sm font-semibold text-ink">
              Hạ tầng Lưu trữ Ảnh (Song song Vercel Blob & Cloudflare R2)
            </h2>
          </div>
          <button
            type="button"
            onClick={handleTestStorage}
            disabled={testingStorage}
            className="inline-flex items-center gap-1.5 rounded-md border border-hairline bg-page px-3 py-1.5 text-xs font-medium text-ink hover:bg-elevated disabled:opacity-50"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${testingStorage ? "animate-spin" : ""}`}
            />
            <span>{testingStorage ? "Đang kiểm tra..." : "Kiểm tra Lưu trữ"}</span>
          </button>
        </div>

        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          <div className="rounded-md border border-hairline bg-page p-3 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-medium text-ink">Vercel Blob (Ưu tiên)</span>
              <span
                className={`inline-flex items-center gap-1 font-mono text-[11px] ${
                  storageHealth.vercelBlobConfigured
                    ? "text-emerald-600 dark:text-emerald-400"
                    : "text-amber-600 dark:text-amber-400"
                }`}
              >
                <CheckCircle2 className="h-3 w-3" />
                {storageHealth.vercelBlobConfigured ? "Đã cấu hình" : "Chưa có token"}
              </span>
            </div>
            <p className="mt-1 text-[11px] text-muted">
              Biến: <code>BLOB_READ_WRITE_TOKEN</code>
            </p>
          </div>

          <div className="rounded-md border border-hairline bg-page p-3 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-medium text-ink">Cloudflare R2 (Song song)</span>
              <span
                className={`inline-flex items-center gap-1 font-mono text-[11px] ${
                  storageHealth.r2Configured
                    ? "text-emerald-600 dark:text-emerald-400"
                    : "text-muted"
                }`}
              >
                <Cloud className="h-3 w-3" />
                {storageHealth.r2Configured ? "Sẵn sàng" : "Chưa cấu hình"}
              </span>
            </div>
            <p className="mt-1 text-[11px] text-muted">
              {storageHealth.r2Configured
                ? "S3-compatible, miễn phí egress."
                : `Thiếu: ${storageHealth.r2MissingVars.join(", ")}`}
            </p>
          </div>

          <div className="rounded-md border border-hairline bg-page p-3 text-xs">
            <div className="font-medium text-ink">Định tuyến hiện tại</div>
            <p className="mt-1 font-mono text-[11px] text-muted">
              Mặc định: <strong className="text-ink">{storageHealth.activeDefault}</strong>
              {storageHealth.fallbackBackend !== "none" &&
                ` → Fallback: ${storageHealth.fallbackBackend}`}
            </p>
          </div>
        </div>
      </section>

      {/* 2. Manga Config Card */}
      <section className="rounded-lg border border-hairline bg-surface/60 p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ImageIcon className="h-4 w-4 text-ink" />
            <h2 className="text-sm font-semibold text-ink">
              Cấu hình Phong cách & Định dạng Manga
            </h2>
          </div>
          <button
            type="button"
            onClick={handleSaveConfig}
            disabled={savingConfig || !dbConnected}
            className="inline-flex items-center gap-1.5 rounded-md bg-accent px-3 py-1.5 text-xs font-medium text-accent-contrast hover:opacity-90 disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" />
            <span>{savingConfig ? "Đang lưu..." : "Lưu cấu hình"}</span>
          </button>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <label className="block space-y-1 text-xs">
            <span className="font-medium text-muted">Chế độ màu</span>
            <select
              value={config.colorMode}
              onChange={(e) => {
                const nextMode = e.target.value as MangaColorMode;
                setConfig((prev) => {
                  const hasMonoTerms =
                    /monochrome|black and white|screentone|halftone|sumi-e/i.test(
                      prev.artStylePrompt
                    );
                  const hasColorTerms = /full[\s-]color|vibrant/i.test(
                    prev.artStylePrompt
                  );
                  let nextStyle = prev.artStylePrompt;
                  if (nextMode === "full_color" && hasMonoTerms) {
                    nextStyle = FULL_COLOR_ART_STYLE_PRESETS[0].prompt;
                  } else if (nextMode === "monochrome" && hasColorTerms) {
                    nextStyle = MANGA_ART_STYLE_PRESETS[0].prompt;
                  }
                  return {
                    ...prev,
                    colorMode: nextMode,
                    artStylePrompt: nextStyle,
                  };
                });
              }}
              className="w-full rounded-md border border-hairline bg-page px-2.5 py-1.5 text-xs text-ink"
            >
              <option value="monochrome">Manga Đen Trắng (Monochrome)</option>
              <option value="full_color">Full-Color Webtoon / Manhwa</option>
            </select>
          </label>

          <label className="block space-y-1 text-xs">
            <span className="font-medium text-muted">Định dạng đọc</span>
            <select
              value={config.readingFormat}
              onChange={(e) =>
                setConfig((prev) => ({
                  ...prev,
                  readingFormat: e.target.value as MangaReadingFormat,
                }))
              }
              className="w-full rounded-md border border-hairline bg-page px-2.5 py-1.5 text-xs text-ink"
            >
              <option value="manga_page">Trang Manga (Theo trang)</option>
              <option value="webtoon_scroll">Cuộn dọc (Webtoon)</option>
            </select>
          </label>

          <label className="block space-y-1 text-xs">
            <span className="font-medium text-muted">Nguồn sinh ảnh AI</span>
            <select
              value={config.imageProvider}
              onChange={(e) =>
                setConfig((prev) => ({
                  ...prev,
                  imageProvider: e.target.value as MangaImageProvider,
                }))
              }
              className="w-full rounded-md border border-hairline bg-page px-2.5 py-1.5 text-xs text-ink"
            >
              <option value="gemini-image">
                Gemini Image (Cần Billing / Paid Key)
              </option>
              <option value="cloudflare-workers-ai">
                Cloudflare Workers AI (Flux Free 10k/ngày)
              </option>
              <option value="pollinations">
                Pollinations.ai (Thử nghiệm miễn phí)
              </option>
              <option value="comfyui-worker">
                ComfyUI Worker (Local GPU - GĐ5)
              </option>
            </select>
          </label>

          <label className="block space-y-1 text-xs">
            <span className="font-medium text-muted">Lưu trữ ưu tiên</span>
            <select
              value={config.storageProvider}
              onChange={(e) =>
                setConfig((prev) => ({
                  ...prev,
                  storageProvider: e.target.value as MediaStoragePreference,
                }))
              }
              className="w-full rounded-md border border-hairline bg-page px-2.5 py-1.5 text-xs text-ink"
            >
              <option value="auto">Tự động (Ưu tiên Vercel Blob)</option>
              <option value="vercel-blob">Ép dùng Vercel Blob</option>
              <option value="cloudflare-r2">Ép dùng Cloudflare R2</option>
            </select>
          </label>

          <label className="block space-y-1 text-xs">
            <span className="font-medium text-muted">Số khung / tập mặc định</span>
            <input
              type="number"
              min={4}
              max={40}
              value={config.defaultPanelsPerEpisode}
              onChange={(e) =>
                setConfig((prev) => ({
                  ...prev,
                  defaultPanelsPerEpisode: Number(e.target.value) || 16,
                }))
              }
              className="w-full rounded-md border border-hairline bg-page px-2.5 py-1.5 text-xs text-ink"
            />
          </label>
        </div>

        <div className="space-y-2 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-medium text-muted">
              Art Style Prompt (tiếng Anh —{" "}
              {config.colorMode === "full_color" ? "Full-color" : "Đen trắng"})
            </span>
            <div className="flex flex-wrap gap-1.5">
              {(config.colorMode === "full_color"
                ? FULL_COLOR_ART_STYLE_PRESETS
                : MANGA_ART_STYLE_PRESETS
              ).map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() =>
                    setConfig((prev) => ({
                      ...prev,
                      artStylePrompt: preset.prompt,
                    }))
                  }
                  className="rounded border border-hairline bg-page px-2 py-0.5 text-[11px] text-muted hover:text-ink"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>
          <textarea
            rows={2}
            value={config.artStylePrompt}
            onChange={(e) =>
              setConfig((prev) => ({ ...prev, artStylePrompt: e.target.value }))
            }
            className="w-full rounded-md border border-hairline bg-page p-2.5 font-mono text-xs text-ink"
          />
        </div>
      </section>

      {/* 3. Character Visual Sheets */}
      <section className="rounded-lg border border-hairline bg-surface/60 p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Users className="h-4 w-4 text-ink" />
              <h2 className="text-sm font-semibold text-ink">
                Character Visual Sheets ({characters.length})
              </h2>
            </div>
            <p className="mt-0.5 text-[11px] text-muted">
              Story Bible hiện có {structuredEntityCount} thực thể có cấu trúc. Trích
              xuất tạo hình để giữ nhất quán ngoại hình nhân vật giữa các khung tranh.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleGenerateAllMissingPortraits}
              disabled={
                generatingAllChars ||
                characters.every((c) => Boolean(c.referenceImageUrl)) ||
                !dbConnected
              }
              className="inline-flex items-center gap-1.5 rounded-md border border-hairline bg-page px-3 py-1.5 text-xs font-medium text-ink hover:bg-elevated disabled:opacity-50"
            >
              <ImageIcon className="h-3.5 w-3.5" />
              <span>
                {generatingAllChars
                  ? "Đang vẽ tạo hình..."
                  : `Tạo ảnh NV chưa có (${characters.filter((c) => !c.referenceImageUrl).length})`}
              </span>
            </button>
            <button
              type="button"
              onClick={() => handleExtractCharacters(false)}
              disabled={extracting || !dbConnected}
              className="inline-flex items-center gap-1.5 rounded-md border border-hairline bg-page px-3 py-1.5 text-xs font-medium text-ink hover:bg-elevated disabled:opacity-50"
            >
              <span>Quét nhanh (0-token)</span>
            </button>
            <button
              type="button"
              onClick={() => handleExtractCharacters(true)}
              disabled={extracting || !dbConnected}
              className="inline-flex items-center gap-1.5 rounded-md bg-accent px-3 py-1.5 text-xs font-medium text-accent-contrast hover:opacity-90 disabled:opacity-50"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>
                {extracting ? "Đang quét toàn truyện..." : "Quét & Trích xuất toàn truyện (AI)"}
              </span>
            </button>
          </div>
        </div>

        {/* Character list */}
        {characters.length === 0 ? (
          <div className="rounded-md border border-dashed border-hairline bg-page p-6 text-center text-xs text-muted">
            Chưa có Character Visual Sheet nào. Nhấn{" "}
            <strong>Trích xuất từ Story Bible (AI)</strong> hoặc thêm thủ công bên dưới.
          </div>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {characters.map((sheet) => (
              <div
                key={sheet.id}
                className="flex flex-col justify-between gap-3 rounded-md border border-hairline bg-page p-3"
              >
                <div className="space-y-2.5">
                  {sheet.referenceImageUrl ? (
                    <button
                      type="button"
                      onClick={() => setPreviewSheet(sheet)}
                      title="Bấm để phóng to xem Character Reference Sheet"
                      className="group relative block aspect-video w-full overflow-hidden rounded border border-hairline bg-surface cursor-zoom-in"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={sheet.referenceImageUrl}
                        alt={sheet.characterName}
                        className="h-full w-full object-cover transition-transform group-hover:scale-[1.02]"
                      />
                      <span className="absolute right-1.5 bottom-1.5 rounded bg-black/70 px-1.5 py-0.5 text-[10px] text-white">
                        Phóng to Sheet
                      </span>
                    </button>
                  ) : (
                    <div className="flex aspect-video w-full items-center justify-center rounded border border-dashed border-hairline bg-surface text-[11px] text-muted">
                      Chưa có ảnh Reference Sheet (16:9 Turnaround & Expressions)
                    </div>
                  )}

                  <div className="min-w-0 space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <input
                        type="text"
                        value={sheet.characterName}
                        onChange={(e) =>
                          setCharacters((prev) =>
                            prev.map((c) =>
                              c.id === sheet.id
                                ? { ...c, characterName: e.target.value }
                                : c
                            )
                          )
                        }
                        className="w-full rounded border border-hairline bg-surface px-2 py-1 text-xs font-semibold text-ink"
                      />
                      <span className="shrink-0 font-mono text-[10px] text-muted">
                        {sheet.entityId}
                      </span>
                    </div>

                    <textarea
                      rows={2}
                      placeholder="Appearance prompt (tiếng Anh)..."
                      value={sheet.appearancePrompt}
                      onChange={(e) =>
                        setCharacters((prev) =>
                          prev.map((c) =>
                            c.id === sheet.id
                              ? { ...c, appearancePrompt: e.target.value }
                              : c
                          )
                        )
                      }
                      className="w-full rounded border border-hairline bg-surface p-1.5 font-mono text-[11px] text-ink"
                    />

                    <input
                      type="text"
                      placeholder="Outfit prompt (tiếng Anh)..."
                      value={sheet.outfitPrompt}
                      onChange={(e) =>
                        setCharacters((prev) =>
                          prev.map((c) =>
                            c.id === sheet.id
                              ? { ...c, outfitPrompt: e.target.value }
                              : c
                          )
                        )
                      }
                      className="w-full rounded border border-hairline bg-surface px-2 py-1 font-mono text-[11px] text-ink"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-hairline pt-2 text-[11px]">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleGenerateCharacterPortrait(sheet.id)}
                      disabled={generatingCharId === sheet.id || generatingAllChars || !dbConnected}
                      className="inline-flex items-center gap-1 rounded border border-hairline bg-surface px-2 py-1 font-medium text-ink hover:bg-elevated disabled:opacity-50"
                    >
                      <Sparkles
                        className={`h-3 w-3 ${
                          generatingCharId === sheet.id ? "animate-spin" : ""
                        }`}
                      />
                      <span>
                        {generatingCharId === sheet.id
                          ? "Đang vẽ..."
                          : sheet.generationStatus === "pending"
                            ? "Đang chờ ComfyUI..."
                            : sheet.generationStatus === "generating"
                              ? "ComfyUI đang vẽ..."
                              : sheet.referenceImageUrl
                                ? "Vẽ lại tạo hình"
                                : "Tạo ảnh tạo hình"}
                      </span>
                    </button>
                    {sheet.generationStatus === "failed" && sheet.errorMessage ? (
                      <span
                        title={sheet.errorMessage}
                        className="rounded bg-red-500/15 px-1.5 py-0.5 text-[10px] font-medium text-red-500"
                      >
                        Lỗi worker
                      </span>
                    ) : null}
                    <label className="inline-flex cursor-pointer items-center gap-1 rounded border border-hairline bg-surface px-2 py-1 text-muted hover:text-ink">
                      <Upload className="h-3 w-3" />
                      <span>
                        {uploadingSheetId === sheet.id
                          ? "Đang tải lên..."
                          : "Tải ảnh mẫu"}
                      </span>
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        disabled={uploadingSheetId === sheet.id}
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) void handleUploadReference(sheet, file);
                        }}
                      />
                    </label>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleUpdateSheet(sheet)}
                      disabled={savingSheetId === sheet.id}
                      className="inline-flex items-center gap-1 rounded border border-hairline bg-surface px-2.5 py-1 font-medium text-ink hover:bg-elevated disabled:opacity-50"
                    >
                      <Save className="h-3 w-3" />
                      <span>{savingSheetId === sheet.id ? "Đang lưu" : "Lưu"}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteSheet(sheet.id)}
                      className="inline-flex items-center gap-1 rounded border border-red-500/30 px-2 py-1 text-red-600 hover:bg-red-500/10 dark:text-red-400"
                      title="Xóa"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Manual add form */}
        <div className="rounded-md border border-hairline bg-page p-3">
          <div className="mb-2 text-xs font-medium text-ink">
            Thêm Character Visual Sheet thủ công
          </div>
          <div className="grid gap-2 sm:grid-cols-4">
            <input
              type="text"
              placeholder="Tên nhân vật..."
              value={newCharName}
              onChange={(e) => setNewCharName(e.target.value)}
              className="rounded border border-hairline bg-surface px-2.5 py-1.5 text-xs text-ink"
            />
            <input
              type="text"
              placeholder="Ngoại hình (tiếng Anh)..."
              value={newCharAppearance}
              onChange={(e) => setNewCharAppearance(e.target.value)}
              className="rounded border border-hairline bg-surface px-2.5 py-1.5 font-mono text-xs text-ink sm:col-span-2"
            />
            <div className="flex gap-2">
              <input
                type="text"
                placeholder="Trang phục..."
                value={newCharOutfit}
                onChange={(e) => setNewCharOutfit(e.target.value)}
                className="w-full rounded border border-hairline bg-surface px-2.5 py-1.5 font-mono text-xs text-ink"
              />
              <button
                type="button"
                onClick={handleAddCharacter}
                disabled={addingChar || !newCharName.trim() || !dbConnected}
                className="inline-flex shrink-0 items-center gap-1 rounded bg-accent px-3 py-1.5 text-xs font-medium text-accent-contrast disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Thêm</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* 4. Episodes List & Storyboard Adapter (Stage 2) */}
      <section className="rounded-lg border border-hairline bg-surface/60 p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Film className="h-4 w-4 text-ink" />
            <h2 className="text-sm font-semibold text-ink">
              Tập Manga & Storyboard Adapter ({episodes.length})
            </h2>
          </div>
          <span className="rounded border border-hairline bg-page px-2 py-0.5 font-mono text-[11px] text-muted">
            Giai đoạn 2: Storyboard Editor
          </span>
        </div>

        {/* Create Episode Form */}
        <div className="rounded-md border border-hairline bg-page p-3 space-y-3">
          <div className="text-xs font-medium text-ink">
            Chuyển thể chương truyện chữ thành Storyboard phân khung
          </div>
          <div className="grid gap-2 sm:grid-cols-4">
            <label className="block space-y-1 text-[11px]">
              <span className="text-muted">Từ chương</span>
              <select
                value={chapterFrom}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setChapterFrom(val);
                  if (chapterTo < val) setChapterTo(val);
                }}
                className="w-full rounded border border-hairline bg-surface px-2 py-1.5 text-xs text-ink"
              >
                {chapters.map((c) => (
                  <option key={c.number} value={c.number}>
                    Ch. {c.number}: {c.title}
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1 text-[11px]">
              <span className="text-muted">Đến chương</span>
              <select
                value={chapterTo}
                onChange={(e) => setChapterTo(Number(e.target.value))}
                className="w-full rounded border border-hairline bg-surface px-2 py-1.5 text-xs text-ink"
              >
                {chapters
                  .filter((c) => c.number >= chapterFrom && c.number <= chapterFrom + 3)
                  .map((c) => (
                    <option key={c.number} value={c.number}>
                      Ch. {c.number}: {c.title}
                    </option>
                  ))}
              </select>
            </label>

            <label className="block space-y-1 text-[11px]">
              <span className="text-muted">Số khung</span>
              <div className="flex items-center gap-1.5">
                <select
                  value={panelCountMode}
                  onChange={(e) =>
                    setPanelCountMode(e.target.value as "auto" | "fixed")
                  }
                  className="w-full rounded border border-hairline bg-surface px-2 py-1.5 text-xs text-ink"
                >
                  <option value="auto">AI tự đề xuất theo chương</option>
                  <option value="fixed">Tự nhập số khung</option>
                </select>
                {panelCountMode === "fixed" ? (
                  <input
                    type="number"
                    min={4}
                    max={48}
                    value={targetPanels}
                    onChange={(e) => setTargetPanels(Number(e.target.value) || 24)}
                    className="w-16 rounded border border-hairline bg-surface px-2 py-1.5 text-xs text-ink"
                  />
                ) : null}
              </div>
            </label>

            <div className="flex items-end gap-2">
              <button
                type="button"
                onClick={() => handleGenerateEpisode(false)}
                disabled={generatingEp || chapters.length === 0 || !dbConnected}
                className="rounded border border-hairline bg-surface px-2.5 py-1.5 text-xs font-medium text-ink hover:bg-elevated disabled:opacity-50"
              >
                Nháp 0-token
              </button>
              <button
                type="button"
                onClick={() => handleGenerateEpisode(true)}
                disabled={generatingEp || chapters.length === 0 || !dbConnected}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded bg-accent px-3 py-1.5 text-xs font-medium text-accent-contrast hover:opacity-90 disabled:opacity-50"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>{generatingEp ? "Đang phân khung..." : "Chuyển thể AI"}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Episode list */}
        {episodes.length === 0 ? (
          <div className="rounded-md border border-dashed border-hairline bg-page p-6 text-center text-xs text-muted">
            Chưa có tập Manga nào. Chọn khoảng chương phía trên và nhấn{" "}
            <strong>Chuyển thể AI</strong> để tạo Storyboard đầu tiên.
          </div>
        ) : (
          <div className="space-y-2">
            {episodes.map((ep) => (
              <div
                key={ep.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-hairline bg-page px-3 py-2.5 text-xs"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[11px] font-semibold text-ink">
                      Tập {ep.episodeNumber}
                    </span>
                    <span className="font-medium text-ink">{ep.title}</span>
                    <span className="rounded border border-hairline bg-surface px-1.5 py-0.5 font-mono text-[10px] text-muted">
                      {ep.status}
                    </span>
                  </div>
                  <div className="text-[11px] text-muted">
                    Nguồn: Chương {ep.sourceChapterFrom}
                    {ep.sourceChapterTo > ep.sourceChapterFrom
                      ? `–${ep.sourceChapterTo}`
                      : ""}
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <Link
                    href={`/admin/studio/${encodeURIComponent(novelSlug)}/manga/${ep.id}`}
                    className="inline-flex items-center gap-1.5 rounded bg-accent px-3 py-1.5 text-xs font-medium text-accent-contrast hover:opacity-90"
                  >
                    <span>Mở Storyboard Editor</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                  <button
                    type="button"
                    onClick={() => handleDeleteEpisode(ep.id)}
                    className="inline-flex items-center rounded border border-red-500/30 p-1.5 text-red-600 hover:bg-red-500/10 dark:text-red-400"
                    title="Xóa tập Manga"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {previewSheet && previewSheet.referenceImageUrl && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
          onClick={() => setPreviewSheet(null)}
        >
          <div
            className="max-h-[90vh] w-full max-w-5xl space-y-2 rounded-lg border border-hairline bg-page p-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-ink">
                Character Reference Sheet: {previewSheet.characterName} (
                {previewSheet.entityId})
              </span>
              <button
                type="button"
                onClick={() => setPreviewSheet(null)}
                className="rounded border border-hairline px-2.5 py-1 text-muted hover:text-ink"
              >
                Đóng
              </button>
            </div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={previewSheet.referenceImageUrl}
              alt={previewSheet.characterName}
              className="max-h-[78vh] w-full rounded border border-hairline object-contain bg-surface"
            />
          </div>
        </div>
      )}
    </div>
  );
}

