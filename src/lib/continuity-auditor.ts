import type {
  AuditIssueCategory,
  AuditLens,
  Chapter,
  ChapterSummary,
  CriticSeverity,
  EditorialLetter,
  EditorialProposal,
  EditorialScorecard,
  EditorialVerdict,
  StoryArc,
  StoryAuditIssue,
  StoryBible,
} from "../types/novel.ts";
import { countVietnameseWords, isCorruptedChapterSummary } from "./factory.ts";
import { extractCanonicalTerms } from "./prose-linter.ts";

export const DEFAULT_STALE_HOOK_GAP = 15;
export const MAX_DEEP_AUDIT_CHAPTERS = 45;
export const MAX_SEAM_ATTACHMENT_CHAPTERS = 10;

const VALID_AUDIT_CATEGORIES = new Set<AuditIssueCategory>([
  "dead_character",
  "pronoun_drift",
  "timeline_conflict",
  "plot_contradiction",
  "item_injury_drift",
  "location_jump",
  "stale_hook",
  "character_ooc",
  "chapter_seam",
  "glossary_mismatch",
  "missing_memory",
  "structure_gap",
  "pacing_drag",
  "weak_stakes",
  "flat_dialogue",
  "exposition_dump",
  "weak_hook",
  "subplot_imbalance",
  "power_creep",
]);

const VALID_VERDICTS = new Set<EditorialVerdict>([
  "publish_ready",
  "minor_revision",
  "major_revision",
  "structural_rewrite",
]);

export const AUDIT_LENS_META: Record<
  AuditLens,
  { label: string; shortLabel: string; description: string }
> = {
  full_editor: {
    label: "Biên tập viên NXB (Toàn diện)",
    shortLabel: "Toàn diện NXB",
    description:
      "Thư biên tập đầy đủ: chấm 6 trục, phản biện cốt truyện, kiểm toán logic, rủi ro độc giả bỏ đọc và đề xuất nhiều phương án sửa.",
  },
  continuity: {
    label: "Kiểm toán Logic & Nhất quán",
    shortLabel: "Logic & Nhất quán",
    description:
      "Tập trung soi mâu thuẫn tình tiết, thời gian, nhân vật chết/rời đi, vật chứng, vị trí và xưng hô.",
  },
  developmental: {
    label: "Phản biện Tổng biên tập (Cốt truyện & Nhịp)",
    shortLabel: "Phản biện Cốt truyện",
    description:
      "Tập trung mổ xẻ nhịp độ, xung đột/cái giá, tâm lý nhân vật, đối thoại, thuyết minh thừa và sức hút giữ chân độc giả.",
  },
};

export const EDITORIAL_VERDICT_LABELS: Record<EditorialVerdict, string> = {
  publish_ready: "Sẵn sàng xuất bản",
  minor_revision: "Chỉnh sửa nhẹ",
  major_revision: "Biên tập sâu",
  structural_rewrite: "Tái cấu trúc",
};

export const EDITORIAL_FIX_PRESETS: readonly { label: string; instruction: string }[] = [
  {
    label: "Sửa tối giản giữ nhịp",
    instruction: "Sửa gọn gàng đúng lỗi được nêu, giữ nguyên nhịp kể và tối đa câu chữ gốc.",
  },
  {
    label: "Đẩy xung đột & tâm lý",
    instruction: "Tăng độ căng thẳng, khắc sâu xung đột nội tâm và hành động thay vì kể trực tiếp cảm xúc.",
  },
  {
    label: "Cắt lặp, súc tích hơn",
    instruction: "Lược bỏ thông tin lặp lại từ chương trước, cô đọng câu văn để đẩy nhịp truyện tiến lên.",
  },
  {
    label: "Tăng hook cuối cảnh",
    instruction: "Tinh chỉnh câu kết cảnh tạo dư âm hoặc câu hỏi bỏ ngỏ mạnh để giữ chân độc giả.",
  },
] as const;

const VALID_SEVERITIES = new Set<CriticSeverity>(["high", "medium", "low"]);

const FLASHBACK_KEYWORDS = [
  "từng",
  "nhớ lại",
  "hồi tưởng",
  "di vật",
  "mộ",
  "bia mộ",
  "lúc còn sống",
  "ngày trước",
  "ảnh cũ",
  "tưởng niệm",
  "ký ức",
  "linh hồn",
  "bóng ma",
  "cố nhân",
  "năm xưa",
  "khi xưa",
  "chết rồi",
  "đã mất",
  "qua đời",
  "hy sinh",
  "người chết",
  "thi thể",
  "xác",
  "di ngôn",
  "di thư",
];

const DEATH_STATE_KEYWORDS = [
  "đã chết",
  "qua đời",
  "hy sinh",
  "bị giết",
  "tử vong",
  "tử trận",
  "mất mạng",
  "tắt thở",
];

const COMMON_CONFLICTING_PRONOUNS = [
  "mày",
  "tao",
  "tôi",
  "ta",
  "ngươi",
  "mi",
  "bố mày",
  "trẫm",
  "lão phu",
];

export const AUDIT_CATEGORY_LABELS: Record<AuditIssueCategory, string> = {
  dead_character: "Nhân vật đã chết/ngừng hoạt động",
  pronoun_drift: "Lệch xưng hô",
  timeline_conflict: "Mâu thuẫn thời gian",
  plot_contradiction: "Mâu thuẫn tình tiết",
  item_injury_drift: "Vật chứng / vết thương lệch",
  location_jump: "Dịch chuyển vị trí vô lý",
  stale_hook: "Nút thắt bỏ ngỏ quá lâu",
  character_ooc: "Lệch tính cách / vai vế",
  chapter_seam: "Đứt mạch chuyển chương",
  glossary_mismatch: "Sai dấu / hoa thường Glossary",
  missing_memory: "Thiếu / lỗi tóm tắt chương",
  structure_gap: "Lỗi cấu trúc dải chương",
  pacing_drag: "Nhịp chậm / lặp chức năng cảnh",
  weak_stakes: "Xung đột / cái giá chưa đủ nặng",
  flat_dialogue: "Đối thoại khô / thiếu hàm ý",
  exposition_dump: "Thuyết minh dài (kể thay vì tả)",
  weak_hook: "Hook mở/kết chương yếu",
  subplot_imbalance: "Tuyến phụ lệch nhịp",
  power_creep: "Tăng sức mạnh quá gấp",
};

function normalizeNfc(text: string): string {
  return text.normalize("NFC");
}

