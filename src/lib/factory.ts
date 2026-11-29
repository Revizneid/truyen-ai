import type { ChapterSummary, StoryBible } from "@/types/novel";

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

