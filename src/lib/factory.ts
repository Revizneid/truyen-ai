import type {
  ChapterBlueprint,
  ChapterSummary,
  FactoryJobStage,
  FactoryJobStagePayload,
  LintIssue,
  StoryArc,
  StoryBible,
} from "../types/novel.ts";
import { formatBlueprintForWriterPrompt } from "./studio.ts";

export const CURRENT_PROMPT_VERSION = "v2.0";
export const LEGACY_PROMPT_VERSION = "v1";
export const DEFAULT_WORD_COUNT_TOLERANCE_RATIO = 0;
export const AUTO_SCENE_CHUNKING_MIN_WORDS = 2800;

export const FACTORY_JOB_STAGE_ORDER: readonly FactoryJobStage[] = [
  "queued",
  "outline_done",
  "draft_done",
  "length_checked",
  "summary_done",
  "critic_done",
] as const;

export function hasReachedFactoryStage(
  current: FactoryJobStage | undefined,
  target: FactoryJobStage
): boolean {
  const curIdx = FACTORY_JOB_STAGE_ORDER.indexOf(current ?? "queued");
  const targetIdx = FACTORY_JOB_STAGE_ORDER.indexOf(target);
  if (curIdx < 0 || targetIdx < 0) return false;
  return curIdx >= targetIdx;
}

export function resolveEffectiveStageState(input: {
  stage?: FactoryJobStage | string | null;
  stagePayload?: FactoryJobStagePayload | null;
  promptVersion?: string | null;
  expectedPromptVersion?: string;
}): {
  stage: FactoryJobStage;
  payload: FactoryJobStagePayload;
  invalidated: boolean;
} {
  const expectedVersion = input.expectedPromptVersion ?? CURRENT_PROMPT_VERSION;
  const rawStage = (input.stage ?? "queued") as FactoryJobStage;
  const stageValid = FACTORY_JOB_STAGE_ORDER.includes(rawStage);
  const rawPayload =
    input.stagePayload && typeof input.stagePayload === "object"
      ? input.stagePayload
      : {};
  const payloadVersion =
    typeof rawPayload.promptVersion === "string" ? rawPayload.promptVersion : undefined;

  if (
    !stageValid ||
    rawStage === "queued" ||
    (payloadVersion && payloadVersion !== expectedVersion) ||
    Boolean(input.promptVersion && input.promptVersion !== expectedVersion)
  ) {
    return {
      stage: "queued",
      payload: { promptVersion: expectedVersion },
      invalidated: Boolean(stageValid && rawStage !== "queued"),
    };
  }

  return {
    stage: rawStage,
    payload: {
      ...rawPayload,
      promptVersion: payloadVersion ?? expectedVersion,
    },
    invalidated: false,
  };
}

export function computeChapterMaxOutputTokens(targetWords: number): number {
  const safeWords = Math.max(500, Math.round(targetWords || 2500));
  // Vietnamese words average ~2.0-2.4 tokens plus thinking/formatting overhead
  return Math.min(24_576, Math.max(8_192, Math.round(safeWords * 2.8) + 2_048));
}

export function calibrateWordTargetForPrompt(input: {
  targetWords: number;
  minWords?: number;
  maxWords?: number;
  promptVersion?: string;
}): { promptTargetWords: number; calibrated: boolean } {
  const baseTarget = Math.max(300, Math.round(input.targetWords || 2500));
  if (input.promptVersion === LEGACY_PROMPT_VERSION) {
    return { promptTargetWords: baseTarget, calibrated: false };
  }
  const boostFactor = baseTarget >= 3000 ? 1.2 : 1.15;
  const boosted = Math.max(
    Math.round(baseTarget * boostFactor),
    input.minWords ? Math.round(input.minWords * 1.15) : 0
  );
  const softPromptCap = Math.max(
    input.maxWords && input.maxWords > 0 ? input.maxWords : 0,
    Math.round(baseTarget * 1.25)
  );
  const capped = Math.min(softPromptCap, boosted);
  return {
    promptTargetWords: Math.max(baseTarget, capped),
    calibrated: capped !== baseTarget,
  };
}

export function resolveWordCountToleranceRatio(customRatio?: number): number {
  const raw =
    customRatio ??
    (process.env.FACTORY_WORD_TOLERANCE_RATIO !== undefined
      ? Number(process.env.FACTORY_WORD_TOLERANCE_RATIO)
      : DEFAULT_WORD_COUNT_TOLERANCE_RATIO);
  if (!Number.isFinite(raw)) return DEFAULT_WORD_COUNT_TOLERANCE_RATIO;
  return Math.max(0, Math.min(0.25, raw));
}

export function evaluateWordCountDiscipline(input: {
  wordCount: number;
  minWords: number;
  maxWords: number;
  targetWords?: number;
  toleranceRatio?: number;
}): {
  shouldRevise: boolean;
  softMinWords: number;
  softMaxWords: number;
  softWarning: string | null;
} {
  const tolerance = resolveWordCountToleranceRatio(input.toleranceRatio);
  const effectiveMinWords = input.minWords;
  const softMinWords = Math.max(1, Math.floor(effectiveMinWords * (1 - tolerance)));
  const upperTolerance = Math.max(tolerance, 0.15);
  const softMaxWords = Math.ceil(input.maxWords * (1 + upperTolerance));
  if (input.wordCount <= 0) {
    return { shouldRevise: false, softMinWords, softMaxWords, softWarning: null };
  }
  if (input.wordCount < softMinWords || input.wordCount > softMaxWords) {
    return {
      shouldRevise: true,
      softMinWords,
      softMaxWords,
      softWarning: null,
    };
  }
  if (input.wordCount < effectiveMinWords || input.wordCount > input.maxWords) {
    return {
      shouldRevise: false,
      softMinWords,
      softMaxWords,
      softWarning: `Số chữ ${input.wordCount} lệch nhẹ khỏi ${effectiveMinWords}-${input.maxWords} nhưng nằm trong dải dung sai ±${Math.round(tolerance * 100)}% (${softMinWords}-${softMaxWords}), giữ nguyên không gọi thêm lượt AI.`,
    };
  }
  return { shouldRevise: false, softMinWords, softMaxWords, softWarning: null };
}

export function stripRecentFullChaptersSection(contextPrompt: string): string {
  const marker = "## Nguyên văn các chương gần nhất";
  const start = contextPrompt.indexOf(marker);
  if (start < 0) return contextPrompt;
  const afterStart = contextPrompt.slice(start + marker.length);
  const nextSectionMatch = afterStart.match(
    /\n\n## (?:Hồ sơ Arc|Dàn ý phân cảnh|Yêu cầu định dạng|Đoạn kết )/
  );
  const end =
    nextSectionMatch && nextSectionMatch.index !== undefined
      ? start + marker.length + nextSectionMatch.index
      : contextPrompt.length;
  const before = contextPrompt.slice(0, start).replace(/\n+$/, "");
  const after = contextPrompt.slice(end).replace(/^\n+/, "");
  return [before, after].filter(Boolean).join("\n\n");
}

