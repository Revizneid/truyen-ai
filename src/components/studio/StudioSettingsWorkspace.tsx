"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Download, Save } from "lucide-react";
import { apiFetch, formatApiErrorMessage } from "@/lib/api-fetch";
import { useStudioToast } from "@/components/studio/StudioToastProvider";
import { StudioScheduleCard } from "@/components/studio/StudioScheduleCard";
import type {
  FactoryPipeline,
  FactoryProductionMode,
  FactoryProvider,
  FactoryScheduleDay,
  LintRuleId,
  RecentChaptersContextMode,
} from "@/types/novel";

const LINT_RULE_LABELS: Array<{ id: LintRuleId; label: string }> = [
  { id: "repeated-phrase", label: "Cảnh báo lặp cụm ≥ 5 từ (≥ 3 lần)" },
  { id: "repeated-opening", label: "Cảnh báo lặp từ mở đầu đoạn văn" },
  { id: "glossary-mismatch", label: "Cảnh báo sai dấu/hoa thường tên Glossary" },
  { id: "ai-cliche", label: "Cảnh báo sáo ngữ AI tiếng Việt" },
  { id: "foreign-or-modern", label: "Cảnh báo từ tiếng Anh / từ hiện đại lạc quẻ" },
  { id: "long-connector-sentence", label: "Cảnh báo câu dài dòng, lặp 'rồi' / 'và'" },
];

