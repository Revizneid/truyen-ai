import type {
  ChapterBlueprint,
  SceneBeat,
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

export interface ProjectWizardPromptInput {
  titleHint?: string;
  genre: string;
  premise: string;
  mainCharacters?: string;
  tone?: string;
  plannedChapters: number;
  targetWords: number;
  structureTemplate?: string;
}

export interface GeneratedStoryArcPlan {
  arcIndex: number;
  title: string;
  startChapter: number;
  endChapter: number;
  goal: string;
  keyConflicts: string;
  resolutionTarget: string;
}

export interface ProjectWizardGenerated {
  title: string;
  synopsis: string;
  tags: string[];
  worldRules: string;
  characters: string;
  plotOutline: string;
  styleGuide: string;
  currentArc: string;
  arcs: GeneratedStoryArcPlan[];
}

export function buildProjectWizardPrompt(input: ProjectWizardPromptInput): string {
  const planned = Math.max(5, Math.min(300, Math.floor(input.plannedChapters || 30)));
  const targetWords = Math.max(800, Math.min(6000, Math.floor(input.targetWords || 2500)));
  const arcCount = planned <= 15 ? 2 : planned <= 40 ? 3 : planned <= 80 ? 4 : 5;

  return [
    `Bạn là tổng biên tập tiểu thuyết chuyên nghiệp của Mộc Văn Studio. Hãy xây dựng ĐỀ ÁN TRUYỆN HOÀN CHỈNH bằng tiếng Việt từ ý tưởng hạt nhân dưới đây.`,
    [
      input.titleHint?.trim()
        ? `- Tên truyện gợi ý (có thể giữ hoặc nâng tầm): ${input.titleHint.trim()}`
        : `- Tên truyện: tự đặt 1 tên văn chương, giàu hình ảnh và sát thể loại`,
      `- Thể loại chính: ${input.genre.trim() || "Kỳ Ảo"}`,
      `- Quy mô dự kiến: ${planned} chương (~${targetWords.toLocaleString("vi-VN")} chữ/chương), chia thành ${arcCount} Arc liên hoàn từ Khởi đầu → Cao trào → Kết thúc.`,
      input.structureTemplate?.trim()
        ? `- Quy cách phân cảnh dự kiến: ${input.structureTemplate.trim()}`
        : `- Quy cách phân cảnh dự kiến: mỗi chương chia 3 phân cảnh ## 1, ## 2, ## 3`,
      input.mainCharacters?.trim()
        ? `- Nhân vật hạt nhân: ${input.mainCharacters.trim()}`
        : "",
      input.tone?.trim() ? `- Giọng văn / Tông truyện: ${input.tone.trim()}` : "",
      `- Ý tưởng cốt lõi:\n${input.premise.trim()}`,
    ]
      .filter(Boolean)
      .join("\n"),
    `Trả về DUY NHẤT một JSON hợp lệ (không giải thích ngoài JSON) theo đúng schema sau:\n{\n  "title": "Tên bộ truyện",\n  "synopsis": "Văn án giới thiệu hấp dẫn 2-4 câu để hiển thị cho độc giả",\n  "tags": ["tag1", "tag2", "tag3"],\n  "worldRules": "Thiết lập thế giới, hệ thống quy tắc, địa danh, cấm kỵ cốt lõi",\n  "characters": "Hồ sơ nhân vật chính/phụ, quan hệ và cách xưng hô cố định",\n  "plotOutline": "Xương sống cốt truyện từ đầu đến cuối qua ${planned} chương",\n  "styleGuide": "Chuẩn văn phong, nhịp kể, ngôi kể và quy cách ## 1, ## 2, ## 3",\n  "currentArc": "Mô tả trọng tâm Arc 1",\n  "arcs": [\n    {\n      "arcIndex": 1,\n      "title": "Tên Arc 1",\n      "startChapter": 1,\n      "endChapter": 10,\n      "goal": "Mục tiêu chính của Arc 1",\n      "keyConflicts": "Xung đột & phản diện trọng tâm",\n      "resolutionTarget": "Nút thắt được giải quyết ở cuối Arc 1"\n    }\n  ]\n}`,
  ].join("\n\n");
}

export function parseProjectWizardOutput(
  rawText: string,
  plannedChapters = 30
): ProjectWizardGenerated | null {
  try {
    const parsed = JSON.parse(stripJsonFence(rawText)) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object") return null;

    const str = (key: string) =>
      typeof parsed[key] === "string" ? parsed[key].trim() : "";

    const title = str("title");
    if (!title) return null;

    const tags = Array.isArray(parsed.tags)
      ? parsed.tags
          .map((t) => String(t ?? "").trim())
          .filter(Boolean)
          .slice(0, 8)
      : [];

    const totalChapters = Math.max(1, Math.floor(plannedChapters || 30));
    const rawArcs = Array.isArray(parsed.arcs) ? parsed.arcs : [];
    const arcs: GeneratedStoryArcPlan[] = rawArcs
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
      .map((item, index) => {
        const arcIndex = Math.max(1, Math.floor(Number(item.arcIndex) || index + 1));
        const startChapter = Math.max(1, Math.floor(Number(item.startChapter) || 1));
        const endChapter = Math.max(
          startChapter,
          Math.floor(Number(item.endChapter) || totalChapters)
        );
        return {
          arcIndex,
          title:
            typeof item.title === "string" && item.title.trim()
              ? item.title.trim()
              : `Arc ${arcIndex}`,
          startChapter,
          endChapter,
          goal: typeof item.goal === "string" ? item.goal.trim() : "",
          keyConflicts:
            typeof item.keyConflicts === "string" ? item.keyConflicts.trim() : "",
          resolutionTarget:
            typeof item.resolutionTarget === "string" ? item.resolutionTarget.trim() : "",
        };
      })
      .sort((a, b) => a.arcIndex - b.arcIndex);

    return {
      title,
      synopsis: str("synopsis"),
      tags,
      worldRules: str("worldRules"),
      characters: str("characters"),
      plotOutline: str("plotOutline"),
      styleGuide: str("styleGuide"),
      currentArc: str("currentArc") || arcs[0]?.goal || "",
      arcs,
    };
  } catch {
    return null;
  }
}

export interface GeneratedChapterBlueprintPlan {
  chapterNumber: number;
  workingTitle: string;
  sceneBeats: SceneBeat[];
  mustIncludeHooks: string;
  continuityNotes: string;
}

export function buildBeatSheetBatchPrompt(options: {
  novelTitle: string;
  bible: StoryBible | null;
  activeArc?: StoryArc | null;
  allArcs?: StoryArc[];
  recentSummaries: Array<{ chapterNumber: number; title?: string; summary: string; keyEvents?: string }>;
  existingBlueprints?: ChapterBlueprint[];
  startChapter: number;
  count: number;
  targetWords: number;
  structureTemplate?: string;
}): string {
  const start = Math.max(1, Math.floor(options.startChapter));
  const count = Math.max(1, Math.min(5, Math.floor(options.count)));
  const end = start + count - 1;
  const targetWords = Math.max(800, Math.floor(options.targetWords || 2500));

  const sections: string[] = [
    `Hãy lập BEAT SHEET (Kịch bản phân cảnh chi tiết trước khi viết) cho Chương ${start}${count > 1 ? ` đến Chương ${end}` : ""} của bộ truyện "${options.novelTitle}".`,
    `Mỗi chương cần chia 3 phân cảnh (hoặc theo quy cách: ${options.structureTemplate?.trim() || "## 1, ## 2, ## 3"}), tổng ngân sách khoảng ${targetWords.toLocaleString("vi-VN")} chữ/chương.`,
  ];

  if (options.bible) {
    const bibleBlock = [
      options.bible.worldRules && `- Quy tắc thế giới: ${options.bible.worldRules}`,
      options.bible.characters && `- Nhân vật: ${options.bible.characters}`,
      options.bible.plotOutline && `- Cốt truyện tổng: ${options.bible.plotOutline}`,
      options.bible.styleGuide && `- Văn phong: ${options.bible.styleGuide}`,
      options.bible.currentArc && `- Arc hiện tại (Bible): ${options.bible.currentArc}`,
    ]
      .filter(Boolean)
      .join("\n");
    if (bibleBlock) sections.push(`## Story Bible\n${bibleBlock}`);
  }

  if (options.allArcs && options.allArcs.length > 0) {
    const arcLines = options.allArcs
      .map(
        (arc) =>
          `- Arc ${arc.arcIndex} [${arc.startChapter}–${arc.endChapter}] (${arc.status}): ${arc.title} — Mục tiêu: ${arc.goal}${arc.keyConflicts ? ` | Xung đột: ${arc.keyConflicts}` : ""}`
      )
      .join("\n");
    sections.push(`## Lộ trình Arc\n${arcLines}`);
  } else if (options.activeArc) {
    sections.push(
      `## Arc đang hoạt động\nArc ${options.activeArc.arcIndex}: ${options.activeArc.title} (Ch. ${options.activeArc.startChapter}–${options.activeArc.endChapter})\n- Mục tiêu: ${options.activeArc.goal}\n- Xung đột: ${options.activeArc.keyConflicts}\n- Đích giải quyết: ${options.activeArc.resolutionTarget}`
    );
  }

  if (options.recentSummaries.length > 0) {
    const sumLines = options.recentSummaries
      .slice(-6)
      .map(
        (s) =>
          `- Chương ${s.chapterNumber}${s.title ? ` (${s.title})` : ""}: ${s.summary}${s.keyEvents ? ` [Sự kiện: ${s.keyEvents}]` : ""}`
      )
      .join("\n");
    sections.push(`## Diễn biến các chương đã có gần nhất\n${sumLines}`);
  }

  if (options.existingBlueprints && options.existingBlueprints.length > 0) {
    const prevPlans = options.existingBlueprints
      .filter((bp) => bp.chapterNumber < start)
      .slice(-3)
      .map(
        (bp) =>
          `- Chương ${bp.chapterNumber}: ${bp.workingTitle || "(chưa đặt tên)"} — ${bp.sceneBeats.map((s) => s.title).join(" / ")}`
      )
      .join("\n");
    if (prevPlans) {
      sections.push(`## Beat Sheet các chương ngay trước đó\n${prevPlans}`);
    }
  }

  sections.push(
    `Trả về DUY NHẤT JSON hợp lệ theo mẫu:\n{\n  "blueprints": [\n    {\n      "chapterNumber": ${start},\n      "workingTitle": "Tên chương dự kiến",\n      "sceneBeats": [\n        { "sceneNumber": 1, "title": "Mở cảnh...", "summary": "Diễn biến & đối thoại cụ thể 2-3 câu", "targetWords": ${Math.round(targetWords * 0.35)} },\n        { "sceneNumber": 2, "title": "Biến chuyển...", "summary": "Diễn biến trọng tâm", "targetWords": ${Math.round(targetWords * 0.4)} },\n        { "sceneNumber": 3, "title": "Dư âm / móc nối...", "summary": "Cao trào nhỏ hoặc câu mở cho chương sau", "targetWords": ${Math.round(targetWords * 0.25)} }\n      ],\n      "mustIncludeHooks": "Chi tiết, vật chứng hoặc nút thắt bắt buộc cài cắm",\n      "continuityNotes": "Lưu ý xưng hô, thời gian, bối cảnh nối với chương trước"\n    }\n  ]\n}`
  );

  return sections.join("\n\n");
}

export function normalizeSceneBeats(raw: unknown, fallbackTotalWords = 2500): SceneBeat[] {
  if (!Array.isArray(raw)) return [];
  const items = raw
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
    .map((item, idx) => ({
      sceneNumber: Math.max(1, Math.floor(Number(item.sceneNumber) || idx + 1)),
      title:
        typeof item.title === "string" && item.title.trim()
          ? item.title.trim()
          : `Cảnh ${idx + 1}`,
      summary: typeof item.summary === "string" ? item.summary.trim() : "",
      targetWords: Math.max(
        150,
        Math.floor(Number(item.targetWords) || Math.round(fallbackTotalWords / 3))
      ),
    }))
    .filter((b) => b.title || b.summary);

  return items.sort((a, b) => a.sceneNumber - b.sceneNumber);
}

export function parseBeatSheetBatchOutput(
  rawText: string,
  expectedStartChapter: number,
  count: number,
  fallbackTargetWords = 2500
): GeneratedChapterBlueprintPlan[] {
  try {
    const parsed = JSON.parse(stripJsonFence(rawText)) as
      | Record<string, unknown>
      | unknown[];
    const list = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === "object" && Array.isArray(parsed.blueprints)
        ? parsed.blueprints
        : [];

    const maxCount = Math.max(1, Math.min(5, Math.floor(count)));
    return list
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
      .slice(0, maxCount)
      .map((item, index) => {
        const chapterNumber = Math.max(
          1,
          Math.floor(Number(item.chapterNumber) || expectedStartChapter + index)
        );
        const sceneBeats = normalizeSceneBeats(item.sceneBeats, fallbackTargetWords);
        return {
          chapterNumber,
          workingTitle:
            typeof item.workingTitle === "string" ? item.workingTitle.trim() : "",
          sceneBeats,
          mustIncludeHooks:
            typeof item.mustIncludeHooks === "string"
              ? item.mustIncludeHooks.trim()
              : "",
          continuityNotes:
            typeof item.continuityNotes === "string"
              ? item.continuityNotes.trim()
              : "",
        };
      })
      .filter((bp) => bp.sceneBeats.length > 0 || bp.workingTitle.length > 0)
      .sort((a, b) => a.chapterNumber - b.chapterNumber);
  } catch {
    return [];
  }
}

export function formatBlueprintForWriterPrompt(options: {
  blueprint?: ChapterBlueprint | null;
  activeArc?: StoryArc | null;
}): string {
  const parts: string[] = [];

  if (options.activeArc) {
    const arc = options.activeArc;
    parts.push(
      [
        `### Arc ${arc.arcIndex}: ${arc.title} (Ch. ${arc.startChapter}–${arc.endChapter})`,
        arc.goal ? `- Mục tiêu Arc: ${arc.goal}` : "",
        arc.keyConflicts ? `- Xung đột trọng tâm: ${arc.keyConflicts}` : "",
        arc.resolutionTarget ? `- Đích cần giải quyết trong Arc: ${arc.resolutionTarget}` : "",
      ]
        .filter(Boolean)
        .join("\n")
    );
  }

  if (options.blueprint) {
    const bp = options.blueprint;
    const beatLines = bp.sceneBeats.map(
      (b) =>
        `  ${b.sceneNumber}. **${b.title}** (~${b.targetWords.toLocaleString("vi-VN")} chữ): ${b.summary}`
    );
    parts.push(
      [
        bp.workingTitle ? `- Tên chương định hướng: ${bp.workingTitle}` : "",
        beatLines.length > 0 ? `- Kịch bản từng phân cảnh:\n${beatLines.join("\n")}` : "",
        bp.mustIncludeHooks ? `- Nút thắt / chi tiết bắt buộc cài cắm: ${bp.mustIncludeHooks}` : "",
        bp.continuityNotes ? `- Lưu ý liên tục mạch: ${bp.continuityNotes}` : "",
      ]
        .filter(Boolean)
        .join("\n")
    );
  }

  if (parts.length === 0) return "";
  return `## Hồ sơ Arc & Beat Sheet dẫn hướng cho chương này (ƯU TIÊN TUÂN THỦ)\n${parts.join("\n\n")}`;
}

export interface StoryArcRow {
  id: number;
  novel_slug: string;
  arc_index: number;
  title: string;
  start_chapter: number;
  end_chapter: number;
  goal: string;
  key_conflicts: string;
  resolution_target: string;
  status: string;
  created_at: Date | string;
  updated_at: Date | string;
}

export interface ChapterBlueprintRow {
  id: number;
  novel_slug: string;
  chapter_number: number;
  arc_id: number | null;
  working_title: string;
  scene_beats: unknown;
  must_include_hooks: string;
  continuity_notes: string;
  writing_mode?: string | null;
  pinned_context_ids?: unknown;
  excluded_context_ids?: unknown;
  status: string;
  created_at: Date | string;
  updated_at: Date | string;
}

function rowIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : String(value);
}

