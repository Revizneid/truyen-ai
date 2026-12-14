import { formatVietnamDateKey } from "./factory.ts";
import type {
  AiKeyTier,
  DailyStudioStat,
  ModelUsageStat,
  NovelUsageStat,
  StudioWeeklyAnalytics,
} from "../types/novel.ts";

// Approximate reference public rates per 1M tokens (USD) for cost estimation.
// Free Tier keys incur $0 out-of-pocket; we track both billed estimate (for paid keys)
// and estimated Free Tier savings.
const MODEL_PRICING_PER_1M: Record<string, { input: number; output: number }> = {
  "gemini-3.5-flash-lite": { input: 0.075, output: 0.3 },
  "gemini-3.5-flash": { input: 0.15, output: 0.6 },
  "gemini-3.6-flash": { input: 0.15, output: 0.6 },
  "glm-5.3": { input: 0.25, output: 1.0 },
};

export function estimateLlmCostUsd(
  model: string,
  promptTokens: number,
  outputTokens: number
): number {
  const normalized = model.toLowerCase().trim();
  const rate =
    Object.entries(MODEL_PRICING_PER_1M).find(([key]) => normalized.includes(key))?.[1] ?? {
      input: 0.1,
      output: 0.4,
    };
  const cost =
    (Math.max(0, promptTokens) / 1_000_000) * rate.input +
    (Math.max(0, outputTokens) / 1_000_000) * rate.output;
  return Number(cost.toFixed(6));
}

export interface RawAnalyticsLog {
  keyId: number | null;
  model: string;
  novelSlug: string | null;
  statusCode: number;
  promptTokens: number;
  outputTokens: number;
  durationMs: number;
  createdAt: Date | string;
}

export interface RawAnalyticsJob {
  novelSlug: string;
  status: string;
  qaScore: number | null;
  finishedAt: Date | string | null;
}

