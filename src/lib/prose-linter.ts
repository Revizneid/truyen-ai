import type {
  LintIssue,
  LintRuleId,
  ProseLintConfig,
  StructuredEntity,
  StylePack,
} from "../types/novel.ts";

export const DEFAULT_VIETNAMESE_AI_CLICHES = [
  "một cảm giác khó tả",
  "ánh mắt lóe lên tia",
  "khóe môi khẽ nhếch",
  "không khí dường như đông cứng",
  "sóng gió lại nổi lên",
  "hít sâu một hơi",
  "trong lòng dâng lên",
  "bất giác siết chặt",
  "đôi mắt sâu thẳm",
  "một luồng khí lạnh chạy dọc sống lưng",
  "nụ cười đầy ẩn ý",
  "mọi chuyện chỉ mới bắt đầu",
  "như một cơn lốc",
  "thầm nghĩ trong lòng",
  "tim đập thình thịch",
] as const;

interface IndexedParagraph {
  index: number;
  text: string;
}

interface WordToken {
  raw: string;
  normalized: string;
}

function normalizeNfc(text: string): string {
  return text.normalize("NFC");
}

function stripVietnameseDiacritics(text: string): string {
  return normalizeNfc(text)
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .normalize("NFD")
    .replace(/\p{Diacritic}+/gu, "")
    .normalize("NFC");
}

function isSectionHeadingParagraph(paragraph: string): boolean {
  const trimmed = paragraph.trim();
  return !trimmed || /^#{1,3}\s*\d+/.test(trimmed) || /^\d{1,2}$/.test(trimmed);
}

