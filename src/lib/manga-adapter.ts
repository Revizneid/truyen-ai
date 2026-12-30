import type {
  MangaBubble,
  MangaBubbleTailDirection,
  MangaBubbleType,
  MangaCameraAngle,
  MangaCharacterSheet,
  MangaPanelLayoutType,
} from "../types/manga.ts";
import type { Chapter, ChapterBlueprint } from "../types/novel.ts";

export interface StoryboardPanelDraft {
  panelOrder: number;
  layoutType: MangaPanelLayoutType;
  cameraAngle: MangaCameraAngle;
  aspectRatio: string;
  visualPrompt: string;
  characterIds: string[];
  bubblesJson: MangaBubble[];
}

const VALID_LAYOUTS = new Set<MangaPanelLayoutType>([
  "full",
  "wide",
  "half",
  "tall",
  "splash",
]);

const VALID_ANGLES = new Set<MangaCameraAngle>([
  "wide_establishing",
  "medium",
  "close_up",
  "over_the_shoulder",
  "low_angle",
  "high_angle",
  "dutch_angle",
]);

const VALID_BUBBLE_TYPES = new Set<MangaBubbleType>([
  "speech",
  "thought",
  "narration",
  "sfx",
]);

const VALID_TAILS = new Set<MangaBubbleTailDirection>([
  "none",
  "top-left",
  "top-right",
  "bottom-left",
  "bottom-right",
  "left",
  "right",
]);

export function defaultAspectRatioForLayout(layout: MangaPanelLayoutType): string {
  switch (layout) {
    case "wide":
      return "16:9";
    case "tall":
      return "9:16";
    case "full":
    case "splash":
      return "3:4";
    case "half":
    default:
      return "3:4";
  }
}

export function buildMangaStoryboardPrompt(params: {
  novelTitle: string;
  genre: string;
  artStylePrompt: string;
  targetPanels: number;
  chapters: Chapter[];
  characterSheets: MangaCharacterSheet[];
  blueprints?: ChapterBlueprint[];
}): string {
  const targetPanels = Math.max(4, Math.min(36, Math.floor(params.targetPanels) || 16));
  const charLines =
    params.characterSheets.length > 0
      ? params.characterSheets
          .map(
            (c) =>
              `- entityId: "${c.entityId}" | Tên: "${c.characterName}" | Tạo hình: ${c.appearancePrompt} | Trang phục cố định: ${c.outfitPrompt}`
          )
          .join("\n")
      : "- (Chưa có Character Sheet — hãy mô tả nhân vật rõ ràng trong visualPrompt)";

  const blueprintLines =
    params.blueprints && params.blueprints.length > 0
      ? params.blueprints
          .map(
            (bp) =>
              `Chương ${bp.chapterNumber} [role=${bp.chapterRole ?? "setup"}, tension=${bp.tensionScore ?? 5}/10]: ${bp.sceneBeats}`
          )
          .join("\n")
      : "";

  const chapterText = params.chapters
    .map(
      (ch) =>
        `=== CHƯƠNG ${ch.number}: ${ch.title} ===\n${ch.content.join("\n\n")}`
    )
    .join("\n\n");

  return [
    `Bạn là Đạo diễn Storyboard Manga chuyên nghiệp, chuyển thể tiểu thuyết "${params.novelTitle}" (${params.genre}) sang kịch bản phân khung Manga đen trắng.`,
    `Phong cách nét vẽ: ${params.artStylePrompt}`,
    `Số khung tranh (panels) mục tiêu: khoảng ${targetPanels} khung (trong khoảng ${Math.max(4, targetPanels - 3)} đến ${targetPanels + 4}).`,
    ``,
    `DANH SÁCH NHÂN VẬT (dùng đúng entityId trong characterIds):`,
    charLines,
    blueprintLines ? `\nNHỊP & BEAT SHEET THAM KHẢO:\n${blueprintLines}` : "",
    ``,
    `QUY TẮC BẮT BUỘC:`,
    `1. Mỗi panel là 1 khung tranh Manga độc lập.`,
    `2. "visualPrompt" viết bằng TIẾNG ANH chi tiết (bối cảnh, hành động, biểu cảm, ánh sáng, bố cục), TUYỆT ĐỐI KHÔNG chứa chữ, bong bóng thoại hay từ tượng thanh trong ảnh. Giữ nguyên kiểu tóc và trang phục cố định của nhân vật (không tự đổi quần áo trừ khi kịch bản chương có cảnh thay đồ).`,
    `3. "layoutType" chọn trong: "full" | "wide" | "half" | "tall" | "splash" (dùng "splash" hoặc "full" cho cảnh cao trào).`,
    `4. "cameraAngle" chọn trong: "wide_establishing" | "medium" | "close_up" | "over_the_shoulder" | "low_angle" | "high_angle" | "dutch_angle".`,
    `5. "bubbles" là mảng lời thoại/dẫn truyện/SFX bằng TIẾNG VIỆT súc tích (tối đa 1-3 bong bóng mỗi khung):`,
    `   - type: "speech" | "thought" | "narration" | "sfx"`,
    `   - x, y, w, h: tọa độ phần trăm (0..100) gợi ý đặt bong bóng trên khung.`,
    ``,
    `NỘI DUNG CHƯƠNG TRUYỆN CHỮ CẦN CHUYỂN THỂ:`,
    chapterText.slice(0, 24000),
    ``,
    `Trả về JSON array hợp lệ theo đúng cấu trúc (không thêm markdown fence hoặc giải thích):`,
    `[{"panelOrder":1,"layoutType":"wide","cameraAngle":"wide_establishing","aspectRatio":"16:9","visualPrompt":"...","characterIds":["..."],"bubbles":[{"id":"b1","type":"narration","text":"...","speaker":"","x":8,"y":8,"w":42,"h":18,"tailDirection":"none"}]}]`,
  ]
    .filter(Boolean)
    .join("\n");
}

