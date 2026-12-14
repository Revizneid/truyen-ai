"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  BookText,
  Bot,
  Check,
  Clock,
  Copy,
  Eye,
  History,
  KeyRound,
  ListChecks,
  Play,
  Plus,
  RefreshCw,
  Save,
  Settings2,
  ShieldCheck,
  Sparkles,
  Square,
  Terminal,
  Trash2,
  Wand2,
} from "lucide-react";
import { countVietnameseWords, isCorruptedChapterSummary } from "@/lib/factory";
import { KeyPoolSection } from "@/components/admin/KeyPoolSection";
import {
  ProjectWizardModal,
  StudioPlannerSection,
} from "@/components/admin/StudioPlannerSection";
import type {
  ChapterBlueprint,
  ChapterSummary,
  ContinuityCriticReport,
  DraftRevisionSnapshot,
  FactoryJob,
  FactoryPipeline,
  FactoryProductionMode,
  FactoryProvider,
  Novel,
  NovelStatus,
  StoryBible,
} from "@/types/novel";

interface CloudProvidersInfo {
  geminiConfigured: boolean;
  zaiApiConfigured: boolean;
  geminiModel: string;
  geminiUtilityModel?: string;
  zaiModel: string;
  geminiKeyCount?: number;
  geminiActiveKeyCount?: number;
}

interface FactoryPanelProps {
  novels: Novel[];
  genres?: string[];
  dbConnected: boolean;
  onNotice: (msg: string) => void;
  onNovelCreated?: (novel: Novel) => void;
  onNovelStatusChange?: (slug: string, status: NovelStatus) => void;
}

type FactorySubTab = "jobs" | "planner" | "memory" | "keys" | "settings";

const JOB_STATUS_LABEL: Record<FactoryJob["status"], string> = {
  pending: "Chờ xử lý",
  running: "Đang viết",
  qa_review: "Chờ duyệt QA",
  completed: "Hoàn thành",
  failed: "Lỗi",
};

interface ProviderCardConfig {
  id: FactoryProvider;
  title: string;
  modeLabel: string;
  description: string;
}

const PROVIDER_CARDS: readonly ProviderCardConfig[] = [
  {
    id: "gemini",
    title: "Gemini API",
    modeLabel: "Cloud · Tự động",
    description: "Chạy trực tiếp trên server & cron hằng ngày, không cần mở Chrome.",
  },
  {
    id: "zai-api",
    title: "Z.ai API",
    modeLabel: "Cloud · Tự động",
    description: "Gọi trực tiếp API chính thức của Z.ai từ server.",
  },
  {
    id: "zai-web",
    title: "Z.ai Web",
    modeLabel: "Local · Chrome",
    description: "Điều khiển tab chat.z.ai trên máy cá nhân qua Chrome CDP.",
  },
];

