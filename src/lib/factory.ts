import type { ChapterSummary, StoryBible } from "../types/novel.ts";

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

export function buildFactoryPrompt(options: {
  novelTitle: string;
  targetChapter: number;
  bible?: StoryBible | null;
  recentSummaries?: ChapterSummary[];
  previousChapterTail?: string;
  targetWords?: number;
}): string {
  const {
    novelTitle,
    targetChapter,
    bible,
    recentSummaries = [],
    previousChapterTail = "",
    targetWords = bible?.targetWords || 2500,
  } = options;

  const sections: string[] = [
    `Hãy sáng tác Chương ${targetChapter} cho truyện "${novelTitle}".`,
    `Độ dài mục tiêu: khoảng ${targetWords.toLocaleString("vi-VN")} chữ.`,
  ];

  if (bible?.styleGuide?.trim()) {
    sections.push(`## Văn phong & Giọng kể\n${bible.styleGuide.trim()}`);
  }
  if (bible?.worldRules?.trim()) {
    sections.push(`## Bối cảnh & Quy tắc thế giới\n${bible.worldRules.trim()}`);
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

  if (recentSummaries.length > 0) {
    const summaryLines = recentSummaries
      .slice(-5)
      .map((s) => `- Chương ${s.chapterNumber}: ${s.summary}`)
      .join("\n");
    sections.push(`## Tóm tắt các chương gần nhất\n${summaryLines}`);
  }

  if (previousChapterTail.trim()) {
    sections.push(
      `## Đoạn kết Chương ${targetChapter - 1} (để nối mạch trực tiếp)\n${previousChapterTail.trim()}`
    );
  }

  sections.push(
    `## Yêu cầu định dạng bắt buộc\n- Dòng đầu tiên: # Chương ${targetChapter}: <Tiêu đề chương>\n- Chỉ trả về nội dung chương truyện, không thêm lời chào hay giải thích thừa.`
  );

  return sections.join("\n\n");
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