export function mapStoryArcRow(row: StoryArcRow): StoryArc {
  const status =
    row.status === "active" || row.status === "completed" ? row.status : "planned";
  return {
    id: row.id,
    novelSlug: row.novel_slug,
    arcIndex: row.arc_index,
    title: row.title,
    startChapter: row.start_chapter,
    endChapter: row.end_chapter,
    goal: row.goal,
    keyConflicts: row.key_conflicts,
    resolutionTarget: row.resolution_target,
    status,
    createdAt: rowIso(row.created_at),
    updatedAt: rowIso(row.updated_at),
  };
}

function parseIdList(raw: unknown): string[] {
  let value = raw;
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(value)) return [];
  return Array.from(
    new Set(value.map((item) => String(item ?? "").trim()).filter(Boolean))
  );
}

export function mapChapterBlueprintRow(row: ChapterBlueprintRow): ChapterBlueprint {
  const status =
    row.status === "drafted" || row.status === "approved" ? row.status : "planned";
  let parsedBeats: unknown = row.scene_beats;
  if (typeof parsedBeats === "string") {
    try {
      parsedBeats = JSON.parse(parsedBeats);
    } catch {
      parsedBeats = [];
    }
  }
  return {
    id: row.id,
    novelSlug: row.novel_slug,
    chapterNumber: row.chapter_number,
    arcId: row.arc_id,
    workingTitle: row.working_title,
    sceneBeats: normalizeSceneBeats(parsedBeats),
    mustIncludeHooks: row.must_include_hooks,
    continuityNotes: row.continuity_notes,
    writingMode: row.writing_mode === "scene-by-scene" ? "scene-by-scene" : "standard",
    pinnedContextIds: parseIdList(row.pinned_context_ids),
    excludedContextIds: parseIdList(row.excluded_context_ids),
    status,
    createdAt: rowIso(row.created_at),
    updatedAt: rowIso(row.updated_at),
  };
}