function stripDiacritics(text: string): string {
  return normalizeNfc(text)
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .normalize("NFD")
    .replace(/\p{Diacritic}+/gu, "")
    .normalize("NFC");
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function clipText(text: string, maxLen = 140): string {
  const compact = text.trim().replace(/\s+/g, " ");
  if (compact.length <= maxLen) return compact;
  return `${compact.slice(0, maxLen - 3)}...`;
}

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

function extractDialogueSegments(text: string): string[] {
  const matches = text.match(/[“"«]([^“”"«»]{2,400})[”"»]/g) ?? [];
  return matches.map((s) => s.slice(1, -1).trim());
}

function hasFlashbackContext(text: string): boolean {
  const lower = normalizeNfc(text).toLowerCase();
  return FLASHBACK_KEYWORDS.some((kw) => lower.includes(kw));
}

function extractChapterMentionFromText(text: string | undefined): number | null {
  if (!text) return null;
  const match = text.match(/(?:chương|ch\.?)\s*(\d{1,4})/i);
  if (!match) return null;
  const num = Number(match[1]);
  return Number.isInteger(num) && num > 0 ? num : null;
}

function makeIssueId(prefix: string, idx: number): string {
  return `${prefix}-${idx}`;
}

export interface StaticAuditInput {
  chapters: Array<Pick<Chapter, "number" | "title" | "content">>;
  summaries: ChapterSummary[];
  bible: StoryBible | null;
  startChapter: number;
  endChapter: number;
  staleHookGap?: number;
}

export interface StaticAuditResult {
  issues: StoryAuditIssue[];
  missingMemoryChapters: number[];
  corruptedMemoryChapters: number[];
  summary: string;
}

/**
 * Runs 0-token rule-based continuity checks across a chapter range.
 */
export function runStaticContinuityAudit(input: StaticAuditInput): StaticAuditResult {
  const startChapter = Math.max(1, Math.floor(input.startChapter));
  const endChapter = Math.max(startChapter, Math.floor(input.endChapter));
  const staleHookGap = Math.max(
    3,
    Math.floor(input.staleHookGap ?? DEFAULT_STALE_HOOK_GAP)
  );

  const sortedAllChapters = [...input.chapters].sort((a, b) => a.number - b.number);
  const rangeChapters = sortedAllChapters.filter(
    (ch) => ch.number >= startChapter && ch.number <= endChapter
  );
  const summaryByCh = new Map<number, ChapterSummary>();
  for (const s of input.summaries) {
    summaryByCh.set(s.chapterNumber, s);
  }

  const issues: StoryAuditIssue[] = [];
  let seq = 1;
  const pushIssue = (item: Omit<StoryAuditIssue, "id" | "source" | "status">) => {
    issues.push({
      ...item,
      id: makeIssueId("static", seq++),
      source: "static",
      status: "open",
    });
  };

  // 1. Structure gaps, duplicate titles, very short chapters
  const titleMap = new Map<string, number[]>();
  for (let i = 0; i < rangeChapters.length; i++) {
    const ch = rangeChapters[i];
    if (i > 0) {
      const prev = rangeChapters[i - 1];
      if (ch.number !== prev.number + 1) {
        pushIssue({
          category: "structure_gap",
          severity: "medium",
          chapterNumbers: [prev.number, ch.number],
          evidence: `Từ Ch.${prev.number} nhảy sang Ch.${ch.number}`,
          message: `Phát hiện khoảng trống số chương giữa Chương ${prev.number} và Chương ${ch.number}.`,
          suggestion: "Kiểm tra lại danh sách chương hoặc dùng chức năng Đánh lại số tại /admin.",
        });
      }
    }

    const fullText = ch.content.join(" ").trim();
    if (fullText.length > 0 && countVietnameseWords(fullText) < 500) {
      pushIssue({
        category: "structure_gap",
        severity: "low",
        chapterNumbers: [ch.number],
        evidence: `${countVietnameseWords(fullText)} chữ`,
        message: `Chương ${ch.number} khá ngắn (< 500 chữ), có thể bị cắt cụt.`,
        suggestion: "Kiểm tra lại toàn văn chương xem có bị đứt đoạn hoặc thiếu phân cảnh không.",
      });
    }

    const normalizedTitle = normalizeNfc(ch.title || "")
      .replace(/^#?\s*chương\s+\d+\s*:?\s*/i, "")
      .trim()
      .toLowerCase();
    if (normalizedTitle && normalizedTitle.length >= 4) {
      const list = titleMap.get(normalizedTitle) ?? [];
      list.push(ch.number);
      titleMap.set(normalizedTitle, list);
    }
  }

  for (const [title, nums] of titleMap.entries()) {
    if (nums.length > 1) {
      pushIssue({
        category: "structure_gap",
        severity: "low",
        chapterNumbers: nums,
        evidence: `Tiêu đề trùng: "${title}"`,
        message: `Có ${nums.length} chương trùng tiêu đề "${title}".`,
        suggestion: "Cân nhắc đổi tiêu đề riêng cho từng chương để dễ phân biệt mạch truyện.",
      });
    }
  }

  // 2. Missing / corrupted chapter summaries
  const missingMemoryChapters: number[] = [];
  const corruptedMemoryChapters: number[] = [];
  for (const ch of rangeChapters) {
    const sum = summaryByCh.get(ch.number);
    if (!sum || !sum.summary.trim()) {
      missingMemoryChapters.push(ch.number);
    } else if (isCorruptedChapterSummary(sum.summary)) {
      corruptedMemoryChapters.push(ch.number);
    }
  }

  if (missingMemoryChapters.length > 0) {
    pushIssue({
      category: "missing_memory",
      severity: missingMemoryChapters.length >= 5 ? "medium" : "low",
      chapterNumbers: missingMemoryChapters.slice(0, 12),
      evidence: `Ch.${missingMemoryChapters.slice(0, 10).join(", ")}${missingMemoryChapters.length > 10 ? "…" : ""}`,
      message: `Thiếu tóm tắt trí nhớ cho ${missingMemoryChapters.length} chương trong dải rà soát.`,
      suggestion: "Mở tab Story Bible & Trí nhớ và chạy Đồng bộ Trí nhớ trước khi chạy AI Deep Audit.",
    });
  }

  if (corruptedMemoryChapters.length > 0) {
    pushIssue({
      category: "missing_memory",
      severity: "medium",
      chapterNumbers: corruptedMemoryChapters.slice(0, 12),
      evidence: `Ch.${corruptedMemoryChapters.slice(0, 10).join(", ")}${corruptedMemoryChapters.length > 10 ? "…" : ""}`,
      message: `Có ${corruptedMemoryChapters.length} tóm tắt chương bị lỗi JSON/hỏng định dạng.`,
      suggestion: "Đồng bộ lại các chương lỗi tại tab Story Bible & Trí nhớ.",
    });
  }

  // Pre-build normalized chapter texts for fast cross-chapter checks
  const preppedChapters = rangeChapters.map((ch) => {
    const normalizedParas = ch.content.map((p) => normalizeNfc(p));
    const fullText = normalizedParas.join("\n");
    return {
      number: ch.number,
      title: ch.title,
      paragraphs: normalizedParas,
      fullLower: fullText.toLowerCase(),
      strippedLower: stripDiacritics(fullText).toLowerCase(),
    };
  });

  // 3. Deceased / inactive characters reappearing outside flashback context
  const entities = input.bible?.structuredEntities ?? [];
  const deadOrInactive = entities.filter(
    (e) => e.status === "deceased" || e.status === "inactive"
  );
  for (const entity of deadOrInactive) {
    const name = normalizeNfc(entity.name).trim();
    if (name.length < 2) continue;

    // Infer death/departure chapter from currentState or earliest matching summary
    let cutoffChapter = extractChapterMentionFromText(entity.currentState);
    if (!cutoffChapter) {
      const lowerName = name.toLowerCase();
      for (const s of [...input.summaries].sort((a, b) => a.chapterNumber - b.chapterNumber)) {
        const combined = normalizeNfc(`${s.summary} ${s.characterStates}`).toLowerCase();
        if (
          combined.includes(lowerName) &&
          DEATH_STATE_KEYWORDS.some((kw) => combined.includes(kw))
        ) {
          cutoffChapter = s.chapterNumber;
          break;
        }
      }
    }
    // If we still don't know which chapter they died in, skip to avoid false positives in early chapters
    if (!cutoffChapter) continue;

    const nameRegex = new RegExp(`(?<!\\p{L})${escapeRegExp(name)}(?!\\p{L})`, "iu");
    let reportedForEntity = 0;
    for (const ch of preppedChapters) {
      if (ch.number <= cutoffChapter || reportedForEntity >= 3) continue;
      for (const para of ch.paragraphs) {
        if (!nameRegex.test(para)) continue;
        if (hasFlashbackContext(para)) continue;
        pushIssue({
          category: "dead_character",
          severity: entity.status === "deceased" ? "high" : "medium",
          chapterNumbers: [cutoffChapter, ch.number],
          evidence: clipText(para),
          message: `Nhân vật "${name}" (${entity.status === "deceased" ? "đã mất" : "đã rời/ngừng hoạt động"} từ Ch.${cutoffChapter}) xuất hiện lại ở Ch.${ch.number} ngoài ngữ cảnh hồi ức.`,
          suggestion: `Kiểm tra xem đây có phải lỗi logic hay cảnh hồi ức thiếu từ khóa rõ ràng (từng/nhớ lại/di vật...).`,
        });
        reportedForEntity += 1;
        break;
      }
    }
  }

  // 4. Pronoun drift against structured pronounMatrix inside dialogue paragraphs
  const pronounRules = (input.bible?.pronounMatrix ?? []).filter(
    (r) => r.from.trim() && r.to.trim() && r.selfAs.trim() && r.callAs.trim()
  );
  if (pronounRules.length > 0) {
    const compiledRules = pronounRules.map((rule) => {
      const fromName = normalizeNfc(rule.from).trim();
      const toName = normalizeNfc(rule.to).trim();
      const expectedSelf = normalizeNfc(rule.selfAs).trim().toLowerCase();
      const expectedCall = normalizeNfc(rule.callAs).trim().toLowerCase();
      const conflicting = COMMON_CONFLICTING_PRONOUNS.filter(
        (p) => p !== expectedSelf && p !== expectedCall && !expectedSelf.includes(p) && !expectedCall.includes(p)
      );
      return {
        rule,
        fromRegex: new RegExp(`(?<!\\p{L})${escapeRegExp(fromName)}(?!\\p{L})`, "iu"),
        toRegex: new RegExp(`(?<!\\p{L})${escapeRegExp(toName)}(?!\\p{L})`, "iu"),
        expectedSelf,
        expectedCall,
        conflictingRegexes: conflicting.map(
          (p) => new RegExp(`(?<!\\p{L})${escapeRegExp(p)}(?!\\p{L})`, "iu")
        ),
      };
    });

    for (const cRule of compiledRules) {
      let reported = 0;
      for (const ch of preppedChapters) {
        if (reported >= 3) break;
        for (let pIdx = 0; pIdx < ch.paragraphs.length; pIdx++) {
          const para = ch.paragraphs[pIdx];
          const prevPara = pIdx > 0 ? ch.paragraphs[pIdx - 1] : "";
          const contextWindow = `${prevPara} ${para}`;
          if (!cRule.fromRegex.test(contextWindow) || !cRule.toRegex.test(contextWindow)) {
            continue;
          }
          const quotes = extractDialogueSegments(para);
          if (quotes.length === 0) continue;

          const joinedQuotes = quotes.join(" ");
          const lowerQuotes = joinedQuotes.toLowerCase();
          const hasExpected =
            lowerQuotes.includes(cRule.expectedSelf) ||
            lowerQuotes.includes(cRule.expectedCall);
          if (hasExpected) continue;

          const matchedConflict = cRule.conflictingRegexes.find((re) => re.test(joinedQuotes));
          if (!matchedConflict) continue;

          pushIssue({
            category: "pronoun_drift",
            severity: "medium",
            chapterNumbers: [ch.number],
            evidence: clipText(joinedQuotes),
            message: `Nghi lệch xưng hô ${cRule.rule.from} ↔ ${cRule.rule.to} ở Ch.${ch.number}: kỳ vọng xưng "${cRule.rule.selfAs}", gọi "${cRule.rule.callAs}".`,
            suggestion: `Rà lại đoạn thoại này theo Ma trận xưng hô (${cRule.rule.from} → ${cRule.rule.to}${cRule.rule.context ? `, ngữ cảnh: ${cRule.rule.context}` : ""}).`,
          });
          reported += 1;
          break;
        }
      }
    }
  }

  // 5. Stale open hooks / items / injuries in continuityLedger
  const openLedgerItems = (input.bible?.continuityLedger ?? []).filter(
    (item) => item.status === "open"
  );
  for (const item of openLedgerItems) {
    const titleNorm = normalizeNfc(item.title).trim();
    if (titleNorm.length < 3) continue;
    const strippedTitle = stripDiacritics(titleNorm).toLowerCase();
    const keywords = strippedTitle
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 3);
    if (keywords.length === 0) continue;

    let lastMentioned = item.introducedChapter ?? startChapter;
    for (const ch of sortedAllChapters) {
      if (ch.number > endChapter) break;
      const sum = summaryByCh.get(ch.number);
      const hay = stripDiacritics(
        `${ch.title} ${ch.content.join(" ")} ${sum?.summary ?? ""} ${sum?.keyEvents ?? ""}`
      ).toLowerCase();
      if (
        hay.includes(strippedTitle) ||
        (keywords.length >= 2 && keywords.every((kw) => hay.includes(kw)))
      ) {
        if (ch.number > lastMentioned) lastMentioned = ch.number;
      }
    }

    const gap = endChapter - lastMentioned;
    if (gap >= staleHookGap) {
      pushIssue({
        category: "stale_hook",
        severity: gap >= staleHookGap * 2 ? "medium" : "low",
        chapterNumbers: item.introducedChapter
          ? Array.from(new Set([item.introducedChapter, lastMentioned]))
          : [lastMentioned],
        evidence: `Lần cuối nhắc tới khoảng Ch.${lastMentioned} (bỏ ngỏ ${gap} chương)`,
        message: `Mục sổ cái [${item.kind}] "${item.title}" đang mở nhưng không thấy nhắc tới suốt ${gap} chương (đến Ch.${endChapter}).`,
        suggestion: "Kiểm tra xem nút thắt/vật chứng này đã được giải quyết chưa (cập nhật resolved) hoặc cài lại vào Beat Sheet sắp tới.",
      });
    }
  }

  // 6. Glossary / Entity casing & diacritic drift across the range (reuses prose-linter extractor)
  const canonicalTerms = extractCanonicalTerms({
    loreGlossary: input.bible?.loreGlossary,
    characters: input.bible?.characters,
    structuredEntities: input.bible?.structuredEntities,
  });
  if (canonicalTerms.length > 0) {
    const compiledTerms = canonicalTerms.slice(0, 60).map((term) => {
      const stripped = stripDiacritics(term).toLowerCase();
      return {
        canonical: term,
        strippedRegex: new RegExp(`(?<!\\p{L})${escapeRegExp(stripped)}(?!\\p{L})`, "giu"),
        exactRegex: new RegExp(`(?<!\\p{L})${escapeRegExp(term)}(?!\\p{L})`, "u"),
      };
    });

    for (const term of compiledTerms) {
      const affectedChapters: number[] = [];
      let sampleSnippet = "";
      for (const ch of preppedChapters) {
        term.strippedRegex.lastIndex = 0;
        if (!term.strippedRegex.test(ch.strippedLower)) continue;
        term.strippedRegex.lastIndex = 0;
        const fullText = ch.paragraphs.join("\n");
        if (term.exactRegex.test(fullText)) continue;
        affectedChapters.push(ch.number);
        if (!sampleSnippet) {
          const m = term.strippedRegex.exec(ch.strippedLower);
          if (m) {
            sampleSnippet = clipText(
              fullText.slice(Math.max(0, m.index - 12), m.index + term.canonical.length + 20)
            );
          }
        }
      }
      if (affectedChapters.length > 0) {
        pushIssue({
          category: "glossary_mismatch",
          severity: "low",
          chapterNumbers: affectedChapters.slice(0, 12),
          evidence: sampleSnippet || term.canonical,
          message: `Tên chuẩn "${term.canonical}" có dấu hiệu sai dấu/hoa thường ở ${affectedChapters.length} chương.`,
          suggestion: `Chuẩn hóa lại chính tả thành "${term.canonical}" ở các chương được liệt kê.`,
        });
      }
    }
  }

  const highCount = issues.filter((i) => i.severity === "high").length;
  const medCount = issues.filter((i) => i.severity === "medium").length;
  const summary =
    issues.length === 0
      ? `Quét nhanh Ch.${startChapter}–${endChapter}: không phát hiện lỗi logic/cấu trúc tự động nào.`
      : `Quét nhanh Ch.${startChapter}–${endChapter}: phát hiện ${issues.length} lưu ý (${highCount} cao, ${medCount} trung bình).`;

  return {
    issues,
    missingMemoryChapters,
    corruptedMemoryChapters,
    summary,
  };
}

/**
 * Builds a senior publishing-house editor audit prompt for cross-chapter critique,
 * editorial letter, scorecard, and multi-option actionable revision proposals.
 */
export function buildDeepContinuityAuditPrompt(input: {
  novelTitle: string;
  startChapter: number;
  endChapter: number;
  lens?: AuditLens;
  bible: StoryBible | null;
  arcs: StoryArc[];
  summaries: ChapterSummary[];
  chapters: Array<Pick<Chapter, "number" | "title" | "content">>;
  includeSeams?: boolean;
}): string {
  const start = input.startChapter;
  const end = input.endChapter;
  const lens: AuditLens = input.lens ?? "full_editor";

  const focusBlock =
    lens === "continuity"
      ? `Trọng tâm kiểm toán (Logic & Nhất quán):
1. plot_contradiction: Tình tiết trước sau đá nhau, sự kiện tự phủ định.
2. timeline_conflict: Thứ tự thời gian, ngày đêm, tuổi tác hoặc tiến trình bị lệch.
3. dead_character: Nhân vật đã chết/rời đi đột ngột xuất hiện lại không giải thích.
4. item_injury_drift: Vật chứng, đồ vật hoặc vết thương tự biến mất/đổi chỗ vô lý.
5. location_jump: Nhân vật dịch chuyển địa điểm vô lý giữa các chương.
6. pronoun_drift: Lệch xưng hô so với ma trận xưng hô.
7. chapter_seam: Đứt mạch rõ rệt giữa kết Chương N và mở Chương N+1.
8. stale_hook: Nút thắt quan trọng mở trong dải nhưng bị bỏ quên.`
      : lens === "developmental"
        ? `Trọng tâm phản biện Tổng biên tập (Cốt truyện, Nhịp độ & Độc giả):
1. pacing_drag: Chương/cụm chương lê thê, lặp chức năng cảnh, không đẩy được trạng thái truyện tiến lên.
2. weak_stakes: Xung đột hời hợt, phản diện thiếu sức ép, cái giá phải trả của nhân vật chưa đủ nặng.
3. character_ooc: Động cơ lỏng lẻo, tâm lý thiếu bước chuyển, tính cách/vai vế không nhất quán.
4. flat_dialogue: Đối thoại nhạt, giống nhau, nói thẳng thay vì có hàm ý.
5. exposition_dump: Giải thích cơ chế/lịch sử dài dòng thay vì thể hiện qua hành động.
6. weak_hook: Mở đầu chậm hoặc cuối chương thiếu lực kéo khiến độc giả bỏ đọc.
7. subplot_imbalance: Tuyến phụ lấn át tuyến chính hoặc nhân vật phụ biến mất quá lâu.
8. power_creep: Nhân vật tăng sức mạnh hoặc lộ bí mật quá gấp thiếu trả giá.`
        : `Trọng tâm Biên tập Toàn diện Nhà xuất bản (CẢ Logic/Nhất quán LẪN Phản biện Văn học & Thương mại):
- Nhất quán: plot_contradiction, timeline_conflict, dead_character, item_injury_drift, location_jump, pronoun_drift, chapter_seam, stale_hook.
- Biên tập phát triển & giữ độc giả: pacing_drag, weak_stakes, character_ooc, flat_dialogue, exposition_dump, weak_hook, subplot_imbalance, power_creep.
Hãy thẳng thắn, sắc sảo, không khen sáo rỗng, phản biện như một Biên tập viên kỳ cựu chịu trách nhiệm trước Hội đồng xuất bản — nhưng luôn đưa ra phương án sửa cụ thể và giữ lại "linh hồn" tác phẩm.`;

  const sections: string[] = [
    `Bạn là **Tổng biên tập cao cấp của một Nhà xuất bản văn học & tiểu thuyết mạng chuyên nghiệp**, đang thực hiện thẩm định bản thảo **"${input.novelTitle}"** (dải Chương ${start} → Chương ${end}).`,
    focusBlock,
  ];

  if (input.bible) {
    const entityLines = (input.bible.structuredEntities ?? [])
      .slice(0, 30)
      .map(
        (e) =>
          `- ${e.name}${e.role ? ` (${e.role})` : ""} [${e.status ?? "active"}]${e.currentState ? `: ${e.currentState}` : ""}${e.desire ? ` · Mục tiêu: ${e.desire}` : ""}${e.flaw ? ` · Điểm yếu: ${e.flaw}` : ""}${e.secret ? ` · Bí mật: ${e.secret}` : ""}${e.voiceNote ? ` · Khẩu khí: ${e.voiceNote}` : ""}`
      );
    const threadLines = (input.bible.plotThreads ?? [])
      .filter((t) => t.status !== "resolved")
      .slice(0, 12)
      .map((t) => `- [${t.kind} · ${t.status}] ${t.title}${t.summary ? `: ${t.summary}` : ""}`);
    if (threadLines.length > 0) {
      sections.push(`## Tuyến mạch Chính – Phụ đang mở\n${threadLines.join("\n")}`);
    }
    const pronounLines = (input.bible.pronounMatrix ?? [])
      .slice(0, 25)
      .map(
        (p) =>
          `- ${p.from} ↔ ${p.to}: gọi "${p.callAs}", xưng "${p.selfAs}"${p.context ? ` (${p.context})` : ""}`
      );
    const ledgerLines = (input.bible.continuityLedger ?? [])
      .slice(0, 30)
      .map(
        (l) =>
          `- [${l.status.toUpperCase()} | ${l.kind}] ${l.title}${l.introducedChapter ? ` (mở Ch.${l.introducedChapter})` : ""}${l.resolvedChapter ? ` → đóng Ch.${l.resolvedChapter}` : ""}${l.detail ? `: ${l.detail}` : ""}`
      );

    const bibleParts = [
      input.bible.worldRules?.trim() && `### Quy tắc thế giới\n${input.bible.worldRules.trim()}`,
      input.bible.plotOutline?.trim() && `### Cốt truyện tổng\n${input.bible.plotOutline.trim()}`,
      entityLines.length > 0 && `### Thực thể & trạng thái\n${entityLines.join("\n")}`,
      pronounLines.length > 0 && `### Ma trận xưng hô\n${pronounLines.join("\n")}`,
      ledgerLines.length > 0 && `### Sổ cái nhất quán\n${ledgerLines.join("\n")}`,
    ].filter(Boolean);

    if (bibleParts.length > 0) {
      sections.push(`## Story Bible & Chuẩn nhất quán\n${bibleParts.join("\n\n")}`);
    }
  }

  const relevantArcs = input.arcs.filter(
    (arc) => arc.endChapter >= start && arc.startChapter <= end
  );
  if (relevantArcs.length > 0) {
    sections.push(
      `## Lộ trình Arc liên quan\n${relevantArcs
        .map(
          (a) =>
            `- Arc ${a.arcIndex} (${a.title}, Ch.${a.startChapter}–${a.endChapter}, ${a.status}): ${a.goal}`
        )
        .join("\n")}`
    );
  }

  const summaryMap = new Map(input.summaries.map((s) => [s.chapterNumber, s]));
  const rangeChapters = [...input.chapters]
    .filter((ch) => ch.number >= start && ch.number <= end)
    .sort((a, b) => a.number - b.number);

  const timelineLines: string[] = [];
  for (const ch of rangeChapters) {
    const sum = summaryMap.get(ch.number);
    if (sum && !isCorruptedChapterSummary(sum.summary)) {
      const extras = [
        sum.keyEvents ? `Sự kiện: ${sum.keyEvents}` : "",
        sum.characterStates ? `Trạng thái NV: ${sum.characterStates}` : "",
      ]
        .filter(Boolean)
        .join(" | ");
      timelineLines.push(
        `- **Ch.${ch.number} (${ch.title})**: ${sum.summary}${extras ? `\n  ${extras}` : ""}`
      );
    } else {
      const snippet = clipText(ch.content.slice(0, 2).join(" "), 260);
      timelineLines.push(
        `- **Ch.${ch.number} (${ch.title})** [chưa có tóm tắt]: ${snippet}`
      );
    }
  }
  if (timelineLines.length > 0) {
    sections.push(`## Dòng thời gian Ch.${start}–${end}\n${timelineLines.join("\n")}`);
  }

  if (
    input.includeSeams &&
    rangeChapters.length >= 2 &&
    rangeChapters.length <= MAX_SEAM_ATTACHMENT_CHAPTERS
  ) {
    const seamBlocks: string[] = [];
    for (let i = 0; i < rangeChapters.length - 1; i++) {
      const a = rangeChapters[i];
      const b = rangeChapters[i + 1];
      const tailA = clipText(a.content.slice(-2).join(" "), 380);
      const headB = clipText(b.content.slice(0, 2).join(" "), 380);
      seamBlocks.push(
        `### Nối mạch Ch.${a.number} → Ch.${b.number}\n- Kết Ch.${a.number}: ${tailA}\n- Mở Ch.${b.number}: ${headB}`
      );
    }
    sections.push(`## Trích đoạn nối mạch\n${seamBlocks.join("\n\n")}`);
  }

  sections.push(
    `Trả về DUY NHẤT JSON hợp lệ (KHÔNG giải thích ngoài JSON) theo cấu trúc Thư Biên Tập (Editorial Letter) sau:
{
  "overallScore": 82,
  "verdict": "minor_revision",
  "summary": "Tóm tắt sắc nét 2-3 câu về chất lượng bản thảo trong dải chương này.",
  "editorialMemo": "Thư biên tập thẳng thắn 4-6 câu như Tổng biên tập gửi tác giả: nhận định tổng thể, trục yếu nhất cần ưu tiên xử lý trước khi xuất bản, và định hướng chỉnh sửa.",
  "scorecard": {
    "logic": 86,
    "pacing": 78,
    "character": 84,
    "stakes": 75,
    "prose": 80,
    "retention": 77
  },
  "strengths": [
    "Điểm sáng cần giữ nguyên khi biên tập (1 câu cụ thể)."
  ],
  "readerDropRisks": [
    "Ch.14–19: nguy cơ độc giả mất kiên nhẫn vì..."
  ],
  "proposals": [
    {
      "priority": "high",
      "title": "Tên đề xuất biên tập cấp cao (vd: Gộp thông báo dời lịch Ch.7–8)",
      "rationale": "Lý do biên tập & tác động tới trải nghiệm đọc",
      "actionPlan": "Các bước chỉnh sửa cụ thể cho tác giả/AI",
      "chapterNumbers": [7, 8]
    }
  ],
  "issues": [
    {
      "category": "pacing_drag",
      "severity": "medium",
      "chapterNumbers": [7, 8],
      "evidence": "Dẫn chứng cụ thể từ các chương đã cấp",
      "message": "Mô tả trực diện lỗi / điểm yếu...",
      "rationale": "Vì sao điều này làm yếu mạch truyện hoặc trải nghiệm độc giả?",
      "suggestion": "Gợi ý sửa chính tốt nhất...",
      "options": [
        "Phương án nhẹ (giữ nhịp): ...",
        "Phương án cân bằng (nâng cao): ...",
        "Phương án táo bạo (tái cấu trúc cảnh): ..."
      ]
    }
  ]
}
Quy tắc bắt buộc:
- "verdict" chỉ nhận: "publish_ready" | "minor_revision" | "major_revision" | "structural_rewrite".
- Mọi điểm trong "scorecard" là số nguyên 0–100.
- CHỈ phản biện dựa trên bằng chứng từ dữ liệu đã cấp (không bịa tình tiết không có).
- "strengths" 2–4 mục, "readerDropRisks" 1–4 mục, "proposals" 2–5 đề xuất thực chiến, "issues" tối đa 18 lỗi.`
  );

  return sections.join("\n\n");
}

function clampScore(value: unknown, fallback = 78): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(0, Math.min(100, Math.round(num)));
}

function cleanStringList(raw: unknown, maxLen: number): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => (typeof item === "string" ? item.trim() : ""))
    .filter(Boolean)
    .slice(0, maxLen);
}

