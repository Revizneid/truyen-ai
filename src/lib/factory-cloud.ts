import {
  buildChapterOutlinePrompt,
  buildChapterSummaryPrompt,
  buildStoryBibleSyncPrompt,
  buildWordCountRevisionPrompt,
  countVietnameseWords,
  FACTORY_WRITER_SYSTEM_INSTRUCTION,
  isCorruptedChapterSummary,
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
import { resolveCloudProviderWithPool, type LlmProvider } from "./llm-provider.ts";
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
  modelUsed?: string;
  keyUsed?: string;
  errorCode?: string;
  errorMessage?: string;
}> {
  const job = await claimFactoryJobDb("cloud", options.workerId, options.novelSlug);
  if (!job) {
    return { claimed: false };
  }

  const writerProvider = await resolveCloudProviderWithPool(options.providerType, {
    role: "writer",
    taskType: "writer",
    novelSlug: options.novelSlug,
    jobId: job.id,
  });
  const utilityProvider =
    (await resolveCloudProviderWithPool(options.providerType, {
      role: "utility",
      taskType: "utility",
      novelSlug: options.novelSlug,
      jobId: job.id,
    })) ?? writerProvider;
  if (!writerProvider || !utilityProvider) {
    await failFactoryJobInfraDb(job.id, {
      workerId: options.workerId,
      code: "AUTH_ERROR",
      message: `Provider "${options.providerType}" chưa được cấu hình API key.`,
    });
    throw new Error(`Provider "${options.providerType}" chưa được cấu hình API key.`);
  }

  const timeoutMs = options.timeoutMs ?? 120_000;
  try {
    // Step 1: Outline Planner — locks scene structure and word budget before full prose generation.
    const outlinePrompt = buildChapterOutlinePrompt({
      novelTitle: job.novelSlug,
      targetChapter: job.targetChapter,
      targetWords: job.targetWords,
      minWords: job.minWords,
      maxWords: job.maxWords,
      structureGuide: job.structureGuide,
      contextPrompt: job.promptUsed,
    });

    const outline = await utilityProvider
      .generate(outlinePrompt, {
        signal: options.signal,
        timeoutMs: Math.min(timeoutMs, 45_000),
        systemInstruction:
          "Bạn là biên tập viên lập dàn ý tiểu thuyết tiếng Việt. Hãy lập dàn ý phân cảnh chặt chẽ, giữ đúng mạch truyện và phân bổ số chữ chuẩn.",
        temperature: 0.4,
        maxOutputTokens: 2048,
        thinkingBudget: 512,
      })
      .catch(() => "");

    const writerPrompt = outline.trim()
      ? `${job.promptUsed}\n\n## Dàn ý phân cảnh bắt buộc cho Chương ${job.targetChapter}\n${outline.trim()}`
      : job.promptUsed;

    // Step 2: Writer — generates full chapter using multi-tier context + outline.
    const rawChapter = await writerProvider.generate(writerPrompt, {
      signal: options.signal,
      timeoutMs,
      systemInstruction: FACTORY_WRITER_SYSTEM_INSTRUCTION,
      temperature: 0.7,
      maxOutputTokens: 16384,
      thinkingBudget: 1024,
    });

    let chapterText = normalizeFactoryChapterOutput(rawChapter, job.targetChapter);
    let parsed = parseFactoryChapter(chapterText, job.targetChapter);

    // Step 3: Word-count discipline pass if draft falls outside [minWords, maxWords].
    const initialWords = countVietnameseWords(parsed?.content.join("\n\n") ?? chapterText);
    if (
      !options.signal.aborted &&
      initialWords > 0 &&
      (initialWords < job.minWords || initialWords > job.maxWords)
    ) {
      const revisionPrompt = buildWordCountRevisionPrompt({
        targetChapter: job.targetChapter,
        currentWordCount: initialWords,
        targetWords: job.targetWords,
        minWords: job.minWords,
        maxWords: job.maxWords,
        draftText: chapterText || rawChapter,
      });
      const revisedRaw = await utilityProvider
        .generate(revisionPrompt, {
          signal: options.signal,
          timeoutMs: Math.min(timeoutMs, 90_000),
          systemInstruction: FACTORY_WRITER_SYSTEM_INSTRUCTION,
          temperature: 0.5,
          maxOutputTokens: 16384,
          thinkingBudget: 512,
        })
        .catch(() => "");
      const revisedNormalized = normalizeFactoryChapterOutput(revisedRaw, job.targetChapter);
      const revisedParsed = parseFactoryChapter(revisedNormalized, job.targetChapter);
      const revisedWords = countVietnameseWords(
        revisedParsed?.content.join("\n\n") ?? revisedNormalized
      );
      if (
        revisedParsed &&
        Math.abs(revisedWords - job.targetWords) < Math.abs(initialWords - job.targetWords)
      ) {
        chapterText = revisedNormalized;
        parsed = revisedParsed;
      }
    }

    // Step 4: Structured memory extraction with generous output token budget to avoid truncation.
    const summaryPrompt = buildChapterSummaryPrompt({
      chapterNumber: job.targetChapter,
      title: parsed?.title,
      chapterText: chapterText || rawChapter,
    });

    const rawSummary = await utilityProvider.generate(summaryPrompt, {
      signal: options.signal,
      timeoutMs: Math.min(timeoutMs, 60_000),
      temperature: 0.3,
      maxOutputTokens: 4096,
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
      modelUsed: writerProvider.getLastUsedModel?.(),
      keyUsed: writerProvider.getLastUsedKeyLabel?.(),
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

export async function pickAvailableCloudProvider(
  preferred?: FactoryProvider,
  options?: { role?: "writer" | "utility"; taskType?: string; novelSlug?: string }
): Promise<{
  providerType: "gemini" | "zai-api";
  provider: LlmProvider;
} | null> {
  const candidates: Array<"gemini" | "zai-api"> =
    preferred === "zai-api"
      ? ["zai-api", "gemini"]
      : ["gemini", "zai-api"];

  for (const candidate of candidates) {
    const instance = await resolveCloudProviderWithPool(candidate, options);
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
  modelUsed?: string;
  keyUsed?: string;
  summariesCreated: number;
  processedChapters: number[];
  bibleUpdated: boolean;
  totalChapters: number;
  cleanSummaryCount: number;
  corruptedCount: number;
  remainingCount: number;
}> {
  const [{ novel }, overview] = await Promise.all([
    getNovelFromStore(options.novelSlug),
    getFactoryOverviewFromStore(),
  ]);
  if (!novel) {
    throw new Error(`Truyện "${options.novelSlug}" không tồn tại.`);
  }

  const pipeline = overview.pipelines.find((p) => p.novelSlug === options.novelSlug);
  const picked = await pickAvailableCloudProvider(options.providerOverride ?? pipeline?.provider, {
    role: "utility",
    taskType: "sync_memory",
    novelSlug: options.novelSlug,
  });
  if (!picked) {
    throw new Error("Chưa cấu hình GEMINI_API_KEY hoặc ZAI_API_KEY trên server.");
  }

  const existingSummaries = overview.summaries.filter((s) => s.novelSlug === options.novelSlug);
  const summaryMap = new Map(existingSummaries.map((s) => [s.chapterNumber, s]));
  const sortedChapters = [...novel.chapters].sort((a, b) => a.number - b.number);
  const maxBatch = Math.min(8, Math.max(1, options.maxMissingChapters ?? 3));

  const needsSync = sortedChapters.filter((ch) => {
    const existing = summaryMap.get(ch.number);
    return !existing || isCorruptedChapterSummary(existing.summary);
  });

  // Process in ascending order so earlier chapters feed sequential previousSummary context.
  const batch = needsSync.slice(0, maxBatch);

  const controller = new AbortController();
  const timeoutMs = options.timeoutMs ?? 60_000;
  const processedChapters: number[] = [];

  for (const chapter of batch) {
    const prev = summaryMap.get(chapter.number - 1);
    const prevSummary =
      prev && !isCorruptedChapterSummary(prev.summary) ? prev.summary : undefined;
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
      maxOutputTokens: 4096,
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

  if (processedChapters.length === 0 && batch.length > 0) {
    throw new Error("Không trích xuất được tóm tắt hợp lệ từ phản hồi AI.");
  }

  let cleanSummaryCount = 0;
  let corruptedCount = 0;
  let remainingCount = 0;
  for (const ch of sortedChapters) {
    const item = summaryMap.get(ch.number);
    if (!item) {
      remainingCount += 1;
    } else if (isCorruptedChapterSummary(item.summary)) {
      corruptedCount += 1;
      remainingCount += 1;
    } else {
      cleanSummaryCount += 1;
    }
  }

  let bibleUpdated = false;
  if (options.syncBible !== false && sortedChapters.length > 0) {
    const existingBible = overview.bibles.find((b) => b.novelSlug === options.novelSlug) ?? null;
    // Synthesize Master Bible across ALL chapters (clean summaries + recent full excerpts).
    const recentSet = new Set(sortedChapters.slice(-3).map((c) => c.number));
    const digests = sortedChapters.map((ch) => {
      const sum = summaryMap.get(ch.number);
      if (sum && !isCorruptedChapterSummary(sum.summary)) {
        const extra = [
          sum.keyEvents ? `Sự kiện: ${sum.keyEvents}` : "",
          sum.characterStates ? `Nhân vật: ${sum.characterStates}` : "",
        ]
          .filter(Boolean)
          .join(" | ");
        const tail = recentSet.has(ch.number)
          ? `\nTrích đoạn cuối: ${ch.content.slice(-2).join(" ").slice(0, 450)}`
          : "";
        return {
          number: ch.number,
          title: ch.title,
          excerpt: `${sum.summary}${extra ? `\n${extra}` : ""}${tail}`,
        };
      }
      return {
        number: ch.number,
        title: ch.title,
        excerpt: ch.content.slice(0, 2).join(" ").slice(0, 450),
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
      timeoutMs: Math.max(timeoutMs, 90_000),
      temperature: 0.3,
      maxOutputTokens: 8192,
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

  return {
    providerUsed: picked.providerType,
    modelUsed: picked.provider.getLastUsedModel?.(),
    keyUsed: picked.provider.getLastUsedKeyLabel?.(),
    summariesCreated: processedChapters.length,
    processedChapters,
    bibleUpdated,
    totalChapters: sortedChapters.length,
    cleanSummaryCount,
    corruptedCount,
    remainingCount,
  };
}