export function StudioSettingsWorkspace({
  novelSlug,
  initialPipeline,
  initialScheduleDays = [],
  dbConnected,
}: {
  novelSlug: string;
  initialPipeline: FactoryPipeline | null;
  initialScheduleDays?: FactoryScheduleDay[];
  dbConnected: boolean;
}) {
  const router = useRouter();
  const { showNotice } = useStudioToast();
  const [busy, setBusy] = useState(false);

  const [provider, setProvider] = useState<FactoryProvider>(
    initialPipeline?.provider ?? "gemini"
  );
  const [productionMode, setProductionMode] = useState<FactoryProductionMode>(
    initialPipeline?.productionMode ?? "economy"
  );
  const [enabled, setEnabled] = useState(initialPipeline?.enabled ?? true);
  const [autoPublish, setAutoPublish] = useState(initialPipeline?.autoPublish ?? false);
  const [chatUrl, setChatUrl] = useState(initialPipeline?.chatUrl ?? "");
  const [publishTimeLocal, setPublishTimeLocal] = useState(
    initialPipeline?.publishTimeLocal ?? "20:00"
  );
  const [publishIntervalHours, setPublishIntervalHours] = useState(
    initialPipeline?.publishIntervalHours ?? 0
  );
  const [minWords, setMinWords] = useState(initialPipeline?.minWords ?? 1500);
  const [maxWords, setMaxWords] = useState(initialPipeline?.maxWords ?? 4000);
  const [plannedChapters, setPlannedChapters] = useState(
    initialPipeline?.plannedChapters ?? 0
  );
  const [structureTemplate, setStructureTemplate] = useState(
    initialPipeline?.structureTemplate ?? "## 1, ## 2, ## 3"
  );
  const [enableCritic, setEnableCritic] = useState(
    initialPipeline?.enableCritic ?? false
  );
  const [enableContextCache, setEnableContextCache] = useState(
    initialPipeline?.enableContextCache ?? false
  );
  const [recentChaptersMode, setRecentChaptersMode] =
    useState<RecentChaptersContextMode>(
      initialPipeline?.recentChaptersMode ?? "auto"
    );

  const [disabledRules, setDisabledRules] = useState<LintRuleId[]>(
    initialPipeline?.lintConfig?.disabledRules ?? []
  );
  const [customClichesText, setCustomClichesText] = useState(
    (initialPipeline?.lintConfig?.customCliches ?? []).join("\n")
  );
  const [tolerancePct, setTolerancePct] = useState(
    Math.round((initialPipeline?.lintConfig?.wordCountToleranceRatio ?? 0.1) * 100)
  );

  const toggleLintRule = (ruleId: LintRuleId) => {
    setDisabledRules((prev) =>
      prev.includes(ruleId) ? prev.filter((r) => r !== ruleId) : [...prev, ruleId]
    );
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dbConnected) return;
    setBusy(true);
    try {
      const customCliches = customClichesText
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean);
      const wordCountToleranceRatio = Math.max(0, Math.min(0.25, tolerancePct / 100));

      const res = await apiFetch<{ updatedPendingJobs?: number }>(
        "/api/admin/factory/pipeline",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            novelSlug,
            enabled,
            provider,
            chatUrl,
            autoPublish,
            publishIntervalHours: Number(publishIntervalHours) || 0,
            publishTimeLocal,
            minWords: Number(minWords) || 1500,
            maxWords: Number(maxWords) || 4000,
            productionMode,
            plannedChapters: Number(plannedChapters) || 0,
            structureTemplate,
            enableCritic,
            enableContextCache,
            recentChaptersMode,
            lintConfig: {
              disabledRules,
              customCliches,
              wordCountToleranceRatio,
            },
            syncPendingRunner: true,
          }),
        }
      );
      const syncMsg =
        res.updatedPendingJobs && res.updatedPendingJobs > 0
          ? ` (đã đồng bộ ${res.updatedPendingJobs} job chờ)`
          : "";
      showNotice(`Đã lưu cấu hình Nhà máy${syncMsg}.`);
      router.refresh();
    } catch (error) {
      showNotice(formatApiErrorMessage(error), "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6 text-xs">
      <form
        onSubmit={handleSave}
        className="space-y-5 rounded-lg border border-hairline bg-elevated/60 p-4 sm:p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-3">
          <h2 className="font-serif text-base font-semibold text-ink">
            Nguồn AI, Lịch & Prose Linter
          </h2>
          <button
            type="submit"
            disabled={busy || !dbConnected}
            className="inline-flex items-center gap-1.5 rounded bg-accent px-4 py-2 font-medium text-accent-contrast hover:opacity-90 disabled:opacity-50 cursor-pointer"
          >
            <Save className="h-3.5 w-3.5" />
            <span>Lưu cấu hình</span>
          </button>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <div>
            <label className="mb-1 block font-medium text-ink">Nguồn AI mặc định</label>
            <select
              value={provider}
              onChange={(e) => setProvider(e.target.value as FactoryProvider)}
              className="w-full rounded border border-hairline bg-page px-3 py-2 text-ink"
            >
              <option value="gemini">Gemini Key Pool (Cloud)</option>
              <option value="zai-api">Z.ai API (Cloud)</option>
              <option value="zai-web">Z.ai Web (Chrome Local)</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block font-medium text-ink">Chế độ sản xuất</label>
            <select
              value={productionMode}
              onChange={(e) => setProductionMode(e.target.value as FactoryProductionMode)}
              className="w-full rounded border border-hairline bg-page px-3 py-2 text-ink"
            >
              <option value="economy">Tiết kiệm Free Tier (2 lượt)</option>
              <option value="studio-quality">Chất lượng Studio (3–4 lượt)</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block font-medium text-ink">Giờ xuất bản (VN)</label>
            <input
              type="text"
              value={publishTimeLocal}
              onChange={(e) => setPublishTimeLocal(e.target.value)}
              placeholder="20:00"
              className="w-full rounded border border-hairline bg-page px-3 py-2 text-ink"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          <div>
            <label className="mb-1 block font-medium text-ink">Chữ tối thiểu</label>
            <input
              type="number"
              value={minWords}
              onChange={(e) => setMinWords(Number(e.target.value) || 1500)}
              className="w-full rounded border border-hairline bg-page px-2.5 py-1.5 text-ink"
            />
          </div>
          <div>
            <label className="mb-1 block font-medium text-ink">Chữ tối đa</label>
            <input
              type="number"
              value={maxWords}
              onChange={(e) => setMaxWords(Number(e.target.value) || 4000)}
              className="w-full rounded border border-hairline bg-page px-2.5 py-1.5 text-ink"
            />
          </div>
          <div>
            <label className="mb-1 block font-medium text-ink">Dung sai độ dài (%)</label>
            <input
              type="number"
              min={0}
              max={25}
              value={tolerancePct}
              onChange={(e) => setTolerancePct(Math.min(25, Math.max(0, Number(e.target.value) || 0)))}
              className="w-full rounded border border-hairline bg-page px-2.5 py-1.5 text-ink"
            />
          </div>
          <div>
            <label className="mb-1 block font-medium text-ink">Số chương dự kiến</label>
            <input
              type="number"
              min={0}
              value={plannedChapters}
              onChange={(e) => setPlannedChapters(Number(e.target.value) || 0)}
              className="w-full rounded border border-hairline bg-page px-2.5 py-1.5 text-ink"
            />
          </div>
          <div>
            <label className="mb-1 block font-medium text-ink">Cách giờ đăng (0=cố định)</label>
            <input
              type="number"
              min={0}
              value={publishIntervalHours}
              onChange={(e) => setPublishIntervalHours(Number(e.target.value) || 0)}
              className="w-full rounded border border-hairline bg-page px-2.5 py-1.5 text-ink"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block font-medium text-ink">Mẫu chia phân cảnh</label>
            <input
              type="text"
              value={structureTemplate}
              onChange={(e) => setStructureTemplate(e.target.value)}
              className="w-full rounded border border-hairline bg-page px-3 py-1.5 text-ink"
            />
          </div>
          <div>
            <label className="mb-1 block font-medium text-ink">
              Ngữ cảnh chương nguyên văn gần nhất
            </label>
            <select
              value={recentChaptersMode}
              onChange={(e) =>
                setRecentChaptersMode(e.target.value as RecentChaptersContextMode)
              }
              className="w-full rounded border border-hairline bg-page px-3 py-1.5 text-ink"
            >
              <option value="auto">
                Tự động (nếu có Style Pack: chỉ mạch kết ~1.500 chữ; chưa có: giữ 1 chương)
              </option>
              <option value="keep-1">Luôn kèm nguyên văn 1 chương gần nhất</option>
              <option value="keep-2">Luôn kèm nguyên văn 2 chương gần nhất (tốn token)</option>
            </select>
          </div>
        </div>

        <div>
          <label className="mb-1 block font-medium text-ink">Link chat Z.ai Web (nếu dùng Chrome local)</label>
          <input
            type="text"
            value={chatUrl}
            onChange={(e) => setChatUrl(e.target.value)}
            className="w-full rounded border border-hairline bg-page px-3 py-1.5 text-ink"
          />
        </div>

        <div className="flex flex-wrap gap-4 border-t border-hairline pt-3">
          <label className="inline-flex items-center gap-2 text-ink cursor-pointer">
            <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
            <span>Bật cron tự động cho truyện</span>
          </label>
          <label className="inline-flex items-center gap-2 text-ink cursor-pointer">
            <input type="checkbox" checked={autoPublish} onChange={(e) => setAutoPublish(e.target.checked)} />
            <span>Tự động đăng nếu đạt QA (khuyến nghị tắt)</span>
          </label>
          <label className="inline-flex items-center gap-2 text-ink cursor-pointer">
            <input type="checkbox" checked={enableCritic} onChange={(e) => setEnableCritic(e.target.checked)} />
            <span>Tự động chấm AI Critic sau sinh chương</span>
          </label>
          <label className="inline-flex items-center gap-2 text-ink cursor-pointer">
            <input type="checkbox" checked={enableContextCache} onChange={(e) => setEnableContextCache(e.target.checked)} />
            <span>Bật Gemini Context Cache</span>
          </label>
        </div>

        {/* Prose Linter per-novel config */}
        <div className="space-y-3 border-t border-hairline pt-4">
          <h3 className="font-medium text-ink">Cấu hình Prose Linter theo truyện (0 token)</h3>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {LINT_RULE_LABELS.map((rule) => {
              const active = !disabledRules.includes(rule.id);
              return (
                <label key={rule.id} className="inline-flex items-center gap-2 text-muted cursor-pointer">
                  <input
                    type="checkbox"
                    checked={active}
                    onChange={() => toggleLintRule(rule.id)}
                  />
                  <span>{rule.label}</span>
                </label>
              );
            })}
          </div>
          <div>
            <label className="mb-1 block text-muted">
              Danh sách cụm từ/sáo ngữ cấm riêng cho truyện này (mỗi dòng 1 cụm):
            </label>
            <textarea
              rows={3}
              value={customClichesText}
              onChange={(e) => setCustomClichesText(e.target.value)}
              placeholder="bóng tối nuốt chửng&#10;tim đập thình thịch"
              className="w-full rounded border border-hairline bg-page p-2 text-ink"
            />
          </div>
        </div>
      </form>

      <StudioScheduleCard
        novelSlug={novelSlug}
        initialDays={initialScheduleDays}
        dbConnected={dbConnected}
        publishTimeLocal={publishTimeLocal}
      />

      {/* Export Box */}
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-hairline bg-elevated/50 p-4">
        <div>
          <h3 className="font-medium text-ink">Xuất toàn bộ bộ truyện & Story Bible</h3>
          <p className="text-[11px] text-muted">Tải xuống file sao lưu đầy đủ hoặc đọc offline.</p>
        </div>
        <div className="flex gap-2">
          <a
            href={`/api/admin/factory/export?novelSlug=${encodeURIComponent(novelSlug)}&format=md`}
            className="inline-flex items-center gap-1 rounded border border-hairline bg-page px-3 py-1.5 text-ink hover:bg-surface"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Xuất .md</span>
          </a>
          <a
            href={`/api/admin/factory/export?novelSlug=${encodeURIComponent(novelSlug)}&format=json`}
            className="inline-flex items-center gap-1 rounded border border-hairline bg-page px-3 py-1.5 text-ink hover:bg-surface"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Xuất .json</span>
          </a>
        </div>
      </section>
    </div>
  );
}

