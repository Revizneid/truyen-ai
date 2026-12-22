import type {
  ChapterBlueprint,
  ChapterSummary,
  FactoryJob,
  FactoryPipeline,
  FactoryProductionMode,
  FactoryProvider,
  Novel,
  StoryArc,
  StoryBible,
} from "../types/novel.ts";
import { formatVietnamDateKey, isCorruptedChapterSummary } from "./factory.ts";
import { getChapterWordCount } from "./novels.ts";

export type StudioActionKind =
  | "qa_review"
  | "missing_bible"
  | "near_finale"
  | "missing_beats"
  | "failed_jobs"
  | "schedule_gap";

export type StudioActionPriority = "high" | "medium" | "low";

export interface StudioNextAction {
  id: string;
  novelSlug: string;
  novelTitle: string;
  kind: StudioActionKind;
  priority: StudioActionPriority;
  title: string;
  detail: string;
  href: string;
  actionLabel: string;
  count?: number;
}

export interface StudioNovelCardSummary {
  slug: string;
  title: string;
  author: string;
  genre: string;
  status: Novel["status"];
  monogram: string;
  accentTone: string;
  chaptersCount: number;
  latestChapterNumber: number;
  plannedChapters: number;
  totalWords: number;
  views: number;
  hasBible: boolean;
  provider: FactoryProvider;
  productionMode: FactoryProductionMode;
  enabled: boolean;
  autoPublish: boolean;
  publishTimeLocal: string;
  cleanSummaryCount: number;
  qaReviewCount: number;
  pendingCount: number;
  runningCount: number;
  failedCount: number;
  openQaJobId: number | null;
  activeArcTitle: string | null;
  plannedBlueprintsAhead: number;
  emptyScheduleDays7d: number;
  nearFinale: boolean;
}

export interface StudioScheduleSlotInput {
  novelSlug: string;
  publishAt: string;
}

export type StudioMapFilter = "all" | "ongoing" | "qa_pending" | "completed";

const PRIORITY_RANK: Record<StudioActionPriority, number> = {
  high: 0,
  medium: 1,
  low: 2,
};

function computeEmptyScheduleDays7d(
  slug: string,
  scheduleSlots: StudioScheduleSlotInput[],
  now: Date
): number {
  const occupiedKeys = new Set<string>();
  for (const slot of scheduleSlots) {
    if (slot.novelSlug !== slug) continue;
    const key = formatVietnamDateKey(new Date(slot.publishAt));
    if (key) occupiedKeys.add(key);
  }
  let empty = 0;
  for (let i = 0; i < 7; i++) {
    const day = new Date(now.getTime() + i * 24 * 60 * 60 * 1000);
    const key = formatVietnamDateKey(day);
    if (key && !occupiedKeys.has(key)) {
      empty += 1;
    }
  }
  return empty;
}

/**
 * Aggregates project health cards and prioritized "What to do next" tasks for Studio Map without LLM calls.
 */
