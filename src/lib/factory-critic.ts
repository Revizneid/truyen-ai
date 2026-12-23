import type {
  ChapterBlueprint,
  ChapterSummary,
  ContinuityCriticReport,
  CriticCategory,
  CriticIssue,
  CriticSeverity,
  Novel,
  StoryArc,
  StoryBible,
} from "../types/novel.ts";

function stripJsonFence(rawText: string): string {
  const trimmed = rawText.trim();
  const match = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (match && match[1]) return match[1].trim();
  const firstBrace = trimmed.indexOf("{");
  const lastBrace = trimmed.lastIndexOf("}");
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }
  return trimmed;
}

export function buildContinuityCriticPrompt(options: {
  novelTitle: string;
  targetChapter: number;
  bible?: StoryBible | null;
  recentSummaries?: Array<{ chapterNumber: number; summary: string; keyEvents?: string; characterStates?: string }>;
  previousEnding?: string;
  blueprint?: ChapterBlueprint | null;
  draftTitle: string;
  paragraphs: string[];
}): string {
  const numberedBody = options.paragraphs
    .slice(0, 60)
    .map((p, idx) => `[Đoạn ${idx + 1}] ${p.trim()}`)
    .join("\n\n");

  const sections: string[] = [
    `Bạn là Kiểm soát viên Nhất quán (Continuity & Style Critic) cho tiểu thuyết tiếng Việt "${options.novelTitle}". Hãy rà soát bản nháp Chương ${options.targetChapter} theo 5 tiêu chí nghiêm ngặt sau:`,
    `1. character_name: Sai tên nhân vật, nhầm vai vế hoặc xưng hô không nhất quán giữa các đoạn / so với Story Bible.\n2. world_rule: Mâu thuẫn với Lore Glossary, quy tắc thế giới hoặc vật chứng đã thiết lập.\n3. beat_sheet: Lệch khỏi Beat Sheet (nếu có) hoặc đứt mạch với đoạn kết Chương ${options.targetChapter - 1}.\n4. structure: Thiếu hoặc sai cấu trúc phân cảnh dự kiến.\n5. style: Lặp cấu trúc câu máy móc, khẩu khí AI sáo rỗng hoặc lời thừa giải thích.`,
  ];

  if (options.bible) {
    const entityLines = (options.bible.structuredEntities ?? [])
      .slice(0, 20)
      .map(
        (e) =>
          `  - ${e.name}${e.role ? ` (${e.role})` : ""}${e.status && e.status !== "active" ? ` [${e.status.toUpperCase()}]` : ""}${e.currentState ? `: ${e.currentState}` : ""}`
      );
    const pronounLines = (options.bible.pronounMatrix ?? [])
      .slice(0, 20)
      .map(
        (p) =>
          `  - ${p.from} ↔ ${p.to}: gọi "${p.callAs}", xưng "${p.selfAs}"${p.context ? ` (${p.context})` : ""}`
      );
    const ledgerLines = (options.bible.continuityLedger ?? [])
      .filter((item) => item.status === "open")
      .slice(0, 20)
      .map(
        (item) =>
          `  - [${item.kind}] ${item.title}${item.introducedChapter ? ` (Ch.${item.introducedChapter})` : ""}${item.detail ? `: ${item.detail}` : ""}`
      );

    const bibleBlock = [
      options.bible.loreGlossary?.trim() && `- Lore Glossary (Thuật ngữ/Địa danh/Tổ chức): ${options.bible.loreGlossary.trim()}`,
      options.bible.worldRules?.trim() && `- Quy tắc thế giới: ${options.bible.worldRules.trim()}`,
      options.bible.characters?.trim() && `- Nhân vật & xưng hô: ${options.bible.characters.trim()}`,
      entityLines.length > 0 && `- Thực thể có cấu trúc (CHÚ Ý nhân vật DECEASED/INACTIVE):\n${entityLines.join("\n")}`,
      pronounLines.length > 0 && `- Ma trận xưng hô bắt buộc:\n${pronounLines.join("\n")}`,
      ledgerLines.length > 0 && `- Sổ cái nhất quán đang mở (Hooks / Vật chứng / Vết thương):\n${ledgerLines.join("\n")}`,
      options.bible.styleGuide?.trim() && `- Văn phong chuẩn: ${options.bible.styleGuide.trim()}`,
      options.bible.currentArc?.trim() && `- Arc hiện tại: ${options.bible.currentArc.trim()}`,
    ]
      .filter(Boolean)
      .join("\n");
    if (bibleBlock) {
      sections.push(`## Hồ sơ chuẩn (Story Bible & Lore Glossary)\n${bibleBlock}`);
    }
  }

  if (options.recentSummaries && options.recentSummaries.length > 0) {
    const sumLines = options.recentSummaries
      .slice(-5)
      .map(
        (s) =>
          `- Chương ${s.chapterNumber}: ${s.summary}${s.characterStates ? ` [Trạng thái: ${s.characterStates}]` : ""}`
      )
      .join("\n");
    sections.push(`## Trí nhớ các chương gần nhất\n${sumLines}`);
  }

  if (options.previousEnding?.trim()) {
    sections.push(
      `## Đoạn kết Chương ${options.targetChapter - 1}\n${options.previousEnding.trim()}`
    );
  }

  if (options.blueprint) {
    const beatLines = options.blueprint.sceneBeats
      .map((b) => `- Cảnh ${b.sceneNumber} (${b.title}): ${b.summary}`)
      .join("\n");
    sections.push(
      `## Beat Sheet Chương ${options.targetChapter}\n${beatLines}${
        options.blueprint.mustIncludeHooks
          ? `\n- Hooks bắt buộc: ${options.blueprint.mustIncludeHooks}`
          : ""
      }`
    );
  }

  sections.push(`## Bản nháp cần kiểm tra: ${options.draftTitle}\n${numberedBody}`);

  sections.push(
    `Trả về DUY NHẤT JSON hợp lệ:\n{\n  "overallScore": 88,\n  "verdict": "pass",\n  "summary": "Nhận xét ngắn gọn 1-2 câu về độ nhất quán và chất lượng.",\n  "issues": [\n    {\n      "category": "character_name",\n      "severity": "high",\n      "paragraphIndex": 3,\n      "message": "Mô tả lỗi cụ thể...",\n      "suggestion": "Gợi ý sửa cụ thể có thể nạp thẳng cho AI Polish..."\n    }\n  ]\n}\nLưu ý: "verdict" chỉ nhận "pass" (nếu overallScore >= 80 và không có lỗi severity="high") hoặc "needs_polish". Nếu không phát hiện lỗi đáng kể, trả về "issues": [].`
  );

  return sections.join("\n\n");
}

