import type {
  ChapterBlueprint,
  ChapterSummary,
  StoryArc,
  StoryBible,
} from "../types/novel.ts";
import { packStudioContext, estimateTokensVi } from "./context-packer.ts";
import {
  buildFactoryPrompt,
  detectChapterStructureHint,
  isCorruptedChapterSummary,
} from "./factory.ts";
import type { EvalPromptVersionId } from "./prompt-versions.ts";

export interface BuiltRegressionPrompt {
  promptVersion: EvalPromptVersionId;
  promptText: string;
  chars: number;
  estimatedTokens: number;
  blockCount: number;
}

export interface EvalMetricSnapshot {
  promptVersion: string;
  promptTokens: number;
  outputTokens: number;
  llmCalls: number;
  linterScore: number | null;
  criticScore: number | null;
}

export interface EvalMetricComparison {
  tokenDelta: number;
  tokenDeltaPct: number;
  linterScoreDelta: number | null;
  criticScoreDelta: number | null;
}

function extractTail(paragraphs: string[]): string {
  const selected: string[] = [];
  let chars = 0;
  for (let i = paragraphs.length - 1; i >= 0 && selected.length < 6; i--) {
    const p = paragraphs[i]?.trim();
    if (!p) continue;
    if (selected.length >= 2 && chars + p.length > 3500) break;
    selected.unshift(p);
    chars += p.length;
  }
  return selected.join("\n\n");
}

/**
 * Pure deterministic builder comparing v1-legacy vs v2.0 Context Packer on any chapter case.
 */
export function buildRegressionPromptForVersion(input: {
  version: EvalPromptVersionId;
  novelTitle: string;
  novelSynopsis?: string;
  chapters: Array<{ number: number; title: string; content: string[] }>;
  targetChapter: number;
  bible: StoryBible | null;
  summaries: ChapterSummary[];
  arcs?: StoryArc[];
  blueprint?: ChapterBlueprint | null;
  structureTemplate?: string;
  minWords?: number;
  maxWords?: number;
}): BuiltRegressionPrompt {
  const priorChapters = [...input.chapters]
    .filter((ch) => ch.number < input.targetChapter)
    .sort((a, b) => a.number - b.number);

  const cleanPriorSummaries = input.summaries
    .filter((s) => s.chapterNumber < input.targetChapter && !isCorruptedChapterSummary(s.summary))
    .sort((a, b) => a.chapterNumber - b.chapterNumber);

  const recentSummaries = cleanPriorSummaries.slice(-8);
  const earlierSummaries = cleanPriorSummaries.slice(
    0,
    Math.max(0, cleanPriorSummaries.length - 8)
  );
  const summaryNumbers = new Set(cleanPriorSummaries.map((s) => s.chapterNumber));

  const detectedHint = detectChapterStructureHint(priorChapters);
  const structureGuide = [input.structureTemplate?.trim() ?? "", detectedHint]
    .filter(Boolean)
    .join(" ");

  const recentMissingSummaries = priorChapters
    .slice(-5)
    .filter((ch) => !summaryNumbers.has(ch.number))
    .map((ch) => ({
      number: ch.number,
      title: ch.title,
      snippet: ch.content.slice(0, 2).join(" ").slice(0, 500),
    }));

  const recentFullChapters = priorChapters.slice(-2).map((ch) => ({
    number: ch.number,
    title: ch.title,
    content: ch.content,
  }));

  const previous = priorChapters[priorChapters.length - 1];
  const previousChapterTail = previous ? extractTail(previous.content) : "";

  const arcs = input.arcs ?? [];
  const activeArc =
    arcs.find(
      (a) =>
        input.targetChapter >= a.startChapter && input.targetChapter <= a.endChapter
    ) ??
    arcs.find((a) => a.status === "active") ??
    null;

  if (input.version === "v1-legacy") {
    const promptText = buildFactoryPrompt({
      novelTitle: input.novelTitle,
      novelSynopsis: input.novelSynopsis,
      targetChapter: input.targetChapter,
      bible: input.bible,
      earlierSummaries,
      recentSummaries: cleanPriorSummaries.slice(-6),
      recentMissingSummaries,
      recentFullChapters,
      structureGuide,
      activeArc,
      chapterBlueprint: input.blueprint ?? null,
      previousChapterNumber: previous?.number ?? input.targetChapter - 1,
      previousChapterTitle: previous?.title ?? "",
      previousChapterTail,
      targetWords: input.bible?.targetWords ?? 2500,
      minWords: input.minWords,
      maxWords: input.maxWords,
      promptVersion: "v1",
    });
    return {
      promptVersion: "v1-legacy",
      promptText,
      chars: promptText.length,
      estimatedTokens: estimateTokensVi(promptText.length),
      blockCount: 1,
    };
  }

  const packed = packStudioContext({
    novelTitle: input.novelTitle,
    novelSynopsis: input.novelSynopsis ?? "",
    targetChapter: input.targetChapter,
    bible: input.bible,
    arcs,
    earlierSummaries,
    recentSummaries,
    recentMissingSummaries,
    recentFullChapters,
    recentChaptersMode: "auto",
    structureGuide,
    activeArc,
    chapterBlueprint: input.blueprint ?? null,
    previousChapterNumber: previous?.number ?? input.targetChapter - 1,
    previousChapterTitle: previous?.title ?? "",
    previousChapterTail,
    targetWords: input.bible?.targetWords ?? 2500,
    minWords: input.minWords,
    maxWords: input.maxWords,
    promptVersion: "v2.0",
  });

  return {
    promptVersion: "v2.0",
    promptText: packed.promptUsed,
    chars: packed.promptUsed.length,
    estimatedTokens: packed.estimatedTokens,
    blockCount: packed.blocks.length,
  };
}

export function compareEvalMetrics(
  baseline: EvalMetricSnapshot,
  candidate: EvalMetricSnapshot
): EvalMetricComparison {
  const tokenDelta = candidate.promptTokens - baseline.promptTokens;
  const tokenDeltaPct =
    baseline.promptTokens > 0
      ? Number(((tokenDelta / baseline.promptTokens) * 100).toFixed(1))
      : 0;
  const linterScoreDelta =
    baseline.linterScore !== null && candidate.linterScore !== null
      ? candidate.linterScore - baseline.linterScore
      : null;
  const criticScoreDelta =
    baseline.criticScore !== null && candidate.criticScore !== null
      ? candidate.criticScore - baseline.criticScore
      : null;
  return {
    tokenDelta,
    tokenDeltaPct,
    linterScoreDelta,
    criticScoreDelta,
  };
}