function cleanChapterNumbers(raw: unknown): number[] {
  if (!Array.isArray(raw)) return [];
  return Array.from(
    new Set(
      raw
        .map((n) => Math.floor(Number(n)))
        .filter((n) => Number.isInteger(n) && n > 0)
    )
  ).sort((a, b) => a - b);
}

export function parseDeepContinuityAuditOutput(rawText: string): {
  overallScore: number;
  summary: string;
  editorialLetter: EditorialLetter | null;
  issues: StoryAuditIssue[];
} | null {
  try {
    const parsed = JSON.parse(stripJsonFence(rawText)) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object") return null;

    const rawIssues = Array.isArray(parsed.issues) ? parsed.issues : [];
    const issues: StoryAuditIssue[] = rawIssues
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
      .slice(0, 20)
      .map((item, idx) => {
        const category: AuditIssueCategory = VALID_AUDIT_CATEGORIES.has(
          item.category as AuditIssueCategory
        )
          ? (item.category as AuditIssueCategory)
          : "plot_contradiction";
        const severity: CriticSeverity = VALID_SEVERITIES.has(
          item.severity as CriticSeverity
        )
          ? (item.severity as CriticSeverity)
          : "medium";
        const options = cleanStringList(item.options, 3);
        const rationale = typeof item.rationale === "string" ? item.rationale.trim() : "";
        return {
          id: makeIssueId("llm", idx + 1),
          source: "llm" as const,
          category,
          severity,
          chapterNumbers: cleanChapterNumbers(item.chapterNumbers),
          evidence: typeof item.evidence === "string" ? item.evidence.trim() : "",
          message: typeof item.message === "string" ? item.message.trim() : "",
          ...(rationale ? { rationale } : {}),
          suggestion: typeof item.suggestion === "string" ? item.suggestion.trim() : "",
          ...(options.length > 0 ? { options } : {}),
          status: "open" as const,
        };
      })
      .filter((issue) => issue.message.length > 0);

    const rawScore = Number(parsed.overallScore);
    const overallScore = Number.isFinite(rawScore)
      ? Math.max(0, Math.min(100, Math.round(rawScore)))
      : 80;

    const summary =
      typeof parsed.summary === "string" && parsed.summary.trim()
        ? parsed.summary.trim()
        : issues.length === 0
          ? "Không phát hiện mâu thuẫn logic nghiêm trọng trong dải chương đã rà soát."
          : `Phát hiện ${issues.length} vấn đề mạch truyện & biên tập cần xem lại.`;

    let editorialLetter: EditorialLetter | null = null;
    const rawCard =
      parsed.scorecard && typeof parsed.scorecard === "object"
        ? (parsed.scorecard as Record<string, unknown>)
        : null;
    const rawMemo = typeof parsed.editorialMemo === "string" ? parsed.editorialMemo.trim() : "";
    const strengths = cleanStringList(parsed.strengths, 6);
    const readerDropRisks = cleanStringList(parsed.readerDropRisks, 6);
    const rawProposals = Array.isArray(parsed.proposals) ? parsed.proposals : [];
    const proposals: EditorialProposal[] = rawProposals
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
      .slice(0, 6)
      .map((item, idx) => ({
        id: makeIssueId("prop", idx + 1),
        priority: VALID_SEVERITIES.has(item.priority as CriticSeverity)
          ? (item.priority as CriticSeverity)
          : "medium",
        title: typeof item.title === "string" ? item.title.trim() : "",
        rationale: typeof item.rationale === "string" ? item.rationale.trim() : "",
        actionPlan: typeof item.actionPlan === "string" ? item.actionPlan.trim() : "",
        chapterNumbers: cleanChapterNumbers(item.chapterNumbers),
      }))
      .filter((p) => p.title.length > 0 || p.actionPlan.length > 0);

    if (rawCard || rawMemo || strengths.length > 0 || readerDropRisks.length > 0 || proposals.length > 0) {
      const scorecard: EditorialScorecard = {
        logic: clampScore(rawCard?.logic, overallScore),
        pacing: clampScore(rawCard?.pacing, overallScore),
        character: clampScore(rawCard?.character, overallScore),
        stakes: clampScore(rawCard?.stakes, overallScore),
        prose: clampScore(rawCard?.prose, overallScore),
        retention: clampScore(rawCard?.retention, overallScore),
      };
      const defaultVerdict: EditorialVerdict =
        overallScore >= 88
          ? "publish_ready"
          : overallScore >= 75
            ? "minor_revision"
            : overallScore >= 58
              ? "major_revision"
              : "structural_rewrite";
      const verdict: EditorialVerdict = VALID_VERDICTS.has(parsed.verdict as EditorialVerdict)
        ? (parsed.verdict as EditorialVerdict)
        : defaultVerdict;

      editorialLetter = {
        verdict,
        editorialMemo: rawMemo || summary,
        scorecard,
        strengths,
        readerDropRisks,
        proposals,
      };
    }

    return { overallScore, summary, editorialLetter, issues };
  } catch {
    return null;
  }
}

