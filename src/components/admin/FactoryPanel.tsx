"use client";

import { useEffect, useMemo, useState } from "react";
import {
  BookText,
  Bot,
  Check,
  Clock,
  Play,
  Plus,
  RefreshCw,
  Save,
  Sparkles,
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

const JOB_STATUS_LABEL: Record<FactoryJob["status"], string> = {
  pending: "Chờ xử lý",
  running: "Đang viết",
  qa_review: "Chờ duyệt QA",
  completed: "Hoàn thành",
  failed: "Lỗi",
};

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
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState("");

  const [bibles, setBibles] = useState<StoryBible[]>([]);
  const [pipelines, setPipelines] = useState<FactoryPipeline[]>([]);
  const [jobs, setJobs] = useState<FactoryJob[]>([]);
  const [summaries, setSummaries] = useState<ChapterSummary[]>([]);
  const [cloudProviders, setCloudProviders] = useState<CloudProvidersInfo | null>(null);
  const [cloudRunning, setCloudRunning] = useState(false);
  const [memorySyncing, setMemorySyncing] = useState(false);

  // Form states for selected novel
  const [enabled, setEnabled] = useState(false);
  const [provider, setProvider] = useState<FactoryProvider>("zai-web");
  const [chatUrl, setChatUrl] = useState(
    "https://chat.z.ai/c/838cfb03-6604-4356-afcf-2cb41f9753b9"
  );
  const [autoPublish, setAutoPublish] = useState(false);
  const [publishIntervalHours, setPublishIntervalHours] = useState(0);
  const [minWords, setMinWords] = useState(1500);
  const [maxWords, setMaxWords] = useState(4000);

  const [worldRules, setWorldRules] = useState("");
  const [characters, setCharacters] = useState("");
  const [plotOutline, setPlotOutline] = useState("");
  const [styleGuide, setStyleGuide] = useState("");
  const [currentArc, setCurrentArc] = useState("");
  const [targetWords, setTargetWords] = useState(2500);

  const [enqueueCount, setEnqueueCount] = useState(1);
  const [enqueueRunner, setEnqueueRunner] = useState<"local" | "cloud">("local");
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

  const [scheduleDays, setScheduleDays] = useState<Array<{
    date: string;
    entries: Array<{
      kind: "chapter" | "job";
      novelSlug: string;
      chapterNumber: number;
      title: string;
      publishAt: string;
    }>;
    empty: boolean;
  }>>([]);
  const [scheduleLoading, setScheduleLoading] = useState(false);
  const [scheduleUpdating, setScheduleUpdating] = useState(false);
  const [scheduleDraftAt, setScheduleDraftAt] = useState<Record<number, string>>({});

  const syncFormForNovel = (
    slug: string,
    nextPipelines: FactoryPipeline[],
    nextBibles: StoryBible[]
  ) => {
    const p = nextPipelines.find((x) => x.novelSlug === slug);
    const nextProvider = p?.provider ?? "zai-web";
    setEnabled(p?.enabled ?? false);
    setProvider(nextProvider);
    setEnqueueRunner(nextProvider === "zai-web" ? "local" : "cloud");
    setChatUrl(
      p?.chatUrl ??
        (slug === "vox-famiglia"
          ? "https://chat.z.ai/c/838cfb03-6604-4356-afcf-2cb41f9753b9"
          : "")
    );
    setAutoPublish(p?.autoPublish ?? false);
    setPublishIntervalHours(p?.publishIntervalHours ?? 0);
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

  const novelJobs = useMemo(
    () => jobs.filter((j) => j.novelSlug === selectedSlug),
    [jobs, selectedSlug]
  );

  const novelSummaries = useMemo(
    () => summaries.filter((s) => s.novelSlug === selectedSlug),
    [summaries, selectedSlug]
  );

  const handleSavePipeline = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dbConnected) {
      onNotice("Cần kết nối PostgreSQL để lưu cấu hình Nhà máy.");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/admin/factory/pipeline", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          novelSlug: selectedSlug,
          enabled,
          provider,
          chatUrl,
          autoPublish,
          publishIntervalHours,
          minWords,
          maxWords,
          syncPendingRunner: true,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { updatedPendingJobs?: number };
      if (res.ok) {
        const syncedNote =
          data.updatedPendingJobs && data.updatedPendingJobs > 0
            ? ` (đã đồng bộ ${data.updatedPendingJobs} job chờ sang ${provider === "zai-web" ? "Local" : "Cloud"})`
            : "";
        onNotice(`Đã lưu cấu hình Pipeline${syncedNote}.`);
        await loadFactory();
      } else {
        onNotice("Không thể lưu Pipeline.");
      }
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
      if (res.ok) {
        onNotice("Đã lưu Story Bible.");
        await loadFactory();
      } else {
        onNotice("Không thể lưu Story Bible.");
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
          runner: enqueueRunner,
        }),
      });
      const data = (await res.json()) as { jobs?: FactoryJob[] };
      if (res.ok && data.jobs) {
        onNotice(`Đã thêm ${data.jobs.length} lệnh sản xuất vào hàng đợi.`);
        await loadFactory();
      } else {
        onNotice("Không thể tạo hàng đợi.");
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
        onNotice(`Đã chuyển Job #${id} sang runner ${runner === "cloud" ? "Cloud" : "Local"}.`);
      } else {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        onNotice(data.error || "Không thể đổi runner cho job.");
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
    setCloudRunning(true);
    try {
      const targetProvider =
        provider === "gemini" || provider === "zai-api"
          ? provider
          : cloudProviders?.geminiConfigured
            ? "gemini"
            : "zai-api";
      const res = await fetch("/api/admin/factory/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          novelSlug: selectedSlug,
          provider: targetProvider,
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
      await loadFactory();
      onNotice(
        `Đã chạy ${data.providerUsed === "gemini" ? "Gemini API" : "Z.ai API"} cho Chương ${data.targetChapter}: ${data.status} (QA ${data.qaScore ?? "-"}).`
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
          maxMissingChapters: 5,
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
        body: JSON.stringify({ id, status: "pending", errorLog: "Admin trả job về hàng đợi." }),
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

  const handleToggleDraft = async (job: FactoryJob) => {
    if (expandedJobId === job.id) {
      setExpandedJobId(null);
      setDraftEditor(null);
      setDraftNote("");
      return;
    }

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
            typeof qaObj.characterStates === "string" ? qaObj.characterStates : "",
          qaJson: data.draft.qaJson,
        });
      }
    } finally {
      setDraftLoadingId(null);
    }
  };

  const handleDraftAction = async (
    jobId: number,
    action: "approve" | "rewrite" | "reject"
  ) => {
    setDraftActionId(jobId);
    try {
      const body: Record<string, unknown> = { action, note: draftNote.trim() || undefined };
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

  const handleUpdateSchedule = async (chapterNumber: number, publishAt: string) => {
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

  return (
    <div className="space-y-8 text-xs">
      {/* Novel Selector & Enqueue Bar */}
      <div className="flex flex-col justify-between gap-4 rounded-lg border border-hairline bg-elevated/70 p-4 sm:flex-row sm:items-center">
        <div className="flex flex-wrap items-center gap-3">
          <Bot className="h-4 w-4 text-ink" />
          <label htmlFor="factory-novel" className="font-medium text-ink">
            Chọn truyện:
          </label>
          <select
            id="factory-novel"
            value={selectedSlug}
            onChange={(e) => {
              const nextSlug = e.target.value;
              setSelectedSlug(nextSlug);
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
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="number"
            min={1}
            max={20}
            value={enqueueCount}
            onChange={(e) => setEnqueueCount(Number(e.target.value))}
            className="w-16 rounded-md border border-hairline bg-page px-2.5 py-1.5 text-center font-mono text-ink"
            aria-label="Số chương cần tạo"
          />
          <select
            value={enqueueRunner}
            onChange={(e) => setEnqueueRunner(e.target.value as "local" | "cloud")}
            className="rounded-md border border-hairline bg-page px-3 py-1.5 text-sm font-serif font-medium text-ink focus:border-ink focus:outline-none"
          >
            <option value="local">Chạy tại chỗ</option>
            <option value="cloud">Chạy trên đám mây</option>
          </select>
          <button
            type="button"
            disabled={saving || !selectedSlug}
            onClick={handleEnqueueJobs}
            className="inline-flex items-center gap-1.5 rounded-md bg-accent px-4 py-2 font-medium text-accent-contrast hover:opacity-85 disabled:opacity-50 cursor-pointer"
          >
            <Play className="h-3.5 w-3.5" />
            <span>Đặt hàng {enqueueCount} chương</span>
          </button>
          <button
            type="button"
            disabled={
              cloudRunning ||
              saving ||
              !selectedSlug ||
              (!cloudProviders?.geminiConfigured && !cloudProviders?.zaiApiConfigured)
            }
            onClick={handleRunCloudNow}
            title="Sinh ngay 1 chương bằng Gemini API / Z.ai API"
            className="inline-flex items-center gap-1.5 rounded-md border border-hairline bg-page px-3.5 py-2 font-medium text-ink hover:bg-surface disabled:opacity-50 cursor-pointer"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>
              {cloudRunning
                ? "Đang chạy Cloud AI..."
                : provider === "gemini" || (provider === "zai-web" && cloudProviders?.geminiConfigured)
                  ? "Chạy ngay (Gemini)"
                  : "Chạy ngay (Z.ai API)"}
            </span>
          </button>
        </div>
      </div>

      {cloudProviders && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-hairline bg-surface/60 px-4 py-2.5 text-[11px] text-muted">
          <div className="flex flex-wrap items-center gap-3">
            <span>
              Gemini API:{" "}
              <strong className="text-ink">
                {cloudProviders.geminiConfigured
                  ? `Sẵn sàng (${cloudProviders.geminiModel})`
                  : "Chưa cấu hình GEMINI_API_KEY"}
              </strong>
            </span>
            <span>·</span>
            <span>
              Z.ai API:{" "}
              <strong className="text-ink">
                {cloudProviders.zaiApiConfigured
                  ? `Sẵn sàng (${cloudProviders.zaiModel})`
                  : "Chưa cấu hình ZAI_API_KEY"}
              </strong>
            </span>
          </div>
          <span>Đổi nguồn AI tự đồng bộ Story Bible + tóm tắt 6 chương + 6 đoạn kết nối mạch.</span>
        </div>
      )}

      {/* Pipeline & Story Bible Grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Pipeline Settings */}
        <form
          onSubmit={handleSavePipeline}
          className="space-y-4 rounded-lg border border-hairline bg-elevated/50 p-5"
        >
          <div className="flex items-center justify-between border-b border-hairline pb-3">
            <h3 className="font-serif text-base font-semibold text-ink">
              Cấu hình Pipeline
            </h3>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={enabled}
                onChange={(e) => setEnabled(e.target.checked)}
                className="accent-ink"
              />
              <span className="font-medium text-ink">Bật Auto</span>
            </label>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-muted">Nguồn AI</label>
              <select
                value={provider}
                onChange={(e) => {
                  const next = e.target.value as FactoryProvider;
                  setProvider(next);
                  setEnqueueRunner(next === "zai-web" ? "local" : "cloud");
                }}
                className="w-full rounded-md border border-hairline bg-page px-2.5 py-2 text-ink"
              >
                <option value="zai-web">Z.ai Web (Chrome)</option>
                <option value="zai-api">Z.ai API</option>
                <option value="gemini">Gemini API</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-muted">Chế độ đăng</label>
              <select
                value={autoPublish ? "publish" : "draft"}
                onChange={(e) => setAutoPublish(e.target.value === "publish")}
                className="w-full rounded-md border border-hairline bg-page px-2.5 py-2 text-ink"
              >
                <option value="publish">Tự động xuất bản</option>
                <option value="draft">Lưu Nháp chờ duyệt</option>
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-muted">
              URL hội thoại chat.z.ai
            </label>
            <input
              type="url"
              value={chatUrl}
              onChange={(e) => setChatUrl(e.target.value)}
              placeholder="https://chat.z.ai/c/..."
              className="w-full rounded-md border border-hairline bg-page px-3 py-2 font-mono text-[11px] text-ink"
            />
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="mb-1 block text-muted">Hẹn giờ (giờ)</label>
              <input
                type="number"
                min={0}
                value={publishIntervalHours}
                onChange={(e) => setPublishIntervalHours(Number(e.target.value))}
                className="w-full rounded-md border border-hairline bg-page px-2.5 py-2 font-mono text-ink"
              />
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
            className="inline-flex items-center gap-1.5 rounded-md border border-hairline bg-page px-4 py-2 font-medium text-ink hover:bg-surface cursor-pointer"
          >
            <Save className="h-3.5 w-3.5" />
            <span>Lưu Pipeline</span>
          </button>
        </form>

        {/* Story Bible */}
        <form
          onSubmit={handleSaveBible}
          className="space-y-3 rounded-lg border border-hairline bg-elevated/50 p-5"
        >
          <div className="flex items-center justify-between border-b border-hairline pb-3">
            <h3 className="font-serif text-base font-semibold text-ink">
              Story Bible (Hồ sơ cốt truyện)
            </h3>
            <div className="flex items-center gap-2">
              <span className="text-muted">Mục tiêu:</span>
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
              placeholder="Luật thế giới, hệ thống sức mạnh, địa danh, tổ chức và mốc thời gian cố định..."
              className="w-full rounded-md border border-hairline bg-page px-3 py-1.5 text-ink"
            />
          </div>

          <div>
            <label className="mb-1 block text-muted">
              Mạch cốt truyện
            </label>
            <textarea
              rows={3}
              value={plotOutline}
              onChange={(e) => setPlotOutline(e.target.value)}
              placeholder="Tóm tắt các nút thắt, bí mật và hướng phát triển tiếp theo..."
              className="w-full rounded-md border border-hairline bg-page px-3 py-1.5 text-ink"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-md border border-hairline bg-page px-4 py-2 font-medium text-ink hover:bg-surface cursor-pointer"
            >
              <Check className="h-3.5 w-3.5" />
              <span>Lưu Story Bible</span>
            </button>
            <button
              type="button"
              disabled={
                memorySyncing ||
                saving ||
                !selectedSlug ||
                (!cloudProviders?.geminiConfigured && !cloudProviders?.zaiApiConfigured)
              }
              onClick={handleSyncMemoryWithCloud}
              className="inline-flex items-center gap-1.5 rounded-md border border-hairline bg-surface px-3.5 py-2 font-medium text-ink hover:bg-page disabled:opacity-50 cursor-pointer"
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
      </div>

      {/* Job Queue */}
      <section className="rounded-lg border border-hairline bg-elevated/50 p-5">
        <div className="mb-4 flex items-center justify-between">
          <h3 className="font-serif text-base font-semibold text-ink">
            Hàng đợi sản xuất ({novelJobs.length})
          </h3>
          <button
            type="button"
            onClick={loadFactory}
            className="inline-flex items-center gap-1 rounded border border-hairline px-2.5 py-1 text-muted hover:text-ink cursor-pointer"
          >
            <RefreshCw className="h-3 w-3" />
            <span>Làm mới</span>
          </button>
        </div>

        {novelJobs.length === 0 ? (
          <p className="py-8 text-center text-muted">
            Chưa có lệnh sản xuất nào. Nhấn &quot;Đặt hàng&quot; ở trên để tạo
            job mới.
          </p>
        ) : (
          <ul className="divide-y divide-hairline rounded border border-hairline bg-page">
            {novelJobs.map((job) => (
              <li key={job.id} className="p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span className="font-mono text-muted">#{job.id}</span>
                    <span className="font-serif text-sm font-semibold text-ink">
                      Chương {job.targetChapter}
                    </span>
                    <span className="rounded border border-hairline bg-surface px-2 py-0.5 font-mono text-[10px] text-ink">
                      {job.status === "qa_review" ? `Đang chờ duyệt Chương ${job.targetChapter}` : JOB_STATUS_LABEL[job.status]}
                    </span>
                    {job.scheduledPublishAt && (
                      <span className="inline-flex items-center gap-1 text-[11px] text-muted">
                        <Clock className="h-3 w-3" />
                        {new Date(job.scheduledPublishAt).toLocaleString(
                          "vi-VN"
                        )}
                      </span>
                    )}
                    <span className="rounded border border-hairline px-2 py-0.5 text-[10px] text-muted">
                      {job.runner === "cloud" ? "Cloud" : "Local"}
                    </span>
                    {job.status === "running" && job.leaseExpiresAt && (
                      <span className="text-[10px] text-muted">
                        Lease đến {new Date(job.leaseExpiresAt).toLocaleString("vi-VN")}
                      </span>
                    )}
                    {job.nextRetryAt && (
                      <span className="text-[10px] text-muted">
                        Retry {new Date(job.nextRetryAt).toLocaleString("vi-VN")}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleToggleDraft(job)}
                      className="rounded border border-hairline px-2 py-1 text-[11px] text-muted hover:text-ink cursor-pointer"
                    >
                      {expandedJobId === job.id
                        ? "Ẩn chi tiết"
                        : job.status === "qa_review"
                          ? "Xem bản nháp QA"
                          : "Xem prompt"}
                    </button>
                    {(job.status === "pending" || job.status === "failed") && (
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() =>
                          handleSwitchJobRunner(
                            job.id,
                            job.runner === "cloud" ? "local" : "cloud"
                          )
                        }
                        className="rounded border border-hairline px-2 py-1 text-[11px] text-muted hover:text-ink disabled:opacity-50 cursor-pointer"
                      >
                        {job.runner === "cloud" ? "Đổi sang Local" : "Đổi sang Cloud"}
                      </button>
                    )}
                    {job.status === "failed" && (
                      <button
                        type="button"
                        onClick={() => handleRetryJob(job.id)}
                        className="rounded border border-hairline px-2 py-1 text-[11px] text-ink hover:bg-surface cursor-pointer"
                      >
                        Chạy lại
                      </button>
                    )}
                    {job.status === "running" && (
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => handleReleaseRunningJob(job.id)}
                        className="rounded border border-hairline px-2 py-1 text-[11px] text-ink hover:bg-surface disabled:opacity-50 cursor-pointer"
                      >
                        Trả về hàng đợi
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleDeleteJob(job.id)}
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
                        <p className="py-4 text-xs text-muted">Đang tải bản nháp QA...</p>
                      ) : draftEditor ? (
                        <div className="space-y-3 rounded border border-hairline bg-surface p-3">
                          <div>
                            <label className="mb-1 block text-[11px] text-muted">Tiêu đề</label>
                            <input
                              value={draftEditor.title}
                              onChange={(e) => setDraftEditor({ ...draftEditor, title: e.target.value })}
                              maxLength={200}
                              className="w-full rounded border border-hairline bg-page px-3 py-2 text-sm text-ink"
                            />
                          </div>
                          <div>
                            <label className="mb-1 block text-[11px] text-muted">Nội dung</label>
                            <textarea
                              value={draftEditor.content.join("\n\n")}
                              onChange={(e) => setDraftEditor({
                                ...draftEditor,
                                content: e.target.value.split(/\n\s*\n/).map((part) => part.trim()).filter(Boolean),
                              })}
                              rows={10}
                              className="w-full rounded border border-hairline bg-page px-3 py-2 font-serif text-sm leading-relaxed text-ink"
                            />
                          </div>
                          <div>
                            <label className="mb-1 block text-[11px] text-muted">Tóm tắt</label>
                            <textarea
                              value={draftEditor.summary}
                              onChange={(e) => setDraftEditor({ ...draftEditor, summary: e.target.value })}
                              rows={3}
                              maxLength={5000}
                              className="w-full rounded border border-hairline bg-page px-3 py-2 text-sm text-ink"
                            />
                          </div>
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                            <div>
                              <label className="mb-1 block text-[11px] text-muted">Sự kiện chính (Key Events)</label>
                              <textarea
                                value={draftEditor.keyEvents}
                                onChange={(e) => setDraftEditor({ ...draftEditor, keyEvents: e.target.value })}
                                rows={2}
                                maxLength={2000}
                                className="w-full rounded border border-hairline bg-page px-3 py-2 text-xs text-ink"
                              />
                            </div>
                            <div>
                              <label className="mb-1 block text-[11px] text-muted">Trạng thái nhân vật (Character States)</label>
                              <textarea
                                value={draftEditor.characterStates}
                                onChange={(e) => setDraftEditor({ ...draftEditor, characterStates: e.target.value })}
                                rows={2}
                                maxLength={2000}
                                className="w-full rounded border border-hairline bg-page px-3 py-2 text-xs text-ink"
                              />
                            </div>
                          </div>
                          <pre className="max-h-32 overflow-y-auto whitespace-pre-wrap rounded border border-hairline bg-page p-2 text-[10px] text-muted">
                            Điểm/lý do QA: {JSON.stringify(draftEditor.qaJson)}
                          </pre>
                          <input
                            value={draftNote}
                            onChange={(e) => setDraftNote(e.target.value)}
                            maxLength={2000}
                            placeholder="Ghi chú cho viết lại hoặc từ chối (tuỳ chọn)"
                            className="w-full rounded border border-hairline bg-page px-3 py-2 text-xs text-ink"
                          />
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              disabled={draftActionId === job.id}
                              onClick={() => handleDraftAction(job.id, "approve")}
                              className="rounded bg-ink px-3 py-1.5 text-xs text-page disabled:opacity-50 cursor-pointer"
                            >
                              Duyệt & lưu chương
                            </button>
                            <button
                              type="button"
                              disabled={draftActionId === job.id}
                              onClick={() => handleDraftAction(job.id, "rewrite")}
                              className="rounded border border-hairline px-3 py-1.5 text-xs text-ink disabled:opacity-50 cursor-pointer"
                            >
                              Viết lại
                            </button>
                            <button
                              type="button"
                              disabled={draftActionId === job.id}
                              onClick={() => handleDraftAction(job.id, "reject")}
                              className="rounded border border-red-300 px-3 py-1.5 text-xs text-red-700 disabled:opacity-50 cursor-pointer"
                            >
                              Từ chối
                            </button>
                          </div>
                        </div>
                      ) : (
                        <p className="py-4 text-xs text-muted">Chưa có bản nháp QA.</p>
                      )
                    ) : (
                      <pre className="max-h-48 overflow-y-auto whitespace-pre-wrap rounded border border-hairline bg-surface p-3 font-mono text-[11px] text-ink/90">
                        {job.promptUsed}
                      </pre>
                    )}
                  </div>
                )}

                {(job.lastError || job.errorLog) && (
                  <p className="mt-2 rounded border border-hairline bg-surface px-3 py-2 text-[11px] text-muted">
                    Lỗi gần nhất: {job.lastError || job.errorLog}
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Chapter Summaries (Memory) */}
      <section className="rounded-lg border border-hairline bg-elevated/50 p-5">
        <div className="mb-4 flex items-center gap-2">
          <BookText className="h-4 w-4 text-muted" />
          <h3 className="font-serif text-base font-semibold text-ink">
            Trí nhớ tóm tắt chương ({novelSummaries.length})
          </h3>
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
              <span>Lưu tóm tắt</span>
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

        {novelSummaries.length > 0 && (
          <ul className="divide-y divide-hairline rounded border border-hairline bg-page">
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
                        <span className="font-medium text-ink">Sự kiện:</span> {s.keyEvents}
                      </div>
                    )}
                    {s.characterStates && (
                      <div>
                        <span className="font-medium text-ink">Nhân vật:</span> {s.characterStates}
                      </div>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Publishing Schedule */}
      <section className="rounded-lg border border-hairline bg-elevated/50 p-5">
        <div className="mb-4 flex items-center gap-2">
          <Clock className="h-4 w-4 text-muted" />
          <h3 className="font-serif text-base font-semibold text-ink">
            Lịch xuất bản
          </h3>
        </div>

        {scheduleLoading ? (
          <p className="py-4 text-center text-xs text-muted">
            Đang tải lịch xuất bản...
          </p>
        ) : (
          <div>
            {scheduleDays.length === 0 ? (
              <p className="py-4 text-center text-xs text-muted">
                Chưa có lịch xuất bản nào. Nhấn &quot;Đặt hàng&quot; ở trên để tạo
                lịch mới.
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {scheduleDays.map((day) => (
                  <div
                    key={day.date}
                    className="rounded-lg border border-hairline bg-page p-4"
                  >
                    <div className="mb-2 flex items-center justify-between">
                      <span className="font-mono text-sm text-muted">
                        {new Date(day.date).toLocaleDateString("vi-VN", {
                          weekday: "short",
                          year: "numeric",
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
                                <span className="block font-mono text-xs text-muted">
                                  {entry.kind === "chapter"
                                    ? `Chương ${entry.chapterNumber}`
                                    : `Job Chương ${entry.chapterNumber}`}
                                </span>
                                <span className="block font-serif text-sm text-ink">
                                  {entry.title}
                                </span>
                              </div>
                              <span className="text-[11px] text-muted">
                                {new Date(entry.publishAt).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}
                              </span>
                            </div>
                            {entry.kind === "chapter" && (
                              <div className="mt-2 flex items-center gap-2">
                                <input
                                  type="datetime-local"
                                  value={scheduleDraftAt[entry.chapterNumber] ?? toVietnamDateTimeInput(entry.publishAt)}
                                  onChange={(e) => setScheduleDraftAt((current) => ({
                                    ...current,
                                    [entry.chapterNumber]: e.target.value,
                                  }))}
                                  className="min-w-0 flex-1 rounded border border-hairline bg-page px-2 py-1 text-xs text-ink"
                                />
                                <button
                                  type="button"
                                  disabled={scheduleUpdating}
                                  onClick={() => handleUpdateSchedule(
                                    entry.chapterNumber,
                                    scheduleDraftAt[entry.chapterNumber] ?? toVietnamDateTimeInput(entry.publishAt)
                                  )}
                                  className="rounded border border-hairline px-2 py-1 text-xs text-ink disabled:opacity-50 cursor-pointer"
                                >
                                  Đổi giờ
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

            <div className="mt-4 flex justify-center gap-2">
              <button
                type="button"
                onClick={() => void loadSchedule(selectedSlug)}
                className="inline-flex items-center gap-1 rounded-md border border-hairline px-3 py-1 text-xs text-ink hover:bg-surface cursor-pointer"
              >
                <RefreshCw className="h-3 w-3" />
                <span>Làm mới lịch</span>
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