export const FACTORY_JOB_STATUSES = [
  "pending",
  "running",
  "qa_review",
  "completed",
  "failed",
] as const;

export type FactoryJobStatusValue = (typeof FACTORY_JOB_STATUSES)[number];

export function isValidFactoryJobTransition(
  from: FactoryJobStatusValue,
  to: FactoryJobStatusValue
): boolean {
  const allowed: Record<FactoryJobStatusValue, readonly FactoryJobStatusValue[]> = {
    pending: ["running"],
    running: ["qa_review", "completed", "failed", "pending"],
    qa_review: ["completed", "pending", "failed"],
    completed: [],
    failed: ["pending"],
  };
  return allowed[from]?.includes(to) ?? false;
}

export function assertFactoryJobTransition(
  from: FactoryJobStatusValue,
  to: FactoryJobStatusValue
): void {
  if (!isValidFactoryJobTransition(from, to)) {
    throw new Error(`Invalid factory job transition: ${from} -> ${to}`);
  }
}

export function calculateBackoffMs(
  infraFailureCount: number,
  baseMs = 30_000,
  maxMs = 15 * 60_000
): number {
  const exponent = Math.max(0, Math.floor(infraFailureCount));
  return Math.min(maxMs, baseMs * 2 ** exponent);
}

export function isCorruptedChapterSummary(summary: string | null | undefined): boolean {
  const trimmed = (summary ?? "").trim();
  if (!trimmed) return true;
  if (trimmed.startsWith("{") || trimmed.startsWith("```")) return true;
  if (/"summary"\s*:/.test(trimmed)) return true;
  if (/\b\d+\s*chars\b/i.test(trimmed) || /\bSum:\s*\d+/i.test(trimmed)) return true;
  return false;
}