export function buildWeeklyStudioAnalytics(input: {
  now?: Date;
  days?: number;
  logs: RawAnalyticsLog[];
  jobs: RawAnalyticsJob[];
  keyTierById?: Map<number, AiKeyTier>;
}): StudioWeeklyAnalytics {
  const now = input.now ?? new Date();
  const days = Math.max(1, Math.min(30, Math.floor(input.days ?? 14)));

  const dayKeys: string[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const dt = new Date(now.getTime() - i * 24 * 60 * 60 * 1000);
    dayKeys.push(formatVietnamDateKey(dt));
  }

  const dailyMap = new Map<
    string,
    DailyStudioStat & { latencySum: number }
  >();
  for (const key of dayKeys) {
    dailyMap.set(key, {
      date: key,
      requests: 0,
      successCount: 0,
      errorCount: 0,
      promptTokens: 0,
      outputTokens: 0,
      chaptersCompleted: 0,
      avgLatencyMs: 0,
      estimatedUsd: 0,
      freeTierSavedUsd: 0,
      latencySum: 0,
    });
  }

  const modelMap = new Map<
    string,
    ModelUsageStat & { latencySum: number }
  >();
  const novelMap = new Map<
    string,
    NovelUsageStat & { qaSum: number; qaCount: number }
  >();

  let totalRequests = 0;
  let totalSuccess = 0;
  let totalPromptTokens = 0;
  let totalOutputTokens = 0;
  let totalLatency = 0;
  let totalEstimatedUsd = 0;
  let totalFreeTierSavedUsd = 0;

  for (const log of input.logs) {
    let dayKey: string;
    try {
      dayKey = formatVietnamDateKey(log.createdAt);
    } catch {
      continue;
    }
    const bucket = dailyMap.get(dayKey);
    if (!bucket) continue;

    const ok = log.statusCode >= 200 && log.statusCode < 300;
    const pTokens = Math.max(0, Number(log.promptTokens) || 0);
    const oTokens = Math.max(0, Number(log.outputTokens) || 0);
    const dur = Math.max(0, Number(log.durationMs) || 0);
    const tier: AiKeyTier =
      log.keyId && input.keyTierById?.get(log.keyId) === "paid" ? "paid" : "free";
    const valueUsd = estimateLlmCostUsd(log.model, pTokens, oTokens);
    const billed = tier === "paid" ? valueUsd : 0;
    const saved = tier === "free" ? valueUsd : 0;

    bucket.requests += 1;
    if (ok) bucket.successCount += 1;
    else bucket.errorCount += 1;
    bucket.promptTokens += pTokens;
    bucket.outputTokens += oTokens;
    bucket.latencySum += dur;
    bucket.estimatedUsd = Number((bucket.estimatedUsd + billed).toFixed(6));
    bucket.freeTierSavedUsd = Number((bucket.freeTierSavedUsd + saved).toFixed(6));

    totalRequests += 1;
    if (ok) totalSuccess += 1;
    totalPromptTokens += pTokens;
    totalOutputTokens += oTokens;
    totalLatency += dur;
    totalEstimatedUsd += billed;
    totalFreeTierSavedUsd += saved;

    const modelKey = log.model || "unknown";
    const mStat = modelMap.get(modelKey) ?? {
      model: modelKey,
      requests: 0,
      successCount: 0,
      promptTokens: 0,
      outputTokens: 0,
      avgLatencyMs: 0,
      estimatedUsd: 0,
      latencySum: 0,
    };
    mStat.requests += 1;
    if (ok) mStat.successCount += 1;
    mStat.promptTokens += pTokens;
    mStat.outputTokens += oTokens;
    mStat.latencySum += dur;
    mStat.estimatedUsd = Number((mStat.estimatedUsd + valueUsd).toFixed(6));
    modelMap.set(modelKey, mStat);

    if (log.novelSlug) {
      const nStat = novelMap.get(log.novelSlug) ?? {
        novelSlug: log.novelSlug,
        requests: 0,
        totalTokens: 0,
        chaptersCompleted: 0,
        avgQaScore: null,
        qaSum: 0,
        qaCount: 0,
      };
      nStat.requests += 1;
      nStat.totalTokens += pTokens + oTokens;
      novelMap.set(log.novelSlug, nStat);
    }
  }

  let totalChapters = 0;
  let qaSumAll = 0;
  let qaCountAll = 0;

  for (const job of input.jobs) {
    if (job.status !== "completed" || !job.finishedAt) continue;
    let dayKey: string;
    try {
      dayKey = formatVietnamDateKey(job.finishedAt);
    } catch {
      continue;
    }
    const bucket = dailyMap.get(dayKey);
    if (!bucket) continue;

    bucket.chaptersCompleted += 1;
    totalChapters += 1;
    if (typeof job.qaScore === "number" && Number.isFinite(job.qaScore)) {
      qaSumAll += job.qaScore;
      qaCountAll += 1;
    }

    const nStat = novelMap.get(job.novelSlug) ?? {
      novelSlug: job.novelSlug,
      requests: 0,
      totalTokens: 0,
      chaptersCompleted: 0,
      avgQaScore: null,
      qaSum: 0,
      qaCount: 0,
    };
    nStat.chaptersCompleted += 1;
    if (typeof job.qaScore === "number" && Number.isFinite(job.qaScore)) {
      nStat.qaSum += job.qaScore;
      nStat.qaCount += 1;
    }
    novelMap.set(job.novelSlug, nStat);
  }

  const daily: DailyStudioStat[] = dayKeys.map((k) => {
    const b = dailyMap.get(k)!;
    return {
      date: b.date,
      requests: b.requests,
      successCount: b.successCount,
      errorCount: b.errorCount,
      promptTokens: b.promptTokens,
      outputTokens: b.outputTokens,
      chaptersCompleted: b.chaptersCompleted,
      avgLatencyMs: b.requests > 0 ? Math.round(b.latencySum / b.requests) : 0,
      estimatedUsd: Number(b.estimatedUsd.toFixed(4)),
      freeTierSavedUsd: Number(b.freeTierSavedUsd.toFixed(4)),
    };
  });

  const byModel: ModelUsageStat[] = Array.from(modelMap.values())
    .map((m) => ({
      model: m.model,
      requests: m.requests,
      successCount: m.successCount,
      promptTokens: m.promptTokens,
      outputTokens: m.outputTokens,
      avgLatencyMs: m.requests > 0 ? Math.round(m.latencySum / m.requests) : 0,
      estimatedUsd: Number(m.estimatedUsd.toFixed(4)),
    }))
    .sort((a, b) => b.requests - a.requests);

  const byNovel: NovelUsageStat[] = Array.from(novelMap.values())
    .map((n) => ({
      novelSlug: n.novelSlug,
      requests: n.requests,
      totalTokens: n.totalTokens,
      chaptersCompleted: n.chaptersCompleted,
      avgQaScore: n.qaCount > 0 ? Math.round(n.qaSum / n.qaCount) : null,
    }))
    .sort((a, b) => b.chaptersCompleted - a.chaptersCompleted || b.totalTokens - a.totalTokens)
    .slice(0, 10);

  return {
    days,
    sinceDate: dayKeys[0] ?? "",
    totals: {
      totalRequests,
      successRate:
        totalRequests > 0 ? Math.round((totalSuccess / totalRequests) * 100) : 100,
      totalPromptTokens,
      totalOutputTokens,
      totalChapters,
      avgQaScore: qaCountAll > 0 ? Math.round(qaSumAll / qaCountAll) : null,
      avgLatencyMs:
        totalRequests > 0 ? Math.round(totalLatency / totalRequests) : 0,
      totalEstimatedUsd: Number(totalEstimatedUsd.toFixed(4)),
      totalFreeTierSavedUsd: Number(totalFreeTierSavedUsd.toFixed(4)),
    },
    daily,
    byModel,
    byNovel,
  };
}