const VALID_CATEGORIES = new Set<CriticCategory>([
  "character_name",
  "world_rule",
  "beat_sheet",
  "structure",
  "style",
]);
const VALID_SEVERITIES = new Set<CriticSeverity>(["high", "medium", "low"]);

export function parseContinuityCriticOutput(rawText: string): ContinuityCriticReport | null {
  try {
    const parsed = JSON.parse(stripJsonFence(rawText)) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object") return null;

    const rawScore = Number(parsed.overallScore);
    const overallScore = Number.isFinite(rawScore)
      ? Math.max(0, Math.min(100, Math.round(rawScore)))
      : 80;

    const rawIssues = Array.isArray(parsed.issues) ? parsed.issues : [];
    const issues: CriticIssue[] = rawIssues
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
      .slice(0, 12)
      .map((item) => {
        const category: CriticCategory = VALID_CATEGORIES.has(item.category as CriticCategory)
          ? (item.category as CriticCategory)
          : "style";
        const severity: CriticSeverity = VALID_SEVERITIES.has(item.severity as CriticSeverity)
          ? (item.severity as CriticSeverity)
          : "medium";
        const pNum = Number(item.paragraphIndex);
        const paragraphIndex =
          Number.isInteger(pNum) && pNum > 0 ? pNum : null;
        return {
          category,
          severity,
          paragraphIndex,
          message: typeof item.message === "string" ? item.message.trim() : "",
          suggestion: typeof item.suggestion === "string" ? item.suggestion.trim() : "",
        };
      })
      .filter((issue) => issue.message.length > 0);

    const hasHigh = issues.some((i) => i.severity === "high");
    const verdict =
      parsed.verdict === "needs_polish" || hasHigh || overallScore < 75
        ? "needs_polish"
        : "pass";

    const summary =
      typeof parsed.summary === "string" && parsed.summary.trim()
        ? parsed.summary.trim()
        : issues.length === 0
          ? "Bản nháp nhất quán với Story Bible và mạch truyện."
          : `Phát hiện ${issues.length} điểm cần lưu ý.`;

    return {
      checkedAt: new Date().toISOString(),
      overallScore,
      verdict,
      summary,
      issues,
    };
  } catch {
    return null;
  }
}

export interface NovelExportBundle {
  exportedAt: string;
  novel: {
    slug: string;
    title: string;
    author: string;
    genre: string;
    status: string;
    year: number;
    synopsis: string;
    tags: string[];
    totalChapters: number;
  };
  storyBible: StoryBible | null;
  arcs: StoryArc[];
  blueprints: ChapterBlueprint[];
  summaries: ChapterSummary[];
  chapters: Array<{
    number: number;
    title: string;
    isPublished: boolean;
    publishAt: string | null;
    updatedAt: string;
    content: string[];
  }>;
}

