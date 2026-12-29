"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  CheckCircle2,
  Download,
  Flag,
  Layers,
  ListChecks,
  Plus,
  RefreshCw,
  Save,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { apiFetch, formatApiErrorMessage } from "@/lib/api-fetch";
import { ConfirmDialog, useModalAccessibility } from "@/components/admin/ConfirmDialog";
import { StudioFinaleChecklistModal } from "@/components/studio/StudioFinaleChecklistModal";
import { STUDIO_GENRE_PRESETS, type StudioGenrePreset } from "@/lib/studio-presets";
import {
  CHAPTER_ROLE_LABELS,
  MAX_PLANNED_CHAPTERS,
  MAX_WIZARD_ARC_COUNT,
  MIN_PLANNED_CHAPTERS,
  MIN_WIZARD_ARC_COUNT,
  PACING_MODE_LABELS,
  analyzePacingWaveform,
  suggestArcPlanForChapters,
  type GeneratedStoryArcPlan,
} from "@/lib/studio";
import type {
  BlueprintStatus,
  ChapterBlueprint,
  ChapterRole,
  ChapterWritingMode,
  FactoryProductionMode,
  FactoryProvider,
  Novel,
  NovelStatus,
  PacingMode,
  ReferencePattern,
  SceneBeat,
  StoryArc,
  StoryArcStatus,
} from "@/types/novel";

interface ProjectWizardModalProps {
  open: boolean;
  genres: string[];
  defaultProvider: FactoryProvider;
  defaultProductionMode: FactoryProductionMode;
  onClose: () => void;
  onNotice: (msg: string, kind?: "success" | "error") => void;
  onCreated: (novel: Novel) => void;
}

const DEFAULT_GENRES = ["Kỳ Ảo", "Huyền Huyễn", "Đô Thị", "Trinh Thám", "Tâm Lý", "Khoa Huyễn"];