function tokenizeWords(text: string): WordToken[] {
  const matches = normalizeNfc(text).match(/[\p{L}\p{N}_-]+/gu) ?? [];
  return matches.map((raw) => ({
    raw,
    normalized: raw.toLowerCase(),
  }));
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function clipSnippet(text: string, maxLen = 90): string {
  const compact = text.trim().replace(/\s+/g, " ");
  if (compact.length <= maxLen) return compact;
  return `${compact.slice(0, maxLen - 3)}...`;
}

/**
 * Extracts canonical proper names and glossary terms from Lore Glossary and character profiles.
 */
export function extractCanonicalTerms(input: {
  loreGlossary?: string | null;
  characters?: string | null;
  structuredEntities?: StructuredEntity[] | null;
}): string[] {
  const terms = new Map<string, string>();
  const addTerm = (raw: string) => {
    const clean = normalizeNfc(raw)
      .replace(/^[\s\-*•[\]()]+|[\s\-*•[\]():;,.]+$/g, "")
      .trim();
    const words = clean.split(/\s+/).filter(Boolean);
    if (words.length < 2 || words.length > 5) return;
    if (clean.length < 4 || clean.length > 48) return;
    const key = clean.toLowerCase();
    if (!terms.has(key)) {
      terms.set(key, clean);
    }
  };

  if (Array.isArray(input.structuredEntities)) {
    for (const entity of input.structuredEntities) {
      if (entity?.name) addTerm(entity.name);
      if (Array.isArray(entity?.aliases)) {
        for (const alias of entity.aliases) addTerm(alias);
      }
    }
  }

  if (input.loreGlossary?.trim()) {
    for (const line of input.loreGlossary.split(/\r?\n/)) {
      const cleanedLine = line.replace(/^\s*[-*•\d.)]+\s*/, "").trim();
      if (!cleanedLine) continue;
      const head = cleanedLine.split(/[:—–\-=|]/)[0]?.trim() ?? "";
      addTerm(head);
    }
  }

  if (input.characters?.trim()) {
    const properNameRe =
      /(?:^|[\s:(\-•,])(\p{Lu}[\p{L}\p{N}_-]*(?:\s+\p{Lu}[\p{L}\p{N}_-]*){1,3})/gu;
    let m: RegExpExecArray | null;
    const normalizedChars = normalizeNfc(input.characters);
    while ((m = properNameRe.exec(normalizedChars)) !== null) {
      addTerm(m[1]);
    }
  }

  return Array.from(terms.values());
}

function checkRepeatedPhrases(paragraphs: IndexedParagraph[]): LintIssue[] {
  const issues: LintIssue[] = [];
  const occurrences = new Map<
    string,
    { phrase: string; paragraphIndices: Set<number>; count: number; snippet: string }
  >();

  for (const para of paragraphs) {
    const tokens = tokenizeWords(para.text);
    if (tokens.length < 5) continue;
    for (let i = 0; i <= tokens.length - 5; i++) {
      const slice = tokens.slice(i, i + 5);
      const key = slice.map((t) => t.normalized).join(" ");
      const existing = occurrences.get(key);
      if (existing) {
        existing.count += 1;
        existing.paragraphIndices.add(para.index);
      } else {
        occurrences.set(key, {
          phrase: slice.map((t) => t.raw).join(" "),
          paragraphIndices: new Set([para.index]),
          count: 1,
          snippet: clipSnippet(slice.map((t) => t.raw).join(" ")),
        });
      }
    }
  }

  const flaggedKeys = new Set<string>();
  for (const [key, info] of occurrences.entries()) {
    if (info.count < 3) continue;
    // Skip overlapping tail if previous token was already reported to reduce duplicate warnings.
    const words = key.split(" ");
    const hasShiftedDuplicate = Array.from(flaggedKeys).some((prev) => {
      const prevWords = prev.split(" ");
      return (
        prevWords.slice(1).join(" ") === words.slice(0, 4).join(" ") ||
        words.slice(1).join(" ") === prevWords.slice(0, 4).join(" ")
      );
    });
    if (hasShiftedDuplicate) continue;
    flaggedKeys.add(key);

    const firstParagraph = Math.min(...info.paragraphIndices);
    issues.push({
      ruleId: "repeated-phrase",
      severity: "warning",
      paragraphIndex: firstParagraph,
      snippet: info.snippet,
      message: `Cụm ≥ 5 từ "${info.phrase}" lặp ${info.count} lần trong chương.`,
    });
  }

  return issues;
}

function checkRepeatedOpenings(paragraphs: IndexedParagraph[]): LintIssue[] {
  const issues: LintIssue[] = [];
  const reportedIndices = new Set<number>();
  const openings = paragraphs.map((p) => ({
    index: p.index,
    text: p.text,
    tokens: tokenizeWords(p.text).slice(0, 3),
  }));

  // Rule B first: same 2-word opening repeated >= 4 times across the chapter (higher severity)
  const counts = new Map<string, { raw: string; indices: number[] }>();
  for (const item of openings) {
    if (item.tokens.length < 2) continue;
    const key = item.tokens
      .slice(0, 2)
      .map((t) => t.normalized)
      .join(" ");
    const bucket = counts.get(key) ?? {
      raw: item.tokens
        .slice(0, 2)
        .map((t) => t.raw)
        .join(" "),
      indices: [],
    };
    bucket.indices.push(item.index);
    counts.set(key, bucket);
  }
  for (const bucket of counts.values()) {
    if (bucket.indices.length < 4) continue;
    const targetIdx = bucket.indices[bucket.indices.length - 1];
    if (reportedIndices.has(targetIdx)) continue;
    reportedIndices.add(targetIdx);
    const paraText = paragraphs.find((p) => p.index === targetIdx)?.text ?? bucket.raw;
    issues.push({
      ruleId: "repeated-opening",
      severity: "warning",
      paragraphIndex: targetIdx,
      snippet: clipSnippet(paraText),
      message: `Kiểu mở đoạn "${bucket.raw}..." lặp lại ${bucket.indices.length} lần trong chương.`,
    });
  }

  // Rule A: 2+ adjacent paragraphs start with the exact same 2 words
  for (let i = 1; i < openings.length; i++) {
    const prev = openings[i - 1];
    const curr = openings[i];
    const compareLen = Math.min(2, prev.tokens.length, curr.tokens.length);
    if (compareLen < 2) continue;
    const prevHead = prev.tokens
      .slice(0, compareLen)
      .map((t) => t.normalized)
      .join(" ");
    const currHead = curr.tokens
      .slice(0, compareLen)
      .map((t) => t.normalized)
      .join(" ");
    if (prevHead === currHead && !reportedIndices.has(curr.index)) {
      reportedIndices.add(curr.index);
      const rawHead = curr.tokens
        .slice(0, compareLen)
        .map((t) => t.raw)
        .join(" ");
      issues.push({
        ruleId: "repeated-opening",
        severity: "info",
        paragraphIndex: curr.index,
        snippet: clipSnippet(curr.text),
        message: `Đoạn mở đầu trùng từ ngữ ("${rawHead}...") ngay sau đoạn trước.`,
      });
    }
  }

  return issues;
}

function checkGlossaryMismatches(
  paragraphs: IndexedParagraph[],
  canonicalTerms: string[]
): LintIssue[] {
  if (canonicalTerms.length === 0) return [];
  const issues: LintIssue[] = [];

  const termEntries = canonicalTerms.map((term) => {
    const stripped = stripVietnameseDiacritics(term).toLowerCase();
    return {
      canonical: term,
      stripped,
      strippedRegex: new RegExp(`(?<!\\p{L})${escapeRegExp(stripped)}(?!\\p{L})`, "giu"),
    };
  });

  for (const para of paragraphs) {
    const paraNfc = normalizeNfc(para.text);
    const paraStripped = stripVietnameseDiacritics(paraNfc).toLowerCase();
    for (const entry of termEntries) {
      if (!entry.strippedRegex.test(paraStripped)) continue;
      entry.strippedRegex.lastIndex = 0;

      // Verify exact canonical form appears; if missing, flag casing/diacritic drift
      const exactRegex = new RegExp(`(?<!\\p{L})${escapeRegExp(entry.canonical)}(?!\\p{L})`, "u");
      if (exactRegex.test(paraNfc)) continue;

      const mismatch = entry.strippedRegex.exec(paraStripped);
      const start = mismatch?.index ?? 0;
      const snippetWindow = paraNfc.slice(Math.max(0, start - 10), start + entry.canonical.length + 18);

      issues.push({
        ruleId: "glossary-mismatch",
        severity: "warning",
        paragraphIndex: para.index,
        snippet: clipSnippet(snippetWindow),
        message: `Tên/thuật ngữ gần giống "${entry.canonical}" nhưng sai hoa thường hoặc dấu tiếng Việt.`,
      });
    }
  }

  return issues;
}

function checkAiCliches(
  paragraphs: IndexedParagraph[],
  customCliches: string[]
): LintIssue[] {
  const issues: LintIssue[] = [];
  const defaultSet = new Set(
    DEFAULT_VIETNAMESE_AI_CLICHES.map((phrase) => normalizeNfc(phrase).toLowerCase())
  );
  const customSet = new Set(
    customCliches
      .map((phrase) => normalizeNfc(phrase).trim().toLowerCase())
      .filter((phrase) => phrase.length >= 3)
  );

  const combined = [
    ...Array.from(customSet).map((phrase) => ({ phrase, isCustom: true })),
    ...Array.from(defaultSet)
      .filter((phrase) => !customSet.has(phrase))
      .map((phrase) => ({ phrase, isCustom: false })),
  ];

  for (const para of paragraphs) {
    const lower = normalizeNfc(para.text).toLowerCase();
    for (const entry of combined) {
      if (!lower.includes(entry.phrase)) continue;
      issues.push({
        ruleId: "ai-cliche",
        severity: entry.isCustom ? "warning" : "info",
        paragraphIndex: para.index,
        snippet: clipSnippet(para.text),
        message: entry.isCustom
          ? `Chứa cụm từ cấm theo cấu hình truyện: "${entry.phrase}".`
          : `Chứa sáo ngữ AI phổ biến: "${entry.phrase}".`,
      });
    }
  }

  return issues;
}

const FOREIGN_OR_MODERN_LOANWORDS = new Set([
  "ok", "okay", "bye", "hello", "sorry", "please", "thanks",
  "boss", "skill", "level", "game", "system", "status", "buff", "nerf",
  "team", "solo", "combo", "check", "focus", "stress", "drama", "chill",
  "vibe", "crush", "flex", "real", "fake", "cool", "nice", "wow", "omg",
  "wtf", "bro", "sis", "girl", "boy", "power", "magic", "mana", "quest",
  "item", "drop", "loot", "raid", "dungeon", "guild", "party", "npc",
  "villain", "plot", "twist", "flashback", "spoiler", "review", "update",
  "deadline", "meeting", "email", "phone", "internet", "online", "offline",
  "wifi", "app", "smartphone", "laptop", "computer", "camera", "selfie",
  "idol", "trend", "viral", "comment", "share", "message", "chat",
  "style", "fashion", "brand", "luxury", "vip", "order", "shipper",
  "perfect", "amazing", "awesome", "crazy", "stupid", "idiot", "monster",
  "dragon", "demon", "angel", "knight", "master", "hero", "legend",
  "epic", "super", "ultra", "mega", "hyper", "noob", "hack", "cheat",
  "bug", "lag", "server", "client", "code", "data", "link", "click",
]);
const CONNECTOR_WORD_RE = /(?:^|[\s,;:"'“‘(])(?:rồi|và|sau đó)(?=$|[\s,;:.!?…"”’')])/giu;

function buildAllowedForeignTokenSet(canonicalTerms: string[]): Set<string> {
  const allowed = new Set<string>();
  for (const term of canonicalTerms) {
    const matches = normalizeNfc(term).match(/\p{L}+/gu) ?? [];
    for (const m of matches) {
      allowed.add(m.toLowerCase());
    }
  }
  return allowed;
}

function checkForeignOrModernWords(
  paragraphs: IndexedParagraph[],
  canonicalTerms: string[]
): LintIssue[] {
  const issues: LintIssue[] = [];
  const allowedTokens = buildAllowedForeignTokenSet(canonicalTerms);

  for (const para of paragraphs) {
    const text = normalizeNfc(para.text);
    const unicodeTokens = text.match(/\p{L}+/gu) ?? [];
    const flagged: string[] = [];
    for (const token of unicodeTokens) {
      const lower = token.toLowerCase();
      if (!FOREIGN_OR_MODERN_LOANWORDS.has(lower)) continue;
      if (allowedTokens.has(lower)) continue;
      if (!flagged.includes(token)) {
        flagged.push(token);
      }
    }

    if (flagged.length > 0) {
      issues.push({
        ruleId: "foreign-or-modern",
        severity: "info",
        paragraphIndex: para.index,
        snippet: clipSnippet(text),
        message: `Chứa từ tiếng Anh / hiện đại ngoài Glossary (${flagged.slice(0, 3).join(", ")}). Nên thay bằng từ thuần Việt/Hán Việt phù hợp bối cảnh.`,
      });
    }
  }

  return issues;
}

function checkLongConnectorSentences(
  paragraphs: IndexedParagraph[]
): LintIssue[] {
  const issues: LintIssue[] = [];

  for (const para of paragraphs) {
    const text = normalizeNfc(para.text);
    const sentences = text
      .split(/(?<=[.!?…])\s+/)
      .map((s) => s.trim())
      .filter(Boolean);

    for (const sentence of sentences) {
      const words = sentence.split(/\s+/).filter(Boolean);
      const connectorMatches = sentence.match(CONNECTOR_WORD_RE) ?? [];
      const connectorCount = connectorMatches.length;

      if (words.length >= 45 || (words.length >= 24 && connectorCount >= 3)) {
        issues.push({
          ruleId: "long-connector-sentence",
          severity: "info",
          paragraphIndex: para.index,
          snippet: clipSnippet(sentence),
          message:
            connectorCount >= 3
              ? `Câu dài (${words.length} từ) và lặp ${connectorCount} từ nối ("rồi"/"và"/"sau đó"). Nên thay bằng dấu phẩy hoặc tách câu ngắn gọn hơn.`
              : `Câu khá dài (${words.length} từ). Nên tách câu hoặc ngắt bằng dấu phẩy để nhịp văn súc tích hơn.`,
        });
        break;
      }
    }
  }

  return issues;
}

/**
 * Runs 0-token rule-based prose linting on Vietnamese chapter paragraphs.
 */
export function lintVietnameseProse(input: {
  paragraphs: string[];
  loreGlossary?: string | null;
  characters?: string | null;
  structuredEntities?: StructuredEntity[] | null;
  stylePack?: StylePack | null;
  config?: ProseLintConfig | null;
}): LintIssue[] {
  const disabled = new Set<LintRuleId>(input.config?.disabledRules ?? []);
  const indexedParagraphs: IndexedParagraph[] = input.paragraphs
    .map((text, index) => ({ index, text: normalizeNfc(text).trim() }))
    .filter((p) => !isSectionHeadingParagraph(p.text));

  if (indexedParagraphs.length === 0) return [];

  const issues: LintIssue[] = [];
  const canonicalTerms =
    !disabled.has("glossary-mismatch") || !disabled.has("foreign-or-modern")
      ? extractCanonicalTerms({
          loreGlossary: input.loreGlossary,
          characters: input.characters,
          structuredEntities: input.structuredEntities,
        })
      : [];

  if (!disabled.has("repeated-phrase")) {
    issues.push(...checkRepeatedPhrases(indexedParagraphs));
  }
  if (!disabled.has("repeated-opening")) {
    issues.push(...checkRepeatedOpenings(indexedParagraphs));
  }
  if (!disabled.has("glossary-mismatch")) {
    issues.push(...checkGlossaryMismatches(indexedParagraphs, canonicalTerms));
  }
  if (!disabled.has("ai-cliche")) {
    const mergedCliches = [
      ...(input.config?.customCliches ?? []),
      ...(input.stylePack?.bannedPhrases ?? []),
    ];
    issues.push(...checkAiCliches(indexedParagraphs, mergedCliches));
  }
  if (!disabled.has("foreign-or-modern")) {
    issues.push(...checkForeignOrModernWords(indexedParagraphs, canonicalTerms));
  }
  if (!disabled.has("long-connector-sentence")) {
    issues.push(...checkLongConnectorSentences(indexedParagraphs));
  }

  return issues.sort((a, b) => a.paragraphIndex - b.paragraphIndex);
}

