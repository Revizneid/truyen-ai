import type {
  ChapterBlueprint,
  ChapterSummary,
  ContextBlockPreview,
  ContinuityLedgerItem,
  PronounRule,
  RecentChaptersContextMode,
  StoryArc,
  StoryBible,
  StructuredEntity,
  StylePack,
} from "../types/novel.ts";
import { calibrateWordTargetForPrompt, CURRENT_PROMPT_VERSION, isCorruptedChapterSummary } from "./factory.ts";
import { formatBlueprintForWriterPrompt } from "./studio.ts";

export function estimateTokensVi(chars: number): number {
  if (chars <= 0) return 0;
  return Math.ceil(chars / 3.2);
}

/**
 * Demotes `## 1` section headings inside embedded chapter excerpts so they do not
 * collide with top-level `##` prompt sections.
 */
export function sanitizeChapterExcerptMarkdown(rawText: string): string {
  return rawText.replace(/^##\s+(\d+\b.*)$/gm, "### Phân cảnh $1");
}

function slugifyId(raw: string): string {
  return raw
    .normalize("NFD")
    .replace(/\p{Diacritic}+/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 36);
}

function clipPreviewText(text: string, maxLen = 220): string {
  const compact = text.trim().replace(/\s+/g, " ");
  if (compact.length <= maxLen) return compact;
  return `${compact.slice(0, maxLen - 3)}...`;
}

/**
 * Deterministically bootstraps structured entities and open continuity hooks from
 * existing free-text Story Bible, summaries, and Beat Sheets (0 LLM calls).
 */
export function bootstrapStructuredBibleFromText(input: {
  bible?: StoryBible | null;
  summaries?: ChapterSummary[];
  blueprints?: ChapterBlueprint[];
}): {
  structuredEntities: StructuredEntity[];
  continuityLedger: ContinuityLedgerItem[];
} {
  const entityMap = new Map<string, StructuredEntity>();
  const charLines = (input.bible?.characters ?? "").split(/\r?\n/);
  for (const rawLine of charLines) {
    const line = rawLine.replace(/^\s*[-*•\d.)]+\s*/, "").trim();
    if (!line || line.length < 3) continue;
    const match = line.match(/^([^:(\-—–]{2,45}?)(?:\s*\(([^)]{2,40})\))?\s*[:\-—–]\s*(.+)$/);
    if (match) {
      const name = match[1].trim();
      const role = match[2]?.trim() || "";
      const detail = match[3].trim();
      const key = name.toLowerCase();
      if (!entityMap.has(key)) {
        entityMap.set(key, {
          id: `ent-${slugifyId(name) || entityMap.size + 1}`,
          name,
          role,
          currentState: detail.slice(0, 180),
          status: "active",
        });
      }
    }
  }

  const glossaryLines = (input.bible?.loreGlossary ?? "").split(/\r?\n/);
  for (const rawLine of glossaryLines) {
    const line = rawLine.replace(/^\s*[-*•\d.)]+\s*/, "").trim();
    if (!line || line.length < 3) continue;
    const [head, ...rest] = line.split(/[:—–\-=|]/);
    const name = head?.trim() ?? "";
    if (!name || name.length < 3 || name.length > 48) continue;
    const key = name.toLowerCase();
    if (!entityMap.has(key)) {
      entityMap.set(key, {
        id: `ent-${slugifyId(name) || entityMap.size + 1}`,
        name,
        role: "Thuật ngữ / Địa danh",
        currentState: rest.join(" - ").trim().slice(0, 160),
        status: "active",
      });
    }
  }

  const ledgerMap = new Map<string, ContinuityLedgerItem>();
  const addLedger = (title: string, chapter?: number, kind: ContinuityLedgerItem["kind"] = "hook") => {
    const clean = title.trim().replace(/^[-*•\s]+/, "");
    if (clean.length < 6) return;
    const clipped = clean.slice(0, 160);
    const key = clipped.toLowerCase();
    if (!ledgerMap.has(key)) {
      ledgerMap.set(key, {
        id: `hook-${slugifyId(clipped) || ledgerMap.size + 1}`,
        kind,
        title: clipped,
        status: "open",
        ...(chapter ? { introducedChapter: chapter } : {}),
      });
    }
  };

  for (const bp of (input.blueprints ?? []).slice(-10)) {
    if (bp.mustIncludeHooks?.trim()) {
      for (const part of bp.mustIncludeHooks.split(/[;\n]+/)) {
        addLedger(part, bp.chapterNumber, "hook");
      }
    }
  }
  for (const sum of (input.summaries ?? []).slice(-8)) {
    if (sum.keyEvents?.trim() && !isCorruptedChapterSummary(sum.summary)) {
      for (const part of sum.keyEvents.split(/[;\n]+/).slice(0, 2)) {
        addLedger(part, sum.chapterNumber, "hook");
      }
    }
  }

  return {
    structuredEntities: Array.from(entityMap.values()).slice(0, 30),
    continuityLedger: Array.from(ledgerMap.values()).slice(0, 25),
  };
}

