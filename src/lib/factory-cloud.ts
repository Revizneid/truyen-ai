import {
  buildChapterSummaryPrompt,
  buildStoryBibleSyncPrompt,
  FACTORY_WRITER_SYSTEM_INSTRUCTION,
  normalizeFactoryChapterOutput,
  parseChapterSummaryOutput,
  parseFactoryChapter,
  parseStoryBibleSyncOutput,
} from "./factory.ts";
import {
  claimFactoryJobDb,
  failFactoryJobInfraDb,
  getFactoryOverviewFromStore,
  submitJobResultDb,
  upsertChapterSummaryDb,
  upsertStoryBibleDb,
} from "./factory-repo.ts";
import { resolveCloudProvider, type LlmProvider } from "./llm-provider.ts";
import { getNovelFromStore } from "./novel-repo.ts";
import type { FactoryJobStatus, FactoryProvider } from "../types/novel.ts";

export function classifyCloudErrorCode(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  if (/429|quota|rate limit/i.test(message)) return "RATE_LIMITED";
  if (/abort|timeout/i.test(message)) return "TIMEOUT";
  if (/blocked|safety|recitation|prohibited/i.test(message)) return "PROVIDER_BLOCKED";
  if (/401|403|api key|unauthorized/i.test(message)) return "AUTH_ERROR";
  return "CLOUD_API_ERROR";
}