export function buildStudioMapData(input: {
  novels: Novel[];
  bibles: StoryBible[];
  pipelines: FactoryPipeline[];
  jobs: FactoryJob[];
  summaries: ChapterSummary[];
  arcs?: StoryArc[];
  blueprints?: ChapterBlueprint[];
  scheduleSlots?: StudioScheduleSlotInput[];
  now?: Date;
}): {
  cards: StudioNovelCardSummary[];
  nextActions: StudioNextAction[];
  totals: {
    totalNovels: number;
    ongoingNovels: number;
    totalQaReview: number;
    totalPending: number;
    totalFailed: number;
  };
} {
  const now = input.now ?? new Date();
  const bibleMap = new Map(input.bibles.map((b) => [b.novelSlug, b]));
  const pipelineMap = new Map(input.pipelines.map((p) => [p.novelSlug, p]));
  const arcs = input.arcs ?? [];
  const blueprints = input.blueprints ?? [];
  const scheduleSlots = input.scheduleSlots ?? [];

  const cards: StudioNovelCardSummary[] = [];
  const nextActions: StudioNextAction[] = [];

  for (const novel of input.novels) {
    const bible = bibleMap.get(novel.slug) ?? null;
    const pipeline = pipelineMap.get(novel.slug) ?? null;
    const novelJobs = input.jobs.filter((j) => j.novelSlug === novel.slug);
    const novelSummaries = input.summaries.filter(
      (s) => s.novelSlug === novel.slug && !isCorruptedChapterSummary(s.summary)
    );
    const novelArcs = arcs.filter((a) => a.novelSlug === novel.slug);
    const novelBlueprints = blueprints.filter((b) => b.novelSlug === novel.slug);

    const chaptersCount = novel.chapters.length;
    const latestChapterNumber = novel.chapters.reduce(
      (max, c) => Math.max(max, c.number),
      0
    );
    const totalWords = novel.chapters.reduce(
      (sum, c) => sum + getChapterWordCount(c),
      0
    );
    const plannedChapters = pipeline?.plannedChapters ?? 0;
    const provider: FactoryProvider = pipeline?.provider ?? "zai-web";
    const productionMode: FactoryProductionMode =
      pipeline?.productionMode === "studio-quality" ? "studio-quality" : "economy";

    const qaJobs = novelJobs
      .filter((j) => j.status === "qa_review")
      .sort((a, b) => a.targetChapter - b.targetChapter);
    const pendingJobs = novelJobs.filter((j) => j.status === "pending");
    const runningJobs = novelJobs.filter((j) => j.status === "running");
    const failedJobs = novelJobs.filter((j) => j.status === "failed");

    const hasBible = Boolean(
      bible && (bible.worldRules.trim() || bible.characters.trim())
    );
    const activeArc =
      novelArcs.find((a) => a.status === "active") ??
      novelArcs[0] ??
      null;
    const plannedBlueprintsAhead = novelBlueprints.filter(
      (b) => b.chapterNumber > latestChapterNumber && b.status === "planned"
    ).length;

    const emptyScheduleDays7d = computeEmptyScheduleDays7d(
      novel.slug,
      scheduleSlots,
      now
    );
    const nearFinale =
      novel.status === "Đang ra" &&
      plannedChapters > 0 &&
      chaptersCount >= plannedChapters;

    cards.push({
      slug: novel.slug,
      title: novel.title,
      author: novel.author,
      genre: novel.genre,
      status: novel.status,
      monogram: novel.monogram,
      accentTone: novel.accentTone,
      chaptersCount,
      latestChapterNumber,
      plannedChapters,
      totalWords,
      views: novel.views ?? 0,
      hasBible,
      provider,
      productionMode,
      enabled: pipeline?.enabled ?? false,
      autoPublish: pipeline?.autoPublish ?? false,
      publishTimeLocal: pipeline?.publishTimeLocal || "20:00",
      cleanSummaryCount: novelSummaries.length,
      qaReviewCount: qaJobs.length,
      pendingCount: pendingJobs.length,
      runningCount: runningJobs.length,
      failedCount: failedJobs.length,
      openQaJobId: qaJobs[0]?.id ?? null,
      activeArcTitle: activeArc?.title ?? null,
      plannedBlueprintsAhead,
      emptyScheduleDays7d,
      nearFinale,
    });

    if (qaJobs.length > 0) {
      const firstJob = qaJobs[0];
      const previewList = qaJobs
        .slice(0, 3)
        .map((j) => `Ch.${j.targetChapter}`)
        .join(", ");
      nextActions.push({
        id: `qa:${novel.slug}`,
        novelSlug: novel.slug,
        novelTitle: novel.title,
        kind: "qa_review",
        priority: "high",
        title: `Có ${qaJobs.length} bản nháp chờ duyệt QA (${previewList})`,
        detail: "Mở Chapter Workbench để rà soát Linter, Critic & duyệt xuất bản.",
        href: `/admin/studio/${encodeURIComponent(novel.slug)}/workbench/${firstJob.id}`,
        actionLabel: "Mở Workbench",
        count: qaJobs.length,
      });
    }

    if (!hasBible && novel.status === "Đang ra") {
      nextActions.push({
        id: `bible:${novel.slug}`,
        novelSlug: novel.slug,
        novelTitle: novel.title,
        kind: "missing_bible",
        priority: "high",
        title: "Chưa có Story Bible đầy đủ",
        detail: "Cần thiết lập quy tắc thế giới & nhân vật trước khi sản xuất AI.",
        href: `/admin/studio/${encodeURIComponent(novel.slug)}/bible`,
        actionLabel: "Thiết lập Bible",
      });
    }

    if (failedJobs.length > 0) {
      nextActions.push({
        id: `failed:${novel.slug}`,
        novelSlug: novel.slug,
        novelTitle: novel.title,
        kind: "failed_jobs",
        priority: "medium",
        title: `Có ${failedJobs.length} job bị lỗi/từ chối`,
        detail: "Kiểm tra nguyên nhân lỗi trong hàng đợi và cho chạy lại nếu cần.",
        href: `/admin/studio/${encodeURIComponent(novel.slug)}/queue?status=failed`,
        actionLabel: "Xem job lỗi",
        count: failedJobs.length,
      });
    }

    if (nearFinale) {
      nextActions.push({
        id: `finale:${novel.slug}`,
        novelSlug: novel.slug,
        novelTitle: novel.title,
        kind: "near_finale",
        priority: "medium",
        title: `Đã đạt mốc dự kiến (${chaptersCount}/${plannedChapters} chương)`,
        detail: "Kiểm tra lại kết cục và cân nhắc chốt Hoàn thành cho bộ truyện.",
        href: `/admin/studio/${encodeURIComponent(novel.slug)}/plan`,
        actionLabel: "Kiểm tra Finale",
      });
    } else if (novel.status === "Đang ra" && hasBible && plannedBlueprintsAhead === 0) {
      nextActions.push({
        id: `beats:${novel.slug}`,
        novelSlug: novel.slug,
        novelTitle: novel.title,
        kind: "missing_beats",
        priority: "medium",
        title: `Hết Beat Sheet từ Ch.${latestChapterNumber + 1}`,
        detail: "Lập thêm Beat Sheet 5 chương để AI giữ đúng mạch Arc và nhịp truyện.",
        href: `/admin/studio/${encodeURIComponent(novel.slug)}/plan`,
        actionLabel: "Lập Beat Sheet",
      });
    }

    if (
      novel.status === "Đang ra" &&
      pipeline?.enabled &&
      emptyScheduleDays7d >= 2 &&
      qaJobs.length + pendingJobs.length < 2
    ) {
      nextActions.push({
        id: `schedule:${novel.slug}`,
        novelSlug: novel.slug,
        novelTitle: novel.title,
        kind: "schedule_gap",
        priority: "low",
        title: `Còn ${emptyScheduleDays7d}/7 ngày trống lịch đăng`,
        detail: `Khung giờ ${pipeline.publishTimeLocal || "20:00"} VN cần thêm chương gối đầu.`,
        href: `/admin/studio/${encodeURIComponent(novel.slug)}/queue`,
        actionLabel: "Sản xuất chương",
        count: emptyScheduleDays7d,
      });
    }
  }

  cards.sort((a, b) => {
    if (a.qaReviewCount !== b.qaReviewCount) return b.qaReviewCount - a.qaReviewCount;
    if (a.status !== b.status) return a.status === "Đang ra" ? -1 : 1;
    return b.chaptersCount - a.chaptersCount;
  });

  nextActions.sort((a, b) => {
    const pDiff = PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
    if (pDiff !== 0) return pDiff;
    return (b.count ?? 0) - (a.count ?? 0);
  });

  return {
    cards,
    nextActions,
    totals: {
      totalNovels: cards.length,
      ongoingNovels: cards.filter((c) => c.status === "Đang ra").length,
      totalQaReview: cards.reduce((s, c) => s + c.qaReviewCount, 0),
      totalPending: cards.reduce((s, c) => s + c.pendingCount, 0),
      totalFailed: cards.reduce((s, c) => s + c.failedCount, 0),
    },
  };
}

export function filterStudioCards(
  cards: StudioNovelCardSummary[],
  filter: StudioMapFilter
): StudioNovelCardSummary[] {
  if (filter === "ongoing") return cards.filter((c) => c.status === "Đang ra");
  if (filter === "qa_pending") return cards.filter((c) => c.qaReviewCount > 0);
  if (filter === "completed") return cards.filter((c) => c.status === "Hoàn thành");
  return cards;
}