export interface PackStudioContextInput {
  novelTitle: string;
  novelSynopsis?: string;
  targetChapter: number;
  bible?: StoryBible | null;
  arcs?: StoryArc[];
  activeArc?: StoryArc | null;
  chapterBlueprint?: ChapterBlueprint | null;
  earlierSummaries?: ChapterSummary[];
  recentSummaries?: ChapterSummary[];
  recentMissingSummaries?: Array<{ number: number; title: string; snippet: string }>;
  recentFullChapters?: Array<{ number: number; title: string; content: string[] }>;
  recentChaptersMode?: RecentChaptersContextMode;
  structureGuide?: string;
  previousChapterNumber?: number;
  previousChapterTitle?: string;
  previousChapterTail?: string;
  targetWords?: number;
  minWords?: number;
  maxWords?: number;
  promptVersion?: string;
  pinnedContextIds?: string[];
  excludedContextIds?: string[];
}

export interface PackedStudioContextResult {
  promptUsed: string;
  estimatedTokens: number;
  blocks: ContextBlockPreview[];
  recentFullChaptersIncluded: number[];
}

function buildSearchCorpus(
  blueprint: ChapterBlueprint | null | undefined,
  activeArc: StoryArc | null | undefined,
  previousTail: string
): string {
  const parts: string[] = [];
  if (blueprint) {
    parts.push(blueprint.workingTitle, blueprint.mustIncludeHooks, blueprint.continuityNotes);
    for (const beat of blueprint.sceneBeats) {
      parts.push(beat.title, beat.summary);
    }
  }
  if (activeArc) {
    parts.push(activeArc.title, activeArc.goal, activeArc.keyConflicts);
  }
  if (previousTail) {
    parts.push(previousTail.slice(-1000));
  }
  return parts.filter(Boolean).join("\n").normalize("NFC").toLowerCase();
}

function matchesSearchCorpus(corpus: string, terms: string[]): boolean {
  if (!corpus) return false;
  return terms.some((t) => {
    const clean = t.trim().normalize("NFC").toLowerCase();
    return clean.length >= 2 && corpus.includes(clean);
  });
}

function renderStylePackSection(stylePack: StylePack | undefined): string {
  if (!stylePack) return "";
  const lines: string[] = [];
  const exemplars = (stylePack.exemplars ?? []).map((s) => s.trim()).filter(Boolean).slice(0, 3);
  if (exemplars.length > 0) {
    let budget = 2200;
    const clipped: string[] = [];
    for (const ex of exemplars) {
      if (budget <= 120) break;
      const take = ex.length > budget ? `${ex.slice(0, budget)}...` : ex;
      clipped.push(`> ${take.replace(/\n+/g, "\n> ")}`);
      budget -= take.length;
    }
    if (clipped.length > 0) {
      lines.push(`### Đoạn mẫu chuẩn nhịp điệu & ngôn ngữ\n${clipped.join("\n\n")}`);
    }
  }
  const voices = (stylePack.characterVoices ?? []).filter(
    (v) => v.character?.trim() && v.voice?.trim()
  );
  if (voices.length > 0) {
    lines.push(
      `### Khẩu khí & giọng nhân vật\n${voices
        .slice(0, 12)
        .map((v) => `- **${v.character.trim()}**: ${v.voice.trim()}`)
        .join("\n")}`
    );
  }
  const banned = (stylePack.bannedPhrases ?? []).map((b) => b.trim()).filter(Boolean);
  if (banned.length > 0) {
    lines.push(`### Sáo ngữ & cụm từ CẤM dùng\n- ${banned.slice(0, 25).join(" | ")}`);
  }
  if (lines.length === 0) return "";
  return `## Style Pack chuẩn văn phong & khẩu khí\n${lines.join("\n\n")}`;
}