export function ProjectWizardModal({
  open,
  genres,
  defaultProvider,
  defaultProductionMode,
  onClose,
  onNotice,
  onCreated,
}: ProjectWizardModalProps) {
  const genreOptions = genres.length > 0 ? genres : DEFAULT_GENRES;

  const [titleHint, setTitleHint] = useState("");
  const [genre, setGenre] = useState(genreOptions[0] || "Kỳ Ảo");
  const [premise, setPremise] = useState("");
  const [mainCharacters, setMainCharacters] = useState("");
  const [tone, setTone] = useState("Tối giản, tiết chế tính từ, giàu đối thoại và chiều sâu tâm lý");
  const [plannedChapters, setPlannedChapters] = useState(30);
  const [customArcCount, setCustomArcCount] = useState<number | null>(null);
  const [targetWords, setTargetWords] = useState(2500);
  const [minWords, setMinWords] = useState(1500);
  const [maxWords, setMaxWords] = useState(4000);
  const [structureTemplate, setStructureTemplate] = useState("## 1, ## 2, ## 3");
  const [wizardProviderOverride, setWizardProviderOverride] = useState<
    "gemini" | "zai-api" | null
  >(null);
  const [pipelineProviderOverride, setPipelineProviderOverride] =
    useState<FactoryProvider | null>(null);
  const wizardProvider =
    wizardProviderOverride ?? (defaultProvider === "zai-api" ? "zai-api" : "gemini");
  const pipelineProvider = pipelineProviderOverride ?? defaultProvider;

  // Proposal state after AI generation (or manual creation)
  const [title, setTitle] = useState("");
  const [synopsis, setSynopsis] = useState("");
  const [tagsText, setTagsText] = useState("");
  const [worldRules, setWorldRules] = useState("");
  const [characters, setCharacters] = useState("");
  const [plotOutline, setPlotOutline] = useState("");
  const [styleGuide, setStyleGuide] = useState("");
  const [currentArc, setCurrentArc] = useState("");
  const [arcs, setArcs] = useState<GeneratedStoryArcPlan[]>([]);

  const [generating, setGenerating] = useState(false);
  const [creating, setCreating] = useState(false);
  const [metaBadge, setMetaBadge] = useState("");
  const [selectedPresetId, setSelectedPresetId] = useState<string>("");
  const [presetBannedPhrases, setPresetBannedPhrases] = useState<string[]>([]);
  const [corpusPatterns, setCorpusPatterns] = useState<ReferencePattern[]>([]);
  const [selectedPatternIds, setSelectedPatternIds] = useState<number[]>([]);
  const [confirmDiscardOpen, setConfirmDiscardOpen] = useState(false);
  const modalRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open || corpusPatterns.length > 0) return;
    let active = true;
    apiFetch<{ patterns?: ReferencePattern[] }>("/api/admin/factory/corpus")
      .then((data) => {
        if (active && Array.isArray(data.patterns)) {
          setCorpusPatterns(data.patterns);
        }
      })
      .catch(() => {
        // Corpus patterns are optional in Wizard
      });
    return () => {
      active = false;
    };
  }, [open, corpusPatterns.length]);

  const togglePatternId = (id: number) => {
    setSelectedPatternIds((prev) =>
      prev.includes(id)
        ? prev.filter((item) => item !== id)
        : prev.length >= 4
          ? prev
          : [...prev, id]
    );
  };

  const arcSuggestion = useMemo(
    () => suggestArcPlanForChapters(plannedChapters),
    [plannedChapters]
  );
  const effectiveArcCount = Math.max(
    MIN_WIZARD_ARC_COUNT,
    Math.min(
      MAX_WIZARD_ARC_COUNT,
      customArcCount ?? arcSuggestion.arcCount
    )
  );
  const estChaptersPerArc = Math.max(
    1,
    Math.round(arcSuggestion.plannedChapters / effectiveArcCount)
  );

  const applyPreset = (preset: StudioGenrePreset) => {
    setSelectedPresetId(preset.id);
    setGenre(preset.genre);
    setTone(preset.tone);
    setTargetWords(preset.targetWords);
    setMinWords(preset.minWords);
    setMaxWords(preset.maxWords);
    setStructureTemplate(preset.structureTemplate);
    if (!styleGuide.trim()) {
      setStyleGuide(preset.styleGuide);
    }
    setPresetBannedPhrases(preset.bannedPhrases);
    onNotice(`Đã áp dụng preset "${preset.label}" (gồm ${preset.bannedPhrases.length} sáo ngữ cấm).`, "success");
  };

  const hasUnsavedInput = Boolean(
    premise.trim() ||
      title.trim() ||
      synopsis.trim() ||
      worldRules.trim() ||
      characters.trim() ||
      plotOutline.trim() ||
      arcs.length > 0
  );

  const handleRequestClose = useCallback(() => {
    if (generating || creating) return;
    if (hasUnsavedInput) {
      setConfirmDiscardOpen(true);
      return;
    }
    onClose();
  }, [generating, creating, hasUnsavedInput, onClose]);

  useModalAccessibility(open && !confirmDiscardOpen, handleRequestClose, modalRef);

  if (!open) return null;

  const handleGenerateProposal = async () => {
    if (premise.trim().length < 10) {
      onNotice("Hãy nhập ý tưởng cốt lõi ít nhất 10 ký tự.", "error");
      return;
    }
    setGenerating(true);
    try {
      const data = await apiFetch<{
        modelUsed?: string;
        keyUsed?: string;
        proposal?: {
          title: string;
          synopsis: string;
          tags: string[];
          worldRules: string;
          characters: string;
          plotOutline: string;
          styleGuide: string;
          currentArc: string;
          arcs: GeneratedStoryArcPlan[];
        };
      }>("/api/admin/factory/wizard", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "generate",
          titleHint,
          genre,
          premise,
          mainCharacters,
          tone,
          plannedChapters: arcSuggestion.plannedChapters,
          desiredArcCount: effectiveArcCount,
          targetWords,
          structureTemplate,
          referencePatternIds: selectedPatternIds,
          provider: wizardProvider,
        }),
        nextAction: "Kiểm tra API key của nguồn AI đã chọn và thử lại.",
      });
      if (!data.proposal) {
        onNotice("AI không trả về đề án hợp lệ. Vui lòng thử lại.", "error");
        return;
      }
      setTitle(data.proposal.title);
      setSynopsis(data.proposal.synopsis);
      setTagsText(data.proposal.tags.join(", "));
      setWorldRules(data.proposal.worldRules);
      setCharacters(data.proposal.characters);
      setPlotOutline(data.proposal.plotOutline);
      setStyleGuide(data.proposal.styleGuide);
      setCurrentArc(data.proposal.currentArc);
      setArcs(data.proposal.arcs);
      const meta = [data.modelUsed, data.keyUsed].filter(Boolean).join(" · ");
      setMetaBadge(meta || "OK");
      onNotice(
        "AI đã lập xong đề án truyện + Story Bible + Lộ trình Arc. Bạn có thể chỉnh sửa trước khi tạo.",
        "success"
      );
    } catch (error) {
      onNotice(formatApiErrorMessage(error), "error");
    } finally {
      setGenerating(false);
    }
  };

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    const finalTitle = title.trim() || titleHint.trim();
    if (!finalTitle) {
      onNotice("Hãy nhập tên truyện hoặc bấm AI Lập Đề Án trước.", "error");
      return;
    }
    setCreating(true);
    try {
      const data = await apiFetch<{
        novel?: Novel;
        arcsCount?: number;
      }>("/api/admin/factory/wizard", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create",
          title: finalTitle,
          genre,
          synopsis,
          tags: tagsText
            .split(",")
            .map((t) => t.trim())
            .filter(Boolean),
          worldRules,
          characters,
          plotOutline,
          styleGuide,
          currentArc,
          plannedChapters: arcSuggestion.plannedChapters,
          desiredArcCount: effectiveArcCount,
          targetWords,
          minWords,
          maxWords,
          structureTemplate,
          provider: pipelineProvider,
          productionMode: defaultProductionMode,
          bannedPhrases: presetBannedPhrases.length > 0 ? presetBannedPhrases : undefined,
          referencePatternIds: selectedPatternIds.length > 0 ? selectedPatternIds : undefined,
          arcs,
        }),
      });
      if (!data.novel) {
        onNotice("Không thể khởi tạo dự án truyện. Vui lòng thử lại.", "error");
        return;
      }
      onNotice(
        `Đã khởi tạo truyện "${data.novel.title}" kèm Story Bible và ${data.arcsCount ?? 0} Arc!`,
        "success"
      );
      onCreated(data.novel);
      setWizardProviderOverride(null);
      setPipelineProviderOverride(null);
      onClose();
    } catch (error) {
      onNotice(formatApiErrorMessage(error), "error");
    } finally {
      setCreating(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) handleRequestClose();
      }}
    >
      <div
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        aria-label="Khởi tạo Dự án Truyện Studio"
        tabIndex={-1}
        className="max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-lg border border-hairline bg-page p-5 text-xs shadow-xl focus:outline-none"
      >
        <div className="mb-4 flex items-center justify-between border-b border-hairline pb-3">
          <div>
            <h3 className="font-serif text-lg font-semibold text-ink">
              Khởi tạo Dự án Truyện Studio (Project Wizard)
            </h3>
            <p className="text-[11px] text-muted">
              Điền ý tưởng cốt lõi → AI sinh Văn án, Story Bible 5 phần và Lộ trình Arc → 1 click tạo bộ truyện mới.
            </p>
          </div>
          <button
            type="button"
            onClick={handleRequestClose}
            className="rounded border border-hairline p-1.5 text-muted hover:text-ink cursor-pointer"
            aria-label="Đóng Project Wizard"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleCreateProject} className="space-y-4">
          <div className="rounded-md border border-hairline bg-elevated/50 p-3">
            <span className="mb-1.5 block text-[11px] font-medium text-ink">
              Preset thể loại nhanh (tự điền độ dài, giọng văn & sáo ngữ cấm)
            </span>
            <div className="flex flex-wrap gap-1.5">
              {STUDIO_GENRE_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => applyPreset(preset)}
                  className={`rounded border px-2.5 py-1 text-[11px] font-medium cursor-pointer transition-colors ${
                    selectedPresetId === preset.id
                      ? "border-accent bg-accent text-accent-contrast"
                      : "border-hairline bg-page text-ink hover:bg-surface"
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 rounded-md border border-hairline bg-surface p-3.5 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[11px] text-muted">Tên gợi ý (tuỳ chọn)</label>
              <input
                value={titleHint}
                onChange={(e) => setTitleHint(e.target.value)}
                placeholder="Để trống để AI tự đặt tên văn chương"
                className="w-full rounded border border-hairline bg-page px-2.5 py-1.5 text-ink"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-muted">Thể loại</label>
              <select
                value={genre}
                onChange={(e) => setGenre(e.target.value)}
                className="w-full rounded border border-hairline bg-page px-2.5 py-1.5 text-ink"
              >
                {genreOptions.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-[11px] text-muted">
                Ý tưởng cốt lõi / Tiền đề truyện *
              </label>
              <textarea
                value={premise}
                onChange={(e) => setPremise(e.target.value)}
                rows={3}
                placeholder="Ví dụ: Một kỹ sư đo đạc phát hiện hệ thống giếng cổ dưới lòng Sài Gòn lưu giữ ký ức gia tộc từ thế kỷ XIX..."
                className="w-full rounded border border-hairline bg-page px-2.5 py-2 text-ink"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-muted">Nhân vật hạt nhân</label>
              <input
                value={mainCharacters}
                onChange={(e) => setMainCharacters(e.target.value)}
                placeholder="Tuệ Minh, Kiên Định, Cô Sáu..."
                className="w-full rounded border border-hairline bg-page px-2.5 py-1.5 text-ink"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-muted">Giọng văn & Tông truyện</label>
              <input
                value={tone}
                onChange={(e) => setTone(e.target.value)}
                className="w-full rounded border border-hairline bg-page px-2.5 py-1.5 text-ink"
              />
            </div>
            <div className="space-y-2 sm:col-span-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[10px] text-muted">Chọn nhanh quy mô:</span>
                {[30, 100, 300, 1000, 3000].map((presetCh) => {
                  const s = suggestArcPlanForChapters(presetCh);
                  const active = plannedChapters === presetCh;
                  return (
                    <button
                      key={presetCh}
                      type="button"
                      onClick={() => {
                        setPlannedChapters(presetCh);
                        setCustomArcCount(null);
                      }}
                      className={`rounded border px-2 py-0.5 font-mono text-[10px] cursor-pointer ${
                        active
                          ? "border-accent bg-accent text-accent-contrast"
                          : "border-hairline bg-page text-ink hover:bg-elevated"
                      }`}
                    >
                      {presetCh.toLocaleString("vi-VN")} ch. ({s.arcCount} Arc)
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                <div>
                  <label className="mb-1 block text-[10px] text-muted">Số chương dự kiến</label>
                  <input
                    type="number"
                    min={MIN_PLANNED_CHAPTERS}
                    max={MAX_PLANNED_CHAPTERS}
                    value={plannedChapters}
                    onChange={(e) => setPlannedChapters(Number(e.target.value))}
                    className="w-full rounded border border-hairline bg-page px-2 py-1.5 font-mono text-ink"
                  />
                </div>
                <div>
                  <label className="mb-1 flex items-center justify-between text-[10px] text-muted">
                    <span>Số Arc đề xuất</span>
                    {customArcCount !== null && (
                      <button
                        type="button"
                        onClick={() => setCustomArcCount(null)}
                        className="underline hover:text-ink cursor-pointer"
                      >
                        Tự động
                      </button>
                    )}
                  </label>
                  <input
                    type="number"
                    min={MIN_WIZARD_ARC_COUNT}
                    max={MAX_WIZARD_ARC_COUNT}
                    value={effectiveArcCount}
                    onChange={(e) =>
                      setCustomArcCount(
                        Math.max(
                          MIN_WIZARD_ARC_COUNT,
                          Math.min(MAX_WIZARD_ARC_COUNT, Number(e.target.value) || arcSuggestion.arcCount)
                        )
                      )
                    }
                    className="w-full rounded border border-hairline bg-page px-2 py-1.5 font-mono text-ink"
                  />
                  <span className="mt-0.5 block text-[9px] text-muted">
                    ~{estChaptersPerArc} ch/Arc · {arcSuggestion.scaleLabel}
                  </span>
                </div>
                <div>
                  <label className="mb-1 block text-[10px] text-muted">Chữ mục tiêu</label>
                  <input
                    type="number"
                    min={800}
                    max={6000}
                    value={targetWords}
                    onChange={(e) => setTargetWords(Number(e.target.value))}
                    className="w-full rounded border border-hairline bg-page px-2 py-1.5 font-mono text-ink"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[10px] text-muted">Min–Max chữ</label>
                  <div className="flex gap-1">
                    <input
                      type="number"
                      min={300}
                      value={minWords}
                      onChange={(e) => setMinWords(Number(e.target.value))}
                      className="w-1/2 rounded border border-hairline bg-page px-1.5 py-1.5 font-mono text-ink"
                    />
                    <input
                      type="number"
                      min={500}
                      value={maxWords}
                      onChange={(e) => setMaxWords(Number(e.target.value))}
                      className="w-1/2 rounded border border-hairline bg-page px-1.5 py-1.5 font-mono text-ink"
                    />
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-[10px] text-muted">Phân cảnh chuẩn</label>
                  <input
                    value={structureTemplate}
                    onChange={(e) => setStructureTemplate(e.target.value)}
                    className="w-full rounded border border-hairline bg-page px-2 py-1.5 font-mono text-ink"
                  />
                </div>
              </div>
            </div>
            {corpusPatterns.length > 0 && (
              <div className="space-y-1.5 sm:col-span-2">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-medium text-ink">
                    Mẫu Cấu Trúc Tham Chiếu từ Kho mẫu (chọn tối đa 4 · đã chọn {selectedPatternIds.length})
                  </span>
                  {selectedPatternIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedPatternIds([])}
                      className="text-muted underline hover:text-ink cursor-pointer"
                    >
                      Bỏ chọn
                    </button>
                  )}
                </div>
                <div className="flex max-h-28 flex-wrap gap-1.5 overflow-y-auto rounded border border-hairline bg-page p-2">
                  {corpusPatterns.map((p) => {
                    const active = selectedPatternIds.includes(p.id);
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => togglePatternId(p.id)}
                        title={p.description}
                        className={`rounded-md border px-2 py-1 text-[11px] transition-colors cursor-pointer ${
                          active
                            ? "border-accent bg-accent text-accent-contrast"
                            : "border-hairline bg-surface text-muted hover:text-ink"
                        }`}
                      >
                        [{p.genre}] {p.title}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 sm:col-span-2">
              <div className="flex items-center gap-2">
                <span className="text-[11px] text-muted">AI lập đề án:</span>
                <select
                  value={wizardProvider}
                  onChange={(e) =>
                    setWizardProviderOverride(
                      e.target.value === "zai-api" ? "zai-api" : "gemini"
                    )
                  }
                  className="rounded border border-hairline bg-page px-2 py-1 text-ink"
                >
                  <option value="gemini">Gemini Key Pool</option>
                  <option value="zai-api">Z.ai API</option>
                </select>
                {metaBadge && (
                  <span className="rounded bg-page px-2 py-0.5 font-mono text-[10px] text-muted">
                    {metaBadge}
                  </span>
                )}
              </div>
              <button
                type="button"
                disabled={generating || creating}
                onClick={handleGenerateProposal}
                className="inline-flex items-center gap-1.5 rounded bg-ink px-3.5 py-2 font-medium text-page hover:opacity-90 disabled:opacity-50 cursor-pointer"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>{generating ? "AI đang lập đề án..." : "1. AI Lập Đề Án (Bible + Arcs)"}</span>
              </button>
            </div>
          </div>

          <div className="space-y-3 rounded-md border border-hairline bg-elevated/40 p-3.5">
            <p className="font-serif text-sm font-semibold text-ink">
              2. Rà soát & Chỉnh sửa Đề án trước khi Tạo
            </p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] text-muted">Tên truyện chính thức *</label>
                <input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Tên truyện"
                  className="w-full rounded border border-hairline bg-page px-2.5 py-1.5 text-ink"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-muted">Tags (phân cách dấu phẩy)</label>
                <input
                  value={tagsText}
                  onChange={(e) => setTagsText(e.target.value)}
                  placeholder="gia tộc, bí ẩn, lịch sử"
                  className="w-full rounded border border-hairline bg-page px-2.5 py-1.5 text-ink"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-[11px] text-muted">Văn án công khai (Synopsis)</label>
                <textarea
                  value={synopsis}
                  onChange={(e) => setSynopsis(e.target.value)}
                  rows={2}
                  className="w-full rounded border border-hairline bg-page px-2.5 py-1.5 text-ink"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-muted">Quy tắc thế giới (World Rules)</label>
                <textarea
                  value={worldRules}
                  onChange={(e) => setWorldRules(e.target.value)}
                  rows={3}
                  className="w-full rounded border border-hairline bg-page px-2.5 py-1.5 text-ink"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-muted">Nhân vật & Xưng hô</label>
                <textarea
                  value={characters}
                  onChange={(e) => setCharacters(e.target.value)}
                  rows={3}
                  className="w-full rounded border border-hairline bg-page px-2.5 py-1.5 text-ink"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-muted">Xương sống cốt truyện (Plot Outline)</label>
                <textarea
                  value={plotOutline}
                  onChange={(e) => setPlotOutline(e.target.value)}
                  rows={3}
                  className="w-full rounded border border-hairline bg-page px-2.5 py-1.5 text-ink"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-muted">Văn phong (Style Guide) & Arc hiện tại</label>
                <textarea
                  value={styleGuide}
                  onChange={(e) => setStyleGuide(e.target.value)}
                  rows={2}
                  className="mb-2 w-full rounded border border-hairline bg-page px-2.5 py-1.5 text-ink"
                />
                <input
                  value={currentArc}
                  onChange={(e) => setCurrentArc(e.target.value)}
                  placeholder="Trọng tâm Arc 1..."
                  className="w-full rounded border border-hairline bg-page px-2.5 py-1.5 text-ink"
                />
              </div>
            </div>

            {arcs.length > 0 && (
              <div className="space-y-2 pt-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-[11px] font-semibold text-ink">
                      Lộ trình Arc đề xuất ({arcs.length} Arc):
                    </p>
                    {arcs.length < effectiveArcCount && (
                      <span className="rounded border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[10px] text-amber-800 dark:text-amber-300">
                        AI trả về {arcs.length}/{effectiveArcCount} Arc — có thể thêm tay hoặc tạo lại
                      </span>
                    )}
                    {arcs[arcs.length - 1]?.endChapter !== arcSuggestion.plannedChapters && (
                      <span className="rounded border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[10px] text-amber-800 dark:text-amber-300">
                        Mốc cuối hiện là Ch.{arcs[arcs.length - 1]?.endChapter} (mục tiêu Ch.{arcSuggestion.plannedChapters})
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const prevEnd = arcs[arcs.length - 1]?.endChapter ?? 0;
                      const nextStart = prevEnd + 1;
                      const nextEnd = Math.max(
                        nextStart,
                        Math.min(arcSuggestion.plannedChapters, nextStart + estChaptersPerArc - 1)
                      );
                      setArcs((prev) => [
                        ...prev,
                        {
                          arcIndex: prev.length + 1,
                          title: `Arc ${prev.length + 1}`,
                          startChapter: nextStart,
                          endChapter: nextEnd,
                          goal: "",
                          keyConflicts: "",
                          resolutionTarget: "",
                        },
                      ]);
                    }}
                    className="inline-flex items-center gap-1 rounded border border-hairline bg-page px-2 py-1 text-[10px] text-ink hover:bg-surface cursor-pointer"
                  >
                    <Plus className="h-3 w-3" />
                    <span>Thêm Arc</span>
                  </button>
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {arcs.map((arc, idx) => (
                    <div
                      key={`${arc.arcIndex}-${idx}`}
                      className="space-y-1.5 rounded border border-hairline bg-page p-2.5 text-[11px]"
                    >
                      <div className="flex items-center gap-1.5">
                        <span className="shrink-0 font-mono text-[10px] font-semibold text-muted">
                          Arc {idx + 1}
                        </span>
                        <input
                          value={arc.title}
                          onChange={(e) =>
                            setArcs((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, title: e.target.value } : item
                              )
                            )
                          }
                          aria-label={`Tên Arc ${idx + 1}`}
                          className="min-w-0 flex-1 rounded border border-hairline bg-surface px-1.5 py-0.5 text-[11px] font-medium text-ink"
                        />
                        <input
                          type="number"
                          min={1}
                          value={arc.startChapter}
                          onChange={(e) =>
                            setArcs((prev) =>
                              prev.map((item, i) =>
                                i === idx
                                  ? { ...item, startChapter: Math.max(1, Number(e.target.value) || 1) }
                                  : item
                              )
                            )
                          }
                          aria-label={`Chương bắt đầu Arc ${idx + 1}`}
                          className="w-14 rounded border border-hairline bg-surface px-1 py-0.5 text-center font-mono text-[10px] text-ink"
                        />
                        <span className="text-muted">–</span>
                        <input
                          type="number"
                          min={arc.startChapter}
                          value={arc.endChapter}
                          onChange={(e) =>
                            setArcs((prev) =>
                              prev.map((item, i) =>
                                i === idx
                                  ? {
                                      ...item,
                                      endChapter: Math.max(
                                        item.startChapter,
                                        Number(e.target.value) || item.startChapter
                                      ),
                                    }
                                  : item
                              )
                            )
                          }
                          aria-label={`Chương kết thúc Arc ${idx + 1}`}
                          className="w-14 rounded border border-hairline bg-surface px-1 py-0.5 text-center font-mono text-[10px] text-ink"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setArcs((prev) =>
                              prev
                                .filter((_, i) => i !== idx)
                                .map((item, i) => ({ ...item, arcIndex: i + 1 }))
                            )
                          }
                          aria-label={`Xoá Arc ${idx + 1}`}
                          className="rounded border border-hairline p-1 text-muted hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                      <textarea
                        rows={2}
                        value={arc.goal}
                        onChange={(e) =>
                          setArcs((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, goal: e.target.value } : item
                            )
                          )
                        }
                        placeholder="Mục tiêu chính của Arc..."
                        className="w-full rounded border border-hairline bg-surface px-1.5 py-1 text-[10px] text-ink"
                      />
                      {arc.keyConflicts && (
                        <p className="text-[10px] text-muted">
                          Xung đột: {arc.keyConflicts}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor="wizard-pipeline-provider" className="text-[11px] text-muted">
                Nguồn AI mặc định sau khi tạo:
              </label>
              <select
                id="wizard-pipeline-provider"
                value={pipelineProvider}
                onChange={(e) =>
                  setPipelineProviderOverride(e.target.value as FactoryProvider)
                }
                className="rounded border border-hairline bg-page px-2 py-1 text-ink"
              >
                <option value="gemini">Gemini Key Pool (Cloud)</option>
                <option value="zai-api">Z.ai API (Cloud)</option>
                <option value="zai-web">Z.ai Web (Chrome Local)</option>
              </select>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleRequestClose}
                className="rounded border border-hairline px-3.5 py-2 text-muted hover:text-ink cursor-pointer"
              >
                Huỷ
              </button>
              <button
                type="submit"
                disabled={creating || generating}
                className="inline-flex items-center gap-1.5 rounded bg-accent px-4 py-2 font-medium text-accent-contrast hover:opacity-85 disabled:opacity-50 cursor-pointer"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span>{creating ? "Đang tạo..." : "2. Tạo Dự Án Studio"}</span>
              </button>
            </div>
          </div>
        </form>
      </div>

      <ConfirmDialog
        open={confirmDiscardOpen}
        title="Đóng Project Wizard?"
        description="Nội dung đề án đang soạn chưa được lưu thành dự án mới. Đóng ngay sẽ làm mất dữ liệu vừa nhập."
        confirmLabel="Đóng và bỏ nháp"
        cancelLabel="Tiếp tục soạn"
        tone="warning"
        onCancel={() => setConfirmDiscardOpen(false)}
        onConfirm={() => {
          setConfirmDiscardOpen(false);
          onClose();
        }}
      />
    </div>
  );
}

interface StudioPlannerSectionProps {
  novelSlug: string;
  novelTitle: string;
  novelStatus: NovelStatus;
  latestChapterNumber: number;
  plannedChapters: number;
  preferredProvider: FactoryProvider;
  dbConnected: boolean;
  onNotice: (msg: string, kind?: "success" | "error") => void;
  onOpenWizard: () => void;
  onNovelStatusChange?: (slug: string, status: NovelStatus) => void;
}

const BLUEPRINT_STATUS_LABEL: Record<BlueprintStatus, string> = {
  planned: "Kế hoạch",
  drafted: "Đã viết nháp",
  approved: "Đã xuất bản",
};

const ARC_STATUS_LABEL: Record<StoryArcStatus, string> = {
  planned: "Dự kiến",
  active: "Đang viết",
  completed: "Hoàn thành",
};

export function StudioPlannerSection({
  novelSlug,
  novelTitle,
  novelStatus,
  latestChapterNumber,
  plannedChapters,
  preferredProvider,
  dbConnected,
  onNotice,
  onOpenWizard,
  onNovelStatusChange,
}: StudioPlannerSectionProps) {
  const [arcs, setArcs] = useState<StoryArc[]>([]);
  const [blueprints, setBlueprints] = useState<ChapterBlueprint[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);

  // New/Edit Arc form state
  const [editingArcId, setEditingArcId] = useState<number | null>(null);
  const [arcIndex, setArcIndex] = useState(1);
  const [arcTitle, setArcTitle] = useState("");
  const [arcStart, setArcStart] = useState(1);
  const [arcEnd, setArcEnd] = useState(10);
  const [arcStatus, setArcStatus] = useState<StoryArcStatus>("active");
  const [arcGoal, setArcGoal] = useState("");
  const [arcConflicts, setArcConflicts] = useState("");
  const [arcResolution, setArcResolution] = useState("");
  const [generatingArc, setGeneratingArc] = useState(false);

  // Beat Sheet batch AI generation
  const [beatStartChapter, setBeatStartChapter] = useState(latestChapterNumber + 1);
  const [beatCount, setBeatCount] = useState(5);
  const [generatingBeats, setGeneratingBeats] = useState(false);

  // Expanded blueprint editor
  const [expandedChapter, setExpandedChapter] = useState<number | null>(null);
  const [bpTitle, setBpTitle] = useState("");
  const [bpHooks, setBpHooks] = useState("");
  const [bpContinuity, setBpContinuity] = useState("");
  const [bpStatus, setBpStatus] = useState<BlueprintStatus>("planned");
  const [bpWritingMode, setBpWritingMode] = useState<ChapterWritingMode>("standard");
  const [bpRole, setBpRole] = useState<ChapterRole>("setup");
  const [bpTension, setBpTension] = useState<number>(5);
  const [bpPacingMode, setBpPacingMode] = useState<PacingMode>("balanced");
  const [bpBeats, setBpBeats] = useState<SceneBeat[]>([]);
  const [finaleChecklistOpen, setFinaleChecklistOpen] = useState(false);

  const pacingWarnings = useMemo(
    () => analyzePacingWaveform(blueprints),
    [blueprints]
  );

  // Confirmation dialog state
  const [confirmState, setConfirmState] = useState<
    | { kind: "delete-arc"; id: number; title: string }
    | { kind: "delete-blueprint"; id: number; chapterNumber: number }
    | { kind: "delete-scene"; idx: number; title: string }
    | { kind: "toggle-finale"; nextStatus: NovelStatus }
    | null
  >(null);

  const reloadPlans = useCallback(async () => {
    if (!dbConnected || !novelSlug) return;
    setLoading(true);
    try {
      const data = await apiFetch<{
        arcs?: StoryArc[];
        blueprints?: ChapterBlueprint[];
      }>(`/api/admin/factory/blueprints?novelSlug=${encodeURIComponent(novelSlug)}`);
      setArcs(data.arcs ?? []);
      setBlueprints(data.blueprints ?? []);
    } catch (error) {
      onNotice(formatApiErrorMessage(error, "Bấm Làm mới để tải lại kế hoạch."), "error");
    } finally {
      setLoading(false);
    }
  }, [dbConnected, novelSlug, onNotice]);

  useEffect(() => {
    if (!dbConnected || !novelSlug) return;
    let active = true;
    apiFetch<{ arcs?: StoryArc[]; blueprints?: ChapterBlueprint[] }>(
      `/api/admin/factory/blueprints?novelSlug=${encodeURIComponent(novelSlug)}`
    )
      .then((data) => {
        if (!active) return;
        setArcs(data.arcs ?? []);
        setBlueprints(data.blueprints ?? []);
        setBeatStartChapter(latestChapterNumber + 1);
        const fetchedArcs = data.arcs ?? [];
        setArcIndex(fetchedArcs.length + 1);
        if (fetchedArcs.length > 0) {
          const last = [...fetchedArcs].sort((a, b) => b.endChapter - a.endChapter)[0];
          const avgSpan = Math.max(
            10,
            Math.round(
              fetchedArcs.reduce(
                (sum, a) => sum + Math.max(1, a.endChapter - a.startChapter + 1),
                0
              ) / fetchedArcs.length
            )
          );
          const nextStart = Math.max(last.endChapter + 1, latestChapterNumber + 1);
          setArcStart(nextStart);
          setArcEnd(nextStart + avgSpan - 1);
        }
      })
      .catch((error) => {
        if (active) {
          onNotice(formatApiErrorMessage(error), "error");
        }
      });
    return () => {
      active = false;
    };
  }, [dbConnected, novelSlug, latestChapterNumber, onNotice]);

  const progressPercent = useMemo(() => {
    if (!plannedChapters || plannedChapters <= 0) return null;
    return Math.min(100, Math.round((latestChapterNumber / plannedChapters) * 100));
  }, [latestChapterNumber, plannedChapters]);

  const isNearFinale =
    plannedChapters > 0 && latestChapterNumber >= Math.max(1, plannedChapters - 2);

  const handleToggleNovelStatus = async (nextStatus: NovelStatus) => {
    setBusy(true);
    try {
      const data = await apiFetch<{ status?: NovelStatus }>(
        "/api/admin/factory/finale",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ novelSlug, status: nextStatus }),
        }
      );
      setConfirmState(null);
      onNovelStatusChange?.(novelSlug, data.status || nextStatus);
      onNotice(`Đã chuyển trạng thái "${novelTitle}" sang "${nextStatus}".`, "success");
    } catch (error) {
      onNotice(formatApiErrorMessage(error), "error");
    } finally {
      setBusy(false);
    }
  };

  const resetArcForm = (nextIdx: number, sourceArcs: StoryArc[] = arcs) => {
    setEditingArcId(null);
    setArcIndex(nextIdx);
    setArcTitle("");
    const lastArc =
      sourceArcs.length > 0
        ? [...sourceArcs].sort((a, b) => b.endChapter - a.endChapter)[0]
        : null;
    const avgSpan =
      sourceArcs.length > 0
        ? Math.max(
            10,
            Math.round(
              sourceArcs.reduce(
                (sum, a) => sum + Math.max(1, a.endChapter - a.startChapter + 1),
                0
              ) / sourceArcs.length
            )
          )
        : 10;
    const nextStart = lastArc
      ? Math.max(lastArc.endChapter + 1, latestChapterNumber + 1)
      : Math.max(1, latestChapterNumber + 1);
    setArcStart(nextStart);
    setArcEnd(nextStart + avgSpan - 1);
    setArcStatus("planned");
    setArcGoal("");
    setArcConflicts("");
    setArcResolution("");
  };

  const handleGenerateArcCompletion = async () => {
    if (!dbConnected || !novelSlug) return;
    setGeneratingArc(true);
    try {
      const data = await apiFetch<{
        arc?: {
          title: string;
          goal: string;
          keyConflicts: string;
          resolutionTarget: string;
        };
        modelUsed?: string;
        keyUsed?: string;
      }>("/api/admin/factory/arcs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "generate",
          novelSlug,
          arcIndex,
          startChapter: arcStart,
          endChapter: arcEnd,
          title: arcTitle,
          goal: arcGoal,
          keyConflicts: arcConflicts,
          resolutionTarget: arcResolution,
          provider: preferredProvider === "zai-api" ? "zai-api" : "gemini",
        }),
        nextAction: "Kiểm tra API key của nguồn AI đã chọn và thử lại.",
      });
      if (!data.arc) {
        onNotice("AI không trả về dữ liệu Arc hợp lệ.", "error");
        return;
      }
      if (data.arc.title) setArcTitle(data.arc.title);
      if (data.arc.goal) setArcGoal(data.arc.goal);
      if (data.arc.keyConflicts) setArcConflicts(data.arc.keyConflicts);
      if (data.arc.resolutionTarget) setArcResolution(data.arc.resolutionTarget);
      const meta = [data.modelUsed, data.keyUsed].filter(Boolean).join(" · ");
      onNotice(
        `AI đã hoàn thiện Arc #${arcIndex}${meta ? ` (${meta})` : ""}. Rà soát lại rồi bấm Lưu Arc.`,
        "success"
      );
    } catch (error) {
      onNotice(formatApiErrorMessage(error), "error");
    } finally {
      setGeneratingArc(false);
    }
  };

  const handleSaveArc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!arcTitle.trim()) {
      onNotice("Hãy nhập tiêu đề Arc.", "error");
      return;
    }
    setBusy(true);
    try {
      await apiFetch("/api/admin/factory/arcs", {
        method: editingArcId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: editingArcId ?? undefined,
          novelSlug,
          arcIndex,
          title: arcTitle,
          startChapter: arcStart,
          endChapter: arcEnd,
          goal: arcGoal,
          keyConflicts: arcConflicts,
          resolutionTarget: arcResolution,
          status: arcStatus,
        }),
      });
      onNotice(`Đã lưu Arc ${arcIndex}: ${arcTitle.trim()}.`, "success");
      await reloadPlans();
      resetArcForm(arcs.length + 2);
    } catch (error) {
      onNotice(formatApiErrorMessage(error), "error");
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteArc = async (id: number) => {
    setBusy(true);
    try {
      await apiFetch(`/api/admin/factory/arcs?id=${id}`, {
        method: "DELETE",
      });
      setConfirmState(null);
      onNotice("Đã xoá Arc.", "success");
      await reloadPlans();
    } catch (error) {
      onNotice(formatApiErrorMessage(error), "error");
    } finally {
      setBusy(false);
    }
  };

  const handleGenerateBeatSheets = async () => {
    if (!dbConnected || !novelSlug) return;
    setGeneratingBeats(true);
    try {
      const data = await apiFetch<{
        arcs?: StoryArc[];
        blueprints?: ChapterBlueprint[];
        generatedChapters?: number[];
        modelUsed?: string;
        keyUsed?: string;
      }>("/api/admin/factory/blueprints", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "generate",
          novelSlug,
          startChapter: beatStartChapter,
          count: beatCount,
          provider: preferredProvider === "zai-api" ? "zai-api" : "gemini",
        }),
        nextAction: "Kiểm tra API key của nguồn AI đã chọn và thử lại.",
      });
      if (data.arcs) setArcs(data.arcs);
      if (data.blueprints) setBlueprints(data.blueprints);
      const list = data.generatedChapters?.join(", ") || "";
      const meta = [data.modelUsed, data.keyUsed].filter(Boolean).join(" · ");
      onNotice(
        `Đã lập Beat Sheet cho Chương ${list}${meta ? ` (${meta})` : ""}. Tự động bơm vào Writer khi viết!`,
        "success"
      );
    } catch (error) {
      onNotice(formatApiErrorMessage(error), "error");
    } finally {
      setGeneratingBeats(false);
    }
  };

  const openBlueprintEditor = (bp: ChapterBlueprint) => {
    if (expandedChapter === bp.chapterNumber) {
      setExpandedChapter(null);
      return;
    }
    setExpandedChapter(bp.chapterNumber);
    setBpTitle(bp.workingTitle);
    setBpHooks(bp.mustIncludeHooks);
    setBpContinuity(bp.continuityNotes);
    setBpStatus(bp.status);
    setBpWritingMode(bp.writingMode === "scene-by-scene" ? "scene-by-scene" : "standard");
    setBpRole(bp.chapterRole ?? "setup");
    setBpTension(bp.tensionScore ?? 5);
    setBpPacingMode(bp.pacingMode ?? "balanced");
    setBpBeats(
      bp.sceneBeats.length > 0
        ? bp.sceneBeats
        : [
            { sceneNumber: 1, title: "Mở cảnh", summary: "", targetWords: 800 },
            { sceneNumber: 2, title: "Phát triển", summary: "", targetWords: 1000 },
            { sceneNumber: 3, title: "Kết & Móc nối", summary: "", targetWords: 700 },
          ]
    );
  };

  const handleSaveBlueprint = async (chapterNumber: number) => {
    setBusy(true);
    try {
      await apiFetch("/api/admin/factory/blueprints", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          novelSlug,
          chapterNumber,
          workingTitle: bpTitle,
          sceneBeats: bpBeats,
          mustIncludeHooks: bpHooks,
          continuityNotes: bpContinuity,
          chapterRole: bpRole,
          tensionScore: bpTension,
          pacingMode: bpPacingMode,
          writingMode: bpWritingMode,
          status: bpStatus,
        }),
      });
      onNotice(`Đã cập nhật Beat Sheet Chương ${chapterNumber}.`, "success");
      setExpandedChapter(null);
      await reloadPlans();
    } catch (error) {
      onNotice(formatApiErrorMessage(error), "error");
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteBlueprint = async (id: number) => {
    setBusy(true);
    try {
      await apiFetch(`/api/admin/factory/blueprints?id=${id}`, {
        method: "DELETE",
      });
      setConfirmState(null);
      onNotice("Đã xoá Beat Sheet.", "success");
      await reloadPlans();
    } catch (error) {
      onNotice(formatApiErrorMessage(error), "error");
    } finally {
      setBusy(false);
    }
  };

  const handleCreateManualBlueprint = async () => {
    const existingMax = blueprints.reduce(
      (max, b) => Math.max(max, b.chapterNumber),
      latestChapterNumber
    );
    const nextCh = existingMax + 1;
    setBusy(true);
    try {
      await apiFetch("/api/admin/factory/blueprints", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "save",
          novelSlug,
          chapterNumber: nextCh,
          workingTitle: `Kịch bản Chương ${nextCh}`,
          sceneBeats: [
            { sceneNumber: 1, title: "Cảnh 1", summary: "Mở đầu...", targetWords: 800 },
            { sceneNumber: 2, title: "Cảnh 2", summary: "Cao trào...", targetWords: 1000 },
            { sceneNumber: 3, title: "Cảnh 3", summary: "Móc nối...", targetWords: 700 },
          ],
          status: "planned",
        }),
      });
      await reloadPlans();
      onNotice(`Đã thêm khung Beat Sheet cho Chương ${nextCh}.`, "success");
    } catch (error) {
      onNotice(formatApiErrorMessage(error), "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* 1. Novel Studio Progress Banner */}
      <section className="rounded-lg border border-hairline bg-elevated/50 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-serif text-base font-semibold text-ink">
              Kế hoạch Studio: {novelTitle}
            </h3>
            <p className="text-[11px] text-muted">
              Tiến độ hiện tại: <strong>{latestChapterNumber}</strong>
              {plannedChapters > 0 ? ` / ${plannedChapters} chương (${progressPercent}%)` : " chương (chưa giới hạn đích)"}
              {" · "}
              {arcs.length} Arc · {blueprints.length} Beat Sheet đã lập
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`rounded px-2 py-1 text-[11px] font-medium ${
                novelStatus === "Hoàn thành"
                  ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                  : "bg-surface text-ink"
              }`}
            >
              {novelStatus}
            </span>
            <button
              type="button"
              disabled={busy || !dbConnected}
              onClick={() => {
                if (novelStatus === "Hoàn thành") {
                  setConfirmState({
                    kind: "toggle-finale",
                    nextStatus: "Đang ra",
                  });
                } else {
                  setFinaleChecklistOpen(true);
                }
              }}
              className="inline-flex items-center gap-1 rounded border border-hairline bg-page px-2.5 py-1.5 text-xs font-medium text-ink hover:bg-surface disabled:opacity-50 cursor-pointer"
            >
              <Flag className="h-3.5 w-3.5" />
              <span>
                {novelStatus === "Hoàn thành" ? "Mở lại Đang ra" : "Chốt Hoàn thành"}
              </span>
            </button>
            <a
              href={`/api/admin/factory/export?novelSlug=${encodeURIComponent(novelSlug)}&format=markdown`}
              download
              className="inline-flex items-center gap-1 rounded border border-hairline bg-page px-2.5 py-1.5 text-xs text-ink hover:bg-surface"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Export .md</span>
            </a>
            <a
              href={`/api/admin/factory/export?novelSlug=${encodeURIComponent(novelSlug)}&format=json`}
              download
              className="inline-flex items-center gap-1 rounded border border-hairline bg-page px-2.5 py-1.5 text-xs text-ink hover:bg-surface"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Export .json</span>
            </a>
            <button
              type="button"
              onClick={onOpenWizard}
              className="inline-flex items-center gap-1 rounded border border-hairline bg-page px-3 py-1.5 text-xs font-medium text-ink hover:bg-surface cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Tạo Truyện Studio Mới</span>
            </button>
            <button
              type="button"
              onClick={reloadPlans}
              disabled={loading}
              className="inline-flex items-center gap-1 rounded border border-hairline bg-page px-2.5 py-1.5 text-xs text-muted hover:text-ink cursor-pointer"
            >
              <RefreshCw className={`h-3 w-3 ${loading ? "animate-spin" : ""}`} />
              <span>Làm mới</span>
            </button>
          </div>
        </div>
        {isNearFinale && novelStatus !== "Hoàn thành" && (
          <div className="mt-3 rounded border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-[11px] text-ink">
            <strong>Chuẩn bị Kết truyện (Finale Workflow):</strong> Bộ truyện đã đạt{" "}
            {latestChapterNumber}/{plannedChapters} chương dự kiến. Hãy kiểm tra chốt các nút thắt còn mở trong Plot Outline / Beat Sheet trước khi bấm <strong>Chốt Hoàn thành</strong>.
          </div>
        )}
        {progressPercent !== null && (
          <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-surface">
            <div
              className="h-full bg-accent transition-all"
              style={{ width: `${progressPercent}%` }}
            />
          </div>
        )}
      </section>

      {/* 2. Story Arcs Roadmap */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="space-y-3 rounded-lg border border-hairline bg-elevated/50 p-4 lg:col-span-7">
          <div className="flex items-center justify-between border-b border-hairline pb-2">
            <h4 className="inline-flex items-center gap-1.5 font-serif text-sm font-semibold text-ink">
              <Layers className="h-4 w-4" />
              <span>Lộ trình các Arc ({arcs.length})</span>
            </h4>
          </div>
          {arcs.length === 0 ? (
            <p className="py-4 text-xs text-muted">
              Chưa có Arc nào. Hãy thêm Arc ở khung bên cạnh hoặc khởi tạo bằng Project Wizard.
            </p>
          ) : (
            <div className="space-y-2.5">
              {arcs.map((arc) => (
                <div
                  key={arc.id}
                  className="rounded-md border border-hairline bg-page p-3 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-semibold text-ink">
                        Arc {arc.arcIndex} · Ch. {arc.startChapter}–{arc.endChapter}
                      </span>
                      <span className="font-medium text-ink">{arc.title}</span>
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] ${
                          arc.status === "active"
                            ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                            : arc.status === "completed"
                              ? "bg-ink text-page"
                              : "bg-surface text-muted"
                        }`}
                      >
                        {ARC_STATUS_LABEL[arc.status]}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingArcId(arc.id);
                          setArcIndex(arc.arcIndex);
                          setArcTitle(arc.title);
                          setArcStart(arc.startChapter);
                          setArcEnd(arc.endChapter);
                          setArcStatus(arc.status);
                          setArcGoal(arc.goal);
                          setArcConflicts(arc.keyConflicts);
                          setArcResolution(arc.resolutionTarget);
                        }}
                        className="rounded border border-hairline px-2 py-0.5 text-[11px] text-ink hover:bg-surface cursor-pointer"
                      >
                        Sửa
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          setConfirmState({
                            kind: "delete-arc",
                            id: arc.id,
                            title: `Arc ${arc.arcIndex}: ${arc.title}`,
                          })
                        }
                        className="rounded border border-red-300 px-2 py-0.5 text-[11px] text-red-700 hover:bg-red-50 dark:border-red-800 dark:text-red-300 dark:hover:bg-red-950/40 cursor-pointer"
                      >
                        Xoá
                      </button>
                    </div>
                  </div>
                  {arc.goal && <p className="mt-1.5 text-muted">Mục tiêu: {arc.goal}</p>}
                  {arc.keyConflicts && (
                    <p className="mt-0.5 text-[11px] text-muted">
                      Xung đột: {arc.keyConflicts}
                    </p>
                  )}
                  {arc.resolutionTarget && (
                    <p className="mt-0.5 text-[11px] text-muted">
                      Đích giải quyết: {arc.resolutionTarget}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <form
          onSubmit={handleSaveArc}
          className="space-y-3 rounded-lg border border-hairline bg-elevated/50 p-4 lg:col-span-5"
        >
          <div className="flex items-center justify-between border-b border-hairline pb-2">
            <h4 className="font-serif text-sm font-semibold text-ink">
              {editingArcId ? `Sửa Arc #${arcIndex}` : "Thêm / Cập nhật Arc"}
            </h4>
            {editingArcId && (
              <button
                type="button"
                onClick={() => resetArcForm(arcs.length + 1)}
                className="text-[11px] text-muted hover:text-ink cursor-pointer"
              >
                + Tạo Arc mới
              </button>
            )}
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="mb-1 block text-[11px] text-muted">Thứ tự Arc</label>
              <input
                type="number"
                min={1}
                value={arcIndex}
                onChange={(e) => setArcIndex(Number(e.target.value))}
                className="w-full rounded border border-hairline bg-page px-2 py-1.5 font-mono text-ink"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-muted">Từ chương</label>
              <input
                type="number"
                min={1}
                value={arcStart}
                onChange={(e) => setArcStart(Number(e.target.value))}
                className="w-full rounded border border-hairline bg-page px-2 py-1.5 font-mono text-ink"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-muted">Đến chương</label>
              <input
                type="number"
                min={1}
                value={arcEnd}
                onChange={(e) => setArcEnd(Number(e.target.value))}
                className="w-full rounded border border-hairline bg-page px-2 py-1.5 font-mono text-ink"
              />
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div className="col-span-2">
              <label className="mb-1 block text-[11px] text-muted">Tên Arc *</label>
              <input
                value={arcTitle}
                onChange={(e) => setArcTitle(e.target.value)}
                placeholder="Ví dụ: Khởi đầu tại Gia Định"
                className="w-full rounded border border-hairline bg-page px-2.5 py-1.5 text-ink"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-muted">Trạng thái</label>
              <select
                value={arcStatus}
                onChange={(e) => setArcStatus(e.target.value as StoryArcStatus)}
                className="w-full rounded border border-hairline bg-page px-2 py-1.5 text-ink"
              >
                <option value="planned">Dự kiến</option>
                <option value="active">Đang viết</option>
                <option value="completed">Hoàn thành</option>
              </select>
            </div>
          </div>
          <div>
            <label className="mb-1 block text-[11px] text-muted">Mục tiêu chính của Arc</label>
            <textarea
              value={arcGoal}
              onChange={(e) => setArcGoal(e.target.value)}
              rows={2}
              className="w-full rounded border border-hairline bg-page px-2.5 py-1.5 text-ink"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] text-muted">Xung đột & Nút thắt</label>
            <textarea
              value={arcConflicts}
              onChange={(e) => setArcConflicts(e.target.value)}
              rows={2}
              className="w-full rounded border border-hairline bg-page px-2.5 py-1.5 text-ink"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] text-muted">Đích giải quyết cuối Arc</label>
            <input
              value={arcResolution}
              onChange={(e) => setArcResolution(e.target.value)}
              className="w-full rounded border border-hairline bg-page px-2.5 py-1.5 text-ink"
            />
          </div>
          <div className="space-y-2 pt-1">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="submit"
                disabled={busy || generatingArc}
                className="inline-flex items-center gap-1.5 rounded bg-ink px-4 py-2 text-xs font-medium text-page hover:opacity-90 disabled:opacity-50 cursor-pointer"
              >
                <Save className="h-3.5 w-3.5" />
                <span>{editingArcId ? "Cập nhật Arc" : "Lưu Arc"}</span>
              </button>
              <button
                type="button"
                disabled={busy || generatingArc || !dbConnected}
                onClick={() => void handleGenerateArcCompletion()}
                className="inline-flex items-center gap-1.5 rounded border border-accent/50 bg-accent/15 px-3.5 py-2 text-xs font-medium text-ink hover:bg-accent/25 disabled:opacity-50 cursor-pointer"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>
                  {generatingArc ? "AI đang hoàn thiện..." : "AI Hoàn thiện Arc"}
                </span>
              </button>
            </div>
            <p className="text-[10px] text-muted">
              Viết tay tên hoặc ý tưởng nháp (hoặc để trống theo dải chương), bấm <strong>AI Hoàn thiện Arc</strong> để AI viết đủ các trường theo Story Bible & Arc liền kề rồi kiểm tra trước khi Lưu.
            </p>
          </div>
        </form>
      </section>

      {/* 3. Chapter Blueprints (Beat Sheet) */}
      <section className="space-y-4 rounded-lg border border-hairline bg-elevated/50 p-4">
        <div className="flex flex-col justify-between gap-3 border-b border-hairline pb-3 sm:flex-row sm:items-center">
          <div>
            <h4 className="inline-flex items-center gap-1.5 font-serif text-sm font-semibold text-ink">
              <ListChecks className="h-4 w-4" />
              <span>Beat Sheet Kịch bản từng Chương ({blueprints.length})</span>
            </h4>
            <p className="text-[11px] text-muted">
              Khi chương có Beat Sheet, Nhà máy AI tự động bơm kịch bản phân cảnh vào Writer và đồng bộ Context Preview.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] text-muted">Từ Ch.</span>
            <input
              type="number"
              min={1}
              value={beatStartChapter}
              onChange={(e) => setBeatStartChapter(Number(e.target.value))}
              className="w-14 rounded border border-hairline bg-page px-2 py-1 text-center font-mono text-ink"
            />
            <span className="text-[11px] text-muted">×</span>
            <select
              value={beatCount}
              onChange={(e) => setBeatCount(Number(e.target.value))}
              className="rounded border border-hairline bg-page px-2 py-1 text-ink"
            >
              {[1, 2, 3, 4, 5].map((n) => (
                <option key={n} value={n}>
                  {n} chương
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={generatingBeats || busy}
              onClick={handleGenerateBeatSheets}
              className="inline-flex items-center gap-1.5 rounded bg-accent px-3.5 py-1.5 text-xs font-medium text-accent-contrast hover:opacity-85 disabled:opacity-50 cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>
                {generatingBeats
                  ? "AI đang lập Beat Sheet..."
                  : `Lập Beat Sheet (${beatCount} ch.) bằng AI`}
              </span>
            </button>
            <button
              type="button"
              disabled={busy || generatingBeats}
              onClick={handleCreateManualBlueprint}
              className="inline-flex items-center gap-1 rounded border border-hairline bg-page px-2.5 py-1.5 text-xs text-ink hover:bg-surface cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Thêm tay</span>
            </button>
          </div>
        </div>

        {blueprints.length > 0 && (
          <div className="mb-4 rounded-md border border-hairline bg-page p-3 text-xs space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-medium text-ink">
                <Activity className="h-3.5 w-3.5 text-ink" />
                <span>Biểu đồ Nhịp truyện (Pacing Waveform · {blueprints.length} chương)</span>
              </div>
              <span className="text-[11px] text-muted">
                Căng thẳng 1–10 · Nên xen kẽ Cao trào &amp; Lắng
              </span>
            </div>
            <div className="flex items-end gap-1.5 overflow-x-auto pb-1">
              {[...blueprints]
                .sort((a, b) => a.chapterNumber - b.chapterNumber)
                .slice(-24)
                .map((bp) => {
                  const score = Math.min(10, Math.max(1, bp.tensionScore ?? 5));
                  const barColor =
                    score >= 8
                      ? "bg-red-500/80"
                      : score >= 6
                        ? "bg-amber-500/80"
                        : score <= 3
                          ? "bg-sky-500/70"
                          : "bg-emerald-500/75";
                  return (
                    <button
                      key={bp.id}
                      type="button"
                      onClick={() => openBlueprintEditor(bp)}
                      title={`Ch.${bp.chapterNumber}: ${bp.workingTitle || "Chưa đặt tên"} — ${CHAPTER_ROLE_LABELS[bp.chapterRole ?? "setup"]} · Căng thẳng ${score}/10`}
                      className="flex min-w-[26px] flex-col items-center gap-1 cursor-pointer group"
                    >
                      <span className="font-mono text-[9px] text-muted group-hover:text-ink">
                        {score}
                      </span>
                      <div className="flex h-12 w-4 items-end rounded-sm bg-surface overflow-hidden">
                        <div
                          className={`w-full rounded-sm transition-all ${barColor}`}
                          style={{ height: `${score * 10}%` }}
                        />
                      </div>
                      <span className="font-mono text-[9px] text-muted">
                        {bp.chapterNumber}
                      </span>
                    </button>
                  );
                })}
            </div>
            {pacingWarnings.length > 0 && (
              <div className="space-y-1">
                {pacingWarnings.map((w, idx) => (
                  <p
                    key={idx}
                    className={`rounded px-2.5 py-1.5 text-[11px] ${
                      w.severity === "warning"
                        ? "border border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300"
                        : "border border-hairline bg-surface text-muted"
                    }`}
                  >
                    {w.message}
                  </p>
                ))}
              </div>
            )}
          </div>
        )}

        {blueprints.length === 0 ? (
          <p className="py-4 text-xs text-muted">
            Chưa có Beat Sheet nào. Bấm <strong>Lập Beat Sheet bằng AI</strong> để sinh kịch bản 3–5 chương sắp tới chỉ với 1 lượt gọi Gemini Utility.
          </p>
        ) : (
          <div className="space-y-2.5">
            {blueprints.map((bp) => {
              const isOpen = expandedChapter === bp.chapterNumber;
              return (
                <div
                  key={bp.id}
                  className="rounded-md border border-hairline bg-page p-3 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-semibold text-ink">
                        Ch. {bp.chapterNumber}
                      </span>
                      <span className="font-medium text-ink">
                        {bp.workingTitle || "(Chưa đặt tên dự kiến)"}
                      </span>
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] ${
                          bp.status === "approved"
                            ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                            : bp.status === "drafted"
                              ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                              : "bg-surface text-muted"
                        }`}
                      >
                        {BLUEPRINT_STATUS_LABEL[bp.status]}
                      </span>
                      <span className="text-[11px] text-muted">
                        ({bp.sceneBeats.length} phân cảnh)
                      </span>
                      {bp.chapterRole && (
                        <span className="rounded border border-hairline bg-surface px-1.5 py-0.5 text-[10px] text-muted">
                          {CHAPTER_ROLE_LABELS[bp.chapterRole]} · {bp.tensionScore ?? 5}/10
                        </span>
                      )}
                      {bp.writingMode === "scene-by-scene" && (
                        <span className="rounded border border-sky-500/40 bg-sky-500/10 px-1.5 py-0.5 font-mono text-[10px] text-sky-800 dark:text-sky-300">
                          Từng cảnh
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => openBlueprintEditor(bp)}
                        className="rounded border border-hairline px-2.5 py-1 text-[11px] text-ink hover:bg-surface cursor-pointer"
                      >
                        {isOpen ? "Thu gọn" : "Xem / Sửa Beat Sheet"}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          setConfirmState({
                            kind: "delete-blueprint",
                            id: bp.id,
                            chapterNumber: bp.chapterNumber,
                          })
                        }
                        className="rounded border border-red-300 p-1 text-red-700 hover:bg-red-50 dark:border-red-800 dark:text-red-300 dark:hover:bg-red-950/40 cursor-pointer"
                        title="Xoá Beat Sheet"
                        aria-label={`Xoá Beat Sheet Chương ${bp.chapterNumber}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  {!isOpen && bp.sceneBeats.length > 0 && (
                    <div className="mt-2 space-y-1 text-[11px] text-muted">
                      {bp.sceneBeats.map((s) => (
                        <p key={s.sceneNumber}>
                          <strong className="text-ink">
                            {s.sceneNumber}. {s.title}
                          </strong>{" "}
                          (~{s.targetWords} chữ): {s.summary}
                        </p>
                      ))}
                      {bp.mustIncludeHooks && (
                        <p className="text-[10px] text-amber-700 dark:text-amber-300">
                          • Nút thắt: {bp.mustIncludeHooks}
                        </p>
                      )}
                    </div>
                  )}

                  {isOpen && (
                    <div className="mt-3 space-y-3 border-t border-hairline pt-3">
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                        <div className="sm:col-span-2">
                          <label className="mb-1 block text-[11px] text-muted">
                            Tên chương định hướng
                          </label>
                          <input
                            value={bpTitle}
                            onChange={(e) => setBpTitle(e.target.value)}
                            className="w-full rounded border border-hairline bg-surface px-2.5 py-1.5 text-ink"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-[11px] text-muted">Trạng thái</label>
                          <select
                            value={bpStatus}
                            onChange={(e) => setBpStatus(e.target.value as BlueprintStatus)}
                            className="w-full rounded border border-hairline bg-surface px-2 py-1.5 text-ink"
                          >
                            <option value="planned">Kế hoạch</option>
                            <option value="drafted">Đã viết nháp</option>
                            <option value="approved">Đã xuất bản</option>
                          </select>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                        <div>
                          <label className="mb-1 block text-[11px] text-muted">Vai trò chương</label>
                          <select
                            value={bpRole}
                            onChange={(e) => setBpRole(e.target.value as ChapterRole)}
                            className="w-full rounded border border-hairline bg-surface px-2 py-1.5 text-ink"
                          >
                            {(Object.keys(CHAPTER_ROLE_LABELS) as ChapterRole[]).map((role) => (
                              <option key={role} value={role}>
                                {CHAPTER_ROLE_LABELS[role]}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="mb-1 block text-[11px] text-muted">
                            Căng thẳng ({bpTension}/10)
                          </label>
                          <input
                            type="range"
                            min={1}
                            max={10}
                            value={bpTension}
                            onChange={(e) => setBpTension(Number(e.target.value) || 5)}
                            className="w-full accent-ink cursor-pointer"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-[11px] text-muted">Nhịp kể (Pacing)</label>
                          <select
                            value={bpPacingMode}
                            onChange={(e) => setBpPacingMode(e.target.value as PacingMode)}
                            className="w-full rounded border border-hairline bg-surface px-2 py-1.5 text-ink"
                          >
                            {(Object.keys(PACING_MODE_LABELS) as PacingMode[]).map((mode) => (
                              <option key={mode} value={mode}>
                                {PACING_MODE_LABELS[mode]}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-semibold text-ink">
                            Danh sách Phân cảnh (Scene Beats)
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setBpBeats((prev) => [
                                ...prev,
                                {
                                  sceneNumber: prev.length + 1,
                                  title: `Cảnh ${prev.length + 1}`,
                                  summary: "",
                                  targetWords: 800,
                                },
                              ])
                            }
                            className="inline-flex items-center gap-1 rounded border border-hairline px-2 py-0.5 text-[11px] text-ink hover:bg-surface cursor-pointer"
                          >
                            <Plus className="h-3 w-3" />
                            <span>Thêm cảnh</span>
                          </button>
                        </div>
                        {bpBeats.map((beat, idx) => (
                          <div
                            key={`${beat.sceneNumber}-${idx}`}
                            className="grid grid-cols-1 gap-2 rounded border border-hairline bg-surface p-2 sm:grid-cols-12"
                          >
                            <div className="sm:col-span-3">
                              <input
                                value={beat.title}
                                onChange={(e) =>
                                  setBpBeats((prev) =>
                                    prev.map((item, i) =>
                                      i === idx ? { ...item, title: e.target.value } : item
                                    )
                                  )
                                }
                                placeholder={`Tên cảnh ${idx + 1}`}
                                className="w-full rounded border border-hairline bg-page px-2 py-1 text-ink"
                              />
                            </div>
                            <div className="sm:col-span-2">
                              <input
                                type="number"
                                min={150}
                                value={beat.targetWords}
                                onChange={(e) =>
                                  setBpBeats((prev) =>
                                    prev.map((item, i) =>
                                      i === idx
                                        ? { ...item, targetWords: Number(e.target.value) || 800 }
                                        : item
                                    )
                                  )
                                }
                                className="w-full rounded border border-hairline bg-page px-2 py-1 font-mono text-ink"
                                title="Mục tiêu chữ của cảnh"
                              />
                            </div>
                            <div className="flex gap-1.5 sm:col-span-7">
                              <input
                                value={beat.summary}
                                onChange={(e) =>
                                  setBpBeats((prev) =>
                                    prev.map((item, i) =>
                                      i === idx ? { ...item, summary: e.target.value } : item
                                    )
                                  )
                                }
                                placeholder="Diễn biến chính của phân cảnh..."
                                className="flex-1 rounded border border-hairline bg-page px-2 py-1 text-ink"
                              />
                              <button
                                type="button"
                                onClick={() =>
                                  setConfirmState({
                                    kind: "delete-scene",
                                    idx,
                                    title: beat.title || `Cảnh ${idx + 1}`,
                                  })
                                }
                                className="rounded border border-red-300 px-2 py-1 text-red-700 dark:border-red-800 dark:text-red-300 cursor-pointer"
                                title="Xoá cảnh"
                                aria-label={`Xoá cảnh ${idx + 1}`}
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>

                      <div className="rounded border border-hairline bg-surface p-2.5">
                        <label className="inline-flex items-center gap-2 font-medium text-ink cursor-pointer">
                          <input
                            type="checkbox"
                            checked={bpWritingMode === "scene-by-scene"}
                            onChange={(e) =>
                              setBpWritingMode(
                                e.target.checked ? "scene-by-scene" : "standard"
                              )
                            }
                          />
                          <span>Chương then chốt (Viết từng cảnh)</span>
                        </label>
                        <p className="mt-1 text-[11px] text-muted">
                          Sinh riêng từng cảnh trong Beat Sheet và nối 300 chữ cuối cảnh trước (có resume nếu dừng giữa chừng). Tốn ~1 lượt LLM / cảnh (thường 4–5 lượt/chương) — chỉ nên bật cho chương cao trào, mở Arc hoặc kết truyện.
                        </p>
                      </div>

                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <div>
                          <label className="mb-1 block text-[11px] text-muted">
                            Nút thắt bắt buộc cài cắm (Hooks)
                          </label>
                          <input
                            value={bpHooks}
                            onChange={(e) => setBpHooks(e.target.value)}
                            className="w-full rounded border border-hairline bg-surface px-2.5 py-1.5 text-ink"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-[11px] text-muted">
                            Ghi chú liên tục mạch
                          </label>
                          <input
                            value={bpContinuity}
                            onChange={(e) => setBpContinuity(e.target.value)}
                            className="w-full rounded border border-hairline bg-surface px-2.5 py-1.5 text-ink"
                          />
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleSaveBlueprint(bp.chapterNumber)}
                        className="inline-flex items-center gap-1.5 rounded bg-ink px-3.5 py-1.5 text-xs font-medium text-page hover:opacity-90 disabled:opacity-50 cursor-pointer"
                      >
                        <Save className="h-3.5 w-3.5" />
                        <span>Lưu Beat Sheet Chương {bp.chapterNumber}</span>
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      <StudioFinaleChecklistModal
        open={finaleChecklistOpen}
        novelSlug={novelSlug}
        novelTitle={novelTitle}
        busy={busy}
        onClose={() => setFinaleChecklistOpen(false)}
        onConfirm={() => {
          setFinaleChecklistOpen(false);
          void handleToggleNovelStatus("Hoàn thành");
        }}
      />

      <ConfirmDialog
        open={Boolean(confirmState)}
        title={
          confirmState?.kind === "delete-arc"
            ? `Xoá ${confirmState.title}?`
            : confirmState?.kind === "delete-blueprint"
              ? `Xoá Beat Sheet Chương ${confirmState.chapterNumber}?`
              : confirmState?.kind === "delete-scene"
                ? `Xoá phân cảnh "${confirmState.title}"?`
                : confirmState?.nextStatus === "Hoàn thành"
                  ? `Chốt "${novelTitle}" sang Hoàn thành?`
                  : `Mở lại "${novelTitle}" sang Đang ra?`
        }
        description={
          confirmState?.kind === "delete-arc"
            ? "Arc này sẽ bị xóa khỏi lộ trình. Beat Sheet gắn với Arc vẫn được giữ nhưng sẽ mất liên kết Arc."
            : confirmState?.kind === "delete-blueprint"
              ? "Toàn bộ kịch bản phân cảnh của chương này sẽ bị xóa và không thể hoàn tác."
              : confirmState?.kind === "delete-scene"
                ? "Phân cảnh này sẽ bị gỡ khỏi danh sách. Hãy bấm Lưu Beat Sheet sau đó để ghi xuống DB."
                : confirmState?.nextStatus === "Hoàn thành"
                  ? plannedChapters > 0 && latestChapterNumber < plannedChapters
                    ? `Truyện mới đạt ${latestChapterNumber}/${plannedChapters} chương dự kiến. Hãy chắc chắn đã xử lý xong bản nháp chờ duyệt và các nút thắt cốt truyện trước khi chốt Hoàn thành.`
                    : "Xác nhận đánh dấu truyện đã Hoàn thành trên trang đọc công khai."
                  : "Truyện sẽ chuyển lại trạng thái Đang ra."
        }
        confirmLabel={
          confirmState?.kind === "toggle-finale"
            ? confirmState.nextStatus === "Hoàn thành"
              ? "Chốt Hoàn thành"
              : "Mở lại Đang ra"
            : "Xác nhận xoá"
        }
        tone={confirmState?.kind === "toggle-finale" ? "warning" : "danger"}
        busy={busy}
        onCancel={() => setConfirmState(null)}
        onConfirm={() => {
          if (!confirmState) return;
          if (confirmState.kind === "delete-arc") {
            void handleDeleteArc(confirmState.id);
          } else if (confirmState.kind === "delete-blueprint") {
            void handleDeleteBlueprint(confirmState.id);
          } else if (confirmState.kind === "delete-scene") {
            setBpBeats((prev) =>
              prev
                .filter((_, i) => i !== confirmState.idx)
                .map((item, i) => ({ ...item, sceneNumber: i + 1 }))
            );
            setConfirmState(null);
          } else {
            void handleToggleNovelStatus(confirmState.nextStatus);
          }
        }}
      />
    </div>
  );
}

