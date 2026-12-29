import {
  AUTO_SCENE_CHUNKING_MIN_WORDS,
  buildAutoScenePlan,
  buildChapterOutlinePrompt,
  buildChapterSummaryPrompt,
  buildDraftPolishPrompt,
  buildSceneDraftPrompt,
  buildSceneExpansionPrompt,
  buildStoryBibleSyncPrompt,
  buildWordCountRevisionPrompt,
  calibrateWordTargetForPrompt,
  cleanGeneratedProse,
  computeChapterMaxOutputTokens,
  countVietnameseWords,
  CURRENT_PROMPT_VERSION,
  evaluateWordCountDiscipline,
  extractTrailingWords,
  FACTORY_WRITER_SYSTEM_INSTRUCTION,
  hasReachedFactoryStage,
  isCorruptedChapterSummary,
  normalizeFactoryChapterOutput,
  parseChapterSummaryOutput,
  parseFactoryChapter,
  parseStoryBibleSyncOutput,
  reassembleSectionsToChapter,
  resolveEffectiveStageState,
  splitDraftIntoSections,
} from "./factory.ts";
import { ensureSchema, getSql } from "./db.ts";
import {
  buildContinuityCriticPrompt,
  parseContinuityCriticOutput,
} from "./factory-critic.ts";
import {
  applyPolishedDraftDb,
  claimFactoryJobDb,
  FactoryJobConflictError,
  failFactoryJobInfraDb,
  getFactoryDraftContextDb,
  getFactoryOverviewFromStore,
  saveDraftCriticReportDb,
  saveFactoryJobStageDb,
  submitJobResultDb,
  upsertChapterSummaryDb,
  upsertStoryBibleDb,
  type ClaimedFactoryJob,
  type WorkerJobSubmitInput,
} from "./factory-repo.ts";
import { resolveCloudProviderWithPool, type LlmProvider } from "./llm-provider.ts";
import { getNovelFromStore } from "./novel-repo.ts";
import type {
  ContinuityCriticReport,
  FactoryJobStage,
  FactoryJobStagePayload,
  FactoryJobStatus,
  FactoryProvider,
  SceneDraftCheckpoint,
} from "../types/novel.ts";

export function classifyCloudErrorCode(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  if (/429|quota|rate limit/i.test(message)) return "RATE_LIMITED";
  if (/abort|timeout/i.test(message)) return "TIMEOUT";
  if (/blocked|safety|recitation|prohibited/i.test(message)) return "PROVIDER_BLOCKED";
  if (/401|403|api key|unauthorized/i.test(message)) return "AUTH_ERROR";
  return "CLOUD_API_ERROR";
}

export interface CloudPipelineDeps {
  writerProvider: LlmProvider;
  utilityProvider: LlmProvider;
  saveStage: (
    jobId: number,
    workerId: string,
    stage: FactoryJobStage,
    payload: FactoryJobStagePayload
  ) => Promise<void>;
  submitResult: (
    jobId: number,
    input: WorkerJobSubmitInput
  ) => Promise<{
    status: FactoryJobStatus;
    qaScore: number;
    qaNotes: string;
    chapterInserted: boolean;
    idempotent: boolean;
  }>;
  runCritic?: (jobId: number) => Promise<unknown>;
}

/**
 * Executes a single claimed chapter generation pipeline with stage-level checkpoints and task telemetry.
 */