export function FactoryPanel({
  novels,
  genres = [],
  dbConnected,
  onNotice,
  onNovelCreated,
  onNovelStatusChange,
}: FactoryPanelProps) {
  const defaultSlug = useMemo(
    () =>
      novels.find((n) => n.slug === "vox-famiglia")?.slug ??
      novels[0]?.slug ??
      "",
    [novels]
  );

  const [selectedSlug, setSelectedSlug] = useState(defaultSlug);
  const [activeTab, setActiveTab] = useState<FactorySubTab>("jobs");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [switchingProvider, setSwitchingProvider] = useState<FactoryProvider | null>(null);
  const [loadError, setLoadError] = useState("");
  const [actionError, setActionError] = useState("");

  const [bibles, setBibles] = useState<StoryBible[]>([]);
  const [pipelines, setPipelines] = useState<FactoryPipeline[]>([]);
  const [jobs, setJobs] = useState<FactoryJob[]>([]);
  const [summaries, setSummaries] = useState<ChapterSummary[]>([]);
  const [cloudProviders, setCloudProviders] = useState<CloudProvidersInfo | null>(null);
  const [cloudRunning, setCloudRunning] = useState(false);
  const [memorySyncing, setMemorySyncing] = useState(false);
  const [memorySyncProgress, setMemorySyncProgress] = useState("");
  const [contextPreviewLoading, setContextPreviewLoading] = useState(false);
  const [contextPreview, setContextPreview] = useState<{
    targetChapter: number;
    runner: "local" | "cloud";
    promptPreview: string;
    estimatedTokens: number;
    structureGuide: string;
    totalChapters: number;
    cleanSummaryCount: number;
    corruptedChapters: number[];
    missingChapters: number[];
  } | null>(null);
  const [copiedCommand, setCopiedCommand] = useState(false);

  // Pipeline form states for selected novel
  const [enabled, setEnabled] = useState(false);
  const [provider, setProvider] = useState<FactoryProvider>("zai-web");
  const [chatUrl, setChatUrl] = useState(
    "https://chat.z.ai/c/838cfb03-6604-4356-afcf-2cb41f9753b9"
  );
  const [autoPublish, setAutoPublish] = useState(false);
  const [publishIntervalHours, setPublishIntervalHours] = useState(24);
  const [publishTimeLocal, setPublishTimeLocal] = useState("20:00");
  const [minWords, setMinWords] = useState(1500);
  const [maxWords, setMaxWords] = useState(4000);
  const [productionMode, setProductionMode] =
    useState<FactoryProductionMode>("economy");
  const [plannedChapters, setPlannedChapters] = useState(0);
  const [structureTemplate, setStructureTemplate] = useState("");
  const [enableCritic, setEnableCritic] = useState(false);
  const [enableContextCache, setEnableContextCache] = useState(false);
  const [wizardOpen, setWizardOpen] = useState(false);

  // Batch runner states
  const [batchCount, setBatchCount] = useState(3);
  const [batchRunning, setBatchRunning] = useState(false);
  const [batchProgress, setBatchProgress] = useState("");
  const batchStopRef = useRef(false);

  // Story Bible form states
  const [worldRules, setWorldRules] = useState("");
  const [characters, setCharacters] = useState("");
  const [plotOutline, setPlotOutline] = useState("");
  const [styleGuide, setStyleGuide] = useState("");
  const [currentArc, setCurrentArc] = useState("");
  const [loreGlossary, setLoreGlossary] = useState("");
  const [targetWords, setTargetWords] = useState(2500);

  const [enqueueCount, setEnqueueCount] = useState(1);
  const [expandedJobId, setExpandedJobId] = useState<number | null>(null);
  const [draftLoadingId, setDraftLoadingId] = useState<number | null>(null);
  const [draftActionId, setDraftActionId] = useState<number | null>(null);
  const [polishingId, setPolishingId] = useState<number | null>(null);
  const [criticLoadingId, setCriticLoadingId] = useState<number | null>(null);
  const [polishInstruction, setPolishInstruction] = useState("");
  const [draftNote, setDraftNote] = useState("");
  const [draftContext, setDraftContext] = useState<{
    previousEnding: string;
    targetWords: number;
    minWords: number;
    maxWords: number;
    blueprint?: ChapterBlueprint | null;
  } | null>(null);
  const [draftEditor, setDraftEditor] = useState<{
    title: string;
    content: string[];
    summary: string;
    keyEvents: string;
    characterStates: string;
    qaJson: Record<string, unknown>;
  } | null>(null);

  const [sumChapter, setSumChapter] = useState(1);
  const [sumText, setSumText] = useState("");
  const [sumKeyEvents, setSumKeyEvents] = useState("");
  const [sumCharacterStates, setSumCharacterStates] = useState("");

  const [scheduleDays, setScheduleDays] = useState<
    Array<{
      date: string;
      entries: Array<{
        kind: "chapter" | "job";
        novelSlug: string;
        chapterNumber: number;
        title: string;
        publishAt: string;
      }>;
      empty: boolean;
    }>
  >([]);
  const [scheduleLoading, setScheduleLoading] = useState(false);
  const [scheduleUpdating, setScheduleUpdating] = useState(false);
  const [scheduleDraftAt, setScheduleDraftAt] = useState<Record<number, string>>({});

  const syncFormForNovel = (
    slug: string,
    nextPipelines: FactoryPipeline[],
    nextBibles: StoryBible[]
  ) => {
    const p = nextPipelines.find((x) => x.novelSlug === slug);
    setEnabled(p?.enabled ?? false);
    setProvider(p?.provider ?? "zai-web");
    setChatUrl(
      p?.chatUrl ??
        (slug === "vox-famiglia"
          ? "https://chat.z.ai/c/838cfb03-6604-4356-afcf-2cb41f9753b9"
          : "")
    );
    setAutoPublish(p?.autoPublish ?? false);
    setPublishIntervalHours(p?.publishIntervalHours ?? 24);
    setPublishTimeLocal(p?.publishTimeLocal || "20:00");
    setMinWords(p?.minWords ?? 1500);
    setMaxWords(p?.maxWords ?? 4000);
    setProductionMode(p?.productionMode ?? "economy");
    setPlannedChapters(p?.plannedChapters ?? 0);
    setStructureTemplate(p?.structureTemplate ?? "");
    setEnableCritic(Boolean(p?.enableCritic));
    setEnableContextCache(Boolean(p?.enableContextCache));

    const b = nextBibles.find((x) => x.novelSlug === slug);
    setWorldRules(b?.worldRules ?? "");
    setCharacters(b?.characters ?? "");
    setPlotOutline(b?.plotOutline ?? "");
    setStyleGuide(b?.styleGuide ?? "");
    setCurrentArc(b?.currentArc ?? "");
    setLoreGlossary(b?.loreGlossary ?? "");
    setTargetWords(b?.targetWords ?? 2500);
  };

  const loadSchedule = async (slug = selectedSlug) => {
    if (!slug) {
      setScheduleDays([]);
      return;
    }
    setScheduleLoading(true);
    try {
      const res = await fetch(
        `/api/admin/factory/schedule?novelSlug=${encodeURIComponent(slug)}`
      );
      if (!res.ok) {
        setScheduleDays([]);
        return;
      }
      const data = (await res.json()) as { days?: typeof scheduleDays };
      setScheduleDays(data.days ?? []);
    } finally {
      setScheduleLoading(false);
    }
  };

  const loadFactory = async () => {
    setLoading(true);
    setLoadError("");
    try {
      const res = await fetch("/api/admin/factory");
      if (!res.ok) {
        setLoadError("Không thể tải dữ liệu Nhà máy AI.");
        return;
      }
      const data = (await res.json()) as {
        bibles: StoryBible[];
        pipelines: FactoryPipeline[];
        jobs: FactoryJob[];
        summaries: ChapterSummary[];
        cloudProviders?: CloudProvidersInfo;
      };
      const nextBibles = data.bibles ?? [];
      const nextPipelines = data.pipelines ?? [];
      setBibles(nextBibles);
      setPipelines(nextPipelines);
      setJobs(data.jobs ?? []);
      setSummaries(data.summaries ?? []);
      if (data.cloudProviders) setCloudProviders(data.cloudProviders);
      syncFormForNovel(selectedSlug, nextPipelines, nextBibles);
      void loadSchedule(selectedSlug);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let active = true;
    fetch("/api/admin/factory")
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          data: {
            bibles: StoryBible[];
            pipelines: FactoryPipeline[];
            jobs: FactoryJob[];
            summaries: ChapterSummary[];
            cloudProviders?: CloudProvidersInfo;
          } | null
        ) => {
          if (!active || !data) return;
          const nextBibles = data.bibles ?? [];
          const nextPipelines = data.pipelines ?? [];
          setBibles(nextBibles);
          setPipelines(nextPipelines);
          setJobs(data.jobs ?? []);
          setSummaries(data.summaries ?? []);
          if (data.cloudProviders) setCloudProviders(data.cloudProviders);
          syncFormForNovel(selectedSlug, nextPipelines, nextBibles);
          void loadSchedule(selectedSlug);
        }
      )
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const selectedNovel = useMemo(
    () => novels.find((n) => n.slug === selectedSlug) ?? null,
    [novels, selectedSlug]
  );

  const novelJobs = useMemo(
    () => jobs.filter((j) => j.novelSlug === selectedSlug),
    [jobs, selectedSlug]
  );

  const novelSummaries = useMemo(
    () => summaries.filter((s) => s.novelSlug === selectedSlug),
    [summaries, selectedSlug]
  );

  const memoryHealth = useMemo(() => {
    const total = selectedNovel?.chapters.length ?? 0;
    const summaryMap = new Map(novelSummaries.map((s) => [s.chapterNumber, s]));
    let clean = 0;
    let corrupted = 0;
    let missing = 0;
    for (const ch of selectedNovel?.chapters ?? []) {
      const s = summaryMap.get(ch.number);
      if (!s) missing += 1;
      else if (isCorruptedChapterSummary(s.summary)) corrupted += 1;
      else clean += 1;
    }
    return { total, clean, corrupted, missing, needsSync: corrupted + missing };
  }, [selectedNovel, novelSummaries]);

  const qaReviewJobs = useMemo(
    () => novelJobs.filter((j) => j.status === "qa_review"),
    [novelJobs]
  );

  const failedJobs = useMemo(
    () => novelJobs.filter((j) => j.status === "failed"),
    [novelJobs]
  );

  const activeQueueCount = useMemo(
    () =>
      novelJobs.filter((j) =>
        ["pending", "running", "qa_review"].includes(j.status)
      ).length,
    [novelJobs]
  );

  const derivedRunner: "local" | "cloud" =
    provider === "zai-web" ? "local" : "cloud";

  const isSelectedCloudConfigured =
    provider === "gemini"
      ? Boolean(cloudProviders?.geminiConfigured)
      : provider === "zai-api"
        ? Boolean(cloudProviders?.zaiApiConfigured)
        : true;

  const hasAnyCloudConfigured = Boolean(
    cloudProviders?.geminiConfigured || cloudProviders?.zaiApiConfigured
  );

  const savePipelineRequest = async (nextProvider: FactoryProvider) => {
    const res = await fetch("/api/admin/factory/pipeline", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        novelSlug: selectedSlug,
        enabled,
        provider: nextProvider,
        chatUrl,
        autoPublish,
        publishIntervalHours,
        publishTimeLocal,
        minWords,
        maxWords,
        productionMode,
        plannedChapters,
        structureTemplate,
        enableCritic,
        enableContextCache,
        syncPendingRunner: true,
      }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      error?: string;
      updatedPendingJobs?: number;
    };
    if (!res.ok) {
      throw new Error(data.error || "Không thể lưu cấu hình Pipeline.");
    }
    return data;
  };

  const handleSelectProvider = async (nextProvider: FactoryProvider) => {
    if (nextProvider === provider) return;
    setProvider(nextProvider);
    if (!dbConnected || !selectedSlug) return;

    setSwitchingProvider(nextProvider);
    try {
      const data = await savePipelineRequest(nextProvider);
      const label =
        nextProvider === "gemini"
          ? "Gemini API"
          : nextProvider === "zai-api"
            ? "Z.ai API"
            : "Z.ai Web (Chrome)";
      const synced =
        data.updatedPendingJobs && data.updatedPendingJobs > 0
          ? ` và đồng bộ ${data.updatedPendingJobs} job chờ sang ${nextProvider === "zai-web" ? "Local" : "Cloud"}`
          : "";
      onNotice(`Đã chuyển nguồn AI sang ${label}${synced}.`);
      await loadFactory();
    } catch (error) {
      onNotice(error instanceof Error ? error.message : "Không thể chuyển nguồn AI.");
    } finally {
      setSwitchingProvider(null);
    }
  };

  const handleSavePipeline = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dbConnected) {
      onNotice("Cần kết nối PostgreSQL để lưu cấu hình Nhà máy.");
      return;
    }
    setSaving(true);
    try {
      const data = await savePipelineRequest(provider);
      const syncedNote =
        data.updatedPendingJobs && data.updatedPendingJobs > 0
          ? ` (đã đồng bộ ${data.updatedPendingJobs} job chờ)`
          : "";
      onNotice(`Đã lưu cấu hình & lịch đăng${syncedNote}.`);
      await loadFactory();
    } catch (error) {
      onNotice(error instanceof Error ? error.message : "Không thể lưu Pipeline.");
    } finally {
      setSaving(false);
    }
  };

  const handleSaveBible = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dbConnected) {
      onNotice("Cần kết nối PostgreSQL để lưu Story Bible.");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/admin/factory/bible", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          novelSlug: selectedSlug,
          worldRules,
          characters,
          plotOutline,
          styleGuide,
          currentArc,
          loreGlossary,
          targetWords,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (res.ok) {
        onNotice("Đã lưu Story Bible.");
        await loadFactory();
      } else {
        onNotice(data.error || "Không thể lưu Story Bible.");
      }
    } finally {
      setSaving(false);
    }
  };

  const handleEnqueueJobs = async () => {
    if (!dbConnected) {
      onNotice("Cần kết nối PostgreSQL để tạo hàng đợi.");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/admin/factory/jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          novelSlug: selectedSlug,
          count: enqueueCount,
          runner: derivedRunner,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        jobs?: FactoryJob[];
        error?: string;
      };
      if (res.ok && data.jobs) {
        onNotice(
          `Đã thêm ${data.jobs.length} lệnh sản xuất (${derivedRunner === "cloud" ? "Cloud" : "Local Chrome"}) vào hàng đợi.`
        );
        setActiveTab("jobs");
        await loadFactory();
      } else {
        onNotice(data.error || "Không thể tạo hàng đợi.");
      }
    } finally {
      setSaving(false);
    }
  };

  const handleRunCloudNow = async () => {
    if (!dbConnected || !selectedSlug) {
      onNotice("Cần kết nối PostgreSQL và chọn truyện để chạy Cloud AI.");
      return;
    }
    if (provider === "zai-web") {
      onNotice("Hãy chọn Gemini API hoặc Z.ai API ở thẻ Nguồn AI trước khi chạy Cloud.");
      return;
    }
    setActionError("");
    setCloudRunning(true);
    try {
      const res = await fetch("/api/admin/factory/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          novelSlug: selectedSlug,
          provider,
          autoEnqueue: true,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        targetChapter?: number;
        status?: string;
        qaScore?: number;
        providerUsed?: string;
        modelUsed?: string;
        keyUsed?: string;
      };
      if (!res.ok || !data.ok) {
        const errMsg = data.error || `Không thể chạy Cloud AI (HTTP ${res.status}).`;
        setActionError(errMsg);
        onNotice(errMsg);
        await loadFactory();
        return;
      }
      setActiveTab("jobs");
      await loadFactory();
      const metaParts = [data.modelUsed, data.keyUsed].filter(Boolean).join(" · ");
      const modelLabel = metaParts ? ` (${metaParts})` : "";
      onNotice(
        `Đã tạo Chương ${data.targetChapter} bằng ${data.providerUsed === "gemini" ? "Gemini API" : "Z.ai API"}${modelLabel}: ${data.status === "qa_review" ? "Chờ duyệt QA" : "Hoàn thành"} (QA ${data.qaScore ?? "-"}/100).`
      );
    } finally {
      setCloudRunning(false);
    }
  };

  const handleRunBatchCloud = async () => {
    if (!dbConnected || !selectedSlug) {
      onNotice("Cần kết nối PostgreSQL và chọn truyện để chạy Batch.");
      return;
    }
    if (provider === "zai-web") {
      onNotice("Hãy chọn Gemini API hoặc Z.ai API để chạy Batch Cloud.");
      return;
    }

    const total = Math.max(1, Math.min(10, Math.floor(batchCount) || 1));
    batchStopRef.current = false;
    setActionError("");
    setBatchRunning(true);
    setCloudRunning(true);
    const createdChapters: number[] = [];

    try {
      for (let step = 1; step <= total; step++) {
        if (batchStopRef.current) {
          setBatchProgress(`Đã dừng chủ động sau ${createdChapters.length}/${total} chương.`);
          break;
        }
        setBatchProgress(`Đang viết chương ${step}/${total}...`);
        const res = await fetch("/api/admin/factory/run", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            novelSlug: selectedSlug,
            provider,
            autoEnqueue: true,
          }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          error?: string;
          targetChapter?: number;
          status?: string;
          qaScore?: number;
          modelUsed?: string;
          keyUsed?: string;
        };

        if (!res.ok || !data.ok) {
          const errMsg = data.error || `Lỗi chạy Batch (HTTP ${res.status}).`;
          setActionError(errMsg);
          setBatchProgress(`Dừng ở bước ${step}/${total}: ${errMsg}`);
          onNotice(errMsg);
          await loadFactory();
          return;
        }

        if (typeof data.targetChapter === "number") {
          createdChapters.push(data.targetChapter);
        }

        if (data.status === "qa_review") {
          await loadFactory();
          const msg = `Đã tạo Chương ${data.targetChapter} (Chờ duyệt QA · ${data.qaScore ?? "-"}/100). Batch dừng ở ${step}/${total} để bạn duyệt trước khi viết chương kế.`;
          setBatchProgress(msg);
          onNotice(msg);
          return;
        }

        setBatchProgress(
          `Xong ${step}/${total}: Chương ${data.targetChapter} (${data.keyUsed || data.modelUsed || "OK"})`
        );
      }

      setActiveTab("jobs");
      await loadFactory();
      if (createdChapters.length > 0) {
        onNotice(
          `Hoàn tất Batch ${createdChapters.length} chương: ${createdChapters.join(", ")}.`
        );
      }
    } finally {
      setBatchRunning(false);
      setCloudRunning(false);
    }
  };

  const handleSyncMemoryWithCloud = async (syncAll = true) => {
    if (!dbConnected || !selectedSlug) {
      onNotice("Cần kết nối PostgreSQL để đồng bộ trí nhớ AI.");
      return;
    }
    setMemorySyncing(true);
    setMemorySyncProgress("Đang khởi tạo đồng bộ...");
    try {
      const targetProvider =
        provider === "gemini" || provider === "zai-api" ? provider : undefined;
      const maxBatches = syncAll ? 12 : 1;
      const allProcessed: number[] = [];
      let providerUsed = "";
      let modelUsed = "";
      let keyUsed = "";
      let bibleUpdated = false;
      let lastRemaining = 0;

      for (let step = 0; step < maxBatches; step++) {
        const res = await fetch("/api/admin/factory/sync-memory", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            novelSlug: selectedSlug,
            provider: targetProvider,
            maxMissingChapters: 3,
            // Only synthesize Master Story Bible after the final batch (or single-batch mode).
            syncBible: !syncAll || step === maxBatches - 1,
          }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          error?: string;
          providerUsed?: string;
          modelUsed?: string;
          keyUsed?: string;
          processedChapters?: number[];
          bibleUpdated?: boolean;
          cleanSummaryCount?: number;
          totalChapters?: number;
          remainingCount?: number;
        };
        if (!res.ok || !data.ok) {
          onNotice(data.error || "Không thể đồng bộ trí nhớ bằng Cloud AI.");
          return;
        }
        providerUsed = data.providerUsed || providerUsed;
        modelUsed = data.modelUsed || modelUsed;
        keyUsed = data.keyUsed || keyUsed;
        if (data.processedChapters?.length) {
          allProcessed.push(...data.processedChapters);
        }
        bibleUpdated = bibleUpdated || Boolean(data.bibleUpdated);
        lastRemaining = data.remainingCount ?? 0;

        setMemorySyncProgress(
          `Đã xong ${data.cleanSummaryCount ?? allProcessed.length}/${data.totalChapters ?? memoryHealth.total} chương...`
        );

        if (lastRemaining === 0) {
          if (syncAll && !bibleUpdated) {
            setMemorySyncProgress("Đang tổng hợp Master Story Bible toàn bộ truyện...");
            const bibleRes = await fetch("/api/admin/factory/sync-memory", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                novelSlug: selectedSlug,
                provider: targetProvider,
                maxMissingChapters: 1,
                syncBible: true,
              }),
            });
            const bibleData = (await bibleRes.json().catch(() => ({}))) as {
              bibleUpdated?: boolean;
            };
            bibleUpdated = Boolean(bibleData.bibleUpdated);
          }
          break;
        }
      }

      await loadFactory();
      const chNote =
        allProcessed.length > 0
          ? `tóm tắt Chương ${allProcessed.join(", ")}`
          : "trí nhớ các chương đã đầy đủ";
      const remNote = lastRemaining > 0 ? ` (còn ${lastRemaining} chương)` : "";
      const metaParts = [modelUsed, keyUsed].filter(Boolean).join(" · ");
      const modelLabel = metaParts ? ` (${metaParts})` : "";
      onNotice(
        `Đã đồng bộ bằng ${providerUsed === "gemini" ? "Gemini" : "Z.ai API"}${modelLabel}: ${chNote}${bibleUpdated ? " + cập nhật Master Story Bible" : ""}${remNote}.`
      );
    } finally {
      setMemorySyncing(false);
      setMemorySyncProgress("");
    }
  };

  const handleLoadContextPreview = async () => {
    if (!dbConnected || !selectedSlug) return;
    setContextPreviewLoading(true);
    try {
      const res = await fetch(
        `/api/admin/factory/context-preview?novelSlug=${encodeURIComponent(selectedSlug)}&runner=${derivedRunner}`
      );
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        targetChapter?: number;
        runner?: "local" | "cloud";
        promptPreview?: string;
        estimatedTokens?: number;
        structureGuide?: string;
        totalChapters?: number;
        cleanSummaryCount?: number;
        corruptedChapters?: number[];
        missingChapters?: number[];
      };
      if (!res.ok || !data.ok || !data.promptPreview) {
        onNotice(data.error || "Không thể tạo bản xem trước ngữ cảnh.");
        return;
      }
      setContextPreview({
        targetChapter: data.targetChapter ?? 1,
        runner: data.runner ?? derivedRunner,
        promptPreview: data.promptPreview,
        estimatedTokens: data.estimatedTokens ?? 0,
        structureGuide: data.structureGuide ?? "",
        totalChapters: data.totalChapters ?? 0,
        cleanSummaryCount: data.cleanSummaryCount ?? 0,
        corruptedChapters: data.corruptedChapters ?? [],
        missingChapters: data.missingChapters ?? [],
      });
    } finally {
      setContextPreviewLoading(false);
    }
  };

  const handleSwitchJobRunner = async (id: number, runner: "local" | "cloud") => {
    setSaving(true);
    try {
      const res = await fetch("/api/admin/factory/jobs", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, runner }),
      });
      if (res.ok) {
        await loadFactory();
        onNotice(
          `Đã chuyển Job #${id} sang runner ${runner === "cloud" ? "Cloud" : "Local"}.`
        );
      } else {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        onNotice(data.error || "Không thể đổi runner cho job.");
      }
    } finally {
      setSaving(false);
    }
  };

  const handleRetryJob = async (id: number) => {
    await fetch("/api/admin/factory/jobs", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, status: "pending", errorLog: null }),
    });
    await loadFactory();
    onNotice(`Đã đưa Job #${id} về trạng thái Chờ xử lý.`);
  };

  const handleDeleteJob = async (id: number) => {
    await fetch("/api/admin/factory/jobs", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    });
    await loadFactory();
  };

  const handleAddSummary = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sumText.trim() || !dbConnected) return;
    setSaving(true);
    try {
      const res = await fetch("/api/admin/factory/summaries", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          novelSlug: selectedSlug,
          chapterNumber: sumChapter,
          summary: sumText.trim(),
          keyEvents: sumKeyEvents.trim(),
          characterStates: sumCharacterStates.trim(),
        }),
      });
      if (res.ok) {
        setSumText("");
        setSumKeyEvents("");
        setSumCharacterStates("");
        onNotice(`Đã lưu tóm tắt Chương ${sumChapter}.`);
        await loadFactory();
      }
    } finally {
      setSaving(false);
    }
  };

  const handleReleaseRunningJob = async (id: number) => {
    setSaving(true);
    try {
      const res = await fetch("/api/admin/factory/jobs", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id,
          status: "pending",
          errorLog: "Admin trả job về hàng đợi.",
        }),
      });
      if (res.ok) {
        await loadFactory();
        onNotice(`Đã trả Job #${id} về hàng đợi.`);
      } else {
        onNotice("Không thể trả job về hàng đợi.");
      }
    } finally {
      setSaving(false);
    }
  };

  const openDraftEditor = async (job: FactoryJob) => {
    setExpandedJobId(job.id);
    setDraftEditor(null);
    setDraftContext(null);
    setPolishInstruction("");
    setDraftNote("");
    if (job.status !== "qa_review") return;

    setDraftLoadingId(job.id);
    try {
      const res = await fetch(`/api/admin/factory/jobs/${job.id}/draft`);
      if (!res.ok) {
        onNotice("Không thể tải bản nháp QA.");
        return;
      }
      const data = (await res.json()) as {
        draft?: {
          title: string;
          content: string[];
          summary: string;
          qaJson: unknown;
        };
        context?: {
          previousEnding: string;
          targetWords: number;
          minWords: number;
          maxWords: number;
          blueprint?: ChapterBlueprint | null;
        };
      };
      if (data.context) {
        setDraftContext(data.context);
      }
      if (data.draft) {
        const qaObj =
          data.draft.qaJson && typeof data.draft.qaJson === "object"
            ? (data.draft.qaJson as Record<string, unknown>)
            : {};
        setDraftEditor({
          title: data.draft.title,
          content: data.draft.content,
          summary: data.draft.summary,
          keyEvents: typeof qaObj.keyEvents === "string" ? qaObj.keyEvents : "",
          characterStates:
            typeof qaObj.characterStates === "string"
              ? qaObj.characterStates
              : "",
          qaJson: qaObj,
        });
      }
    } finally {
      setDraftLoadingId(null);
    }
  };

  const handleToggleDraft = async (job: FactoryJob) => {
    if (expandedJobId === job.id) {
      setExpandedJobId(null);
      setDraftEditor(null);
      setDraftContext(null);
      setPolishInstruction("");
      setDraftNote("");
      return;
    }
    await openDraftEditor(job);
  };

  const handlePolishDraft = async (jobId: number) => {
    const instruction = polishInstruction.trim();
    if (!instruction) {
      onNotice("Hãy nhập chỉ dẫn biên tập để AI sửa bản nháp.");
      return;
    }
    setPolishingId(jobId);
    try {
      const res = await fetch(`/api/admin/factory/jobs/${jobId}/polish`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          instruction,
          currentTitle: draftEditor?.title,
          currentContent: draftEditor?.content,
          provider: provider === "zai-api" ? "zai-api" : "gemini",
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        qaScore?: number;
        keyUsed?: string;
        modelUsed?: string;
        draft?: {
          title: string;
          content: string[];
          summary: string;
          qaJson: Record<string, unknown>;
        };
      };
      if (!res.ok || !data.draft) {
        onNotice(data.error || "Không thể biên tập lại bằng AI.");
        return;
      }
      const qaObj = data.draft.qaJson || {};
      setDraftEditor({
        title: data.draft.title,
        content: data.draft.content,
        summary: data.draft.summary,
        keyEvents: typeof qaObj.keyEvents === "string" ? qaObj.keyEvents : "",
        characterStates:
          typeof qaObj.characterStates === "string" ? qaObj.characterStates : "",
        qaJson: qaObj,
      });
      setPolishInstruction("");
      await loadFactory();
      const meta = [data.modelUsed, data.keyUsed].filter(Boolean).join(" · ");
      onNotice(
        `Đã biên tập xong bản nháp (QA ${data.qaScore ?? "-"}/100${meta ? ` · ${meta}` : ""}). Bản cũ đã lưu trong Lịch sử.`
      );
    } finally {
      setPolishingId(null);
    }
  };

  const handleDraftAction = async (
    jobId: number,
    action: "approve" | "rewrite" | "reject",
    publishNow = false
  ) => {
    setDraftActionId(jobId);
    try {
      const body: Record<string, unknown> = {
        action,
        note: draftNote.trim() || undefined,
      };
      if (action === "approve" && draftEditor) {
        body.title = draftEditor.title;
        body.content = draftEditor.content;
        body.summary = draftEditor.summary;
        body.keyEvents = draftEditor.keyEvents;
        body.characterStates = draftEditor.characterStates;
        body.publishNow = publishNow;
      }

      const res = await fetch(`/api/admin/factory/jobs/${jobId}/draft`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        onNotice(data.error || "Không thể thực hiện hành động QA.");
        return;
      }

      setExpandedJobId(null);
      setDraftEditor(null);
      setDraftContext(null);
      setPolishInstruction("");
      setDraftNote("");
      await loadFactory();
      onNotice(
        action === "approve"
          ? publishNow
            ? "Đã duyệt và đăng công khai ngay."
            : "Đã duyệt và lưu/hẹn giờ chương."
          : action === "rewrite"
            ? "Đã trả bản nháp về hàng đợi để viết lại."
            : "Đã từ chối bản nháp."
      );
    } finally {
      setDraftActionId(null);
    }
  };

  const draftLiveWordCount = useMemo(
    () => countVietnameseWords(draftEditor?.content.join("\n\n") ?? ""),
    [draftEditor]
  );

  const handleRunCritic = async (jobId: number) => {
    setCriticLoadingId(jobId);
    try {
      const res = await fetch(`/api/admin/factory/jobs/${jobId}/critic`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider: provider === "zai-api" ? "zai-api" : "gemini",
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        report?: ContinuityCriticReport;
        qaJson?: Record<string, unknown>;
        modelUsed?: string;
        keyUsed?: string;
      };
      if (!res.ok || !data.report) {
        onNotice(data.error || "Không thể chạy Continuity Critic.");
        return;
      }
      if (draftEditor && data.qaJson) {
        setDraftEditor({ ...draftEditor, qaJson: data.qaJson });
      }
      await loadFactory();
      const meta = [data.modelUsed, data.keyUsed].filter(Boolean).join(" · ");
      onNotice(
        `AI Critic chấm ${data.report.overallScore}/100 (${data.report.verdict === "pass" ? "Đạt nhất quán" : "Cần sửa"}${meta ? ` · ${meta}` : ""}).`
      );
    } finally {
      setCriticLoadingId(null);
    }
  };

  const handleUpdateSchedule = async (
    chapterNumber: number,
    publishAt: string
  ) => {
    setScheduleUpdating(true);
    try {
      const res = await fetch("/api/admin/factory/schedule", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          novelSlug: selectedSlug,
          chapterNumber,
          publishAt,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        onNotice(data.error || "Không thể đổi giờ xuất bản.");
        return;
      }
      onNotice(`Đã đổi giờ xuất bản Chương ${chapterNumber}.`);
      await loadSchedule(selectedSlug);
    } finally {
      setScheduleUpdating(false);
    }
  };

  function toVietnamDateTimeInput(value: string): string {
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return "";
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Ho_Chi_Minh",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(date);
    const get = (type: Intl.DateTimeFormatPartTypes) =>
      parts.find((part) => part.type === type)?.value ?? "";
    return `${get("year")}-${get("month")}-${get("day")}T${get("hour")}:${get("minute")}`;
  }

  const copyWatchCommand = async () => {
    const cmd = `npm run auto:zai -- --watch --once --slug ${selectedSlug}`;
    try {
      await navigator.clipboard.writeText(cmd);
      setCopiedCommand(true);
      onNotice("Đã sao chép lệnh chạy worker Z.ai Web.");
      setTimeout(() => setCopiedCommand(false), 2000);
    } catch {
      onNotice(`Chạy lệnh: ${cmd}`);
    }
  };

  if (loadError) {
    return (
      <div className="py-14 text-center">
        <p className="text-xs text-muted">{loadError}</p>
        <button
          type="button"
          onClick={loadFactory}
          className="mt-3 rounded border border-hairline px-3 py-1.5 text-xs text-ink hover:bg-surface cursor-pointer"
        >
          Thử lại
        </button>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="py-14 text-center text-xs text-muted">
        Đang tải dữ liệu Nhà máy AI...
      </div>
    );
  }

  const latestChapterNumber = selectedNovel?.chapters.length
    ? Math.max(...selectedNovel.chapters.map((c) => c.number))
    : 0;

  return (
    <div className="space-y-6 text-xs">
      {/* 1. Novel Header + Unified Quick Actions */}
      <section className="space-y-4 rounded-lg border border-hairline bg-elevated/70 p-4 sm:p-5">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div className="flex flex-wrap items-center gap-3">
            <Bot className="h-4 w-4 text-ink" />
            <label htmlFor="factory-novel" className="font-medium text-ink">
              Truyện đang vận hành:
            </label>
            <select
              id="factory-novel"
              value={selectedSlug}
              onChange={(e) => {
                const nextSlug = e.target.value;
                setSelectedSlug(nextSlug);
                setExpandedJobId(null);
                setDraftEditor(null);
                setContextPreview(null);
                setActionError("");
                syncFormForNovel(nextSlug, pipelines, bibles);
                void loadSchedule(nextSlug);
              }}
              className="rounded-md border border-hairline bg-page px-3 py-1.5 text-sm font-serif font-medium text-ink focus:border-ink focus:outline-none"
            >
              {novels.map((n) => (
                <option key={n.slug} value={n.slug}>
                  {n.title} ({n.chapters.length} ch.)
                </option>
              ))}
            </select>
            <span className="rounded border border-hairline bg-page px-2 py-0.5 font-mono text-[11px] text-muted">
              Chương mới nhất: {latestChapterNumber} · Trí nhớ sạch: {memoryHealth.clean}/{memoryHealth.total}
              {memoryHealth.corrupted > 0 ? ` (${memoryHealth.corrupted} lỗi)` : ""}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 self-start">
            <button
              type="button"
              disabled={!dbConnected}
              onClick={() => setWizardOpen(true)}
              className="inline-flex items-center gap-1 rounded bg-ink px-3 py-1.5 font-medium text-page hover:opacity-90 disabled:opacity-50 cursor-pointer"
            >
              <Plus className="h-3 w-3" />
              <span>Tạo Truyện Studio Mới</span>
            </button>
            <button
              type="button"
              onClick={loadFactory}
              className="inline-flex items-center gap-1 rounded border border-hairline bg-page px-2.5 py-1.5 text-muted hover:text-ink cursor-pointer"
            >
              <RefreshCw className="h-3 w-3" />
              <span>Làm mới</span>
            </button>
          </div>
        </div>

        {/* 2. Clear 3-card AI Source Switcher */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="font-medium text-ink">
              Bước 1 · Chọn nguồn AI cho truyện này
            </span>
            <span className="text-[11px] text-muted">
              Cloud AI nạp đủ Story Bible + Timeline 1→N + nguyên văn 2 chương cuối
            </span>
          </div>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            {PROVIDER_CARDS.map((card) => {
              const selected = provider === card.id;
              const isConfigured =
                card.id === "gemini"
                  ? Boolean(cloudProviders?.geminiConfigured)
                  : card.id === "zai-api"
                    ? Boolean(cloudProviders?.zaiApiConfigured)
                    : true;
              const statusBadge =
                card.id === "gemini"
                  ? cloudProviders?.geminiConfigured
                    ? `Sẵn sàng (${cloudProviders.geminiModel}${cloudProviders.geminiActiveKeyCount ? ` · ${cloudProviders.geminiActiveKeyCount} key` : ""})`
                    : "Chưa có Gemini API key"
                  : card.id === "zai-api"
                    ? cloudProviders?.zaiApiConfigured
                      ? `Sẵn sàng (${cloudProviders.zaiModel})`
                      : "Chưa có ZAI_API_KEY"
                    : "Dùng Chrome máy cá nhân";

              return (
                <button
                  key={card.id}
                  type="button"
                  disabled={switchingProvider !== null}
                  onClick={() => void handleSelectProvider(card.id)}
                  className={`flex flex-col items-start gap-1.5 rounded-lg border p-3 text-left transition cursor-pointer ${
                    selected
                      ? "border-ink bg-page ring-1 ring-ink/20"
                      : "border-hairline bg-surface/50 hover:bg-page"
                  } disabled:opacity-60`}
                >
                  <div className="flex w-full items-center justify-between gap-2">
                    <span className="font-serif text-sm font-semibold text-ink">
                      {card.title}
                    </span>
                    <span
                      className={`rounded px-1.5 py-0.5 font-mono text-[10px] ${
                        selected
                          ? "bg-accent text-accent-contrast"
                          : "border border-hairline text-muted"
                      }`}
                    >
                      {switchingProvider === card.id
                        ? "Đang chuyển..."
                        : selected
                          ? "Đang dùng"
                          : card.modeLabel}
                    </span>
                  </div>
                  <p className="text-[11px] leading-relaxed text-muted">
                    {card.description}
                  </p>
                  <span
                    className={`mt-auto pt-1 font-mono text-[10px] ${
                      isConfigured ? "text-ink" : "text-amber-700 dark:text-amber-400"
                    }`}
                  >
                    {statusBadge}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* 3. Contextual Action Bar based on Selected AI Source */}
        <div className="flex flex-col justify-between gap-3 rounded-md border border-hairline bg-page p-3 sm:flex-row sm:items-center">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium text-ink">Bước 2 · Sản xuất:</span>
            {provider !== "zai-web" ? (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={
                    cloudRunning ||
                    saving ||
                    !selectedSlug ||
                    !isSelectedCloudConfigured ||
                    qaReviewJobs.length > 0
                  }
                  onClick={handleRunCloudNow}
                  className="inline-flex items-center gap-1.5 rounded-md bg-accent px-4 py-2 font-medium text-accent-contrast hover:opacity-85 disabled:opacity-50 cursor-pointer"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>
                    {cloudRunning && !batchRunning
                      ? "Đang viết chương trên Cloud..."
                      : provider === "gemini"
                        ? "Viết ngay 1 chương bằng Gemini"
                        : "Viết ngay 1 chương bằng Z.ai API"}
                  </span>
                </button>
                <div className="flex items-center gap-1 rounded-md border border-hairline bg-surface px-2 py-1">
                  <span className="text-[11px] text-muted">Batch:</span>
                  <input
                    type="number"
                    min={1}
                    max={10}
                    value={batchCount}
                    onChange={(e) => setBatchCount(Number(e.target.value))}
                    disabled={batchRunning}
                    className="w-11 rounded border border-hairline bg-page px-1 py-0.5 text-center font-mono text-[11px] text-ink"
                    aria-label="Số chương chạy Batch"
                  />
                  {!batchRunning ? (
                    <button
                      type="button"
                      disabled={
                        cloudRunning ||
                        saving ||
                        !selectedSlug ||
                        !isSelectedCloudConfigured ||
                        qaReviewJobs.length > 0
                      }
                      onClick={handleRunBatchCloud}
                      className="inline-flex items-center gap-1 rounded bg-ink px-2.5 py-1 text-[11px] font-medium text-page hover:opacity-90 disabled:opacity-50 cursor-pointer"
                      title={
                        autoPublish
                          ? "Chạy nối tiếp từng chương và tự động xuất bản nếu đạt QA"
                          : "Chạy nối tiếp từng chương (dừng khi có bản nháp chờ duyệt QA)"
                      }
                    >
                      <Play className="h-3 w-3" />
                      <span>Chạy Batch</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        batchStopRef.current = true;
                        setBatchProgress("Đang yêu cầu dừng sau chương hiện tại...");
                      }}
                      className="inline-flex items-center gap-1 rounded bg-red-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-red-700 cursor-pointer"
                    >
                      <Square className="h-2.5 w-2.5 fill-current" />
                      <span>Dừng</span>
                    </button>
                  )}
                </div>
                {batchProgress && (
                  <span className="font-mono text-[11px] text-muted">
                    {batchProgress}
                  </span>
                )}
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <code className="rounded border border-hairline bg-surface px-2.5 py-1.5 font-mono text-[11px] text-ink">
                  npm run auto:zai -- --watch --once --slug {selectedSlug}
                </code>
                <button
                  type="button"
                  onClick={copyWatchCommand}
                  className="inline-flex items-center gap-1 rounded border border-hairline px-2.5 py-1.5 text-[11px] text-ink hover:bg-surface cursor-pointer"
                >
                  {copiedCommand ? (
                    <Check className="h-3 w-3" />
                  ) : (
                    <Copy className="h-3 w-3" />
                  )}
                  <span>{copiedCommand ? "Đã chép" : "Chép lệnh"}</span>
                </button>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] text-muted">
              hoặc xếp hàng đợi ({derivedRunner === "cloud" ? "Cloud" : "Chrome Local"}):
            </span>
            <input
              type="number"
              min={1}
              max={20}
              value={enqueueCount}
              onChange={(e) => setEnqueueCount(Number(e.target.value))}
              className="w-14 rounded-md border border-hairline bg-surface px-2 py-1.5 text-center font-mono text-ink"
              aria-label="Số chương cần tạo"
            />
            <button
              type="button"
              disabled={saving || !selectedSlug}
              onClick={handleEnqueueJobs}
              className="inline-flex items-center gap-1.5 rounded-md border border-hairline bg-surface px-3 py-1.5 font-medium text-ink hover:bg-elevated disabled:opacity-50 cursor-pointer"
            >
              <Play className="h-3.5 w-3.5" />
              <span>Đặt hàng {enqueueCount} chương</span>
            </button>
          </div>
        </div>

        {/* Inline Action Error Banner */}
        {actionError && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-red-500/40 bg-red-500/10 px-3.5 py-2.5 text-ink">
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
              <span>{actionError}</span>
            </div>
            <button
              type="button"
              onClick={() => setActionError("")}
              className="rounded border border-hairline px-2 py-0.5 text-[10px] text-muted hover:text-ink cursor-pointer"
            >
              Đóng
            </button>
          </div>
        )}

        {/* Guided Banners (QA Review Blocker + Failed Job Hint + Memory Sync Nudge) */}
        {failedJobs.length > 0 && qaReviewJobs.length === 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-ink">
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
              <span>
                Job #{failedJobs[0].id} (Chương {failedJobs[0].targetChapter}) đang ở trạng thái{" "}
                <strong>Lỗi / Từ chối</strong>. Bấm <strong>Viết ngay</strong> sẽ tự động chạy lại
                chương này.
              </span>
            </div>
            {provider !== "zai-web" && isSelectedCloudConfigured && (
              <button
                type="button"
                disabled={cloudRunning}
                onClick={handleRunCloudNow}
                className="rounded bg-ink px-3 py-1.5 text-[11px] font-medium text-page hover:opacity-90 disabled:opacity-50 cursor-pointer"
              >
                Viết lại Chương {failedJobs[0].targetChapter} ngay
              </button>
            )}
          </div>
        )}

        {qaReviewJobs.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-ink">
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
              <span>
                Đang có{" "}
                <strong>
                  {qaReviewJobs.length} bản nháp chờ duyệt QA (Chương{" "}
                  {qaReviewJobs.map((j) => j.targetChapter).join(", ")})
                </strong>
                . Duyệt hoặc xử lý bản nháp trước khi tạo chương kế tiếp.
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                setActiveTab("jobs");
                void openDraftEditor(qaReviewJobs[0]);
              }}
              className="rounded bg-ink px-3 py-1.5 text-[11px] font-medium text-page hover:opacity-90 cursor-pointer"
            >
              Mở duyệt Chương {qaReviewJobs[0].targetChapter}
            </button>
          </div>
        )}

        {provider !== "zai-web" &&
          latestChapterNumber > 0 &&
          memoryHealth.needsSync > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-hairline bg-surface px-3.5 py-2.5">
              <div className="text-muted">
                Trí nhớ sạch hiện đạt{" "}
                <strong className="text-ink">
                  {memoryHealth.clean}/{memoryHealth.total} chương
                </strong>
                {memoryHealth.corrupted > 0 && (
                  <span className="text-amber-700 dark:text-amber-400">
                    {" "}
                    (có {memoryHealth.corrupted} tóm tắt lỗi cần làm sạch)
                  </span>
                )}
                . Đồng bộ toàn bộ để {provider === "gemini" ? "Gemini" : "Z.ai API"} nắm đủ mạch
                truyện từ Chương 1.
              </div>
              <button
                type="button"
                disabled={memorySyncing || !hasAnyCloudConfigured}
                onClick={() => void handleSyncMemoryWithCloud(true)}
                className="inline-flex items-center gap-1.5 rounded border border-ink bg-page px-3 py-1.5 font-medium text-ink hover:bg-elevated disabled:opacity-50 cursor-pointer"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>
                  {memorySyncing
                    ? memorySyncProgress || "Đang đồng bộ..."
                    : "Đồng bộ toàn bộ (1 → mới nhất)"}
                </span>
              </button>
            </div>
          )}
      </section>

      {/* Sub-tabs */}
      <nav className="flex flex-wrap gap-2 border-b border-hairline pb-2.5">
        <button
          type="button"
          onClick={() => setActiveTab("jobs")}
          className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 font-medium cursor-pointer ${
            activeTab === "jobs"
              ? "bg-accent text-accent-contrast"
              : "border border-hairline bg-page text-muted hover:text-ink"
          }`}
        >
          <Terminal className="h-3.5 w-3.5" />
          <span>Hàng đợi & Duyệt QA</span>
          <span className="rounded bg-black/15 px-1.5 py-0.2 font-mono text-[10px]">
            {activeQueueCount}/{novelJobs.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("planner")}
          className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 font-medium cursor-pointer ${
            activeTab === "planner"
              ? "bg-accent text-accent-contrast"
              : "border border-hairline bg-page text-muted hover:text-ink"
          }`}
        >
          <ListChecks className="h-3.5 w-3.5" />
          <span>Arc & Beat Sheet</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("memory")}
          className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 font-medium cursor-pointer ${
            activeTab === "memory"
              ? "bg-accent text-accent-contrast"
              : "border border-hairline bg-page text-muted hover:text-ink"
          }`}
        >
          <BookText className="h-3.5 w-3.5" />
          <span>Story Bible & Trí nhớ</span>
          <span className="rounded bg-black/15 px-1.5 py-0.2 font-mono text-[10px]">
            {novelSummaries.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("keys")}
          className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 font-medium cursor-pointer ${
            activeTab === "keys"
              ? "bg-accent text-accent-contrast"
              : "border border-hairline bg-page text-muted hover:text-ink"
          }`}
        >
          <KeyRound className="h-3.5 w-3.5" />
          <span>API Keys & Quota</span>
          {cloudProviders?.geminiKeyCount !== undefined && (
            <span className="rounded bg-black/15 px-1.5 py-0.2 font-mono text-[10px]">
              {cloudProviders.geminiActiveKeyCount ?? 0}/{cloudProviders.geminiKeyCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("settings")}
          className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 font-medium cursor-pointer ${
            activeTab === "settings"
              ? "bg-accent text-accent-contrast"
              : "border border-hairline bg-page text-muted hover:text-ink"
          }`}
        >
          <Settings2 className="h-3.5 w-3.5" />
          <span>Cài đặt & Lịch đăng</span>
        </button>
      </nav>

      {/* TAB 1: JOB QUEUE & QA REVIEW */}
      {activeTab === "jobs" && (
        <section className="rounded-lg border border-hairline bg-elevated/50 p-5">
          <div className="mb-4 flex items-center justify-between">
            <h3 className="font-serif text-base font-semibold text-ink">
              Hàng đợi sản xuất ({novelJobs.length})
            </h3>
            <span className="text-[11px] text-muted">
              Nguồn hiện tại: {provider === "gemini" ? "Gemini API (Cloud)" : provider === "zai-api" ? "Z.ai API (Cloud)" : "Z.ai Web (Local)"}
            </span>
          </div>

          {novelJobs.length === 0 ? (
            <p className="py-8 text-center text-muted">
              Chưa có lệnh sản xuất nào. Dùng nút <strong>Viết ngay</strong> hoặc{" "}
              <strong>Đặt hàng</strong> ở trên để bắt đầu.
            </p>
          ) : (
            <ul className="divide-y divide-hairline rounded border border-hairline bg-page">
              {novelJobs.map((job) => {
                const runnerMismatch =
                  (job.status === "pending" || job.status === "failed") &&
                  job.runner !== derivedRunner;

                return (
                  <li key={job.id} className="p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-muted">#{job.id}</span>
                        <span className="font-serif text-sm font-semibold text-ink">
                          Chương {job.targetChapter}
                        </span>
                        <span
                          className={`rounded px-2 py-0.5 font-mono text-[10px] ${
                            job.status === "qa_review"
                              ? "bg-amber-500/20 text-amber-800 dark:text-amber-300"
                              : "border border-hairline bg-surface text-ink"
                          }`}
                        >
                          {job.status === "qa_review"
                            ? `Chờ duyệt QA (Chương ${job.targetChapter})`
                            : JOB_STATUS_LABEL[job.status]}
                        </span>
                        {job.qaScore !== null && (
                          <span className="rounded border border-hairline px-2 py-0.5 font-mono text-[10px] text-muted">
                            QA {job.qaScore}/100
                          </span>
                        )}
                        {job.scheduledPublishAt && (
                          <span className="inline-flex items-center gap-1 text-[11px] text-muted">
                            <Clock className="h-3 w-3" />
                            {new Date(job.scheduledPublishAt).toLocaleString("vi-VN", {
                              timeZone: "Asia/Ho_Chi_Minh",
                            })}
                          </span>
                        )}
                        <span
                          className={`rounded border px-2 py-0.5 text-[10px] ${
                            runnerMismatch
                              ? "border-amber-500/50 text-amber-700 dark:text-amber-300"
                              : "border-hairline text-muted"
                          }`}
                        >
                          {job.runner === "cloud" ? "Cloud" : "Local"}
                          {runnerMismatch ? " (lệch nguồn đang chọn)" : ""}
                        </span>
                        {job.status === "running" && job.leaseExpiresAt && (
                          <span className="text-[10px] text-muted">
                            Lease đến{" "}
                            {new Date(job.leaseExpiresAt).toLocaleString("vi-VN")}
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleToggleDraft(job)}
                          className="rounded border border-hairline px-2.5 py-1 text-[11px] text-ink hover:bg-surface cursor-pointer"
                        >
                          {expandedJobId === job.id
                            ? "Ẩn chi tiết"
                            : job.status === "qa_review"
                              ? "Xem & duyệt QA"
                              : "Xem prompt"}
                        </button>
                        {(job.status === "pending" || job.status === "failed") && (
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() =>
                              void handleSwitchJobRunner(
                                job.id,
                                job.runner === "cloud" ? "local" : "cloud"
                              )
                            }
                            className="rounded border border-hairline px-2 py-1 text-[11px] text-muted hover:text-ink disabled:opacity-50 cursor-pointer"
                          >
                            {job.runner === "cloud"
                              ? "Đổi sang Local"
                              : "Đổi sang Cloud"}
                          </button>
                        )}
                        {job.status === "failed" && (
                          <button
                            type="button"
                            onClick={() => void handleRetryJob(job.id)}
                            className="rounded border border-hairline px-2 py-1 text-[11px] text-ink hover:bg-surface cursor-pointer"
                          >
                            Chạy lại
                          </button>
                        )}
                        {job.status === "running" && (
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => void handleReleaseRunningJob(job.id)}
                            className="rounded border border-hairline px-2 py-1 text-[11px] text-ink hover:bg-surface disabled:opacity-50 cursor-pointer"
                          >
                            Trả về hàng đợi
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleDeleteJob(job.id)}
                          className="rounded border border-hairline p-1.5 text-muted hover:text-ink cursor-pointer"
                          title="Xóa job"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </div>

                    {expandedJobId === job.id && (
                      <div className="mt-3">
                        {job.status === "qa_review" ? (
                          draftLoadingId === job.id ? (
                            <p className="py-4 text-xs text-muted">
                              Đang tải bản nháp QA...
                            </p>
                          ) : draftEditor ? (
                            <div className="space-y-4 rounded border border-hairline bg-surface p-3.5">
                              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-2">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-serif text-sm font-semibold text-ink">
                                    Phòng Biên tập QA · Chương {job.targetChapter}
                                  </span>
                                  <span className="rounded bg-page px-2 py-0.5 font-mono text-[11px] text-ink">
                                    QA: {Number(draftEditor.qaJson.score ?? job.qaScore ?? 0)}/100
                                  </span>
                                  <span
                                    className={`rounded px-2 py-0.5 font-mono text-[11px] ${
                                      draftLiveWordCount < (draftContext?.minWords ?? minWords) ||
                                      draftLiveWordCount > (draftContext?.maxWords ?? maxWords)
                                        ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                                        : "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                                    }`}
                                  >
                                    {draftLiveWordCount.toLocaleString("vi-VN")} chữ (chuẩn{" "}
                                    {(draftContext?.minWords ?? minWords).toLocaleString("vi-VN")}–
                                    {(draftContext?.maxWords ?? maxWords).toLocaleString("vi-VN")})
                                  </span>
                                </div>
                                <button
                                  type="button"
                                  disabled={
                                    criticLoadingId === job.id ||
                                    polishingId === job.id ||
                                    draftActionId === job.id
                                  }
                                  onClick={() => void handleRunCritic(job.id)}
                                  className="inline-flex items-center gap-1 rounded border border-hairline bg-page px-2.5 py-1 text-[11px] font-medium text-ink hover:bg-elevated disabled:opacity-50 cursor-pointer"
                                >
                                  <ShieldCheck className="h-3.5 w-3.5" />
                                  <span>
                                    {criticLoadingId === job.id
                                      ? "AI Critic đang rà soát..."
                                      : "Kiểm tra nhất quán (AI Critic)"}
                                  </span>
                                </button>
                              </div>

                              <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                                {/* Left Pane: Beat Sheet + Previous Ending + QA Checklist + Revision History */}
                                <div className="space-y-3 lg:col-span-4">
                                  {draftContext?.blueprint && (
                                    <div className="space-y-1.5 rounded border border-hairline bg-page p-3">
                                      <p className="text-[11px] font-semibold text-ink">
                                        Beat Sheet Ch. {job.targetChapter}
                                        {draftContext.blueprint.workingTitle
                                          ? ` · ${draftContext.blueprint.workingTitle}`
                                          : ""}
                                      </p>
                                      <ul className="space-y-1 text-[11px] text-muted">
                                        {draftContext.blueprint.sceneBeats.map((b) => (
                                          <li key={b.sceneNumber}>
                                            <strong className="text-ink">
                                              {b.sceneNumber}. {b.title}:
                                            </strong>{" "}
                                            {b.summary}
                                          </li>
                                        ))}
                                      </ul>
                                      {draftContext.blueprint.mustIncludeHooks && (
                                        <p className="text-[10px] text-amber-700 dark:text-amber-300">
                                          Hooks: {draftContext.blueprint.mustIncludeHooks}
                                        </p>
                                      )}
                                    </div>
                                  )}

                                  <div className="rounded border border-hairline bg-page p-3">
                                    <p className="mb-1.5 text-[11px] font-semibold text-ink">
                                      Mạch kết Chương {job.targetChapter - 1}
                                    </p>
                                    <p className="max-h-56 overflow-y-auto whitespace-pre-wrap font-serif text-xs leading-relaxed text-muted">
                                      {draftContext?.previousEnding?.trim() ||
                                        "(Chưa có nội dung chương liền trước hoặc đây là chương mở đầu.)"}
                                    </p>
                                  </div>

                                  <div className="space-y-2 rounded border border-hairline bg-page p-3">
                                    <p className="text-[11px] font-semibold text-ink">
                                      Kiểm tra QA
                                    </p>
                                    {Array.isArray(draftEditor.qaJson.hardErrors) &&
                                    draftEditor.qaJson.hardErrors.length > 0 ? (
                                      <ul className="space-y-1 text-[11px] text-red-600 dark:text-red-400">
                                        {draftEditor.qaJson.hardErrors.map((err, idx) => (
                                          <li key={idx}>• Lỗi cứng: {String(err)}</li>
                                        ))}
                                      </ul>
                                    ) : (
                                      <p className="text-[11px] text-emerald-700 dark:text-emerald-300">
                                        ✓ Không có lỗi QA cứng
                                      </p>
                                    )}
                                    {Array.isArray(draftEditor.qaJson.softWarnings) &&
                                      draftEditor.qaJson.softWarnings.length > 0 && (
                                        <ul className="space-y-1 text-[11px] text-amber-700 dark:text-amber-300">
                                          {draftEditor.qaJson.softWarnings.map((warn, idx) => (
                                            <li key={idx}>• Cảnh báo: {String(warn)}</li>
                                          ))}
                                        </ul>
                                      )}
                                  </div>

                                  {Boolean(draftEditor.qaJson.criticReport) && (() => {
                                    const report = draftEditor.qaJson.criticReport as ContinuityCriticReport;
                                    return (
                                      <div className="space-y-2 rounded border border-hairline bg-page p-3">
                                        <div className="flex items-center justify-between gap-2">
                                          <p className="inline-flex items-center gap-1 text-[11px] font-semibold text-ink">
                                            <ShieldCheck className="h-3.5 w-3.5" />
                                            <span>AI Continuity Critic</span>
                                          </p>
                                          <span
                                            className={`rounded px-1.5 py-0.5 font-mono text-[10px] ${
                                              report.verdict === "pass"
                                                ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                                                : "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                                            }`}
                                          >
                                            {report.overallScore}/100 ·{" "}
                                            {report.verdict === "pass" ? "Đạt" : "Cần sửa"}
                                          </span>
                                        </div>
                                        <p className="text-[11px] text-muted">{report.summary}</p>
                                        {report.issues.length > 0 && (
                                          <div className="max-h-52 space-y-2 overflow-y-auto">
                                            {report.issues.map((issue, idx) => (
                                              <div
                                                key={idx}
                                                className="rounded border border-hairline bg-surface p-2 text-[11px]"
                                              >
                                                <div className="flex items-center justify-between gap-1">
                                                  <span className="font-mono text-[10px] text-ink">
                                                    {issue.paragraphIndex
                                                      ? `[Đoạn ${issue.paragraphIndex}] `
                                                      : ""}
                                                    {issue.category} · {issue.severity}
                                                  </span>
                                                </div>
                                                <p className="mt-0.5 text-ink">{issue.message}</p>
                                                {issue.suggestion && (
                                                  <button
                                                    type="button"
                                                    onClick={() => {
                                                      const prefix = issue.paragraphIndex
                                                        ? `Đoạn ${issue.paragraphIndex}: `
                                                        : "";
                                                      setPolishInstruction(
                                                        `${prefix}${issue.suggestion}`
                                                      );
                                                      onNotice("Đã nạp gợi ý Critic vào khung Sửa theo chỉ dẫn.");
                                                    }}
                                                    className="mt-1 rounded border border-hairline px-2 py-0.5 text-[10px] text-ink hover:bg-page cursor-pointer"
                                                  >
                                                    Nạp vào Sửa AI
                                                  </button>
                                                )}
                                              </div>
                                            ))}
                                          </div>
                                        )}
                                      </div>
                                    );
                                  })()}

                                  {Array.isArray(draftEditor.qaJson.revisionHistory) &&
                                    draftEditor.qaJson.revisionHistory.length > 0 && (
                                      <div className="space-y-2 rounded border border-hairline bg-page p-3">
                                        <p className="inline-flex items-center gap-1 text-[11px] font-semibold text-ink">
                                          <History className="h-3.5 w-3.5" />
                                          <span>
                                            Lịch sử chỉnh sửa (
                                            {draftEditor.qaJson.revisionHistory.length})
                                          </span>
                                        </p>
                                        <div className="max-h-48 space-y-2 overflow-y-auto">
                                          {(
                                            draftEditor.qaJson
                                              .revisionHistory as DraftRevisionSnapshot[]
                                          ).map((snap, idx) => (
                                            <div
                                              key={`${snap.savedAt}-${idx}`}
                                              className="rounded border border-hairline bg-surface p-2 text-[11px]"
                                            >
                                              <p className="font-medium text-ink">
                                                Bản trước #{idx + 1} · {snap.wordCount} chữ · QA{" "}
                                                {snap.score}/100
                                              </p>
                                              {snap.instruction && (
                                                <p className="mt-0.5 line-clamp-2 text-muted">
                                                  Chỉ dẫn: {snap.instruction}
                                                </p>
                                              )}
                                              <button
                                                type="button"
                                                onClick={() => {
                                                  setDraftEditor({
                                                    ...draftEditor,
                                                    title: snap.title,
                                                    content: snap.content,
                                                    summary: snap.summary || draftEditor.summary,
                                                  });
                                                  onNotice(
                                                    `Đã nạp lại bản trước #${idx + 1} vào khung soạn thảo.`
                                                  );
                                                }}
                                                className="mt-1.5 rounded border border-hairline px-2 py-0.5 text-[10px] text-ink hover:bg-page cursor-pointer"
                                              >
                                                Khôi phục vào khung sửa
                                              </button>
                                            </div>
                                          ))}
                                        </div>
                                      </div>
                                    )}
                                </div>

                                {/* Right Pane: Targeted AI Polish + Editor + Publish Actions */}
                                <div className="space-y-3 lg:col-span-8">
                                  <div className="rounded border border-hairline bg-page p-2.5">
                                    <label className="mb-1 inline-flex items-center gap-1 text-[11px] font-medium text-ink">
                                      <Wand2 className="h-3.5 w-3.5" />
                                      <span>Sửa có chủ đích bằng AI (Targeted Polish)</span>
                                    </label>
                                    <div className="flex flex-col gap-2 sm:flex-row">
                                      <input
                                        value={polishInstruction}
                                        onChange={(e) => setPolishInstruction(e.target.value)}
                                        maxLength={2000}
                                        placeholder="Ví dụ: Sửa xưng hô cho thống nhất, mở rộng đoạn đối thoại cuối thêm 300 chữ..."
                                        className="flex-1 rounded border border-hairline bg-surface px-2.5 py-1.5 text-xs text-ink"
                                      />
                                      <button
                                        type="button"
                                        disabled={
                                          polishingId === job.id ||
                                          draftActionId === job.id ||
                                          !polishInstruction.trim()
                                        }
                                        onClick={() => void handlePolishDraft(job.id)}
                                        className="inline-flex items-center justify-center gap-1.5 rounded bg-ink px-3 py-1.5 text-xs font-medium text-page hover:opacity-90 disabled:opacity-50 cursor-pointer"
                                      >
                                        <Wand2 className="h-3.5 w-3.5" />
                                        <span>
                                          {polishingId === job.id
                                            ? "AI đang sửa..."
                                            : "Sửa theo chỉ dẫn"}
                                        </span>
                                      </button>
                                    </div>
                                  </div>

                                  <div>
                                    <label className="mb-1 block text-[11px] text-muted">
                                      Tiêu đề
                                    </label>
                                    <input
                                      value={draftEditor.title}
                                      onChange={(e) =>
                                        setDraftEditor({
                                          ...draftEditor,
                                          title: e.target.value,
                                        })
                                      }
                                      maxLength={200}
                                      className="w-full rounded border border-hairline bg-page px-3 py-2 text-sm text-ink"
                                    />
                                  </div>
                                  <div>
                                    <label className="mb-1 block text-[11px] text-muted">
                                      Nội dung ({draftEditor.content.length} đoạn ·{" "}
                                      {draftLiveWordCount.toLocaleString("vi-VN")} chữ)
                                    </label>
                                    <textarea
                                      value={draftEditor.content.join("\n\n")}
                                      onChange={(e) =>
                                        setDraftEditor({
                                          ...draftEditor,
                                          content: e.target.value
                                            .split(/\n\s*\n/)
                                            .map((part) => part.trim())
                                            .filter(Boolean),
                                        })
                                      }
                                      rows={14}
                                      className="w-full rounded border border-hairline bg-page px-3 py-2 font-serif text-sm leading-relaxed text-ink"
                                    />
                                  </div>
                                  <div>
                                    <label className="mb-1 block text-[11px] text-muted">
                                      Tóm tắt (150–250 ký tự chuẩn QA)
                                    </label>
                                    <textarea
                                      value={draftEditor.summary}
                                      onChange={(e) =>
                                        setDraftEditor({
                                          ...draftEditor,
                                          summary: e.target.value,
                                        })
                                      }
                                      rows={2}
                                      maxLength={5000}
                                      className="w-full rounded border border-hairline bg-page px-3 py-2 text-sm text-ink"
                                    />
                                  </div>
                                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                    <div>
                                      <label className="mb-1 block text-[11px] text-muted">
                                        Sự kiện chính (Key Events)
                                      </label>
                                      <textarea
                                        value={draftEditor.keyEvents}
                                        onChange={(e) =>
                                          setDraftEditor({
                                            ...draftEditor,
                                            keyEvents: e.target.value,
                                          })
                                        }
                                        rows={2}
                                        maxLength={2000}
                                        className="w-full rounded border border-hairline bg-page px-3 py-2 text-xs text-ink"
                                      />
                                    </div>
                                    <div>
                                      <label className="mb-1 block text-[11px] text-muted">
                                        Trạng thái nhân vật (Character States)
                                      </label>
                                      <textarea
                                        value={draftEditor.characterStates}
                                        onChange={(e) =>
                                          setDraftEditor({
                                            ...draftEditor,
                                            characterStates: e.target.value,
                                          })
                                        }
                                        rows={2}
                                        maxLength={2000}
                                        className="w-full rounded border border-hairline bg-page px-3 py-2 text-xs text-ink"
                                      />
                                    </div>
                                  </div>
                                  <input
                                    value={draftNote}
                                    onChange={(e) => setDraftNote(e.target.value)}
                                    maxLength={2000}
                                    placeholder="Ghi chú khi viết lại hoặc từ chối (tuỳ chọn)"
                                    className="w-full rounded border border-hairline bg-page px-3 py-2 text-xs text-ink"
                                  />
                                  <div className="flex flex-wrap gap-2">
                                    <button
                                      type="button"
                                      disabled={draftActionId === job.id || polishingId === job.id}
                                      onClick={() => void handleDraftAction(job.id, "approve", false)}
                                      className="rounded bg-ink px-3.5 py-1.5 text-xs font-medium text-page disabled:opacity-50 cursor-pointer"
                                    >
                                      Duyệt & Hẹn giờ
                                    </button>
                                    <button
                                      type="button"
                                      disabled={draftActionId === job.id || polishingId === job.id}
                                      onClick={() => void handleDraftAction(job.id, "approve", true)}
                                      className="rounded bg-accent px-3.5 py-1.5 text-xs font-medium text-accent-contrast disabled:opacity-50 cursor-pointer"
                                    >
                                      Duyệt & Đăng ngay
                                    </button>
                                    <button
                                      type="button"
                                      disabled={draftActionId === job.id || polishingId === job.id}
                                      onClick={() => void handleDraftAction(job.id, "rewrite")}
                                      className="rounded border border-hairline px-3 py-1.5 text-xs text-ink disabled:opacity-50 cursor-pointer"
                                    >
                                      Viết lại
                                    </button>
                                    <button
                                      type="button"
                                      disabled={draftActionId === job.id || polishingId === job.id}
                                      onClick={() => void handleDraftAction(job.id, "reject")}
                                      className="rounded border border-red-300 px-3 py-1.5 text-xs text-red-700 disabled:opacity-50 cursor-pointer"
                                    >
                                      Từ chối
                                    </button>
                                  </div>
                                </div>
                              </div>
                            </div>
                          ) : (
                            <p className="py-4 text-xs text-muted">
                              Chưa có bản nháp QA.
                            </p>
                          )
                        ) : (
                          <pre className="max-h-60 overflow-y-auto whitespace-pre-wrap rounded border border-hairline bg-surface p-3 font-mono text-[11px] text-ink/90">
                            {job.promptUsed}
                          </pre>
                        )}
                      </div>
                    )}

                    {(job.qaNotes || job.errorLog || job.lastError) && (
                      <p className="mt-2 rounded border border-hairline bg-surface px-3 py-1.5 text-[11px] text-muted">
                        {job.qaNotes
                          ? `QA: ${job.qaNotes}`
                          : `Lỗi gần nhất${job.lastError ? ` (${job.lastError})` : ""}: ${job.errorLog || job.lastError}`}
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      {/* TAB 2: ARC ROADMAP & BEAT SHEET PLANNER */}
      {activeTab === "planner" && (
        <StudioPlannerSection
          novelSlug={selectedSlug}
          novelTitle={selectedNovel?.title || selectedSlug}
          novelStatus={selectedNovel?.status || "Đang ra"}
          latestChapterNumber={latestChapterNumber}
          plannedChapters={plannedChapters}
          preferredProvider={provider}
          dbConnected={dbConnected}
          onNotice={onNotice}
          onOpenWizard={() => setWizardOpen(true)}
          onNovelStatusChange={onNovelStatusChange}
        />
      )}

      {/* TAB 3: STORY BIBLE & CHAPTER MEMORY */}
      {activeTab === "memory" && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {/* Story Bible */}
          <form
            onSubmit={handleSaveBible}
            className="space-y-3 rounded-lg border border-hairline bg-elevated/50 p-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-3">
              <div>
                <h3 className="font-serif text-base font-semibold text-ink">
                  Story Bible (Hồ sơ cốt truyện)
                </h3>
                <p className="text-[11px] text-muted">
                  Dùng chung cho cả Gemini API, Z.ai API và Z.ai Web
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-muted">Mục tiêu chữ:</span>
                <input
                  type="number"
                  min={500}
                  step={100}
                  value={targetWords}
                  onChange={(e) => setTargetWords(Number(e.target.value))}
                  className="w-20 rounded border border-hairline bg-page px-2 py-1 font-mono text-ink"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-muted">Arc hiện tại</label>
              <input
                type="text"
                value={currentArc}
                onChange={(e) => setCurrentArc(e.target.value)}
                placeholder="Ví dụ: Phần 1 — Gia Định yên tĩnh & Khảo sát Long địa"
                className="w-full rounded-md border border-hairline bg-page px-3 py-1.5 text-ink"
              />
            </div>

            <div>
              <label className="mb-1 block text-muted">Văn phong & Giọng kể</label>
              <input
                type="text"
                value={styleGuide}
                onChange={(e) => setStyleGuide(e.target.value)}
                placeholder="Ví dụ: Tối giản, tiết chế tính từ, nhịp chậm, nội tâm sâu..."
                className="w-full rounded-md border border-hairline bg-page px-3 py-1.5 text-ink"
              />
            </div>

            <div>
              <label className="mb-1 block text-muted">
                Nhân vật chính & Quan hệ
              </label>
              <textarea
                rows={2}
                value={characters}
                onChange={(e) => setCharacters(e.target.value)}
                placeholder="Tuệ Minh, Hạo Nhiên, LẠC, Kiên Định, Khải..."
                className="w-full rounded-md border border-hairline bg-page px-3 py-1.5 text-ink"
              />
            </div>

            <div>
              <label className="mb-1 block text-muted">
                Bối cảnh & Quy tắc thế giới (World Rules)
              </label>
              <textarea
                rows={2}
                value={worldRules}
                onChange={(e) => setWorldRules(e.target.value)}
                placeholder="Luật thế giới, hệ thống sức mạnh, địa danh, tổ chức..."
                className="w-full rounded-md border border-hairline bg-page px-3 py-1.5 text-ink"
              />
            </div>

            <div>
              <label className="mb-1 block text-muted">
                Lore Glossary (Thuật ngữ, Địa danh, Danh xưng cố định)
              </label>
              <textarea
                rows={2}
                value={loreGlossary}
                onChange={(e) => setLoreGlossary(e.target.value)}
                placeholder="LẠC: thiết bị/thực thể cổ; Long địa: mạch đá ngầm Gia Định..."
                className="w-full rounded-md border border-hairline bg-page px-3 py-1.5 text-ink"
              />
            </div>

            <div>
              <label className="mb-1 block text-muted">Mạch cốt truyện</label>
              <textarea
                rows={3}
                value={plotOutline}
                onChange={(e) => setPlotOutline(e.target.value)}
                placeholder="Tóm tắt các nút thắt, bí mật và hướng phát triển tiếp theo..."
                className="w-full rounded-md border border-hairline bg-page px-3 py-1.5 text-ink"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 rounded-md bg-accent px-4 py-2 font-medium text-accent-contrast hover:opacity-85 cursor-pointer"
              >
                <Check className="h-3.5 w-3.5" />
                <span>Lưu Story Bible</span>
              </button>
              <button
                type="button"
                disabled={memorySyncing || saving || !selectedSlug || !hasAnyCloudConfigured}
                onClick={() => void handleSyncMemoryWithCloud(true)}
                className="inline-flex items-center gap-1.5 rounded-md border border-hairline bg-page px-3.5 py-2 font-medium text-ink hover:bg-surface disabled:opacity-50 cursor-pointer"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>
                  {memorySyncing
                    ? memorySyncProgress || "Đang đồng bộ trí nhớ..."
                    : "Đồng bộ toàn bộ 1→N & Bible (AI)"}
                </span>
              </button>
              <button
                type="button"
                disabled={contextPreviewLoading || !selectedSlug}
                onClick={() => void handleLoadContextPreview()}
                className="inline-flex items-center gap-1.5 rounded-md border border-hairline bg-page px-3.5 py-2 font-medium text-ink hover:bg-surface disabled:opacity-50 cursor-pointer"
              >
                <Eye className="h-3.5 w-3.5" />
                <span>
                  {contextPreviewLoading ? "Đang tải..." : "Xem gói ngữ cảnh AI"}
                </span>
              </button>
            </div>

            {contextPreview && (
              <div className="mt-3 space-y-2 rounded-md border border-hairline bg-page p-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <span className="font-medium text-ink">
                    Ngữ cảnh cho Chương {contextPreview.targetChapter} ({contextPreview.runner === "cloud" ? "Cloud Deep Context" : "Local"})
                  </span>
                  <div className="flex flex-wrap items-center gap-2 font-mono text-muted">
                    <span>~{contextPreview.estimatedTokens.toLocaleString("vi-VN")} tokens</span>
                    <span>·</span>
                    <span>
                      Sạch: {contextPreview.cleanSummaryCount}/{contextPreview.totalChapters}
                    </span>
                    <button
                      type="button"
                      onClick={() => setContextPreview(null)}
                      className="rounded border border-hairline px-1.5 py-0.5 text-[10px] text-ink hover:bg-surface cursor-pointer"
                    >
                      Đóng
                    </button>
                  </div>
                </div>
                {contextPreview.structureGuide && (
                  <p className="text-[11px] text-muted">
                    <strong className="text-ink">Cấu trúc nhận diện:</strong>{" "}
                    {contextPreview.structureGuide}
                  </p>
                )}
                <pre className="max-h-64 overflow-y-auto whitespace-pre-wrap rounded border border-hairline bg-surface p-2.5 font-mono text-[10px] leading-relaxed text-ink/90">
                  {contextPreview.promptPreview}
                </pre>
              </div>
            )}
          </form>

          {/* Chapter Summaries */}
          <section className="rounded-lg border border-hairline bg-elevated/50 p-5">
            <div className="mb-4 flex items-center justify-between border-b border-hairline pb-3">
              <div className="flex items-center gap-2">
                <BookText className="h-4 w-4 text-muted" />
                <h3 className="font-serif text-base font-semibold text-ink">
                  Trí nhớ tóm tắt chương ({novelSummaries.length})
                </h3>
              </div>
              <span className="text-[11px] text-muted">
                Nạp timeline toàn bộ + 6 chương chi tiết
              </span>
            </div>

            <form onSubmit={handleAddSummary} className="mb-4 space-y-2">
              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  type="number"
                  min={1}
                  value={sumChapter}
                  onChange={(e) => setSumChapter(Number(e.target.value))}
                  className="w-24 rounded-md border border-hairline bg-page px-3 py-1.5 font-mono text-ink"
                  placeholder="Ch."
                />
                <input
                  type="text"
                  value={sumText}
                  onChange={(e) => setSumText(e.target.value)}
                  placeholder="Tóm tắt ngắn gọn diễn biến chính của chương..."
                  className="flex-1 rounded-md border border-hairline bg-page px-3 py-1.5 text-ink"
                />
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center justify-center gap-1 rounded-md border border-hairline bg-page px-3.5 py-1.5 font-medium text-ink hover:bg-surface cursor-pointer"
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
                  placeholder="Sự kiện/manh mối chính (tuỳ chọn)..."
                  className="rounded-md border border-hairline bg-page px-3 py-1.5 text-ink"
                />
                <input
                  type="text"
                  value={sumCharacterStates}
                  onChange={(e) => setSumCharacterStates(e.target.value)}
                  placeholder="Trạng thái nhân vật cuối chương (tuỳ chọn)..."
                  className="rounded-md border border-hairline bg-page px-3 py-1.5 text-ink"
                />
              </div>
            </form>

            {novelSummaries.length === 0 ? (
              <p className="py-8 text-center text-muted">
                Chưa có tóm tắt nào. Dùng{" "}
                <strong>Đồng bộ Bible & tóm tắt (AI)</strong> để tự tạo từ các chương cũ.
              </p>
            ) : (
              <ul className="max-h-[420px] divide-y divide-hairline overflow-y-auto rounded border border-hairline bg-page">
                {novelSummaries.map((s) => {
                  const corrupted = isCorruptedChapterSummary(s.summary);
                  return (
                    <li key={s.chapterNumber} className="space-y-1 p-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono font-semibold text-ink">
                          Chương {s.chapterNumber}:
                        </span>
                        {corrupted && (
                          <span className="rounded bg-amber-500/20 px-1.5 py-0.5 font-mono text-[10px] text-amber-800 dark:text-amber-300">
                            Cần đồng bộ lại
                          </span>
                        )}
                        <span className="text-muted">{s.summary}</span>
                      </div>
                    {(s.keyEvents || s.characterStates) && (
                      <div className="text-[11px] text-muted/90">
                        {s.keyEvents && (
                          <div>
                            <span className="font-medium text-ink">Sự kiện:</span>{" "}
                            {s.keyEvents}
                          </div>
                        )}
                        {s.characterStates && (
                          <div>
                            <span className="font-medium text-ink">Nhân vật:</span>{" "}
                            {s.characterStates}
                          </div>
                        )}
                      </div>
                    )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>
      )}

      {/* TAB 3: API KEYS & QUOTA POOL */}
      {activeTab === "keys" && (
        <KeyPoolSection
          dbConnected={dbConnected}
          onNotice={onNotice}
          onPoolChanged={() => {
            void loadFactory();
          }}
        />
      )}

      {/* TAB 4: PIPELINE SETTINGS & SCHEDULE */}
      {activeTab === "settings" && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <form
            onSubmit={handleSavePipeline}
            className="space-y-4 rounded-lg border border-hairline bg-elevated/50 p-5"
          >
            <div className="flex items-center justify-between border-b border-hairline pb-3">
              <h3 className="font-serif text-base font-semibold text-ink">
                Cài đặt tự động & QA
              </h3>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={enabled}
                  onChange={(e) => setEnabled(e.target.checked)}
                  className="accent-ink"
                />
                <span className="font-medium text-ink">Bật chạy Auto (Cron)</span>
              </label>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-muted">Chế độ đăng sau QA</label>
                <select
                  value={autoPublish ? "publish" : "draft"}
                  onChange={(e) => setAutoPublish(e.target.value === "publish")}
                  className="w-full rounded-md border border-hairline bg-page px-2.5 py-2 text-ink"
                >
                  <option value="draft">Lưu Nháp chờ duyệt QA (khuyên dùng)</option>
                  <option value="publish">Tự động xuất bản nếu đạt QA</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-muted">Giờ đăng mặc định (VN)</label>
                <input
                  type="time"
                  value={publishTimeLocal}
                  onChange={(e) => setPublishTimeLocal(e.target.value)}
                  className="w-full rounded-md border border-hairline bg-page px-2.5 py-2 font-mono text-ink"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-muted">
                Chế độ sản xuất Cloud AI (Production Mode)
              </label>
              <select
                value={productionMode}
                onChange={(e) =>
                  setProductionMode(
                    e.target.value === "studio-quality" ? "studio-quality" : "economy"
                  )
                }
                className="w-full rounded-md border border-hairline bg-page px-2.5 py-2 text-ink"
              >
                <option value="economy">
                  Tiết kiệm Free Tier (2 bước: Viết + Tóm tắt, chỉ soát lại nếu lệch chữ)
                </option>
                <option value="studio-quality">
                  Chất lượng Studio (3–4 bước: Lập dàn ý + Viết + Soát độ dài + Tóm tắt)
                </option>
              </select>
            </div>

            {provider === "zai-web" && (
              <div>
                <label className="mb-1 block text-muted">
                  URL hội thoại chat.z.ai (chỉ dùng cho Z.ai Web Chrome)
                </label>
                <input
                  type="url"
                  value={chatUrl}
                  onChange={(e) => setChatUrl(e.target.value)}
                  placeholder="https://chat.z.ai/c/..."
                  className="w-full rounded-md border border-hairline bg-page px-3 py-2 font-mono text-[11px] text-ink"
                />
              </div>
            )}

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="mb-1 block text-muted">Khoảng cách (giờ)</label>
                <input
                  type="number"
                  min={0}
                  value={publishIntervalHours}
                  onChange={(e) => setPublishIntervalHours(Number(e.target.value))}
                  className="w-full rounded-md border border-hairline bg-page px-2.5 py-2 font-mono text-ink"
                />
                <span className="mt-1 block text-[10px] text-muted">
                  0 hoặc 24 = mỗi ngày theo giờ VN
                </span>
              </div>
              <div>
                <label className="mb-1 block text-muted">Tối thiểu (chữ)</label>
                <input
                  type="number"
                  min={200}
                  value={minWords}
                  onChange={(e) => setMinWords(Number(e.target.value))}
                  className="w-full rounded-md border border-hairline bg-page px-2.5 py-2 font-mono text-ink"
                />
              </div>
              <div>
                <label className="mb-1 block text-muted">Tối đa (chữ)</label>
                <input
                  type="number"
                  min={500}
                  value={maxWords}
                  onChange={(e) => setMaxWords(Number(e.target.value))}
                  className="w-full rounded-md border border-hairline bg-page px-2.5 py-2 font-mono text-ink"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-muted">
                  Số chương dự kiến hoàn thành (0 = không giới hạn)
                </label>
                <input
                  type="number"
                  min={0}
                  max={500}
                  value={plannedChapters}
                  onChange={(e) => setPlannedChapters(Number(e.target.value))}
                  className="w-full rounded-md border border-hairline bg-page px-2.5 py-2 font-mono text-ink"
                />
              </div>
              <div>
                <label className="mb-1 block text-muted">
                  Mẫu phân cảnh mặc định (tuỳ chọn)
                </label>
                <input
                  value={structureTemplate}
                  onChange={(e) => setStructureTemplate(e.target.value)}
                  placeholder="Ví dụ: ## 1, ## 2, ## 3"
                  className="w-full rounded-md border border-hairline bg-page px-2.5 py-2 font-mono text-ink"
                />
              </div>
            </div>

            <div className="space-y-2">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={enableCritic}
                  onChange={(e) => setEnableCritic(e.target.checked)}
                  className="accent-ink"
                />
                <span className="text-ink">
                  Tự động chạy AI Continuity Critic sau khi tạo nháp QA
                </span>
              </label>

              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={enableContextCache}
                  onChange={(e) => setEnableContextCache(e.target.checked)}
                  className="accent-ink"
                />
                <span className="text-ink">
                  Bật Gemini Context Caching cho bộ truyện dài (100+ chương)
                </span>
              </label>
            </div>

            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-md bg-accent px-4 py-2 font-medium text-accent-contrast hover:opacity-85 cursor-pointer"
            >
              <Save className="h-3.5 w-3.5" />
              <span>Lưu cài đặt</span>
            </button>
          </form>

          {/* Publishing Schedule */}
          <section className="rounded-lg border border-hairline bg-elevated/50 p-5">
            <div className="mb-4 flex items-center justify-between border-b border-hairline pb-3">
              <div className="flex items-center gap-2">
                <Clock className="h-4 w-4 text-muted" />
                <h3 className="font-serif text-base font-semibold text-ink">
                  Lịch xuất bản 7 ngày (giờ VN)
                </h3>
              </div>
              <button
                type="button"
                onClick={() => void loadSchedule(selectedSlug)}
                className="inline-flex items-center gap-1 rounded border border-hairline bg-page px-2.5 py-1 text-xs text-ink hover:bg-surface cursor-pointer"
              >
                <RefreshCw className="h-3 w-3" />
                <span>Làm mới</span>
              </button>
            </div>

            {scheduleLoading ? (
              <p className="py-4 text-center text-xs text-muted">
                Đang tải lịch xuất bản...
              </p>
            ) : scheduleDays.length === 0 ? (
              <p className="py-6 text-center text-xs text-muted">
                Chưa có lịch xuất bản trong 7 ngày tới.
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {scheduleDays.map((day) => (
                  <div
                    key={day.date}
                    className="rounded-lg border border-hairline bg-page p-3"
                  >
                    <div className="mb-2 flex items-center justify-between">
                      <span className="font-mono text-xs text-muted">
                        {new Date(day.date).toLocaleDateString("vi-VN", {
                          weekday: "short",
                          month: "numeric",
                          day: "numeric",
                        })}
                      </span>
                      <span className="rounded bg-accent px-2 py-0.5 text-[10px] text-accent-contrast">
                        {day.empty ? "Trống" : "Có lịch"}
                      </span>
                    </div>

                    {!day.empty && (
                      <div className="space-y-2">
                        {day.entries.map((entry) => (
                          <div
                            key={`${entry.kind}-${entry.novelSlug}-${entry.chapterNumber}`}
                            className="rounded border border-hairline bg-surface p-2"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div>
                                <span className="block font-mono text-[11px] text-muted">
                                  {entry.kind === "chapter"
                                    ? `Chương ${entry.chapterNumber}`
                                    : `Job Chương ${entry.chapterNumber}`}
                                </span>
                                <span className="block font-serif text-xs text-ink">
                                  {entry.title}
                                </span>
                              </div>
                              <span className="text-[10px] text-muted">
                                {new Date(entry.publishAt).toLocaleTimeString("vi-VN", {
                                  timeZone: "Asia/Ho_Chi_Minh",
                                  hour: "2-digit",
                                  minute: "2-digit",
                                })}
                              </span>
                            </div>
                            {entry.kind === "chapter" && (
                              <div className="mt-2 flex items-center gap-1.5">
                                <input
                                  type="datetime-local"
                                  value={
                                    scheduleDraftAt[entry.chapterNumber] ??
                                    toVietnamDateTimeInput(entry.publishAt)
                                  }
                                  onChange={(e) =>
                                    setScheduleDraftAt((current) => ({
                                      ...current,
                                      [entry.chapterNumber]: e.target.value,
                                    }))
                                  }
                                  className="min-w-0 flex-1 rounded border border-hairline bg-page px-2 py-1 text-[11px] text-ink"
                                />
                                <button
                                  type="button"
                                  disabled={scheduleUpdating}
                                  onClick={() =>
                                    void handleUpdateSchedule(
                                      entry.chapterNumber,
                                      scheduleDraftAt[entry.chapterNumber] ??
                                        toVietnamDateTimeInput(entry.publishAt)
                                    )
                                  }
                                  className="rounded border border-hairline px-2 py-1 text-[11px] text-ink disabled:opacity-50 cursor-pointer"
                                >
                                  Đổi
                                </button>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      <ProjectWizardModal
        open={wizardOpen}
        genres={genres}
        defaultProvider={provider}
        defaultProductionMode={productionMode}
        onClose={() => setWizardOpen(false)}
        onNotice={onNotice}
        onCreated={(createdNovel) => {
          onNovelCreated?.(createdNovel);
          setSelectedSlug(createdNovel.slug);
          setActiveTab("planner");
          void loadFactory();
        }}
      />
    </div>
  );
}
