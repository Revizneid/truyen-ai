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
  storyBeat?: string;
  visualPrompt: string;
  characterIds: string[];
  bubblesJson: MangaBubble[];
}

export interface NarrativeBeat {
  beatIndex: number;
  storyBeat: string;
  location: string;
  characters: string[];
  emotionalTone: string;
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

export function buildNarrativeBreakdownPrompt(params: {
  novelTitle: string;
  genre: string;
  targetPanels: number;
  chapters: Chapter[];
  blueprints?: ChapterBlueprint[];
}): string {
  const targetPanels = Math.max(4, Math.min(36, Math.floor(params.targetPanels) || 16));
  const chapterText = params.chapters
    .map(
      (ch) =>
        `=== CHƯƠNG ${ch.number}: ${ch.title} ===\n${ch.content.join("\n\n")}`
    )
    .join("\n\n");

  const blueprintLines =
    params.blueprints && params.blueprints.length > 0
      ? params.blueprints
          .map(
            (bp) =>
              `Chương ${bp.chapterNumber} [${bp.chapterRole ?? "setup"}, tension=${bp.tensionScore ?? 5}/10]: ${bp.sceneBeats}`
          )
          .join("\n")
      : "";

  return [
    `Bạn là Biên kịch Chuyển thể Manga cho truyện "${params.novelTitle}" (${params.genre}).`,
    `Hãy đọc toàn bộ chương truyện dưới đây và chia thành đúng ${targetPanels} nhịp cảnh (Story Beats) nối tiếp nhau theo đúng trình tự thời gian của chương — KHÔNG bỏ sót tình tiết giữa hay cuối chương.`,
    blueprintLines ? `\nNHỊP & BEAT SHEET:\n${blueprintLines}` : "",
    ``,
    `Mỗi nhịp cảnh phải trả lời rõ: Ai đang làm hành động cụ thể gì? Ở bối cảnh không gian nào? Cảm xúc/bầu không khí ra sao?`,
    `Tránh viết chung chung kiểu "A nói chuyện với B"; hãy mô tả hành động thị giác cụ thể (ví dụ: "Lâm Phong rút kiếm chém vỡ bình ngọc trên bàn", "Hoàng đế đứng quay lưng bên cửa sổ nhìn mưa").`,
    ``,
    `NỘI DUNG CHƯƠNG:`,
    chapterText.slice(0, 22000),
    ``,
    `Trả về JSON array hợp lệ (không markdown fence):`,
    `[{"beatIndex":1,"storyBeat":"Tóm tắt hành động & tình tiết cụ thể bằng tiếng Việt (1-2 câu)","location":"Địa điểm & ánh sáng (tiếng Việt)","characters":["Tên NV"],"emotionalTone":"tense|calm|dramatic|mystery|action"}]`,
  ]
    .filter(Boolean)
    .join("\n");
}

export function parseNarrativeBreakdownOutput(rawText: string): NarrativeBeat[] {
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
  if (!Array.isArray(parsed)) return [];
  const beats: NarrativeBeat[] = [];
  for (let i = 0; i < parsed.length; i++) {
    const item = parsed[i];
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const storyBeat = String(rec.storyBeat ?? "").trim();
    if (!storyBeat) continue;
    beats.push({
      beatIndex: beats.length + 1,
      storyBeat,
      location: String(rec.location ?? "").trim(),
      characters: Array.isArray(rec.characters)
        ? rec.characters.map((c) => String(c).trim()).filter(Boolean)
        : [],
      emotionalTone: String(rec.emotionalTone ?? "dramatic").trim(),
    });
  }
  return beats;
}

export function buildMangaStoryboardPrompt(params: {
  novelTitle: string;
  genre: string;
  artStylePrompt: string;
  targetPanels: number;
  chapters: Chapter[];
  characterSheets: MangaCharacterSheet[];
  blueprints?: ChapterBlueprint[];
  storyBeats?: NarrativeBeat[];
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

  const beatLines =
    params.storyBeats && params.storyBeats.length > 0
      ? params.storyBeats
          .map(
            (b) =>
              `Beat ${b.beatIndex} [${b.location || "scene"} | ${b.characters.join(", ")} | ${b.emotionalTone}]: ${b.storyBeat}`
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
    `Bạn là Đạo diễn Hình ảnh (Visual Director) chuyển thể tiểu thuyết "${params.novelTitle}" (${params.genre}) sang kịch bản phân khung Manga.`,
    `Phong cách nét vẽ: ${params.artStylePrompt}`,
    `Số khung tranh (panels) mục tiêu: khoảng ${targetPanels} khung (bám sát từng nhịp truyện từ đầu đến cuối).`,
    ``,
    `DANH SÁCH NHÂN VẬT (dùng đúng entityId trong characterIds):`,
    charLines,
    blueprintLines ? `\nNHỊP & BEAT SHEET THAM KHẢO:\n${blueprintLines}` : "",
    beatLines ? `\nMẠCH CẢNH ĐÃ CHIA (BẮT BUỘC CHUYỂN THỂ ĐỦ TỪNG BEAT):\n${beatLines}` : "",
    ``,
    `QUY TẮC ĐẠO DIỄN HÌNH ẢNH BẮT BUỘC:`,
    `1. "storyBeat": tóm tắt tình tiết tiếng Việt của đúng khung này (1 câu ngắn) để biên tập viên đối chiếu với truyện chữ.`,
    `2. "sceneAction" (TIẾNG ANH, 8–16 từ): mô tả HÀNH ĐỘNG ĐỘNG & TƯƠNG TÁC VẬT THỂ/KHÔNG GIAN (ví dụ: "slamming fist onto wooden table, tea cup spilling", "walking away down rainy stone corridor"). TUYỆT ĐỐI KHÔNG viết mỗi mô tả ngoại hình nhân vật đứng im.`,
    `3. "environment" (TIẾNG ANH, 6–12 từ): bối cảnh & ánh sáng cụ thể (ví dụ: "dimly lit imperial study, lantern shadows, rain outside window").`,
    `4. "visualPrompt" (TIẾNG ANH, 15–25 từ): ghép súc tích từ sceneAction + environment + tư thế nhân vật. KHÔNG đưa tên riêng tiếng Việt, KHÔNG chứa chữ/bong bóng thoại/SFX.`,
    `5. ĐA DẠNG GÓC MÁY: Không dùng quá 2 khung liên tiếp cùng cameraAngle "medium". Bắt buộc xen kẽ "wide_establishing" (mở cảnh), "over_the_shoulder" (đối thoại), "close_up" (cảm xúc/chi tiết tay/vật chứng), "low_angle" / "dutch_angle" (cao trào).`,
    `6. "layoutType": "full" | "wide" | "half" | "tall" | "splash".`,
    `7. "bubbles": mảng lời thoại/dẫn truyện/SFX bằng TIẾNG VIỆT súc tích (1–3 bong bóng/khung, trích hoặc cô đọng từ lời thoại thật trong chương).`,
    ``,
    `NỘI DUNG CHƯƠNG TRUYỆN CHỮ CẦN CHUYỂN THỂ:`,
    chapterText.slice(0, beatLines ? 14000 : 24000),
    ``,
    `Trả về JSON array hợp lệ theo đúng cấu trúc (không markdown fence):`,
    `[{"panelOrder":1,"layoutType":"wide","cameraAngle":"wide_establishing","aspectRatio":"16:9","storyBeat":"...","sceneAction":"...","environment":"...","visualPrompt":"...","characterIds":["..."],"bubbles":[{"id":"b1","type":"narration","text":"...","speaker":"","x":8,"y":8,"w":42,"h":18,"tailDirection":"none"}]}]`,
  ]
    .filter(Boolean)
    .join("\n");
}

export function buildPanelPromptFromStoryBeatPrompt(params: {
  storyBeat: string;
  cameraAngle: MangaCameraAngle;
  layoutType: MangaPanelLayoutType;
  characterNames: string[];
  dialoguePreview?: string;
}): string {
  return [
    `Bạn là Đạo diễn Hình ảnh Manga. Hãy chuyển tình tiết truyện sau thành 1 visualPrompt TIẾNG ANH ngắn gọn, giàu tính điện ảnh (15–25 từ) để đưa vào model vẽ Anime/Manga.`,
    `Tình tiết (Story Beat): ${params.storyBeat}`,
    params.dialoguePreview ? `Lời thoại trong khung: ${params.dialoguePreview}` : "",
    `Góc máy: ${params.cameraAngle} | Bố cục: ${params.layoutType}`,
    params.characterNames.length > 0
      ? `Nhân vật tham gia: ${params.characterNames.join(", ")}`
      : "",
    `Yêu cầu:`,
    `- Tập trung vào HÀNH ĐỘNG, TƯ THẾ, BIỂU CẢM và BỐI CẢNH KHÔNG GIAN + ÁNH SÁNG.`,
    `- KHÔNG đưa tên riêng tiếng Việt, KHÔNG mô tả lặp lại kiểu tóc/quần áo (hệ thống sẽ tự gắn sau), KHÔNG chứa chữ hay bong bóng thoại.`,
    `- Chỉ trả về đúng 1 câu tiếng Anh thuần (không JSON, không dấu ngoặc kép).`,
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
    const sceneAction = String(rec.sceneAction ?? "").trim();
    const environment = String(rec.environment ?? "").trim();
    const rawVisual = String(rec.visualPrompt ?? "").trim();
    const visualPrompt =
      rawVisual || [sceneAction, environment].filter(Boolean).join(", ");
    if (!visualPrompt) continue;
    const storyBeat = String(rec.storyBeat ?? "").trim();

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
      storyBeat,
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
      storyBeat: textPreview,
      visualPrompt: `dramatic manga scene, characters interacting in atmospheric setting, panel ${i + 1}`,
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