function clampPct(value: unknown, fallback: number, min = 0, max = 95): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

function normalizeBubbles(rawBubbles: unknown, panelIdx: number): MangaBubble[] {
  if (!Array.isArray(rawBubbles)) return [];
  const out: MangaBubble[] = [];
  for (let i = 0; i < rawBubbles.length; i++) {
    const item = rawBubbles[i];
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const text = String(rec.text ?? "").trim();
    if (!text) continue;
    const rawType = String(rec.type ?? "speech") as MangaBubbleType;
    const type: MangaBubbleType = VALID_BUBBLE_TYPES.has(rawType)
      ? rawType
      : "speech";
    const rawTail = String(rec.tailDirection ?? (type === "speech" ? "bottom-left" : "none")) as MangaBubbleTailDirection;
    const tailDirection: MangaBubbleTailDirection = VALID_TAILS.has(rawTail)
      ? rawTail
      : "none";

    out.push({
      id: String(rec.id ?? `p${panelIdx + 1}-b${i + 1}`),
      type,
      text,
      speaker: String(rec.speaker ?? "").trim() || undefined,
      x: clampPct(rec.x, i % 2 === 0 ? 8 : 52, 2, 85),
      y: clampPct(rec.y, 8 + i * 24, 2, 85),
      w: clampPct(rec.w, 38, 12, 90),
      h: clampPct(rec.h, 18, 8, 60),
      tailDirection,
    });
  }
  return out;
}

export function parseMangaStoryboardOutput(
  rawText: string,
  validEntityIds: string[] = []
): StoryboardPanelDraft[] {
  const cleaned = rawText
    .trim()
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/```$/i, "")
    .trim();

  const jsonStart = cleaned.indexOf("[");
  const jsonEnd = cleaned.lastIndexOf("]");
  const slice =
    jsonStart >= 0 && jsonEnd > jsonStart
      ? cleaned.slice(jsonStart, jsonEnd + 1)
      : cleaned;

  const parsed = JSON.parse(slice) as unknown;
  if (!Array.isArray(parsed)) {
    throw new Error("Storyboard output is not a JSON array");
  }

  const validSet = new Set(validEntityIds);
  const panels: StoryboardPanelDraft[] = [];

  for (let i = 0; i < parsed.length; i++) {
    const item = parsed[i];
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const visualPrompt = String(rec.visualPrompt ?? "").trim();
    if (!visualPrompt) continue;

    const rawLayout = String(rec.layoutType ?? "half") as MangaPanelLayoutType;
    const layoutType: MangaPanelLayoutType = VALID_LAYOUTS.has(rawLayout)
      ? rawLayout
      : "half";

    const rawAngle = String(rec.cameraAngle ?? "medium") as MangaCameraAngle;
    const cameraAngle: MangaCameraAngle = VALID_ANGLES.has(rawAngle)
      ? rawAngle
      : "medium";

    const aspectRatio =
      String(rec.aspectRatio ?? "").trim() ||
      defaultAspectRatioForLayout(layoutType);

    const rawChars = Array.isArray(rec.characterIds) ? rec.characterIds : [];
    const characterIds = rawChars
      .map((id) => String(id).trim())
      .filter((id) => Boolean(id) && (validSet.size === 0 || validSet.has(id)));

    panels.push({
      panelOrder: panels.length + 1,
      layoutType,
      cameraAngle,
      aspectRatio,
      visualPrompt,
      characterIds,
      bubblesJson: normalizeBubbles(rec.bubbles ?? rec.bubblesJson, i),
    });
  }

  if (panels.length === 0) {
    throw new Error("Storyboard output contained 0 valid panels");
  }

  return panels;
}

export function buildFallbackStoryboard(params: {
  chapters: Chapter[];
  characterSheets: MangaCharacterSheet[];
  targetPanels: number;
}): StoryboardPanelDraft[] {
  const paragraphs = params.chapters.flatMap((ch) =>
    ch.content.map((p) => p.trim()).filter(Boolean)
  );
  const count = Math.max(
    4,
    Math.min(params.targetPanels || 12, Math.max(4, paragraphs.length))
  );
  const chunkSize = Math.max(1, Math.ceil(paragraphs.length / count));
  const defaultCharIds = params.characterSheets
    .slice(0, 2)
    .map((c) => c.entityId);

  const panels: StoryboardPanelDraft[] = [];
  for (let i = 0; i < count; i++) {
    const slice = paragraphs.slice(i * chunkSize, (i + 1) * chunkSize);
    const textPreview = slice.join(" ").slice(0, 160).trim();
    const layoutType: MangaPanelLayoutType =
      i === 0 ? "wide" : i === count - 1 ? "splash" : "half";
    const cameraAngle: MangaCameraAngle =
      i === 0 ? "wide_establishing" : i % 3 === 0 ? "close_up" : "medium";

    panels.push({
      panelOrder: i + 1,
      layoutType,
      cameraAngle,
      aspectRatio: defaultAspectRatioForLayout(layoutType),
      visualPrompt: `dramatic manga scene adaptation, panel ${i + 1}, expressive characters in atmospheric setting`,
      characterIds: defaultCharIds,
      bubblesJson: textPreview
        ? [
            {
              id: `p${i + 1}-b1`,
              type: "narration",
              text: textPreview,
              x: 8,
              y: 8,
              w: 46,
              h: 22,
              tailDirection: "none",
            },
          ]
        : [],
    });
  }
  return panels;
}