export function computeAuditScoreFromIssues(issues: StoryAuditIssue[]): number {
  let score = 100;
  for (const issue of issues) {
    if (issue.status !== "open") continue;
    if (issue.severity === "high") score -= 12;
    else if (issue.severity === "medium") score -= 5;
    else score -= 2;
  }
  return Math.max(0, Math.min(100, score));
}

const VI_STOPWORDS = new Set([
  "nhung", "cung", "trong", "duoc", "khong", "nhu", "voi", "cua", "cho", "khi",
  "den", "nay", "kia", "mot", "hai", "cac", "nhieu", "hon", "lai", "rat", "sau",
  "truoc", "tu", "va", "la", "da", "se", "co", "ma", "thi", "o", "bi", "tai",
  "chuong", "tinh", "tiet", "nhan", "vat", "viec", "su", "diem", "cach", "doan",
  "nen", "can", "phai", "theo", "bang", "tren", "duoi", "ve", "ra", "vao", "len",
  "xuong", "di", "tao", "lam", "van", "moi", "cu", "nhu", "the", "hay", "hoac",
]);

/**
 * Ranks chapter paragraphs by keyword overlap with an audit issue's evidence/message
 * so the editor can jump straight to the most relevant passages (0 LLM calls).
 */
export function findRelevantParagraphIndices(
  paragraphs: string[],
  evidence: string,
  message = "",
  maxResults = 5
): number[] {
  const combined = stripDiacritics(
    normalizeNfc(`${evidence} ${message}`)
  ).toLowerCase();
  const tokens = Array.from(
    new Set(
      combined
        .split(/[^a-z0-9]+/)
        .filter((w) => w.length >= 3 && !VI_STOPWORDS.has(w))
    )
  );
  if (tokens.length === 0 || paragraphs.length === 0) return [];

  // Bonus for matching multi-word quoted fragments or proper-noun phrases inside evidence
  const cleanEvidence = stripDiacritics(normalizeNfc(evidence)).toLowerCase().trim();
  const scored: Array<{ index: number; score: number }> = [];

  for (let i = 0; i < paragraphs.length; i++) {
    const raw = normalizeNfc(paragraphs[i] ?? "").trim();
    if (!raw || /^#{1,3}\s*\d+/.test(raw) || /^\d{1,2}$/.test(raw)) continue;
    const stripped = stripDiacritics(raw).toLowerCase();
    let score = 0;

    if (cleanEvidence.length >= 16 && cleanEvidence.length <= 180 && stripped.includes(cleanEvidence)) {
      score += 10;
    }

    let hitCount = 0;
    for (const token of tokens) {
      if (stripped.includes(token)) {
        hitCount += 1;
        score += token.length >= 6 ? 2 : 1;
      }
    }
    if (hitCount >= 2 || score >= 4) {
      scored.push({ index: i, score });
    }
  }

  return scored
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, Math.max(1, maxResults))
    .map((item) => item.index);
}