export async function runSingleCloudFactoryJob(options: {
  novelSlug: string;
  providerType: FactoryProvider;
  workerId: string;
  signal: AbortSignal;
  timeoutMs?: number;
}): Promise<{
  claimed: boolean;
  jobId?: number;
  targetChapter?: number;
  status?: FactoryJobStatus;
  qaScore?: number;
  qaNotes?: string;
  errorCode?: string;
  errorMessage?: string;
}> {
  const provider = resolveCloudProvider(options.providerType);
  if (!provider) {
    throw new Error(`Provider "${options.providerType}" chưa được cấu hình API key.`);
  }

  const job = await claimFactoryJobDb("cloud", options.workerId, options.novelSlug);
  if (!job) {
    return { claimed: false };
  }

  const timeoutMs = options.timeoutMs ?? 120_000;
  try {
    const rawChapter = await provider.generate(job.promptUsed, {
      signal: options.signal,
      timeoutMs,
      systemInstruction: FACTORY_WRITER_SYSTEM_INSTRUCTION,
      temperature: 0.7,
      maxOutputTokens: 16384,
      thinkingBudget: 2048,
    });

    const chapterText = normalizeFactoryChapterOutput(rawChapter, job.targetChapter);
    const parsed = parseFactoryChapter(chapterText, job.targetChapter);

    const summaryPrompt = buildChapterSummaryPrompt({
      chapterNumber: job.targetChapter,
      title: parsed?.title,
      chapterText: chapterText || rawChapter,
    });

    const rawSummary = await provider.generate(summaryPrompt, {
      signal: options.signal,
      timeoutMs: Math.min(timeoutMs, 60_000),
      temperature: 0.3,
      maxOutputTokens: 1024,
      thinkingBudget: 0,
      responseMimeType: "application/json",
    });

    const structured = parseChapterSummaryOutput(rawSummary);
    const result = await submitJobResultDb(job.id, {
      workerId: options.workerId,
      title: parsed?.title,
      content: chapterText || rawChapter,
      summary: structured.summary,
      keyEvents: structured.keyEvents,
      characterStates: structured.characterStates,
    });

    return {
      claimed: true,
      jobId: job.id,
      targetChapter: job.targetChapter,
      status: result.status,
      qaScore: result.qaScore,
      qaNotes: result.qaNotes,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Cloud generation failed";
    const code = classifyCloudErrorCode(error);
    await failFactoryJobInfraDb(job.id, {
      workerId: options.workerId,
      code,
      message: message.slice(0, 500),
    });
    return {
      claimed: true,
      jobId: job.id,
      targetChapter: job.targetChapter,
      errorCode: code,
      errorMessage: message,
    };
  }
}

export function pickAvailableCloudProvider(preferred?: FactoryProvider): {
  providerType: "gemini" | "zai-api";
  provider: LlmProvider;
} | null {
  const candidates: Array<"gemini" | "zai-api"> =
    preferred === "zai-api"
      ? ["zai-api", "gemini"]
      : ["gemini", "zai-api"];

  for (const candidate of candidates) {
    const instance = resolveCloudProvider(candidate);
    if (instance) {
      return { providerType: candidate, provider: instance };
    }
  }
  return null;
}

export async function syncNovelMemoryWithCloud(options: {
  novelSlug: string;
  providerOverride?: FactoryProvider;
  maxMissingChapters?: number;
  syncBible?: boolean;
  timeoutMs?: number;
}): Promise<{
  providerUsed: "gemini" | "zai-api";
  summariesCreated: number;
  processedChapters: number[];
  bibleUpdated: boolean;
}> {
  const [{ novel }, overview] = await Promise.all([
    getNovelFromStore(options.novelSlug),
    getFactoryOverviewFromStore(),
  ]);
  if (!novel) {
    throw new Error(`Truyện "${options.novelSlug}" không tồn tại.`);
  }

  const pipeline = overview.pipelines.find((p) => p.novelSlug === options.novelSlug);
  const picked = pickAvailableCloudProvider(options.providerOverride ?? pipeline?.provider);
  if (!picked) {
    throw new Error("Chưa cấu hình GEMINI_API_KEY hoặc ZAI_API_KEY trên server.");
  }

  const existingSummaries = overview.summaries.filter((s) => s.novelSlug === options.novelSlug);
  const summaryMap = new Map(existingSummaries.map((s) => [s.chapterNumber, s]));
  const sortedChapters = [...novel.chapters].sort((a, b) => a.number - b.number);
  const maxMissing = Math.min(8, Math.max(1, options.maxMissingChapters ?? 5));

  // Prioritize the most recent chapters missing summaries so switching AI models stays immediately coherent.
  const missingChapters = sortedChapters
    .filter((ch) => !summaryMap.has(ch.number))
    .slice(-maxMissing);

  const controller = new AbortController();
  const timeoutMs = options.timeoutMs ?? 60_000;
  const processedChapters: number[] = [];

  for (const chapter of missingChapters) {
    const prevSummary = summaryMap.get(chapter.number - 1)?.summary;
    const prompt = buildChapterSummaryPrompt({
      chapterNumber: chapter.number,
      title: chapter.title,
      chapterText: chapter.content.join("\n\n"),
      previousSummary: prevSummary,
    });
    const raw = await picked.provider.generate(prompt, {
      signal: controller.signal,
      timeoutMs,
      temperature: 0.3,
      maxOutputTokens: 1024,
      thinkingBudget: 0,
      responseMimeType: "application/json",
    });
    const parsed = parseChapterSummaryOutput(raw);
    if (!parsed.summary) continue;

    await upsertChapterSummaryDb({
      novelSlug: options.novelSlug,
      chapterNumber: chapter.number,
      summary: parsed.summary,
      keyEvents: parsed.keyEvents,
      characterStates: parsed.characterStates,
    });
    summaryMap.set(chapter.number, {
      novelSlug: options.novelSlug,
      chapterNumber: chapter.number,
      summary: parsed.summary,
      keyEvents: parsed.keyEvents,
      characterStates: parsed.characterStates,
      createdAt: new Date().toISOString(),
    });
    processedChapters.push(chapter.number);
  }

  let bibleUpdated = false;
  if (options.syncBible !== false && sortedChapters.length > 0) {
    const existingBible = overview.bibles.find((b) => b.novelSlug === options.novelSlug) ?? null;
    const recentChapters = sortedChapters.slice(-6);
    const digests = recentChapters.map((ch) => {
      const sum = summaryMap.get(ch.number);
      if (sum) {
        const extra = [
          sum.keyEvents ? `Sự kiện: ${sum.keyEvents}` : "",
          sum.characterStates ? `Nhân vật: ${sum.characterStates}` : "",
        ]
          .filter(Boolean)
          .join(" | ");
        return {
          number: ch.number,
          title: ch.title,
          excerpt: extra ? `${sum.summary}\n${extra}` : sum.summary,
        };
      }
      return {
        number: ch.number,
        title: ch.title,
        excerpt: ch.content.slice(0, 2).join(" ").slice(0, 600),
      };
    });

    const biblePrompt = buildStoryBibleSyncPrompt({
      novelTitle: novel.title,
      novelSynopsis: novel.synopsis,
      existingBible,
      chapterDigests: digests,
    });

    const rawBible = await picked.provider.generate(biblePrompt, {
      signal: controller.signal,
      timeoutMs,
      temperature: 0.3,
      maxOutputTokens: 2048,
      thinkingBudget: 512,
      responseMimeType: "application/json",
    });
    const parsedBible = parseStoryBibleSyncOutput(rawBible);
    if (parsedBible) {
      await upsertStoryBibleDb({
        novelSlug: options.novelSlug,
        worldRules: parsedBible.worldRules ?? existingBible?.worldRules ?? "",
        characters: parsedBible.characters ?? existingBible?.characters ?? "",
        plotOutline: parsedBible.plotOutline ?? existingBible?.plotOutline ?? "",
        styleGuide: parsedBible.styleGuide ?? existingBible?.styleGuide ?? "",
        currentArc: parsedBible.currentArc ?? existingBible?.currentArc ?? "",
        targetWords: existingBible?.targetWords ?? 2500,
      });
      bibleUpdated = true;
    }
  }

  if (processedChapters.length === 0 && !bibleUpdated && missingChapters.length > 0) {
    throw new Error("Không trích xuất được tóm tắt từ phản hồi AI.");
  }

  return {
    providerUsed: picked.providerType,
    summariesCreated: processedChapters.length,
    processedChapters,
    bibleUpdated,
  };
}
