"use client";

import { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  BookText,
  Bot,
  Check,
  Clock,
  Copy,
  Play,
  Plus,
  RefreshCw,
  Save,
  Settings2,
  Sparkles,
  Terminal,
  Trash2,
} from "lucide-react";
import type {
  ChapterSummary,
  FactoryJob,
  FactoryPipeline,
  FactoryProvider,
  Novel,
  StoryBible,
} from "@/types/novel";

interface CloudProvidersInfo {
  geminiConfigured: boolean;
  zaiApiConfigured: boolean;
  geminiModel: string;
  zaiModel: string;
}

interface FactoryPanelProps {
  novels: Novel[];
  dbConnected: boolean;
  onNotice: (msg: string) => void;
}

type FactorySubTab = "jobs" | "memory" | "settings";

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
  dbConnected,
  onNotice,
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

  const [bibles, setBibles] = useState<StoryBible[]>([]);
  const [pipelines, setPipelines] = useState<FactoryPipeline[]>([]);
  const [jobs, setJobs] = useState<FactoryJob[]>([]);
  const [summaries, setSummaries] = useState<ChapterSummary[]>([]);
  const [cloudProviders, setCloudProviders] = useState<CloudProvidersInfo | null>(null);
  const [cloudRunning, setCloudRunning] = useState(false);
  const [memorySyncing, setMemorySyncing] = useState(false);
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

  // Story Bible form states
  const [worldRules, setWorldRules] = useState("");
  const [characters, setCharacters] = useState("");
  const [plotOutline, setPlotOutline] = useState("");
  const [styleGuide, setStyleGuide] = useState("");
  const [currentArc, setCurrentArc] = useState("");
  const [targetWords, setTargetWords] = useState(2500);

  const [enqueueCount, setEnqueueCount] = useState(1);
  const [expandedJobId, setExpandedJobId] = useState<number | null>(null);
  const [draftLoadingId, setDraftLoadingId] = useState<number | null>(null);
  const [draftActionId, setDraftActionId] = useState<number | null>(null);
  const [draftNote, setDraftNote] = useState("");
  const [draftEditor, setDraftEditor] = useState<{
    title: string;
    content: string[];
    summary: string;
    keyEvents: string;
    characterStates: string;
    qaJson: unknown;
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

    const b = nextBibles.find((x) => x.novelSlug === slug);
    setWorldRules(b?.worldRules ?? "");
    setCharacters(b?.characters ?? "");
    setPlotOutline(b?.plotOutline ?? "");
    setStyleGuide(b?.styleGuide ?? "");
    setCurrentArc(b?.currentArc ?? "");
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

  const qaReviewJobs = useMemo(
    () => novelJobs.filter((j) => j.status === "qa_review"),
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
      };
      if (!res.ok || !data.ok) {
        onNotice(data.error || "Không thể chạy Cloud AI.");
        await loadFactory();
        return;
      }
      setActiveTab("jobs");
      await loadFactory();
      onNotice(
        `Đã tạo Chương ${data.targetChapter} bằng ${data.providerUsed === "gemini" ? "Gemini API" : "Z.ai API"}: ${data.status === "qa_review" ? "Chờ duyệt QA" : "Hoàn thành"} (QA ${data.qaScore ?? "-"}/100).`
      );
    } finally {
      setCloudRunning(false);
    }
  };

  const handleSyncMemoryWithCloud = async () => {
    if (!dbConnected || !selectedSlug) {
      onNotice("Cần kết nối PostgreSQL để đồng bộ trí nhớ AI.");
      return;
    }
    setMemorySyncing(true);
    try {
      const targetProvider =
        provider === "gemini" || provider === "zai-api" ? provider : undefined;
      const res = await fetch("/api/admin/factory/sync-memory", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          novelSlug: selectedSlug,
          provider: targetProvider,
          maxMissingChapters: 3,
          syncBible: true,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        providerUsed?: string;
        summariesCreated?: number;
        processedChapters?: number[];
        bibleUpdated?: boolean;
      };
      if (!res.ok || !data.ok) {
        onNotice(data.error || "Không thể đồng bộ trí nhớ bằng Cloud AI.");
        return;
      }
      await loadFactory();
      const chNote =
        data.processedChapters && data.processedChapters.length > 0
          ? `tóm tắt Chương ${data.processedChapters.join(", ")}`
          : "không có chương mới thiếu tóm tắt";
      onNotice(
        `Đã đồng bộ bằng ${data.providerUsed === "gemini" ? "Gemini" : "Z.ai API"}: ${chNote}${data.bibleUpdated ? " + cập nhật Story Bible" : ""}.`
      );
    } finally {
      setMemorySyncing(false);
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
      };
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
          qaJson: data.draft.qaJson,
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
      setDraftNote("");
      return;
    }
    await openDraftEditor(job);
  };

  const handleDraftAction = async (
    jobId: number,
    action: "approve" | "rewrite" | "reject"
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
      setDraftNote("");
      await loadFactory();
      onNotice(
        action === "approve"
          ? "Đã duyệt và lưu chương."
          : action === "rewrite"
            ? "Đã trả bản nháp về hàng đợi để viết lại."
            : "Đã từ chối bản nháp."
      );
    } finally {
      setDraftActionId(null);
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
              Chương mới nhất: {latestChapterNumber} · Trí nhớ: {novelSummaries.length} tóm tắt
            </span>
          </div>

          <button
            type="button"
            onClick={loadFactory}
            className="inline-flex items-center gap-1 self-start rounded border border-hairline bg-page px-2.5 py-1.5 text-muted hover:text-ink cursor-pointer"
          >
            <RefreshCw className="h-3 w-3" />
            <span>Làm mới</span>
          </button>
        </div>

        {/* 2. Clear 3-card AI Source Switcher */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="font-medium text-ink">
              Bước 1 · Chọn nguồn AI cho truyện này
            </span>
            <span className="text-[11px] text-muted">
              Đổi nguồn tự giữ Story Bible + tóm tắt 6 chương + 6 đoạn kết nối mạch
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
                    ? `Sẵn sàng (${cloudProviders.geminiModel})`
                    : "Chưa có GEMINI_API_KEY"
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
                  {cloudRunning
                    ? "Đang viết chương trên Cloud..."
                    : provider === "gemini"
                      ? "Viết ngay 1 chương bằng Gemini"
                      : "Viết ngay 1 chương bằng Z.ai API"}
                </span>
              </button>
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

        {/* Guided Banners (QA Review Blocker + Memory Sync Nudge) */}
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
          novelSummaries.length < Math.min(3, latestChapterNumber) && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-hairline bg-surface px-3.5 py-2.5">
              <div className="text-muted">
                Truyện đang có <strong className="text-ink">{latestChapterNumber} chương</strong>{" "}
                nhưng mới có{" "}
                <strong className="text-ink">{novelSummaries.length} tóm tắt</strong>. Hãy đồng
                bộ trí nhớ để {provider === "gemini" ? "Gemini" : "Z.ai API"} nắm trọn diễn biến cũ.
              </div>
              <button
                type="button"
                disabled={memorySyncing || !hasAnyCloudConfigured}
                onClick={handleSyncMemoryWithCloud}
                className="inline-flex items-center gap-1.5 rounded border border-ink bg-page px-3 py-1.5 font-medium text-ink hover:bg-elevated disabled:opacity-50 cursor-pointer"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>
                  {memorySyncing ? "Đang đồng bộ..." : "Đồng bộ trí nhớ ngay"}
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
                            <div className="space-y-3 rounded border border-hairline bg-surface p-3">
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
                                  Nội dung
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
                                  rows={12}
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
                              <pre className="max-h-32 overflow-y-auto whitespace-pre-wrap rounded border border-hairline bg-page p-2 text-[10px] text-muted">
                                Kết quả QA: {JSON.stringify(draftEditor.qaJson)}
                              </pre>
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
                                  disabled={draftActionId === job.id}
                                  onClick={() => void handleDraftAction(job.id, "approve")}
                                  className="rounded bg-ink px-3.5 py-1.5 text-xs font-medium text-page disabled:opacity-50 cursor-pointer"
                                >
                                  Duyệt & lưu chương
                                </button>
                                <button
                                  type="button"
                                  disabled={draftActionId === job.id}
                                  onClick={() => void handleDraftAction(job.id, "rewrite")}
                                  className="rounded border border-hairline px-3 py-1.5 text-xs text-ink disabled:opacity-50 cursor-pointer"
                                >
                                  Viết lại
                                </button>
                                <button
                                  type="button"
                                  disabled={draftActionId === job.id}
                                  onClick={() => void handleDraftAction(job.id, "reject")}
                                  className="rounded border border-red-300 px-3 py-1.5 text-xs text-red-700 disabled:opacity-50 cursor-pointer"
                                >
                                  Từ chối
                                </button>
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

      {/* TAB 2: STORY BIBLE & CHAPTER MEMORY */}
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
                onClick={handleSyncMemoryWithCloud}
                className="inline-flex items-center gap-1.5 rounded-md border border-hairline bg-page px-3.5 py-2 font-medium text-ink hover:bg-surface disabled:opacity-50 cursor-pointer"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>
                  {memorySyncing
                    ? "Đang đồng bộ trí nhớ..."
                    : "Đồng bộ Bible & tóm tắt (AI)"}
                </span>
              </button>
            </div>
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
                Tự chèn 6 chương gần nhất vào prompt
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
                {novelSummaries.map((s) => (
                  <li key={s.chapterNumber} className="space-y-1 p-3">
                    <div>
                      <span className="font-mono font-semibold text-ink">
                        Chương {s.chapterNumber}:
                      </span>{" "}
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
                ))}
              </ul>
            )}
          </section>
        </div>
      )}

      {/* TAB 3: PIPELINE SETTINGS & SCHEDULE */}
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
    </div>
  );
}