export function buildNovelExportPayload(input: {
  novel: Novel;
  bible: StoryBible | null;
  arcs: StoryArc[];
  blueprints: ChapterBlueprint[];
  summaries: ChapterSummary[];
}): NovelExportBundle {
  const sortedChapters = [...input.novel.chapters].sort((a, b) => a.number - b.number);
  const sortedArcs = [...input.arcs].sort((a, b) => a.arcIndex - b.arcIndex);
  const sortedBlueprints = [...input.blueprints].sort(
    (a, b) => a.chapterNumber - b.chapterNumber
  );
  const sortedSummaries = [...input.summaries].sort(
    (a, b) => a.chapterNumber - b.chapterNumber
  );

  return {
    exportedAt: new Date().toISOString(),
    novel: {
      slug: input.novel.slug,
      title: input.novel.title,
      author: input.novel.author,
      genre: input.novel.genre,
      status: input.novel.status,
      year: input.novel.year,
      synopsis: input.novel.synopsis,
      tags: input.novel.tags ?? [],
      totalChapters: sortedChapters.length,
    },
    storyBible: input.bible,
    arcs: sortedArcs,
    blueprints: sortedBlueprints,
    summaries: sortedSummaries,
    chapters: sortedChapters.map((ch) => ({
      number: ch.number,
      title: ch.title,
      isPublished: ch.isPublished ?? true,
      publishAt: ch.publishAt ?? null,
      updatedAt: ch.updatedAt,
      content: ch.content,
    })),
  };
}

export function buildNovelExportMarkdown(bundle: NovelExportBundle): string {
  const lines: string[] = [
    `# ${bundle.novel.title}`,
    "",
    `- **Tác giả**: ${bundle.novel.author}`,
    `- **Thể loại**: ${bundle.novel.genre}`,
    `- **Trạng thái**: ${bundle.novel.status}`,
    `- **Năm**: ${bundle.novel.year}`,
    `- **Số chương**: ${bundle.novel.totalChapters}`,
    bundle.novel.tags.length > 0 ? `- **Tags**: ${bundle.novel.tags.join(", ")}` : "",
    `- **Xuất bản lưu trữ lúc**: ${bundle.exportedAt}`,
    "",
    "## Văn án",
    "",
    bundle.novel.synopsis,
    "",
  ];

  if (bundle.storyBible) {
    lines.push("## Story Bible & Lore Glossary", "");
    if (bundle.storyBible.loreGlossary?.trim()) {
      lines.push("### Lore Glossary (Thuật ngữ / Địa danh / Tổ chức)", "", bundle.storyBible.loreGlossary.trim(), "");
    }
    if (bundle.storyBible.worldRules.trim()) {
      lines.push("### Quy tắc thế giới", "", bundle.storyBible.worldRules.trim(), "");
    }
    if (bundle.storyBible.characters.trim()) {
      lines.push("### Nhân vật", "", bundle.storyBible.characters.trim(), "");
    }
    if (bundle.storyBible.plotOutline.trim()) {
      lines.push("### Cốt truyện tổng thể", "", bundle.storyBible.plotOutline.trim(), "");
    }
    if (bundle.storyBible.styleGuide.trim()) {
      lines.push("### Văn phong", "", bundle.storyBible.styleGuide.trim(), "");
    }
  }

  if (bundle.arcs.length > 0) {
    lines.push("## Lộ trình Story Arcs", "");
    for (const arc of bundle.arcs) {
      lines.push(
        `- **Arc ${arc.arcIndex}: ${arc.title}** (Ch. ${arc.startChapter}–${arc.endChapter} · ${arc.status}): ${arc.goal}`
      );
    }
    lines.push("");
  }

  if (bundle.summaries.length > 0) {
    lines.push("## Dòng thời gian Tóm tắt Chương", "");
    for (const s of bundle.summaries) {
      lines.push(
        `- **Chương ${s.chapterNumber}**: ${s.summary}${s.keyEvents ? ` *(Sự kiện: ${s.keyEvents})*` : ""}`
      );
    }
    lines.push("");
  }

  lines.push("---", "", "## Toàn văn Các chương", "");
  for (const ch of bundle.chapters) {
    lines.push(`### Chương ${ch.number}: ${ch.title}`, "");
    lines.push(...ch.content.map((p) => `${p}\n`));
  }

  return lines.filter((line) => line !== undefined).join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
}

