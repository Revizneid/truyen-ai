import type { FactoryProductionMode } from "../types/novel.ts";

export const DEFAULT_FREE_TIER_RPD_PER_KEY = 20;

export interface CapacityLogInput {
  novelSlug: string | null;
  jobId: number | null;
  taskType: string;
  statusCode: number;
  promptTokens: number;
  outputTokens: number;
}

export interface CapacityCompletedJobInput {
  id: number;
  novelSlug: string;
}

export interface CapacityPipelineInput {
  novelSlug: string;
  title?: string;
  productionMode?: FactoryProductionMode;
  status?: string;
}

export interface NovelCapacityEstimate {
  novelSlug: string;
  title: string;
  productionMode: FactoryProductionMode;
  sampleChapters: number;
  sampleRequests: number;
  avgCallsPerChapter: number;
  avgTokensPerChapter: number;
  source: "measured" | "estimated";
  estimatedChaptersPerDay: number;
}

export interface StudioCapacityReport {
  days: number;
  rpdPerKey: number;
  activeKeys: number;
  totalKeys: number;
  dailyRequestBudget: number;
  overallAvgCallsPerChapter: number;
  overallAvgTokensPerChapter: number;
  estimatedTotalChaptersPerDay: number;
  byNovel: NovelCapacityEstimate[];
  disclaimer: string;
}

function defaultCallsForMode(mode: FactoryProductionMode | undefined): number {
  return mode === "studio-quality" ? 4.0 : 2.5;
}

/**
 * Computes estimated daily chapter capacity from real ai_usage_logs + completed jobs
 * and the active key pool count.
 */
export function computeStudioCapacity(input: {
  days?: number;
  rpdPerKey?: number;
  activeKeys: number;
  totalKeys: number;
  logs: CapacityLogInput[];
  completedJobs: CapacityCompletedJobInput[];
  pipelines: CapacityPipelineInput[];
}): StudioCapacityReport {
  const days = Math.max(1, Math.min(30, Math.floor(input.days ?? 14)));
  const rpdPerKey = Math.max(
    1,
    Math.min(10000, Math.floor(input.rpdPerKey ?? DEFAULT_FREE_TIER_RPD_PER_KEY))
  );
  const activeKeys = Math.max(0, Math.floor(input.activeKeys || 0));
  const totalKeys = Math.max(activeKeys, Math.floor(input.totalKeys || 0));
  const dailyRequestBudget = activeKeys * rpdPerKey;

  const pipelineBySlug = new Map<string, CapacityPipelineInput>();
  for (const p of input.pipelines) {
    pipelineBySlug.set(p.novelSlug, p);
  }

  // Group completed job ids by novel for accurate per-chapter calls/tokens.
  const completedJobIds = new Set<number>();
  const completedCountByNovel = new Map<string, number>();
  for (const job of input.completedJobs) {
    completedJobIds.add(job.id);
    completedCountByNovel.set(
      job.novelSlug,
      (completedCountByNovel.get(job.novelSlug) ?? 0) + 1
    );
  }

  const chapterJobStatsByNovel = new Map<
    string,
    { requests: number; tokens: number; jobIds: Set<number> }
  >();
  let totalMeasuredCalls = 0;
  let totalMeasuredTokens = 0;
  const allMeasuredJobIds = new Set<number>();

  for (const log of input.logs) {
    if (!log.novelSlug || log.jobId === null) continue;
    // Focus on generation pipeline tasks for completed jobs so sync_memory/wizard don't skew calls/chapter.
    const isChapterTask =
      log.taskType === "outline" ||
      log.taskType === "writer" ||
      log.taskType === "scene_writer" ||
      log.taskType === "word_count" ||
      log.taskType === "summary" ||
      log.taskType === "critic" ||
      log.taskType === "utility";
    if (!isChapterTask) continue;
    if (completedJobIds.size > 0 && !completedJobIds.has(log.jobId)) continue;

    const tokens =
      Math.max(0, Number(log.promptTokens) || 0) +
      Math.max(0, Number(log.outputTokens) || 0);
    const stat = chapterJobStatsByNovel.get(log.novelSlug) ?? {
      requests: 0,
      tokens: 0,
      jobIds: new Set<number>(),
    };
    stat.requests += 1;
    stat.tokens += tokens;
    stat.jobIds.add(log.jobId);
    chapterJobStatsByNovel.set(log.novelSlug, stat);

    totalMeasuredCalls += 1;
    totalMeasuredTokens += tokens;
    allMeasuredJobIds.add(log.jobId);
  }

  const slugs = new Set<string>([
    ...pipelineBySlug.keys(),
    ...chapterJobStatsByNovel.keys(),
  ]);

  const byNovel: NovelCapacityEstimate[] = Array.from(slugs)
    .map((slug) => {
      const pipe = pipelineBySlug.get(slug);
      const mode: FactoryProductionMode =
        pipe?.productionMode === "studio-quality" ? "studio-quality" : "economy";
      const stat = chapterJobStatsByNovel.get(slug);
      const sampleChapters = stat ? stat.jobIds.size : 0;
      const sampleRequests = stat ? stat.requests : 0;
      const measured = sampleChapters > 0 && sampleRequests > 0;
      const avgCallsPerChapter = measured
        ? Number((sampleRequests / sampleChapters).toFixed(2))
        : defaultCallsForMode(mode);
      const avgTokensPerChapter = measured
        ? Math.round(stat!.tokens / sampleChapters)
        : 0;
      const estimatedChaptersPerDay =
        dailyRequestBudget > 0 && avgCallsPerChapter > 0
          ? Math.floor(dailyRequestBudget / avgCallsPerChapter)
          : 0;

      return {
        novelSlug: slug,
        title: pipe?.title || slug,
        productionMode: mode,
        sampleChapters,
        sampleRequests,
        avgCallsPerChapter,
        avgTokensPerChapter,
        source: (measured ? "measured" : "estimated") as "measured" | "estimated",
        estimatedChaptersPerDay,
      };
    })
    .sort((a, b) => b.sampleChapters - a.sampleChapters || a.title.localeCompare(b.title));

  const overallAvgCallsPerChapter =
    allMeasuredJobIds.size > 0 && totalMeasuredCalls > 0
      ? Number((totalMeasuredCalls / allMeasuredJobIds.size).toFixed(2))
      : 3.0;
  const overallAvgTokensPerChapter =
    allMeasuredJobIds.size > 0
      ? Math.round(totalMeasuredTokens / allMeasuredJobIds.size)
      : 0;
  const estimatedTotalChaptersPerDay =
    dailyRequestBudget > 0 && overallAvgCallsPerChapter > 0
      ? Math.floor(dailyRequestBudget / overallAvgCallsPerChapter)
      : 0;

  return {
    days,
    rpdPerKey,
    activeKeys,
    totalKeys,
    dailyRequestBudget,
    overallAvgCallsPerChapter,
    overallAvgTokensPerChapter,
    estimatedTotalChaptersPerDay,
    byNovel,
    disclaimer:
      "Ước lượng tham chiếu dựa trên lịch sử ai_usage_logs và ngưỡng RPD cấu hình tay; quota Free Tier thực tế thay đổi theo từng model và chính sách Google.",
  };
}