export function packStudioContext(input: PackStudioContextInput): PackedStudioContextResult {
  const {
    novelTitle,
    novelSynopsis = "",
    targetChapter,
    bible,
    arcs = [],
    activeArc = null,
    chapterBlueprint = null,
    earlierSummaries = [],
    recentSummaries = [],
    recentMissingSummaries = [],
    recentFullChapters = [],
    recentChaptersMode = "auto",
    structureGuide = "",
    previousChapterNumber = targetChapter - 1,
    previousChapterTitle = "",
    previousChapterTail = "",
    targetWords = bible?.targetWords || 2500,
    minWords,
    maxWords,
    promptVersion = CURRENT_PROMPT_VERSION,
  } = input;

  const pinnedSet = new Set(
    input.pinnedContextIds ?? chapterBlueprint?.pinnedContextIds ?? []
  );
  const excludedSet = new Set(
    input.excludedContextIds ?? chapterBlueprint?.excludedContextIds ?? []
  );
  const isIncluded = (id: string, defaultOn: boolean): boolean => {
    if (pinnedSet.has(id)) return true;
    if (excludedSet.has(id)) return false;
    return defaultOn;
  };

  const blocks: ContextBlockPreview[] = [];
  const sections: string[] = [];

  const pushBlock = (
    id: string,
    category: ContextBlockPreview["category"],
    title: string,
    content: string,
    opts: { selectable: boolean; included: boolean }
  ) => {
    const clean = content.trim();
    if (!clean) return;
    blocks.push({
      id,
      category,
      title,
      chars: clean.length,
      estTokens: estimateTokensVi(clean.length),
      pinned: pinnedSet.has(id),
      excluded: !opts.included && excludedSet.has(id),
      selectable: opts.selectable,
      preview: clipPreviewText(clean),
    });
    if (opts.included) {
      sections.push(clean);
    }
  };

  // 1. Core Header + World Rules + Plot Outline + Style Guide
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

  const coreParts: string[] = [
    `Hãy sáng tác Chương ${targetChapter} cho truyện "${novelTitle}".`,
    `Độ dài mục tiêu: khoảng ${promptTargetWords.toLocaleString("vi-VN")} chữ${lengthRange}.`,
  ];
  if (novelSynopsis.trim() && !bible?.plotOutline?.trim()) {
    coreParts.push(`## Giới thiệu truyện\n${novelSynopsis.trim()}`);
  }
  const styleGuideText = bible?.styleGuide?.trim() ?? "";
  if (styleGuideText) {
    coreParts.push(`## Văn phong & Giọng kể\n${styleGuideText}`);
  }
  // Avoid repeating `## 1, ## 2` structure instructions if styleGuide already states it
  if (
    structureGuide.trim() &&
    !/##\s*1/.test(styleGuideText)
  ) {
    coreParts.push(`## Quy cách cấu trúc chương\n${structureGuide.trim()}`);
  }
  if (bible?.worldRules?.trim()) {
    coreParts.push(`## Bối cảnh & Quy tắc thế giới\n${bible.worldRules.trim()}`);
  }
  if (bible?.loreGlossary?.trim()) {
    coreParts.push(
      `## Bảng Thuật Ngữ, Địa Danh & Tổ Chức Cố Định (Lore Glossary)\n${bible.loreGlossary.trim()}`
    );
  }
  if (bible?.currentArc?.trim() && !activeArc) {
    coreParts.push(`## Arc hiện tại\n${bible.currentArc.trim()}`);
  }
  if (bible?.plotOutline?.trim()) {
    coreParts.push(`## Mạch cốt truyện tổng thể\n${bible.plotOutline.trim()}`);
  }
  pushBlock("core-bible", "core", "Thiết lập cốt lõi & Mục tiêu chữ", coreParts.join("\n\n"), {
    selectable: false,
    included: true,
  });

  // 2. Style Pack
  const stylePackSection = renderStylePackSection(bible?.stylePack);
  if (stylePackSection) {
    pushBlock("style-pack", "style", "Style Pack (Đoạn mẫu, Giọng nhân vật, Từ cấm)", stylePackSection, {
      selectable: true,
      included: isIncluded("style-pack", true),
    });
  }

  // 3. Structured Entities & Pronoun Matrix (filtered by Beat Sheet, with fallback)
  const searchCorpus = buildSearchCorpus(chapterBlueprint, activeArc, previousChapterTail);
  const entities = bible?.structuredEntities ?? [];
  const selectedEntityNames = new Set<string>();

  if (entities.length > 0) {
    const matchedEntities: StructuredEntity[] = [];
    for (const ent of entities) {
      const blockId = `entity:${ent.id}`;
      const terms = [ent.name, ...(ent.aliases ?? [])];
      const relevant =
        !chapterBlueprint ||
        matchesSearchCorpus(searchCorpus, terms) ||
        (ent.status !== "inactive" && ent.status !== "deceased" && matchedEntities.length < 6);
      const inc = isIncluded(blockId, relevant);
      const line = `- **${ent.name}**${ent.aliases?.length ? ` (${ent.aliases.join(", ")})` : ""}${ent.role ? ` [${ent.role}]` : ""}: ${ent.currentState || ent.status || "đang hoạt động"}${ent.desire ? ` · Mục tiêu: ${ent.desire}` : ""}${ent.flaw ? ` · Điểm yếu: ${ent.flaw}` : ""}${ent.secret ? ` · Bí mật: ${ent.secret}` : ""}${ent.relationships ? ` · Quan hệ: ${ent.relationships}` : ""}${ent.voiceNote ? ` · Khẩu khí: ${ent.voiceNote}` : ""}`;
      blocks.push({
        id: blockId,
        category: "entities",
        title: `Nhân vật/Thực thể: ${ent.name}`,
        chars: line.length,
        estTokens: estimateTokensVi(line.length),
        pinned: pinnedSet.has(blockId),
        excluded: !inc && excludedSet.has(blockId),
        selectable: true,
        preview: clipPreviewText(line),
      });
      if (inc) {
        matchedEntities.push(ent);
        selectedEntityNames.add(ent.name.toLowerCase());
      }
    }
    if (matchedEntities.length > 0) {
      const lines = matchedEntities.map(
        (ent) =>
          `- **${ent.name}**${ent.aliases?.length ? ` (${ent.aliases.join(", ")})` : ""}${ent.role ? ` [${ent.role}]` : ""}: ${ent.currentState || ent.status || "đang hoạt động"}${ent.desire ? ` · Mục tiêu: ${ent.desire}` : ""}${ent.flaw ? ` · Điểm yếu: ${ent.flaw}` : ""}${ent.secret ? ` · Bí mật: ${ent.secret}` : ""}${ent.relationships ? ` · Quan hệ: ${ent.relationships}` : ""}${ent.voiceNote ? ` · Khẩu khí: ${ent.voiceNote}` : ""}`
      );
      sections.push(`## Thực thể & Nhân vật liên quan cảnh\n${lines.join("\n")}`);
    }
  } else if (bible?.characters?.trim()) {
    pushBlock(
      "entities-freeform",
      "entities",
      "Nhân vật chính & Quan hệ (văn bản tự do)",
      `## Nhân vật chính & Quan hệ\n${bible.characters.trim()}`,
      { selectable: true, included: isIncluded("entities-freeform", true) }
    );
  }

  const pronouns = bible?.pronounMatrix ?? [];
  if (pronouns.length > 0) {
    const selectedRules: PronounRule[] = [];
    for (const rule of pronouns) {
      const blockId = `pronoun:${rule.id}`;
      const entityMatch =
        selectedEntityNames.size === 0 ||
        selectedEntityNames.has(rule.from.trim().toLowerCase()) ||
        selectedEntityNames.has(rule.to.trim().toLowerCase()) ||
        matchesSearchCorpus(searchCorpus, [rule.from, rule.to]);
      const inc = isIncluded(blockId, entityMatch);
      const line = `- ${rule.from} → ${rule.to}: gọi "${rule.callAs}", tự xưng "${rule.selfAs}"${rule.context ? ` (${rule.context})` : ""}`;
      blocks.push({
        id: blockId,
        category: "pronouns",
        title: `Xưng hô: ${rule.from} → ${rule.to}`,
        chars: line.length,
        estTokens: estimateTokensVi(line.length),
        pinned: pinnedSet.has(blockId),
        excluded: !inc && excludedSet.has(blockId),
        selectable: true,
        preview: clipPreviewText(line),
      });
      if (inc) selectedRules.push(rule);
    }
    if (selectedRules.length > 0) {
      sections.push(
        `## Ma trận Xưng hô cố định\n${selectedRules
          .map(
            (r) =>
              `- ${r.from} → ${r.to}: gọi "${r.callAs}", tự xưng "${r.selfAs}"${r.context ? ` (${r.context})` : ""}`
          )
          .join("\n")}`
      );
    }
  }

  // 4. Continuity Ledger (open hooks/items/injuries/promises)
  const ledgerItems = (bible?.continuityLedger ?? []).filter(
    (item) => item.status === "open" || pinnedSet.has(`ledger:${item.id}`)
  );
  if (ledgerItems.length > 0) {
    const selectedLedger: ContinuityLedgerItem[] = [];
    for (const item of ledgerItems) {
      const blockId = `ledger:${item.id}`;
      const defaultOn =
        selectedLedger.length < 15 ||
        matchesSearchCorpus(searchCorpus, [item.title, item.detail ?? ""]);
      const inc = isIncluded(blockId, defaultOn);
      const line = `- [${item.kind}] ${item.title}${item.detail ? `: ${item.detail}` : ""}${item.introducedChapter ? ` (Ch.${item.introducedChapter})` : ""}`;
      blocks.push({
        id: blockId,
        category: "ledger",
        title: `Sổ cái (${item.kind}): ${item.title}`,
        chars: line.length,
        estTokens: estimateTokensVi(line.length),
        pinned: pinnedSet.has(blockId),
        excluded: !inc && excludedSet.has(blockId),
        selectable: true,
        preview: clipPreviewText(line),
      });
      if (inc) selectedLedger.push(item);
    }
    if (selectedLedger.length > 0) {
      sections.push(
        `## Sổ cái Nhất quán (Ngòi nổ & Trạng thái đang mở)\n${selectedLedger
          .map(
            (item) =>
              `- [${item.kind}] ${item.title}${item.detail ? `: ${item.detail}` : ""}${item.introducedChapter ? ` (Ch.${item.introducedChapter})` : ""}`
          )
          .join("\n")}`
      );
    }
  }

  // 4b. Plot Threads (tuyến truyện chính-phụ đang chạy)
  const activePlotThreads = (bible?.plotThreads ?? []).filter(
    (t) => t.status !== "resolved"
  );
  if (activePlotThreads.length > 0) {
    const bpThreadSet = new Set(chapterBlueprint?.plotThreadIds ?? []);
    const prioritized = [
      ...activePlotThreads.filter((t) => bpThreadSet.has(t.id)),
      ...activePlotThreads.filter((t) => !bpThreadSet.has(t.id)),
    ].slice(0, 8);
    const threadLines = prioritized.map(
      (t) =>
        `- [${t.kind} · ${t.status}] **${t.title}**${t.summary ? `: ${t.summary}` : ""}${t.focusCharacters ? ` (Nhân vật: ${t.focusCharacters})` : ""}`
    );
    pushBlock(
      "plot-threads",
      "ledger",
      `Tuyến mạch Chính–Phụ (${prioritized.length})`,
      `## Tuyến mạch Chính – Phụ đang chạy\n${threadLines.join("\n")}`,
      { selectable: true, included: isIncluded("plot-threads", true) }
    );
  }

  // 5. Recent Full Chapters vs Tail Switch
  const hasExemplars = Boolean(
    bible?.stylePack?.exemplars &&
      bible.stylePack.exemplars.some((ex) => ex.trim().length > 0)
  );
  let chaptersToInclude: Array<{ number: number; title: string; content: string[] }> = [];
  if (recentChaptersMode === "keep-2") {
    chaptersToInclude = recentFullChapters.slice(-2);
  } else if (recentChaptersMode === "keep-1") {
    chaptersToInclude = recentFullChapters.slice(-1);
  } else if (!hasExemplars) {
    // Auto mode without Style Pack: keep at most 1 recent full chapter (clipped)
    chaptersToInclude = recentFullChapters.slice(-1);
  }

  const fullBlockId = "recent-full-chapters";
  const includeFullByDefault = chaptersToInclude.length > 0;
  const includeFullBlock = isIncluded(fullBlockId, includeFullByDefault);
  const fullTargetList =
    includeFullBlock && chaptersToInclude.length === 0
      ? recentFullChapters.slice(-1)
      : includeFullBlock
        ? chaptersToInclude
        : [];
  const recentFullChaptersIncluded = fullTargetList.map((ch) => ch.number);
  const recentFullSet = new Set(recentFullChaptersIncluded);

  // 6. Arc-Grouped Timeline for older chapters + Sliding Window 8 recent summaries
  const allCleanSummaries = [...earlierSummaries, ...recentSummaries]
    .filter((s) => s.chapterNumber < targetChapter && !isCorruptedChapterSummary(s.summary))
    .sort((a, b) => a.chapterNumber - b.chapterNumber);

  const slidingWindowSize = 8;
  const windowCutoffIndex = Math.max(0, allCleanSummaries.length - slidingWindowSize);
  const olderSummaries = allCleanSummaries.slice(0, windowCutoffIndex);
  const recentWindowSummaries = allCleanSummaries
    .slice(windowCutoffIndex)
    .filter((s) => !recentFullSet.has(s.chapterNumber));

  if (olderSummaries.length > 0) {
    const olderMaxChapter = olderSummaries[olderSummaries.length - 1].chapterNumber;
    const relevantArcs = arcs
      .filter((a) => a.startChapter <= olderMaxChapter && (!activeArc || a.id !== activeArc.id))
      .sort((a, b) => a.arcIndex - b.arcIndex);

    const arcLines: string[] = [];
    const coveredByArc = new Set<number>();

    for (const arc of relevantArcs) {
      const arcSums = olderSummaries.filter(
        (s) => s.chapterNumber >= arc.startChapter && s.chapterNumber <= arc.endChapter
      );
      if (arcSums.length === 0) continue;
      for (const s of arcSums) coveredByArc.add(s.chapterNumber);
      const highlights = arcSums
        .slice(-2)
        .map((s) => `Ch.${s.chapterNumber}: ${s.summary.trim().slice(0, 120)}`)
        .join(" | ");
      arcLines.push(
        `- **Arc ${arc.arcIndex}: ${arc.title}** (Ch.${arc.startChapter}–${arc.endChapter}): ${arc.resolutionTarget || arc.goal || highlights}`
      );
    }

    const uncovered = olderSummaries.filter((s) => !coveredByArc.has(s.chapterNumber));
    if (uncovered.length > 0) {
      // Compress uncovered older chapters in compact chunks of up to 12 bullet highlights
      const stride = Math.max(1, Math.ceil(uncovered.length / 12));
      for (let i = 0; i < uncovered.length; i += stride) {
        const s = uncovered[i];
        const compact = s.summary.trim().replace(/\s+/g, " ");
        arcLines.push(
          `- Ch.${s.chapterNumber}: ${compact.length > 120 ? `${compact.slice(0, 117)}...` : compact}`
        );
      }
    }

    if (arcLines.length > 0) {
      const arcHistoryText = `## Tóm lược Các Arc & Giai đoạn Trước Đó (Ch.${olderSummaries[0].chapterNumber}–${olderMaxChapter})\n${arcLines.join("\n")}`;
      pushBlock(
        "arc-history",
        "arc_history",
        `Lịch sử các Arc cũ (Ch.${olderSummaries[0].chapterNumber}–${olderMaxChapter})`,
        arcHistoryText,
        { selectable: true, included: isIncluded("arc-history", true) }
      );
    }
  }

  if (recentWindowSummaries.length > 0) {
    const summaryText = recentWindowSummaries
      .map((s) => {
        const parts = [`- Chương ${s.chapterNumber}: ${s.summary.trim()}`];
        if (s.keyEvents?.trim()) parts.push(`  • Sự kiện chính: ${s.keyEvents.trim()}`);
        if (s.characterStates?.trim()) parts.push(`  • Trạng thái nhân vật: ${s.characterStates.trim()}`);
        return parts.join("\n");
      })
      .join("\n");
    pushBlock(
      "recent-summaries",
      "recent_summaries",
      `Trí nhớ chi tiết ${recentWindowSummaries.length} chương gần nhất`,
      `## Tóm tắt & Trí nhớ các chương gần nhất\n${summaryText}`,
      { selectable: true, included: isIncluded("recent-summaries", true) }
    );
  }

  if (recentMissingSummaries.length > 0) {
    const missingText = recentMissingSummaries
      .map((m) => `- Chương ${m.number} (${m.title}): ${m.snippet.trim()}`)
      .join("\n");
    pushBlock(
      "missing-summaries",
      "recent_summaries",
      "Trích đoạn chương chưa có tóm tắt",
      `## Trích đoạn bổ sung các chương chưa có tóm tắt\n${missingText}`,
      { selectable: true, included: isIncluded("missing-summaries", true) }
    );
  }

  // Render full chapters block (or tail block)
  if (fullTargetList.length > 0) {
    let remainingChars = recentChaptersMode === "keep-2" ? 24_000 : 9_500;
    const chapterBlocks: string[] = [];
    for (const ch of fullTargetList) {
      if (remainingChars < 800) break;
      const body = sanitizeChapterExcerptMarkdown(ch.content.join("\n\n").trim());
      const clipped = body.length > remainingChars ? body.slice(-remainingChars) : body;
      remainingChars -= clipped.length;
      chapterBlocks.push(`### Chương ${ch.number}: ${ch.title}\n${clipped}`);
    }
    if (chapterBlocks.length > 0) {
      pushBlock(
        fullBlockId,
        "recent_chapters",
        `Nguyên văn ${chapterBlocks.length} chương gần nhất`,
        `## Nguyên văn các chương gần nhất (học văn phong & nối mạch)\n${chapterBlocks.join("\n\n")}`,
        { selectable: true, included: includeFullBlock }
      );
    }
  } else if (recentFullChapters.length > 0) {
    // Expose selectable toggle block even when auto mode omitted full chapters
    const sampleCh = recentFullChapters[recentFullChapters.length - 1];
    const previewBody = sanitizeChapterExcerptMarkdown(sampleCh.content.join("\n\n").trim().slice(-1500));
    blocks.push({
      id: fullBlockId,
      category: "recent_chapters",
      title: `Nguyên văn Chương ${sampleCh.number} (đang tắt để tiết kiệm token)`,
      chars: Math.min(9500, sampleCh.content.join("\n\n").length),
      estTokens: estimateTokensVi(Math.min(9500, sampleCh.content.join("\n\n").length)),
      pinned: pinnedSet.has(fullBlockId),
      excluded: excludedSet.has(fullBlockId),
      selectable: true,
      preview: clipPreviewText(previewBody),
    });
  }

  if (previousChapterTail.trim() && fullTargetList.length === 0) {
    const prevHeading = previousChapterTitle.trim()
      ? `Chương ${previousChapterNumber}: "${previousChapterTitle.trim()}"`
      : `Chương ${previousChapterNumber}`;
    const tailText = `## Đoạn kết ${prevHeading} (để nối mạch trực tiếp)\n${sanitizeChapterExcerptMarkdown(previousChapterTail.trim())}`;
    pushBlock("previous-tail", "recent_chapters", `Mạch kết ${prevHeading}`, tailText, {
      selectable: true,
      included: isIncluded("previous-tail", true),
    });
  }

  // 7. Arc & Beat Sheet
  const studioGuide = formatBlueprintForWriterPrompt({
    activeArc,
    blueprint: chapterBlueprint,
  });
  if (studioGuide.trim()) {
    pushBlock("beat-sheet", "beat_sheet", "Hồ sơ Arc & Beat Sheet mục tiêu", studioGuide, {
      selectable: false,
      included: true,
    });
  }

  // 8. Formatting footer
  const footer = [
    `## Yêu cầu định dạng & liên tục`,
    `- Dòng đầu tiên bắt buộc là tiêu đề: # Chương ${targetChapter}: <Tên chương hấp dẫn>`,
    `- Viết hoàn toàn bằng tiếng Việt thuần túy, tự nhiên; không chêm từ tiếng Anh hay từ ngữ quá hiện đại lạc quẻ (trừ thuật ngữ cố định trong Lore Glossary).`,
    `- Câu văn ngắn gọn, súc tích, dứt khoát; ưu tiên dấu phẩy hoặc tách câu thay cho từ liên kết thừa ("rồi", "và", "sau đó") để tránh câu dài dòng.`,
    `- Giữ đúng xưng hô và tên riêng như trên; không lặp ý hay lặp đoạn từ chương trước; đi thẳng vào mạch truyện.`,
    `- Không viết lời chào, giải thích meta, hay lời bình cuối chương; chỉ xuất nội dung truyện.`,
  ].join("\n");
  sections.push(footer);

  const promptUsed = sections.join("\n\n");
  return {
    promptUsed,
    estimatedTokens: estimateTokensVi(promptUsed.length),
    blocks,
    recentFullChaptersIncluded,
  };
}