export async function executeCloudJobPipeline(
  job: ClaimedFactoryJob,
  deps: CloudPipelineDeps,
  options: {
    providerType: FactoryProvider;
    signal: AbortSignal;
    timeoutMs: number;
  }
): Promise<{
  status: FactoryJobStatus;
  qaScore: number;
  qaNotes: string;
  stage: FactoryJobStage;
}> {
  const effective = resolveEffectiveStageState({
    stage: job.stage,
    stagePayload: job.stagePayload,
    promptVersion: job.promptVersion,
    expectedPromptVersion: CURRENT_PROMPT_VERSION,
  });

  let stage: FactoryJobStage = effective.stage;
  let payload: FactoryJobStagePayload = {
    ...effective.payload,
    promptVersion: CURRENT_PROMPT_VERSION,
  };

  // Step 1 (Studio Quality): Outline Planner (excludes recentFullChapters to cut ~5K tokens).
  if (!hasReachedFactoryStage(stage, "outline_done") || payload.outline === undefined) {
    let outline = "";
    if (job.productionMode === "studio-quality") {
      const outlinePrompt = buildChapterOutlinePrompt({
        novelTitle: job.novelSlug,
        targetChapter: job.targetChapter,
        targetWords: job.targetWords,
        minWords: job.minWords,
        maxWords: job.maxWords,
        structureGuide: job.structureGuide,
        contextPrompt: job.promptUsed,
        previousChapterTail: job.previousChapterTail,
        includeRecentFullChapters: false,
      });

      outline = await deps.utilityProvider
        .generate(outlinePrompt, {
          signal: options.signal,
          timeoutMs: Math.min(options.timeoutMs, 45_000),
          systemInstruction:
            "Bạn là biên tập viên lập dàn ý tiểu thuyết tiếng Việt. Hãy lập dàn ý phân cảnh chặt chẽ, giữ đúng mạch truyện và phân bổ số chữ chuẩn.",
          temperature: 0.4,
          maxOutputTokens: 2048,
          thinkingBudget: 512,
          taskType: "outline",
          promptVersion: CURRENT_PROMPT_VERSION,
        })
        .catch(() => "");
    }

    stage = "outline_done";
    payload = { ...payload, outline };
    await deps.saveStage(job.id, job.workerId, stage, payload);
  }

  // Step 2: Writer — supports both standard single-pass and resumable scene-by-scene mode
  // (automatically enabled for chapters >= 2,800 words so 3,000-5,000+ word chapters hit target reliably).
  if (!hasReachedFactoryStage(stage, "draft_done") || !payload.draftText) {
    const effectiveScenes =
      Array.isArray(job.sceneBeats) && job.sceneBeats.length >= 2
        ? job.sceneBeats
        : job.targetWords >= AUTO_SCENE_CHUNKING_MIN_WORDS
          ? buildAutoScenePlan({
              targetWords: job.targetWords,
              outline: payload.outline,
            })
          : null;
    const useSceneByScene = Boolean(
      effectiveScenes &&
        effectiveScenes.length >= 2 &&
        (job.writingMode === "scene-by-scene" ||
          job.targetWords >= AUTO_SCENE_CHUNKING_MIN_WORDS)
    );

    if (useSceneByScene && effectiveScenes) {
      const sortedScenes = [...effectiveScenes].sort(
        (a, b) => a.sceneNumber - b.sceneNumber
      );
      const savedMap = new Map<number, SceneDraftCheckpoint>();
      for (const existing of payload.sceneDrafts ?? []) {
        if (existing && typeof existing.text === "string" && existing.text.trim()) {
          savedMap.set(existing.sceneNumber, existing);
        }
      }

      let previousSceneTail = "";
      for (const scene of sortedScenes) {
        const existing = savedMap.get(scene.sceneNumber);
        if (existing) {
          previousSceneTail = extractTrailingWords(existing.text, 300);
          continue;
        }

        const scenePrompt = buildSceneDraftPrompt({
          targetChapter: job.targetChapter,
          workingTitle: job.workingTitle,
          contextPrompt: job.promptUsed,
          allScenes: sortedScenes,
          currentScene: scene,
          previousSceneTail,
          promptVersion: CURRENT_PROMPT_VERSION,
        });

        const rawScene = await deps.writerProvider.generate(scenePrompt, {
          signal: options.signal,
          timeoutMs: options.timeoutMs,
          systemInstruction: FACTORY_WRITER_SYSTEM_INSTRUCTION,
          temperature: 0.7,
          maxOutputTokens: 8192,
          thinkingBudget: 768,
          taskType: "scene_writer",
          promptVersion: CURRENT_PROMPT_VERSION,
        });

        const cleanedScene = cleanGeneratedProse(rawScene)
          .replace(/^#\s*Chương\s+\d+[^\n]*\n*/i, "")
          .replace(/^##\s*\d+[^\n]*\n*/i, "")
          .trim();
        const sceneText = cleanedScene || rawScene.trim();
        const sceneWords = countVietnameseWords(sceneText);

        savedMap.set(scene.sceneNumber, {
          sceneNumber: scene.sceneNumber,
          title: scene.title,
          text: sceneText,
          wordCount: sceneWords,
        });
        previousSceneTail = extractTrailingWords(sceneText, 300);

        const nextDrafts = sortedScenes
          .map((s) => savedMap.get(s.sceneNumber))
          .filter((item): item is SceneDraftCheckpoint => Boolean(item));

        payload = {
          ...payload,
          writingMode: "scene-by-scene",
          sceneDrafts: nextDrafts,
          completedScenes: nextDrafts.length,
          totalScenes: sortedScenes.length,
        };
        // Persist checkpoint while staying in outline_done until all scenes are finished.
        await deps.saveStage(job.id, job.workerId, "outline_done", payload);
      }

      const orderedDrafts = sortedScenes
        .map((s) => savedMap.get(s.sceneNumber))
        .filter((item): item is SceneDraftCheckpoint => Boolean(item));
      const chapterHeading = job.workingTitle?.trim()
        ? `# Chương ${job.targetChapter}: ${job.workingTitle.trim()}`
        : `# Chương ${job.targetChapter}`;
      const assembled = [
        chapterHeading,
        ...orderedDrafts.map(
          (d, idx) => `## ${idx + 1}\n\n${d.text.trim()}`
        ),
      ].join("\n\n");

      const chapterText =
        normalizeFactoryChapterOutput(assembled, job.targetChapter) || assembled;
      const parsed = parseFactoryChapter(chapterText, job.targetChapter);
      const wordCount = countVietnameseWords(
        parsed?.content.join("\n\n") ?? chapterText
      );

      stage = "draft_done";
      payload = {
        ...payload,
        writingMode: "scene-by-scene",
        completedScenes: orderedDrafts.length,
        totalScenes: sortedScenes.length,
        draftText: chapterText,
        title: parsed?.title ?? job.workingTitle,
        paragraphs: parsed?.content,
        wordCount,
      };
      await deps.saveStage(job.id, job.workerId, stage, payload);
    } else {
      const outline = payload.outline ?? "";
      const { promptTargetWords } = calibrateWordTargetForPrompt({
        targetWords: job.targetWords,
        minWords: job.minWords,
        maxWords: job.maxWords,
        promptVersion: CURRENT_PROMPT_VERSION,
      });
      const writerTail = outline.trim()
        ? `\n\n## Dàn ý phân cảnh bắt buộc cho Chương ${job.targetChapter}\n${outline.trim()}`
        : `\n\n## Lưu ý chế độ viết\nTuân thủ ${job.structureGuide || "cấu trúc phân cảnh của truyện"}, đạt khoảng ${promptTargetWords.toLocaleString("vi-VN")} chữ (${job.minWords.toLocaleString("vi-VN")}–${job.maxWords.toLocaleString("vi-VN")} chữ).`;

      const writerPrompt = `${job.promptUsed}${writerTail}`;

      const rawChapter = await deps.writerProvider.generate(writerPrompt, {
        signal: options.signal,
        timeoutMs: options.timeoutMs,
        systemInstruction: FACTORY_WRITER_SYSTEM_INSTRUCTION,
        temperature: 0.7,
        maxOutputTokens: computeChapterMaxOutputTokens(job.targetWords),
        thinkingBudget: 1024,
        taskType: "writer",
        promptVersion: CURRENT_PROMPT_VERSION,
        cacheContext:
          options.providerType === "gemini" &&
          job.enableContextCache &&
          job.staticCachePrefix &&
          job.dynamicPromptSuffix
            ? {
                prefixText: job.staticCachePrefix,
                dynamicSuffix: `${job.dynamicPromptSuffix}${writerTail}`,
                displayName: `mocvan-${job.novelSlug}`,
              }
            : undefined,
      });

      const chapterText = normalizeFactoryChapterOutput(rawChapter, job.targetChapter) || rawChapter;
      const parsed = parseFactoryChapter(chapterText, job.targetChapter);
      const wordCount = countVietnameseWords(parsed?.content.join("\n\n") ?? chapterText);

      stage = "draft_done";
      payload = {
        ...payload,
        draftText: chapterText,
        title: parsed?.title,
        paragraphs: parsed?.content,
        wordCount,
      };
      await deps.saveStage(job.id, job.workerId, stage, payload);
    }
  }

  // Step 3: Word-count discipline — enforce floor without silent -10% drop,
  // using targeted scene expansion first for long chapters, then full revision if needed.
  if (!hasReachedFactoryStage(stage, "length_checked")) {
    let chapterText = payload.draftText ?? "";
    let parsed = parseFactoryChapter(chapterText, job.targetChapter);
    let currentWords =
      payload.wordCount ??
      countVietnameseWords(parsed?.content.join("\n\n") ?? chapterText);

    const discipline = evaluateWordCountDiscipline({
      wordCount: currentWords,
      minWords: job.minWords,
      maxWords: job.maxWords,
      targetWords: job.targetWords,
      toleranceRatio: job.lintConfig?.wordCountToleranceRatio,
    });

    if (!options.signal.aborted && discipline.shouldRevise && currentWords < discipline.softMinWords) {
      const { headingLine, sections } = splitDraftIntoSections(chapterText);
      if (sections.length >= 2) {
        const rankedIndices = sections
          .map((sec, idx) => ({ idx, words: sec.wordCount }))
          .sort((a, b) => a.words - b.words)
          .slice(0, 2)
          .map((item) => item.idx);

        for (const secIdx of rankedIndices) {
          if (options.signal.aborted || currentWords >= discipline.softMinWords) break;
          const targetSec = sections[secIdx];
          const deficit = Math.max(250, job.targetWords - currentWords);
          const desiredSectionWords = targetSec.wordCount + Math.round(deficit * 1.15);

          const expansionPrompt = buildSceneExpansionPrompt({
            targetChapter: job.targetChapter,
            sectionMarker: targetSec.marker,
            sectionText: targetSec.body,
            currentSectionWords: targetSec.wordCount,
            desiredSectionWords,
          });

          const rawExpanded = await deps.writerProvider
            .generate(expansionPrompt, {
              signal: options.signal,
              timeoutMs: Math.min(options.timeoutMs, 90_000),
              systemInstruction: FACTORY_WRITER_SYSTEM_INSTRUCTION,
              temperature: 0.6,
              maxOutputTokens: computeChapterMaxOutputTokens(desiredSectionWords),
              thinkingBudget: 512,
              taskType: "word_count",
              promptVersion: CURRENT_PROMPT_VERSION,
            })
            .catch(() => "");

          const cleanedExpanded = cleanGeneratedProse(rawExpanded)
            .replace(/^#\s*Chương\s+\d+[^\n]*\n*/i, "")
            .replace(/^##\s*\d+[^\n]*\n*/i, "")
            .trim();
          const expandedWords = countVietnameseWords(cleanedExpanded);
          if (cleanedExpanded && expandedWords > targetSec.wordCount) {
            sections[secIdx] = {
              ...targetSec,
              body: cleanedExpanded,
              wordCount: expandedWords,
            };
            const reassembled = reassembleSectionsToChapter(headingLine, sections);
            const reParsed = parseFactoryChapter(reassembled, job.targetChapter);
            if (reParsed) {
              chapterText = reassembled;
              parsed = reParsed;
              currentWords = countVietnameseWords(reParsed.content.join("\n\n"));
            }
          }
        }
      }
    }

    if (
      !options.signal.aborted &&
      discipline.shouldRevise &&
      (currentWords < discipline.softMinWords || currentWords > discipline.softMaxWords)
    ) {
      const revisionPrompt = buildWordCountRevisionPrompt({
        targetChapter: job.targetChapter,
        currentWordCount: currentWords,
        targetWords: job.targetWords,
        minWords: job.minWords,
        maxWords: job.maxWords,
        draftText: chapterText,
      });
      const revisedRaw = await deps.writerProvider
        .generate(revisionPrompt, {
          signal: options.signal,
          timeoutMs: Math.min(options.timeoutMs, 120_000),
          systemInstruction: FACTORY_WRITER_SYSTEM_INSTRUCTION,
          temperature: 0.5,
          maxOutputTokens: computeChapterMaxOutputTokens(job.targetWords),
          thinkingBudget: 512,
          taskType: "word_count",
          promptVersion: CURRENT_PROMPT_VERSION,
        })
        .catch(() => "");
      const revisedNormalized = normalizeFactoryChapterOutput(revisedRaw, job.targetChapter);
      const revisedParsed = parseFactoryChapter(revisedNormalized, job.targetChapter);
      const revisedWords = countVietnameseWords(
        revisedParsed?.content.join("\n\n") ?? revisedNormalized
      );
      if (
        revisedParsed &&
        Math.abs(revisedWords - job.targetWords) < Math.abs(currentWords - job.targetWords)
      ) {
        chapterText = revisedNormalized;
        parsed = revisedParsed;
        currentWords = revisedWords;
      }
    }

    stage = "length_checked";
    payload = {
      ...payload,
      draftText: chapterText,
      title: parsed?.title ?? payload.title,
      paragraphs: parsed?.content ?? payload.paragraphs,
      wordCount: currentWords,
    };
    await deps.saveStage(job.id, job.workerId, stage, payload);
  }

  // Step 4: Structured memory extraction with checkpoint before final submit.
  if (!hasReachedFactoryStage(stage, "summary_done") || !payload.summary) {
    const chapterText = payload.draftText ?? "";
    const summaryPrompt = buildChapterSummaryPrompt({
      chapterNumber: job.targetChapter,
      title: payload.title,
      chapterText,
    });

    const rawSummary = await deps.utilityProvider.generate(summaryPrompt, {
      signal: options.signal,
      timeoutMs: Math.min(options.timeoutMs, 60_000),
      temperature: 0.3,
      maxOutputTokens: 4096,
      thinkingBudget: 0,
      responseMimeType: "application/json",
      taskType: "summary",
      promptVersion: CURRENT_PROMPT_VERSION,
    });

    const structured = parseChapterSummaryOutput(rawSummary);
    stage = "summary_done";
    payload = {
      ...payload,
      summary: structured.summary,
      keyEvents: structured.keyEvents,
      characterStates: structured.characterStates,
    };
    await deps.saveStage(job.id, job.workerId, stage, payload);
  }

  const result = await deps.submitResult(job.id, {
    workerId: job.workerId,
    title: payload.title,
    content: payload.draftText ?? "",
    summary: payload.summary,
    keyEvents: payload.keyEvents,
    characterStates: payload.characterStates,
    stage,
  });

  if (
    result.status === "qa_review" &&
    job.enableCritic &&
    !options.signal.aborted &&
    !hasReachedFactoryStage(stage, "critic_done") &&
    deps.runCritic
  ) {
    await deps.runCritic(job.id).catch(() => null);
    stage = "critic_done";
  }

  return {
    status: result.status,
    qaScore: result.qaScore,
    qaNotes: result.qaNotes,
    stage,
  };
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
    promptVersion: CURRENT_PROMPT_VERSION,
  });
  const utilityProvider =
    (await resolveCloudProviderWithPool(options.providerType, {
      role: "utility",
      taskType: "utility",
      novelSlug: options.novelSlug,
      jobId: job.id,
      promptVersion: CURRENT_PROMPT_VERSION,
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
    const result = await executeCloudJobPipeline(
      job,
      {
        writerProvider,
        utilityProvider,
        saveStage: saveFactoryJobStageDb,
        submitResult: submitJobResultDb,
        runCritic: (jobId) =>
          runContinuityCriticWithCloud({
            jobId,
            preferredProvider: options.providerType,
            signal: options.signal,
            timeoutMs: Math.min(timeoutMs, 60_000),
          }),
      },
      {
        providerType: options.providerType,
        signal: options.signal,
        timeoutMs,
      }
    );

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
  options?: { role?: "writer" | "utility"; taskType?: string; novelSlug?: string; jobId?: number }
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
    getFactoryOverviewFromStore({ novelSlug: options.novelSlug }),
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
      taskType: "sync_memory",
      promptVersion: CURRENT_PROMPT_VERSION,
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
        loreGlossary: existingBible?.loreGlossary ?? "",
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

export async function polishJobDraftWithCloud(options: {
  jobId: number;
  instruction: string;
  currentTitle?: string;
  currentContent?: string[];
  preferredProvider?: FactoryProvider;
  signal: AbortSignal;
  timeoutMs?: number;
}): Promise<{
  title: string;
  content: string[];
  summary: string;
  qaJson: Record<string, unknown>;
  qaScore: number;
  qaNotes: string;
  providerUsed: "gemini" | "zai-api";
  modelUsed?: string;
  keyUsed?: string;
}> {
  const ctx = await getFactoryDraftContextDb(options.jobId);
  if (!ctx) {
    throw new FactoryJobConflictError("Không tìm thấy bản nháp cho job này.");
  }
  if (ctx.context.status !== "qa_review") {
    throw new FactoryJobConflictError("Chỉ có thể biên tập AI khi job ở trạng thái qa_review.");
  }

  const pickedWriter = await pickAvailableCloudProvider(options.preferredProvider, {
    role: "writer",
    taskType: "polish",
    novelSlug: ctx.context.novelSlug,
    jobId: options.jobId,
  });
  if (!pickedWriter) {
    throw new Error("Chưa cấu hình API key cloud (Gemini hoặc Z.ai API).");
  }
  const utilityProvider =
    (await resolveCloudProviderWithPool(pickedWriter.providerType, {
      role: "utility",
      taskType: "summary",
      novelSlug: ctx.context.novelSlug,
      jobId: options.jobId,
    })) ?? pickedWriter.provider;

  const baseTitle = options.currentTitle?.trim() || ctx.draft.title;
  const baseParagraphs =
    options.currentContent && options.currentContent.length > 0
      ? options.currentContent.map((p) => p.trim()).filter(Boolean)
      : ctx.draft.content;

  const polishPrompt = buildDraftPolishPrompt({
    novelTitle: ctx.context.novelTitle,
    targetChapter: ctx.context.targetChapter,
    targetWords: ctx.context.targetWords,
    minWords: ctx.context.minWords,
    maxWords: ctx.context.maxWords,
    instruction: options.instruction,
    currentTitle: baseTitle,
    currentContent: baseParagraphs.join("\n\n"),
    bible: ctx.context.bible,
    previousEnding: ctx.context.previousEnding,
  });

  const timeoutMs = options.timeoutMs ?? 120_000;
  const rawPolished = await pickedWriter.provider.generate(polishPrompt, {
    signal: options.signal,
    timeoutMs,
    systemInstruction: FACTORY_WRITER_SYSTEM_INSTRUCTION,
    temperature: 0.65,
    maxOutputTokens: 16384,
    thinkingBudget: 1024,
    taskType: "polish",
    promptVersion: CURRENT_PROMPT_VERSION,
  });

  const normalized = normalizeFactoryChapterOutput(
    rawPolished,
    ctx.context.targetChapter
  );
  const parsed = parseFactoryChapter(normalized, ctx.context.targetChapter);
  if (!parsed || parsed.content.length === 0) {
    throw new Error("AI không trả về nội dung chương hợp lệ sau khi biên tập.");
  }

  const nextTitle = parsed.title
    ? `# Chương ${ctx.context.targetChapter}: ${parsed.title}`
    : baseTitle;

  const summaryPrompt = buildChapterSummaryPrompt({
    chapterNumber: ctx.context.targetChapter,
    title: parsed.title,
    chapterText: normalized || rawPolished,
  });

  const rawSummary = await utilityProvider
    .generate(summaryPrompt, {
      signal: options.signal,
      timeoutMs: Math.min(timeoutMs, 60_000),
      temperature: 0.3,
      maxOutputTokens: 4096,
      thinkingBudget: 0,
      responseMimeType: "application/json",
      taskType: "summary",
      promptVersion: CURRENT_PROMPT_VERSION,
    })
    .catch(() => "");

  const structured = rawSummary
    ? parseChapterSummaryOutput(rawSummary)
    : { summary: ctx.draft.summary, keyEvents: "", characterStates: "" };

  const saved = await applyPolishedDraftDb(options.jobId, {
    instruction: options.instruction,
    title: nextTitle,
    content: parsed.content,
    summary: structured.summary || ctx.draft.summary,
    keyEvents: structured.keyEvents,
    characterStates: structured.characterStates,
  });

  return {
    ...saved,
    providerUsed: pickedWriter.providerType,
    modelUsed: pickedWriter.provider.getLastUsedModel?.(),
    keyUsed: pickedWriter.provider.getLastUsedKeyLabel?.(),
  };
}

export async function runContinuityCriticWithCloud(options: {
  jobId: number;
  preferredProvider?: FactoryProvider;
  signal: AbortSignal;
  timeoutMs?: number;
}): Promise<{
  report: ContinuityCriticReport;
  qaJson: Record<string, unknown>;
  providerUsed: "gemini" | "zai-api";
  modelUsed?: string;
  keyUsed?: string;
}> {
  const ctx = await getFactoryDraftContextDb(options.jobId);
  if (!ctx) {
    throw new FactoryJobConflictError("Không tìm thấy bản nháp cho job này.");
  }
  if (ctx.context.status !== "qa_review") {
    throw new FactoryJobConflictError("Chỉ chạy Continuity Critic cho bản nháp ở trạng thái qa_review.");
  }

  const picked = await pickAvailableCloudProvider(options.preferredProvider, {
    role: "utility",
    taskType: "critic",
    novelSlug: ctx.context.novelSlug,
    jobId: options.jobId,
  });
  if (!picked) {
    throw new Error("Chưa cấu hình API key cloud (Gemini hoặc Z.ai API).");
  }

  await ensureSchema();
  const sql = getSql();
  const summaryRows = await sql<
    Array<{
      chapter_number: number;
      summary: string;
      key_events: string;
      character_states: string;
    }>
  >`
    SELECT chapter_number, summary, key_events, character_states
    FROM chapter_summaries
    WHERE novel_slug = ${ctx.context.novelSlug}
      AND chapter_number < ${ctx.context.targetChapter}
    ORDER BY chapter_number DESC
    LIMIT 5
  `;

  const criticPrompt = buildContinuityCriticPrompt({
    novelTitle: ctx.context.novelTitle,
    targetChapter: ctx.context.targetChapter,
    bible: ctx.context.bible,
    recentSummaries: summaryRows
      .reverse()
      .map((row) => ({
        chapterNumber: row.chapter_number,
        summary: row.summary,
        keyEvents: row.key_events,
        characterStates: row.character_states,
      }))
      .filter((s) => !isCorruptedChapterSummary(s.summary)),
    previousEnding: ctx.context.previousEnding,
    blueprint: ctx.context.blueprint,
    draftTitle: ctx.draft.title,
    paragraphs: ctx.draft.content,
  });

  const raw = await picked.provider.generate(criticPrompt, {
    signal: options.signal,
    timeoutMs: options.timeoutMs ?? 60_000,
    temperature: 0.25,
    maxOutputTokens: 4096,
    thinkingBudget: 256,
    responseMimeType: "application/json",
    taskType: "critic",
    promptVersion: CURRENT_PROMPT_VERSION,
  });

  const report = parseContinuityCriticOutput(raw);
  if (!report) {
    throw new Error("AI Critic không trả về JSON hợp lệ.");
  }

  const qaJson = await saveDraftCriticReportDb(options.jobId, report);
  return {
    report,
    qaJson,
    providerUsed: picked.providerType,
    modelUsed: picked.provider.getLastUsedModel?.(),
    keyUsed: picked.provider.getLastUsedKeyLabel?.(),
  };
}