export interface AuditFixReplacement {
  paragraphIndex: number; // 1-indexed matching editor display
  newText: string;
}

export interface AuditFixProposal {
  explanation: string;
  replacements: AuditFixReplacement[];
}

/**
 * Builds a surgical LLM prompt that returns ONLY modified paragraphs as JSON
 * instead of rewriting an entire published chapter.
 */
export function buildAuditFixPrompt(input: {
  novelTitle: string;
  chapterNumber: number;
  chapterTitle: string;
  paragraphs: string[];
  issue: Pick<
    StoryAuditIssue,
    "category" | "severity" | "chapterNumbers" | "evidence" | "message" | "suggestion"
  >;
  userInstruction?: string;
  bible?: StoryBible | null;
  neighborSummaries?: Array<{ chapterNumber: number; summary: string; keyEvents?: string }>;
  focusParagraphIndices?: number[];
}): string {
  const focusSet = new Set(input.focusParagraphIndices ?? []);
  // Limit context length cleanly for long chapters while preserving focused paragraphs + neighbors
  const includeAll = input.paragraphs.length <= 80;
  const chosenIndices: number[] = [];
  if (includeAll) {
    for (let i = 0; i < input.paragraphs.length; i++) chosenIndices.push(i);
  } else {
    const keep = new Set<number>();
    for (let i = 0; i < Math.min(8, input.paragraphs.length); i++) keep.add(i);
    for (const idx of focusSet) {
      for (let d = -2; d <= 2; d++) {
        const target = idx + d;
        if (target >= 0 && target < input.paragraphs.length) keep.add(target);
      }
    }
    if (keep.size < 20) {
      for (let i = Math.max(0, input.paragraphs.length - 10); i < input.paragraphs.length; i++) {
        keep.add(i);
      }
    }
    chosenIndices.push(...Array.from(keep).sort((a, b) => a - b));
  }

  const numberedBody = chosenIndices
    .map((idx) => {
      const marker = focusSet.has(idx) ? " [ƯU TIÊN]" : "";
      return `[Đoạn ${idx + 1}]${marker} ${input.paragraphs[idx].trim()}`;
    })
    .join("\n\n");

  const sections: string[] = [
    `Bạn là biên tập viên cao cấp sửa lỗi mạch truyện & logic cho tiểu thuyết tiếng Việt "${input.novelTitle}".`,
    `Nhiệm vụ: CHỈ sửa đúng các đoạn văn cần thiết trong **Chương ${input.chapterNumber}: ${input.chapterTitle}** để khắc phục lỗi logic dưới đây. Giữ nguyên văn phong, xưng hô và KHÔNG làm mất mạch các đoạn xung quanh.`,
    `## Vấn đề cần sửa\n- Loại lỗi: ${AUDIT_CATEGORY_LABELS[input.issue.category] ?? input.issue.category}\n- Mức độ: ${input.issue.severity}\n- Các chương liên quan: ${input.issue.chapterNumbers.join(", ")}\n- Mô tả: ${input.issue.message}\n${input.issue.evidence ? `- Dẫn chứng: ${input.issue.evidence}\n` : ""}${input.issue.suggestion ? `- Gợi ý gốc: ${input.issue.suggestion}\n` : ""}${input.userInstruction?.trim() ? `- Chỉ dẫn bổ sung của tác giả (ƯU TIÊN CAO NHẤT): ${input.userInstruction.trim()}` : ""}`,
  ];

  if (input.neighborSummaries && input.neighborSummaries.length > 0) {
    sections.push(
      `## Ngữ cảnh các chương liên quan\n${input.neighborSummaries
        .map(
          (s) =>
            `- Chương ${s.chapterNumber}: ${s.summary}${s.keyEvents ? ` [Sự kiện: ${s.keyEvents}]` : ""}`
        )
        .join("\n")}`
    );
  }

  if (input.bible) {
    const pronounLines = (input.bible.pronounMatrix ?? [])
      .slice(0, 15)
      .map((p) => `  - ${p.from} ↔ ${p.to}: gọi "${p.callAs}", xưng "${p.selfAs}"`);
    const parts = [
      input.bible.worldRules?.trim() && `- Quy tắc thế giới: ${input.bible.worldRules.trim()}`,
      input.bible.styleGuide?.trim() && `- Văn phong chuẩn: ${input.bible.styleGuide.trim()}`,
      pronounLines.length > 0 && `- Ma trận xưng hô:\n${pronounLines.join("\n")}`,
    ].filter(Boolean);
    if (parts.length > 0) {
      sections.push(`## Hồ sơ chuẩn cần giữ đúng\n${parts.join("\n")}`);
    }
  }

  sections.push(`## Các đoạn văn của Chương ${input.chapterNumber}\n${numberedBody}`);

  sections.push(
    `Trả về DUY NHẤT JSON hợp lệ (KHÔNG giải thích ngoài JSON):\n{\n  "explanation": "Giải thích ngắn 1-2 câu về thay đổi đã thực hiện.",\n  "replacements": [\n    {\n      "paragraphIndex": 5,\n      "newText": "Nội dung đoạn văn sau khi sửa (chỉ văn xuôi, KHÔNG kèm nhãn [Đoạn 5])."\n    }\n  ]\n}\nLưu ý: CHỈ đưa vào "replacements" những đoạn THỰC SỰ cần sửa (thường 1–6 đoạn). Giữ chính xác số "paragraphIndex" theo danh sách trên.`
  );

  return sections.join("\n\n");
}