export function detectChapterStructureHint(
  chapters: Array<{ number: number; title: string; content: string[] }>
): string {
  if (chapters.length === 0) return "";
  const sample = [...chapters]
    .sort((a, b) => a.number - b.number)
    .slice(-5);

  let numberedMarkdownHeadings = 0;
  let numberedBareHeadings = 0;
  let totalWords = 0;
  let totalParagraphs = 0;

  for (const ch of sample) {
    let hasMdNum = false;
    let hasBareNum = false;
    for (const p of ch.content) {
      const t = p.trim();
      if (/^#{1,3}\s*\d+\b/.test(t)) hasMdNum = true;
      else if (/^\d{1,2}$/.test(t)) hasBareNum = true;
    }
    if (hasMdNum) numberedMarkdownHeadings += 1;
    else if (hasBareNum) numberedBareHeadings += 1;
    totalWords += countVietnameseWords(ch.content.join(" "));
    totalParagraphs += ch.content.length;
  }

  const avgWords = Math.round(totalWords / sample.length);
  const avgParagraphs = Math.round(totalParagraphs / sample.length);
  const hints: string[] = [];

  if (numberedMarkdownHeadings >= Math.ceil(sample.length / 2)) {
    hints.push(
      "Mỗi chương chia thành nhiều phân cảnh đánh số theo định dạng markdown `## 1`, `## 2`, `## 3`... trên dòng riêng."
    );
  } else if (numberedBareHeadings >= Math.ceil(sample.length / 2)) {
    hints.push(
      "Mỗi chương chia phân cảnh đánh số `1`, `2`, `3`... rõ ràng theo từng chuyển cảnh."
    );
  }

  if (avgWords > 0) {
    hints.push(
      `Nhịp độ các chương gần đây trung bình khoảng ${avgWords.toLocaleString("vi-VN")} chữ (${avgParagraphs} đoạn văn).`
    );
  }

  return hints.join(" ");
}

export function buildFactoryPrompt(options: {
  novelTitle: string;
  novelSynopsis?: string;
  targetChapter: number;
  bible?: StoryBible | null;
  earlierSummaries?: ChapterSummary[];
  recentSummaries?: ChapterSummary[];
  recentMissingSummaries?: Array<{ number: number; title: string; snippet: string }>;
  recentFullChapters?: Array<{ number: number; title: string; content: string[] }>;
  structureGuide?: string;
  chapterOutline?: string;
  activeArc?: StoryArc | null;
  chapterBlueprint?: ChapterBlueprint | null;
  previousChapterNumber?: number;
  previousChapterTitle?: string;
  previousChapterTail?: string;
  targetWords?: number;
  minWords?: number;
  maxWords?: number;
  promptVersion?: string;
}): string {
  const {
    novelTitle,
    novelSynopsis = "",
    targetChapter,
    bible,
    earlierSummaries = [],
    recentSummaries = [],
    recentMissingSummaries = [],
    recentFullChapters = [],
    structureGuide = "",
    chapterOutline = "",
    activeArc = null,
    chapterBlueprint = null,
    previousChapterNumber = targetChapter - 1,
    previousChapterTitle = "",
    previousChapterTail = "",
    targetWords = bible?.targetWords || 2500,
    minWords,
    maxWords,
    promptVersion = CURRENT_PROMPT_VERSION,
  } = options;

  const { promptTargetWords } = calibrateWordTargetForPrompt({
    targetWords,
    minWords,
    maxWords,
    promptVersion,
  });

  const lengthRange =
    minWords && maxWords
      ? ` (giới hạn bắt buộc từ ${minWords.toLocaleString("vi-VN")} đến ${maxWords.toLocaleString("vi-VN")} chữ, tuyệt đối không viết vượt quá ${maxWords.toLocaleString("vi-VN")} chữ)`
      : "";

  const sections: string[] = [
    `Hãy sáng tác Chương ${targetChapter} cho truyện "${novelTitle}".`,
    `Độ dài mục tiêu: khoảng ${promptTargetWords.toLocaleString("vi-VN")} chữ${lengthRange}.`,
  ];

  if (novelSynopsis.trim() && !bible?.plotOutline?.trim()) {
    sections.push(`## Giới thiệu truyện\n${novelSynopsis.trim()}`);
  }
  if (bible?.styleGuide?.trim()) {
    sections.push(`## Văn phong & Giọng kể\n${bible.styleGuide.trim()}`);
  }
  if (structureGuide.trim()) {
    sections.push(`## Quy cách cấu trúc chương\n${structureGuide.trim()}`);
  }
  if (bible?.worldRules?.trim()) {
    sections.push(`## Bối cảnh & Quy tắc thế giới\n${bible.worldRules.trim()}`);
  }
  if (bible?.loreGlossary?.trim()) {
    sections.push(`## Bảng Thuật Ngữ, Địa Danh & Tổ Chức Cố Định (Lore Glossary)\n${bible.loreGlossary.trim()}`);
  }
  if (bible?.characters?.trim()) {
    sections.push(`## Nhân vật chính & Quan hệ\n${bible.characters.trim()}`);
  }
  if (bible?.currentArc?.trim()) {
    sections.push(`## Arc hiện tại\n${bible.currentArc.trim()}`);
  }
  if (bible?.plotOutline?.trim()) {
    sections.push(`## Mạch cốt truyện tổng thể\n${bible.plotOutline.trim()}`);
  }

  const cleanEarlier = earlierSummaries.filter((s) => !isCorruptedChapterSummary(s.summary));
  if (cleanEarlier.length > 0) {
    const detailedWindow = 30;
    const cutoff = Math.max(0, cleanEarlier.length - detailedWindow);
    const archivedOlder = cleanEarlier.slice(0, cutoff);
    const detailedEarlier = cleanEarlier.slice(cutoff);

    const timelineLines: string[] = [];
    if (archivedOlder.length > 0) {
      timelineLines.push(
        `### Tóm lược nén các chương đầu (Ch. ${archivedOlder[0].chapterNumber}–${archivedOlder[archivedOlder.length - 1].chapterNumber})`
      );
      for (const s of archivedOlder) {
        const condensed = s.summary.trim().replace(/\s+/g, " ");
        const short = condensed.length > 140 ? `${condensed.slice(0, 137)}...` : condensed;
        timelineLines.push(`- Ch. ${s.chapterNumber}: ${short}`);
      }
    }
    for (const s of detailedEarlier) {
      const extra = s.keyEvents?.trim() ? ` (${s.keyEvents.trim()})` : "";
      timelineLines.push(`- Ch. ${s.chapterNumber}: ${s.summary.trim()}${extra}`);
    }

    sections.push(`## Dòng thời gian các chương trước đó\n${timelineLines.join("\n")}`);
  }

  const cleanRecent = recentSummaries.filter((s) => !isCorruptedChapterSummary(s.summary));
  if (cleanRecent.length > 0) {
    const summaryLines = cleanRecent
      .slice(-6)
      .map((s) => {
        const parts = [`- Chương ${s.chapterNumber}: ${s.summary.trim()}`];
        if (s.keyEvents?.trim()) {
          parts.push(`  • Sự kiện chính: ${s.keyEvents.trim()}`);
        }
        if (s.characterStates?.trim()) {
          parts.push(`  • Trạng thái nhân vật: ${s.characterStates.trim()}`);
        }
        return parts.join("\n");
      })
      .join("\n");
    sections.push(`## Tóm tắt & Trí nhớ các chương gần nhất\n${summaryLines}`);
  }

  if (recentMissingSummaries.length > 0) {
    const fallbackLines = recentMissingSummaries
      .map((item) => `- Chương ${item.number} (${item.title}): ${item.snippet.trim()}`)
      .join("\n");
    sections.push(
      `## Trích đoạn bổ sung các chương chưa có tóm tắt\n${fallbackLines}`
    );
  }

  if (recentFullChapters.length > 0) {
    let remainingChars = 45_000;
    const chapterBlocks: string[] = [];
    for (const ch of recentFullChapters) {
      if (remainingChars < 1000) break;
      const fullBody = ch.content.join("\n\n").trim();
      const clipped =
        fullBody.length > remainingChars
          ? fullBody.slice(-remainingChars)
          : fullBody;
      remainingChars -= clipped.length;
      chapterBlocks.push(`### Chương ${ch.number}: ${ch.title}\n${clipped}`);
    }
    if (chapterBlocks.length > 0) {
      sections.push(
        `## Nguyên văn các chương gần nhất (học chuẩn văn phong, cấu trúc & nối tiếp chi tiết)\n${chapterBlocks.join("\n\n")}`
      );
    }
  } else if (previousChapterTail.trim()) {
    const prevHeading = previousChapterTitle.trim()
      ? `Chương ${previousChapterNumber}: "${previousChapterTitle.trim()}"`
      : `Chương ${previousChapterNumber}`;
    sections.push(
      `## Đoạn kết ${prevHeading} (để nối mạch trực tiếp)\n${previousChapterTail.trim()}`
    );
  }

  const blueprintSection = formatBlueprintForWriterPrompt({
    blueprint: chapterBlueprint,
    activeArc,
  });
  if (blueprintSection) {
    sections.push(blueprintSection);
  }

  if (chapterOutline.trim()) {
    sections.push(`## Dàn ý phân cảnh bắt buộc cho Chương ${targetChapter}\n${chapterOutline.trim()}`);
  }

  sections.push(
    `## Yêu cầu định dạng & liên tục mạch truyện\n- Giữ đúng giọng văn, cấu trúc chia cảnh, tên nhân vật, quy tắc thế giới và nối tiếp tự nhiên các tình tiết/lời thoại còn dang dở ở cuối chương trước.\n- Viết tiếng Việt thuần túy, súc tích; tránh từ ngữ quá hiện đại hoặc tiếng Anh (trừ thuật ngữ cố định trong Story Bible).\n- Ưu tiên câu văn ngắn gọn, dứt khoát; dùng dấu phẩy hoặc tách câu thay cho từ liên kết thừa ("rồi", "và", "sau đó") để tránh câu dài dòng.\n- Dòng đầu tiên BẮT BUỘC là: # Chương ${targetChapter}: <Tiêu đề chương> (KHÔNG đặt ## 1 lên trên tiêu đề chương; chỉ đặt ## 1 ở dòng ngay sau tiêu đề chương).\n- Chỉ trả về nội dung chương truyện hoàn chỉnh, không thêm lời chào hay giải thích thừa.`
  );

  return sections.join("\n\n");
}

export function buildChapterOutlinePrompt(options: {
  novelTitle: string;
  targetChapter: number;
  targetWords: number;
  minWords: number;
  maxWords: number;
  structureGuide?: string;
  contextPrompt: string;
  previousChapterTail?: string;
  includeRecentFullChapters?: boolean;
}): string {
  const {
    novelTitle,
    targetChapter,
    targetWords,
    minWords,
    maxWords,
    structureGuide = "",
    contextPrompt,
    previousChapterTail = "",
    includeRecentFullChapters = false,
  } = options;

  const trimmedContext = includeRecentFullChapters
    ? contextPrompt
    : stripRecentFullChaptersSection(contextPrompt);
  const { promptTargetWords } = calibrateWordTargetForPrompt({
    targetWords,
    minWords,
    maxWords,
  });
  const tailNote =
    !includeRecentFullChapters &&
    previousChapterTail.trim() &&
    !trimmedContext.includes("## Đoạn kết ")
      ? `\n\n## Đoạn kết Chương ${targetChapter - 1} (để nối mạch trực tiếp)\n${previousChapterTail.trim()}`
      : "";

  return [
    `Trước khi viết toàn văn, hãy lập DÀN Ý PHÂN CẢNH chi tiết cho Chương ${targetChapter} của truyện "${novelTitle}" dựa trên toàn bộ ngữ cảnh dưới đây.`,
    `Yêu cầu dàn ý:`,
    `- Chia 3 đến 4 phân cảnh theo đúng cấu trúc truyện${structureGuide ? ` (${structureGuide})` : " (ví dụ ## 1, ## 2, ## 3)"}.`,
    `- Phân bổ ngân sách chữ cho từng phân cảnh sao cho tổng cộng đạt khoảng ${promptTargetWords.toLocaleString("vi-VN")} chữ (bắt buộc nằm trong khoảng ${minWords.toLocaleString("vi-VN")}–${maxWords.toLocaleString("vi-VN")} chữ).`,
    `- Ghi rõ: (1) Móc nối trực tiếp với câu/hình ảnh cuối Chương ${targetChapter - 1}, (2) Diễn biến & đối thoại trọng tâm mỗi cảnh, (3) Điểm mở/dư âm cuối chương.`,
    `- Chỉ trả về bản dàn ý ngắn gọn (tối đa 450 chữ), không viết toàn văn chương ở bước này.`,
    `--- NGỮ CẢNH TRUYỆN ---\n${trimmedContext}${tailNote}`,
  ].join("\n\n");
}

export function buildWordCountRevisionPrompt(options: {
  targetChapter: number;
  currentWordCount: number;
  targetWords: number;
  minWords: number;
  maxWords: number;
  draftText: string;
}): string {
  const direction =
    options.currentWordCount > options.maxWords
      ? `Bản nháp hiện dài ${options.currentWordCount.toLocaleString("vi-VN")} chữ, vượt trần ${options.maxWords.toLocaleString("vi-VN")} chữ. Hãy biên tập cô đọng lại (giữ nguyên toàn bộ diễn biến chính, đối thoại đắt giá, văn phong tối giản và cấu trúc phân cảnh)`
      : `Bản nháp hiện mới dài ${options.currentWordCount.toLocaleString("vi-VN")} chữ, dưới ngưỡng ${options.minWords.toLocaleString("vi-VN")} chữ. Hãy mở rộng chiều sâu tâm lý, chi tiết không gian và nhịp đối thoại tự nhiên`;

  return [
    `${direction} sao cho Chương ${options.targetChapter} đạt khoảng ${options.targetWords.toLocaleString("vi-VN")} chữ (bắt buộc trong khoảng ${options.minWords.toLocaleString("vi-VN")}–${options.maxWords.toLocaleString("vi-VN")} chữ).`,
    `- Dòng đầu tiên giữ nguyên định dạng: # Chương ${options.targetChapter}: <Tiêu đề chương>`,
    `- Chỉ trả về toàn văn chương đã chỉnh sửa, không thêm nhận xét hay lời chào.`,
    `## Bản nháp cần chỉnh độ dài\n${options.draftText}`,
  ].join("\n\n");
}

export function buildDraftPolishPrompt(options: {
  novelTitle: string;
  targetChapter: number;
  targetWords: number;
  minWords: number;
  maxWords: number;
  instruction: string;
  currentTitle: string;
  currentContent: string;
  bible?: StoryBible | null;
  previousEnding?: string;
}): string {
  const sections: string[] = [
    `Hãy biên tập và chỉnh sửa bản nháp Chương ${options.targetChapter} của truyện "${options.novelTitle}" theo ĐÚNG chỉ dẫn của biên tập viên dưới đây.`,
    `Yêu cầu chỉnh sửa từ biên tập viên:\n${options.instruction.trim()}`,
    `Nguyên tắc biên tập bắt buộc:\n- Giữ nguyên những cảnh/chi tiết tốt không mâu thuẫn với yêu cầu.\n- Đảm bảo tính nhất quán về tên nhân vật, xưng hô, bối cảnh và mạch truyện.\n- Giữ câu văn ngắn gọn, súc tích; thay từ nối thừa ("rồi", "và", "sau đó") bằng dấu phẩy hoặc tách câu; tránh từ hiện đại hay tiếng Anh lạc quẻ.\n- Độ dài mục tiêu khoảng ${options.targetWords.toLocaleString("vi-VN")} chữ (nên nằm trong khoảng ${options.minWords.toLocaleString("vi-VN")}–${options.maxWords.toLocaleString("vi-VN")} chữ, trừ khi chỉ dẫn yêu cầu khác).\n- Dòng đầu tiên giữ định dạng: # Chương ${options.targetChapter}: <Tiêu đề chương>\n- Chỉ trả về toàn văn chương đã biên tập hoàn chỉnh, không giải thích hay thêm lời chào.`,
  ];

  if (options.bible) {
    const bibleSummary = [
      options.bible.loreGlossary?.trim() && `- Lore Glossary: ${options.bible.loreGlossary.trim()}`,
      options.bible.worldRules && `- Quy tắc thế giới: ${options.bible.worldRules}`,
      options.bible.characters && `- Nhân vật & xưng hô: ${options.bible.characters}`,
      options.bible.styleGuide && `- Văn phong: ${options.bible.styleGuide}`,
      options.bible.currentArc && `- Arc hiện tại: ${options.bible.currentArc}`,
    ]
      .filter(Boolean)
      .join("\n");
    if (bibleSummary) {
      sections.push(`## Tham chiếu Story Bible\n${bibleSummary}`);
    }
  }

  if (options.previousEnding?.trim()) {
    sections.push(
      `## Kết thúc Chương ${options.targetChapter - 1} (để giữ móc nối đầu chương)\n${options.previousEnding.trim()}`
    );
  }

  sections.push(
    `## Bản nháp hiện tại (${options.currentTitle || `Chương ${options.targetChapter}`})\n${options.currentContent}`
  );

  return sections.join("\n\n");
}

export const FACTORY_WRITER_SYSTEM_INSTRUCTION =
  "Bạn là tiểu thuyết gia tiếng Việt chuyên nghiệp đang viết tiếp một bộ truyện dài kỳ. Hãy tuân thủ chặt chẽ Story Bible, trí nhớ tóm tắt các chương trước và nối mạch trực tiếp từ đoạn kết chương liền trước. Viết bằng tiếng Việt thuần túy, súc tích, tránh từ ngữ quá hiện đại hoặc chêm tiếng Anh (trừ thuật ngữ riêng trong Story Bible); ưu tiên câu ngắn gọn, dùng dấu phẩy hoặc tách câu thay cho từ liên kết thừa như 'rồi', 'và'. Không bịa mâu thuẫn với sự kiện đã xảy ra, không thêm lời chào, ghi chú hậu trường hay giải thích ngoài nội dung chương.";

export function normalizeFactoryChapterOutput(
  rawText: string,
  expectedNumber: number
): string {
  const cleaned = cleanGeneratedProse(rawText);
  if (!cleaned) return "";

  const lines = cleaned.replace(/\r\n/g, "\n").split("\n");
  const headingRe =
    /^\s*(?:#{1,3}\s*)?(?:chương|chuong)\s+(\d+)\s*[:.\-–—]\s*(.+)$/i;

  let headingIdx = -1;
  let parsedNum = expectedNumber;
  let parsedTitle = "";

  const scanLimit = Math.min(lines.length, 30);
  for (let i = 0; i < scanLimit; i++) {
    const m = lines[i].trim().match(headingRe);
    if (!m) continue;
    const n = Number(m[1]);
    if (n === expectedNumber || headingIdx === -1) {
      headingIdx = i;
      parsedNum = Number.isFinite(n) && n > 0 ? n : expectedNumber;
      parsedTitle = m[2].trim();
      if (n === expectedNumber) break;
    }
  }

  if (headingIdx < 0 || !parsedTitle) return cleaned;
  const leadingSectionMarker = lines
    .slice(0, headingIdx)
    .map((line) => line.trim())
    .find((line) => /^#{1,3}\s*1$/.test(line) || line === "1");

  const bodyLines = lines.slice(headingIdx + 1);
  if (
    leadingSectionMarker &&
    !bodyLines.slice(0, 3).some((line) => /^#{1,3}\s*1\b/.test(line.trim()) || line.trim() === "1")
  ) {
    bodyLines.unshift(leadingSectionMarker);
  }

  return [`# Chương ${parsedNum}: ${parsedTitle}`, ...bodyLines].join("\n").trim();
}

export interface StructuredChapterSummary {
  summary: string;
  keyEvents: string;
  characterStates: string;
}

export function buildChapterSummaryPrompt(options: {
  chapterNumber: number;
  title?: string;
  chapterText: string;
  previousSummary?: string;
}): string {
  const excerpt = options.chapterText.trim().slice(0, 40_000);
  const prevLine = options.previousSummary?.trim()
    ? `\nBối cảnh ngay trước đó: ${options.previousSummary.trim()}\n`
    : "";
  const titleHint = options.title?.trim() ? ` (${options.title.trim()})` : "";

  return [
    `Hãy đọc kỹ Chương ${options.chapterNumber}${titleHint} dưới đây và trích xuất trí nhớ nối mạch cho các chương sau (dùng cho cả Gemini, Z.ai và các nguồn AI khác).${prevLine}`,
    `Trả về DUY NHẤT một đối tượng JSON hợp lệ theo mẫu sau (KHÔNG bọc markdown, KHÔNG viết nháp đếm ký tự, KHÔNG giải thích thêm):`,
    `{
  "summary": "Tóm tắt súc tích diễn biến chính của chương trong khoảng 160 đến 240 ký tự tiếng Việt.",
  "keyEvents": "Liệt kê 2-4 sự kiện, phát hiện hoặc manh mối cốt truyện quan trọng (1-2 câu ngắn).",
  "characterStates": "Vị trí, tình trạng sức khỏe/tâm lý, mục tiêu và lời hứa của các nhân vật chính ở cuối chương (1-2 câu ngắn)."
}`,
    `## Nội dung Chương ${options.chapterNumber}\n${excerpt}`,
  ].join("\n\n");
}

function stripJsonCodeFence(rawText: string): string {
  const trimmed = rawText.trim();
  const fence = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fence) return fence[1].trim();
  const firstBrace = trimmed.indexOf("{");
  const lastBrace = trimmed.lastIndexOf("}");
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }
  return trimmed;
}

export function parseChapterSummaryOutput(rawText: string): StructuredChapterSummary {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return { summary: "", keyEvents: "", characterStates: "" };
  }

  try {
    const parsed = JSON.parse(stripJsonCodeFence(trimmed)) as Partial<StructuredChapterSummary>;
    if (parsed && typeof parsed === "object" && typeof parsed.summary === "string") {
      const cleanSummary = parsed.summary.trim();
      if (isCorruptedChapterSummary(cleanSummary)) {
        return { summary: "", keyEvents: "", characterStates: "" };
      }
      return {
        summary: cleanSummary,
        keyEvents: typeof parsed.keyEvents === "string" ? parsed.keyEvents.trim() : "",
        characterStates:
          typeof parsed.characterStates === "string" ? parsed.characterStates.trim() : "",
      };
    }
  } catch {
    // Do not persist broken or truncated JSON strings as plain-text summaries.
    if (isCorruptedChapterSummary(trimmed)) {
      return { summary: "", keyEvents: "", characterStates: "" };
    }
  }

  const plain = cleanGeneratedProse(trimmed);
  if (isCorruptedChapterSummary(plain)) {
    return { summary: "", keyEvents: "", characterStates: "" };
  }
  return {
    summary: plain,
    keyEvents: "",
    characterStates: "",
  };
}

export interface StoryBibleSyncResult {
  worldRules?: string;
  characters?: string;
  plotOutline?: string;
  styleGuide?: string;
  currentArc?: string;
}

export function buildStoryBibleSyncPrompt(options: {
  novelTitle: string;
  novelSynopsis?: string;
  existingBible?: StoryBible | null;
  chapterDigests: Array<{ number: number; title: string; excerpt: string }>;
}): string {
  const digestText = options.chapterDigests
    .map((c) => `### Chương ${c.number}: ${c.title}\n${c.excerpt}`)
    .join("\n\n");

  const currentBible = options.existingBible
    ? JSON.stringify(
      {
        worldRules: options.existingBible.worldRules,
        characters: options.existingBible.characters,
        plotOutline: options.existingBible.plotOutline,
        styleGuide: options.existingBible.styleGuide,
        currentArc: options.existingBible.currentArc,
      },
      null,
      2
    )
    : "{}";

  return [
    `Hãy tổng hợp và cập nhật Story Bible cho truyện "${options.novelTitle}" để bất kỳ AI nào (Gemini, Z.ai API, Z.ai Web) cũng có thể viết tiếp liền mạch, không sai lệch nhân vật và quy tắc thế giới.`,
    options.novelSynopsis?.trim()
      ? `Giới thiệu truyện: ${options.novelSynopsis.trim()}`
      : "",
    `Story Bible hiện có:\n${currentBible}`,
    `Trả về DUY NHẤT JSON hợp lệ với 5 trường chuỗi tiếng Việt súc tích, giữ nguyên thông tin đúng đã có và bổ sung chi tiết mới từ các chương dưới đây:\n{\n  "worldRules": "...",\n  "characters": "...",\n  "plotOutline": "...",\n  "styleGuide": "...",\n  "currentArc": "..."\n}`,
    `## Tư liệu các chương hiện có\n${digestText}`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

export function parseStoryBibleSyncOutput(rawText: string): StoryBibleSyncResult | null {
  try {
    const parsed = JSON.parse(stripJsonCodeFence(rawText)) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object") return null;
    const pick = (key: keyof StoryBibleSyncResult) =>
      typeof parsed[key] === "string" && parsed[key].trim() ? parsed[key].trim() : undefined;
    return {
      worldRules: pick("worldRules"),
      characters: pick("characters"),
      plotOutline: pick("plotOutline"),
      styleGuide: pick("styleGuide"),
      currentArc: pick("currentArc"),
    };
  } catch {
    return null;
  }
}

export function cleanGeneratedProse(rawText: string): string {
  const lines = rawText.replace(/\r\n/g, "\n").split("\n");
  const introFillerRe =
    /^(?:dưới đây là|tôi xin|chắc chắn rồi|ok,|đây là chương|here is)/i;
  const outroFillerRe =
    /^(?:bạn có muốn|nếu bạn muốn|hãy cho tôi biết|chúc bạn đọc|---+$)/i;

  while (lines.length > 0 && (!lines[0].trim() || introFillerRe.test(lines[0].trim()))) {
    lines.shift();
  }
  while (
    lines.length > 0 &&
    (!lines[lines.length - 1].trim() ||
      outroFillerRe.test(lines[lines.length - 1].trim()))
  ) {
    lines.pop();
  }

  return lines.join("\n").trim();
}

export function computeScheduledPublishAt(
  baseDate: Date,
  offsetIndex: number,
  intervalHours: number
): string | null {
  if (intervalHours <= 0) return null;
  const target = new Date(
    baseDate.getTime() + (offsetIndex + 1) * intervalHours * 60 * 60 * 1000
  );
  return target.toISOString();
}

export interface ChapterQualityInput {
  title: string;
  content: string | string[];
  summary?: string | null;
  expectedNumber: number;
  minWords: number;
  maxWords: number;
  previousEnding?: string;
  recentSummaries?: string[];
}

export interface ChapterQualityResult {
  hardErrors: string[];
  softWarnings: string[];
  score: number;
  wordCount: number;
}

export interface ParsedFactoryChapter {
  number: number;
  title: string;
  content: string[];
}

export function countVietnameseWords(text: string): number {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
}

function chapterText(content: string | string[]): string {
  return Array.isArray(content) ? content.join("\n\n") : content;
}

function normalizeForDuplicateCheck(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function sentenceFragments(text: string): string[] {
  return text
    .split(/[.!?]+|\n+/)
    .map((sentence) => normalizeForDuplicateCheck(sentence))
    .filter((sentence) => sentence.length >= 24);
}

function isLikelyTruncated(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return true;
  if (/[.!?\u201d\u2019]\s*["“”']?$/.test(trimmed)) return false;
  const lastLine = trimmed.split(/\n/).at(-1)?.trim() ?? "";
  return lastLine.length > 80 && !/[.!?]$/.test(lastLine);
}

export function parseFactoryChapter(
  rawText: string,
  fallbackNumber: number
): ParsedFactoryChapter | null {
  const cleaned = cleanGeneratedProse(rawText);
  if (!cleaned) return null;

  const lines = cleaned.replace(/\r\n/g, "\n").split("\n");
  const firstSix = lines.slice(0, 6);
  const headingIndex = firstSix.findIndex((line) =>
    /^#\s*Chương\s+\d+\s*:\s*.+$/i.test(line.trim())
  );
  if (headingIndex < 0) return null;

  const heading = firstSix[headingIndex].trim().match(/^#\s*Chương\s+(\d+)\s*:\s*(.+)$/i);
  if (!heading) return null;

  const number = Number(heading[1]);
  const title = heading[2].trim();
  const content = lines
    .slice(headingIndex + 1)
    .join("\n")
    .split(/\n\s*\n|\n/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean);

  if (!title || content.length === 0) return null;
  return {
    number: Number.isFinite(number) && number > 0 ? number : fallbackNumber,
    title,
    content,
  };
}

export function evaluateChapterQuality(input: ChapterQualityInput): ChapterQualityResult {
  const hardErrors: string[] = [];
  const softWarnings: string[] = [];
  const cleaned = cleanGeneratedProse(chapterText(input.content));
  const fullText = cleaned.trim();
  const wordCount = countVietnameseWords(fullText);

  if (!fullText) hardErrors.push("Nội dung rỗng.");

  const heading = input.title.trim().match(/^#\s*Chương\s+(\d+)\s*:\s*(.+)$/i);
  if (!heading) {
    hardErrors.push("Thiếu hoặc sai định dạng tiêu đề # Chương N: <Tiêu đề>.");
  } else {
    const parsedNumber = Number(heading[1]);
    if (parsedNumber !== input.expectedNumber) {
      hardErrors.push(`Số chương không khớp: nhận ${parsedNumber}, yêu cầu ${input.expectedNumber}.`);
    }
  }

  const rejectionRe = /xin lỗi.{0,30}(không thể|không thể hỗ trợ|không thể giúp)|tôi không thể (viết|tạo|sáng tác)/i;
  if (rejectionRe.test(fullText)) hardErrors.push("Nội dung là phản hồi từ chối của chatbot.");
  if (isLikelyTruncated(fullText)) hardErrors.push("Nội dung có dấu hiệu kết thúc cụt giữa câu.");

  if (wordCount < input.minWords || wordCount > input.maxWords) {
    softWarnings.push(`Số chữ hiện tại ${wordCount}, ngoài khoảng ${input.minWords}-${input.maxWords}.`);
  }

  const summary = input.summary?.trim() ?? "";
  if (!summary) {
    softWarnings.push("Thiếu tóm tắt chương.");
  } else {
    const summaryLength = summary.normalize("NFC").length;
    if (summaryLength < 150 || summaryLength > 250) {
      softWarnings.push(`Tóm tắt dài ${summaryLength} ký tự, ngoài khoảng 150-250.`);
    }
  }

  const fragments = sentenceFragments(fullText);
  for (let i = 1; i < fragments.length; i++) {
    if (fragments[i] === fragments[i - 1]) {
      softWarnings.push("Có câu liên tiếp lặp lại.");
      break;
    }
  }

  const duplicateSources = [
    input.previousEnding ?? "",
    ...(input.recentSummaries ?? []),
  ].filter(Boolean);
  const normalizedChapter = normalizeForDuplicateCheck(fullText);
  for (const source of duplicateSources) {
    const normalizedSource = normalizeForDuplicateCheck(source);
    if (normalizedSource.length >= 40 && normalizedChapter.includes(normalizedSource.slice(0, 180))) {
      softWarnings.push("Nội dung trùng lớn với đoạn chương trước hoặc tóm tắt gần nhất.");
      break;
    }
  }

  const asciiLetters = (fullText.match(/[A-Za-z]/g) ?? []).length;
  const vietnameseLetters = (fullText.match(/[À-ỹĐđ]/g) ?? []).length;
  if (wordCount > 200 && asciiLetters > wordCount * 2.5 && vietnameseLetters === 0) {
    softWarnings.push("Nội dung có dấu hiệu không phải tiếng Việt.");
  }

  const hardPenalty = hardErrors.length * 22;
  const softPenalty = Math.min(35, softWarnings.length * 7);
  const lengthPenalty = wordCount < input.minWords
    ? Math.min(20, Math.round((input.minWords - wordCount) / Math.max(1, input.minWords) * 20))
    : 0;
  const score = Math.max(0, 100 - hardPenalty - softPenalty - lengthPenalty);

  return { hardErrors, softWarnings, score, wordCount };
}

export interface PublishSlotInput {
  now: Date;
  lastBusyAt?: Date | string | null;
  existingPublishAt?: Array<Date | string | null>;
  publishTimeLocal?: string;
  intervalHours?: number;
}

export function parseVietnamLocalTime(value: string): { hour: number; minute: number } {
  const match = value.trim().match(/^([01]\d|2[0-3]):([0-5]\d)$/);
  if (!match) throw new Error("publishTimeLocal phải có định dạng HH:mm");
  return { hour: Number(match[1]), minute: Number(match[2]) };
}

export function formatVietnamDateKey(date: Date | string): string {
  const value = date instanceof Date ? date : new Date(date);
  if (!Number.isFinite(value.getTime())) throw new Error("Ngày không hợp lệ.");
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(value);
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

export function parseVietnamLocalInput(value: string): string {
  const match = value.trim().match(/^([0-9]{4})-([0-9]{2})-([0-9]{2})T([01]\d|2[0-3]):([0-5]\d)$/);
  if (!match) throw new Error("publishAt phải có định dạng YYYY-MM-DDTHH:mm.");
  const [, year, month, day, hour, minute] = match;
  const utcForVietnam = Date.UTC(
    Number(year),
    Number(month) - 1,
    Number(day),
    Number(hour) - 7,
    Number(minute),
    0,
    0
  );
  const result = new Date(utcForVietnam);
  if (formatVietnamDateKey(result) !== `${year}-${month}-${day}`) {
    throw new Error("Giờ xuất bản Việt Nam không hợp lệ.");
  }
  return result.toISOString();
}

export function formatUtcIso(date: Date): string {
  return date.toISOString().replace(/\.000Z$/, ".000Z");
}

export function computeNextPublishSlot(input: PublishSlotInput): string {
  const now = input.now;
  const intervalHours = input.intervalHours ?? 0;

  if (intervalHours > 0 && intervalHours !== 24) {
    const base = input.lastBusyAt ? new Date(input.lastBusyAt) : now;
    const baseMs = Math.max(now.getTime(), base.getTime());
    const candidate = new Date(baseMs + intervalHours * 60 * 60 * 1000);
    return formatUtcIso(candidate);
  }

  const { hour, minute } = parseVietnamLocalTime(input.publishTimeLocal || "20:00");
  const candidates: number[] = [now.getTime()];
  for (const value of [input.lastBusyAt, ...(input.existingPublishAt ?? [])]) {
    if (!value) continue;
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isFinite(date.getTime())) candidates.push(date.getTime());
  }

  const maxBusy = Math.max(...candidates);
  const base = new Date(maxBusy);
  const vietnamUtcMs = 7 * 60 * 60 * 1000;
  const localFloorMs = base.getTime() + vietnamUtcMs;
  const localFloor = new Date(localFloorMs);
  const slotLocalUtcDay = Date.UTC(
    localFloor.getUTCFullYear(),
    localFloor.getUTCMonth(),
    localFloor.getUTCDate(),
    hour,
    minute,
    0,
    0
  );
  let slotUtc = slotLocalUtcDay - vietnamUtcMs;
  if (slotUtc <= maxBusy) {
    const nextDay = new Date(slotLocalUtcDay + 24 * 60 * 60 * 1000);
    slotUtc = nextDay.getTime() - vietnamUtcMs;
  }

  return formatUtcIso(new Date(slotUtc));
}

/**
 * Merges updated QA metrics with preserved draft metadata (criticReport, revisionHistory).
 */
export function mergeDraftQaJson(input: {
  previousQaJson?: Record<string, unknown>;
  qa: ChapterQualityResult;
  keyEvents: string;
  characterStates: string;
  revisionHistory?: unknown[];
  lintIssues?: LintIssue[];
}): Record<string, unknown> {
  const prev = input.previousQaJson ?? {};
  const next: Record<string, unknown> = {
    ...prev,
    hardErrors: input.qa.hardErrors,
    softWarnings: input.qa.softWarnings,
    score: input.qa.score,
    wordCount: input.qa.wordCount,
    keyEvents: input.keyEvents,
    characterStates: input.characterStates,
    revisionHistory: input.revisionHistory ?? (Array.isArray(prev.revisionHistory) ? prev.revisionHistory : []),
  };
  if (input.lintIssues !== undefined) {
    next.lintIssues = input.lintIssues;
  } else if (Array.isArray(prev.lintIssues)) {
    next.lintIssues = prev.lintIssues;
  }
  if (prev.criticReport && typeof prev.criticReport === "object") {
    next.criticReport = prev.criticReport;
  }
  return next;
}

/**
 * Extracts up to `maxWords` trailing words from a scene/chapter, preferring paragraph boundaries.
 */
export function extractTrailingWords(text: string, maxWords = 300): string {
  const clean = text.trim();
  if (!clean) return "";
  const limit = Math.max(40, Math.floor(maxWords));
  const words = clean.split(/\s+/);
  if (words.length <= limit) return clean;
  return words.slice(words.length - limit).join(" ");
}

/**
 * Builds a focused prompt for generating a single scene inside a scene-by-scene key chapter.
 */
export function buildSceneDraftPrompt(input: {
  targetChapter: number;
  workingTitle?: string;
  contextPrompt: string;
  allScenes: Array<{ sceneNumber: number; title: string; summary: string; targetWords: number }>;
  currentScene: { sceneNumber: number; title: string; summary: string; targetWords: number };
  previousSceneTail?: string;
  promptVersion?: string;
}): string {
  const totalScenes = input.allScenes.length;
  const idx = input.allScenes.findIndex((s) => s.sceneNumber === input.currentScene.sceneNumber);
  const isFirst = idx <= 0;
  const isLast = idx >= totalScenes - 1;

  const baseContext = input.contextPrompt
    .replace(/\n\n## Lưu ý chế độ viết[\s\S]*$/m, "")
    .trim();

  const { promptTargetWords } = calibrateWordTargetForPrompt({
    targetWords: Math.max(300, input.currentScene.targetWords || 800),
    minWords: Math.max(250, Math.round((input.currentScene.targetWords || 800) * 0.85)),
    maxWords: Math.max(600, Math.round((input.currentScene.targetWords || 800) * 1.4)),
    promptVersion: input.promptVersion ?? CURRENT_PROMPT_VERSION,
  });

  const outlineLines = input.allScenes
    .map(
      (s) =>
        `${s.sceneNumber === input.currentScene.sceneNumber ? "▶" : "-"} Cảnh ${s.sceneNumber}: ${s.title} (~${s.targetWords.toLocaleString("vi-VN")} chữ)${s.sceneNumber === input.currentScene.sceneNumber ? " [CẢNH CẦN VIẾT NGAY]" : ""}`
    )
    .join("\n");

  const sections = [
    baseContext,
    `## Chế độ viết theo từng cảnh — Chương ${input.targetChapter}${input.workingTitle ? `: ${input.workingTitle}` : ""}`,
    `### Lộ trình toàn bộ ${totalScenes} phân cảnh của chương\n${outlineLines}`,
    `### Yêu cầu riêng cho Cảnh ${input.currentScene.sceneNumber}: ${input.currentScene.title}\n- Diễn biến trọng tâm: ${input.currentScene.summary}\n- Độ dài mục tiêu của cảnh này: khoảng ${promptTargetWords.toLocaleString("vi-VN")} chữ.\n- ${isLast ? "Đây là cảnh CUỐI của chương: tạo dư âm hoặc móc nối tự nhiên sang chương sau." : "Đây CHƯA phải cảnh cuối: tuyệt đối KHÔNG kết thúc chương hay giải quyết sớm nút thắt của các cảnh sau."}`,
  ];

  if (!isFirst && input.previousSceneTail?.trim()) {
    sections.push(
      `### Đoạn kết cảnh trước (~300 chữ để nối nhịp và xưng hô mượt mà)\n${input.previousSceneTail.trim()}`
    );
  }

  sections.push(
    `### Quy cách đầu ra bắt buộc\n- CHỈ trả về văn xuôi tiếng Việt của Cảnh ${input.currentScene.sceneNumber}.\n- KHÔNG viết tiêu đề \`# Chương ...\` và KHÔNG viết \`## ${input.currentScene.sceneNumber}\` (hệ thống sẽ tự ghép).\n- KHÔNG viết lời chào, lời giải thích hay cảnh kế tiếp.`
  );

  return sections.join("\n\n");
}

export interface AutoScenePlanItem {
  sceneNumber: number;
  title: string;
  summary: string;
  targetWords: number;
}

export function buildAutoScenePlan(input: {
  targetWords: number;
  outline?: string;
}): AutoScenePlanItem[] {
  const safeTarget = Math.max(1500, Math.round(input.targetWords || 3000));
  const desiredScenes = safeTarget >= 4200 ? 4 : 3;
  const totalBudget = Math.round(safeTarget * 1.05);
  const perScene = Math.round(totalBudget / desiredScenes);

  const outline = (input.outline ?? "").trim();
  if (outline) {
    const markerRe = /(?:^|\n)\s*(?:#{1,3}\s*(?:Cảnh\s*)?(\d+)|(?:Cảnh|Phân cảnh)\s+(\d+))\s*[:.\-–—]?\s*([^\n]*)/gi;
    const matches: Array<{ num: number; title: string; index: number; end: number }> = [];
    let m: RegExpExecArray | null;
    while ((m = markerRe.exec(outline)) !== null) {
      const num = Number(m[1] || m[2]);
      const title = (m[3] || "").trim() || `Cảnh ${num}`;
      matches.push({
        num: Number.isFinite(num) && num > 0 ? num : matches.length + 1,
        title,
        index: m.index,
        end: m.index + m[0].length,
      });
    }
    if (matches.length >= 2) {
      const sliced = matches.slice(0, 5);
      const count = sliced.length;
      const evenBudget = Math.round(totalBudget / count);
      return sliced.map((item, idx) => {
        const nextIdx = idx + 1 < sliced.length ? sliced[idx + 1].index : outline.length;
        const summary = outline.slice(item.end, nextIdx).trim() || item.title;
        return {
          sceneNumber: idx + 1,
          title: item.title,
          summary,
          targetWords: evenBudget,
        };
      });
    }
  }

  const defaultFrames =
    desiredScenes === 4
      ? [
          { title: "Mở màn & Nối mạch", summary: "Tiếp nối trực tiếp cuối chương trước, thiết lập không gian và áp lực ban đầu." },
          { title: "Triển khai & Va chạm", summary: "Đẩy xung đột hoặc khám phá manh mối qua hành động và đối thoại có chiều sâu." },
          { title: "Cao trào & Bước ngoặt", summary: "Tình huống lên đỉnh điểm, nhân vật buộc phải đưa ra lựa chọn có cái giá." },
          { title: "Dư âm & Móc nối", summary: "Giải quyết hậu quả trước mắt, gieo câu hỏi hoặc nguy cơ cho chương tiếp theo." },
        ]
      : [
          { title: "Mở màn & Nối mạch", summary: "Tiếp nối trực tiếp cuối chương trước, thiết lập bối cảnh và mục tiêu cảnh." },
          { title: "Phát triển & Xung đột", summary: "Xung đột leo thang qua đối thoại, hành động và chuyển biến tâm lý nhân vật." },
          { title: "Cao trào & Móc nối", summary: "Đỉnh điểm chương và dư âm mở sang chương kế tiếp." },
        ];

  return defaultFrames.map((frame, idx) => ({
    sceneNumber: idx + 1,
    title: frame.title,
    summary: frame.summary,
    targetWords: perScene,
  }));
}

export interface DraftSectionSlice {
  marker: string;
  body: string;
  wordCount: number;
}

export function splitDraftIntoSections(chapterText: string): {
  headingLine: string;
  sections: DraftSectionSlice[];
} {
  const lines = chapterText.replace(/\r\n/g, "\n").split("\n");
  let headingLine = "";
  const bodyLines = [...lines];
  if (bodyLines[0] && /^#\s*Chương\s+\d+/i.test(bodyLines[0].trim())) {
    headingLine = bodyLines.shift()!.trim();
  }

  const sections: DraftSectionSlice[] = [];
  let currentMarker = "";
  let currentLines: string[] = [];

  for (const line of bodyLines) {
    if (/^##\s+\d+/.test(line.trim())) {
      if (currentMarker || currentLines.some((l) => l.trim().length > 0)) {
        const body = currentLines.join("\n").trim();
        if (body) {
          sections.push({
            marker: currentMarker || "## 1",
            body,
            wordCount: countVietnameseWords(body),
          });
        }
      }
      currentMarker = line.trim();
      currentLines = [];
    } else {
      currentLines.push(line);
    }
  }

  const tailBody = currentLines.join("\n").trim();
  if (tailBody) {
    sections.push({
      marker: currentMarker || `## ${sections.length + 1}`,
      body: tailBody,
      wordCount: countVietnameseWords(tailBody),
    });
  }

  return { headingLine, sections };
}

export function reassembleSectionsToChapter(
  headingLine: string,
  sections: DraftSectionSlice[]
): string {
  const parts: string[] = [];
  if (headingLine.trim()) parts.push(headingLine.trim());
  for (const sec of sections) {
    parts.push(`${sec.marker}\n\n${sec.body.trim()}`);
  }
  return parts.join("\n\n").trim();
}

export function buildSceneExpansionPrompt(options: {
  targetChapter: number;
  sectionMarker: string;
  sectionText: string;
  currentSectionWords: number;
  desiredSectionWords: number;
}): string {
  const addedWords = Math.max(200, options.desiredSectionWords - options.currentSectionWords);
  return [
    `Phân cảnh "${options.sectionMarker}" của Chương ${options.targetChapter} hiện mới có ${options.currentSectionWords.toLocaleString("vi-VN")} chữ, cần được mở rộng lên khoảng ${options.desiredSectionWords.toLocaleString("vi-VN")} chữ (tăng thêm khoảng ${addedWords.toLocaleString("vi-VN")} chữ).`,
    `Nguyên tắc mở rộng BẮT BUỘC:\n- GIỮ NGUYÊN toàn bộ cốt truyện, sự kiện, tên nhân vật và móc nối đầu/cuối phân cảnh.\n- Bồi đắp thêm chiều sâu tâm lý, chi tiết giác quan (không khí, ánh sáng, động tác nhỏ), đối thoại ngầm ý và nhịp hành động.\n- Viết tiếng Việt thuần túy, súc tích, câu văn ngắn gọn; không lặp ý, không chêm từ tiếng Anh.\n- CHỈ trả về toàn bộ nội dung phân cảnh đã mở rộng (KHÔNG viết \`# Chương ...\`, KHÔNG viết \`${options.sectionMarker}\`, KHÔNG viết lời giải thích).`,
    `## Nội dung phân cảnh hiện tại\n${options.sectionText.trim()}`,
  ].join("\n\n");
}