export function parseAuditFixOutput(rawText: string): AuditFixProposal | null {
  try {
    const parsed = JSON.parse(stripJsonFence(rawText)) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object") return null;

    const rawReplacements = Array.isArray(parsed.replacements)
      ? parsed.replacements
      : [];
    const seen = new Set<number>();
    const replacements: AuditFixReplacement[] = rawReplacements
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
      .map((item) => {
        const idx = Math.floor(Number(item.paragraphIndex));
        const newText =
          typeof item.newText === "string"
            ? item.newText.replace(/^\[Đoạn\s+\d+\]\s*/i, "").trim()
            : "";
        return { paragraphIndex: idx, newText };
      })
      .filter((item) => {
        if (!Number.isInteger(item.paragraphIndex) || item.paragraphIndex <= 0) return false;
        if (!item.newText || seen.has(item.paragraphIndex)) return false;
        seen.add(item.paragraphIndex);
        return true;
      })
      .slice(0, 20)
      .sort((a, b) => a.paragraphIndex - b.paragraphIndex);

    const explanation =
      typeof parsed.explanation === "string" && parsed.explanation.trim()
        ? parsed.explanation.trim()
        : replacements.length > 0
          ? `Đề xuất chỉnh sửa ${replacements.length} đoạn văn.`
          : "Không cần thay đổi đoạn nào.";

    return { explanation, replacements };
  } catch {
    return null;
  }
}

export function applyParagraphReplacements(
  paragraphs: string[],
  replacements: AuditFixReplacement[]
): { nextParagraphs: string[]; appliedCount: number } {
  const nextParagraphs = [...paragraphs];
  let appliedCount = 0;
  for (const rep of replacements) {
    const idx = rep.paragraphIndex - 1;
    if (idx < 0 || idx >= nextParagraphs.length) continue;
    const trimmed = rep.newText.trim();
    if (!trimmed) continue;
    if (nextParagraphs[idx].trim() !== trimmed) {
      nextParagraphs[idx] = trimmed;
      appliedCount += 1;
    }
  }
  return { nextParagraphs, appliedCount };
}

