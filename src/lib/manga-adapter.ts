import type {
  MangaBubble,
  MangaBubbleTailDirection,
  MangaBubbleType,
  MangaCameraAngle,
  MangaCharacterSheet,
  MangaPanelLayoutType,
  MangaPanelTransitionType,
} from "../types/manga.ts";
import type { Chapter, ChapterBlueprint } from "../types/novel.ts";

export interface StoryboardPanelDraft {
  panelOrder: number;
  layoutType: MangaPanelLayoutType;
  cameraAngle: MangaCameraAngle;
  aspectRatio: string;
  storyBeat?: string;
  transitionType?: MangaPanelTransitionType;
  sceneLocation?: string;
  visualPrompt: string;
  characterIds: string[];
  bubblesJson: MangaBubble[];
}

export interface NarrativeBeat {
  beatIndex: number;
  storyBeat: string;
  location: string;
  transitionType: MangaPanelTransitionType;
  characters: string[];
  emotionalTone: string;
  layoutType: MangaPanelLayoutType;
  cameraAngle: MangaCameraAngle;
  bubbles: MangaBubble[];
}

const VALID_TRANSITIONS = new Set<MangaPanelTransitionType>([
  "scene-to-scene",
  "action-to-action",
  "subject-to-subject",
  "moment-to-moment",
  "aspect-to-aspect",
]);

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

export function estimateRecommendedPanelRange(chapters: Chapter[]): {
  wordCount: number;
  recommended: number;
  min: number;
  max: number;
} {
  const wordCount = chapters.reduce((sum, ch) => {
    const text = ch.content.join(" ").trim();
    if (!text) return sum;
    return sum + text.split(/\s+/).length;
  }, 0);
  const recommended = Math.max(
    12,
    Math.min(48, Math.round(Math.max(1, wordCount) / 110))
  );
  const min = Math.max(8, Math.floor(recommended * 0.8));
  const max = Math.min(48, Math.ceil(recommended * 1.25));
  return { wordCount, recommended, min, max };
}

export function buildNarrativeBreakdownPrompt(params: {
  novelTitle: string;
  genre: string;
  targetPanels: number;
  chapters: Chapter[];
  characterSheets?: MangaCharacterSheet[];
  blueprints?: ChapterBlueprint[];
}): string {
  const isAdaptive = !params.targetPanels || params.targetPanels <= 0;
  const range = estimateRecommendedPanelRange(params.chapters);
  const targetPanels = isAdaptive
    ? range.recommended
    : Math.max(4, Math.min(48, Math.floor(params.targetPanels)));
  const chapterText = params.chapters
    .map(
      (ch) =>
        `=== CHƯƠNG ${ch.number}: ${ch.title} ===\n${ch.content.join("\n\n")}`
    )
    .join("\n\n");

  const charLines =
    params.characterSheets && params.characterSheets.length > 0
      ? params.characterSheets
          .map((c) => `- entityId: "${c.entityId}" | Tên: "${c.characterName}"`)
          .join("\n")
      : "";

  const blueprintLines =
    params.blueprints && params.blueprints.length > 0
      ? params.blueprints
          .map(
            (bp) =>
              `Chương ${bp.chapterNumber} [${bp.chapterRole ?? "setup"}, tension=${bp.tensionScore ?? 5}/10]: ${bp.sceneBeats}`
          )
          .join("\n")
      : "";

  const countDirective = isAdaptive
    ? `Hãy chuyển thể ĐẦY ĐỦ TOÀN BỘ nội dung chương truyện dưới đây thành chuỗi nhịp khung (Story Beats) nối tiếp nhau LIỀN MẠCH. KHÔNG ép cứng một con số cố định — hãy tự quyết định số khung phù hợp theo mật độ tình tiết (gợi ý khoảng ${range.min}–${range.max} khung cho ~${range.wordCount} chữ của chương, tuyệt đối KHÔNG cắt xén cảnh hay nhảy cóc làm mất nội dung truyện) theo cấu trúc Kishotenketsu (Ki: Mở cảnh → Sho: Phát triển → Ten: Bước ngoặt → Ketsu: Dư âm) và 5 kiểu chuyển khung của Scott McCloud:`
    : `Hãy chuyển thể toàn bộ chương truyện dưới đây thành khoảng ${targetPanels} nhịp khung (Story Beats, có thể dao động ±20% nếu cần để không bỏ sót tình tiết) nối tiếp nhau LIỀN MẠCH theo cấu trúc Kishotenketsu (Ki: Mở cảnh → Sho: Phát triển → Ten: Bước ngoặt → Ketsu: Dư âm) và 5 kiểu chuyển khung của Scott McCloud:`;

  return [
    `Bạn là Biên kịch Storyboard Manga chuyên nghiệp cho truyện "${params.novelTitle}" (${params.genre}).`,
    countDirective,
    `- "scene-to-scene": chuyển địa điểm hoặc thời gian mới.`,
    `- "action-to-action": tiếp diễn trực tiếp hành động của cùng nhân vật ở khung trước (GIỮ NGUYÊN location).`,
    `- "subject-to-subject": chuyển góc nhìn từ người nói sang người nghe/vật chứng trong CÙNG cảnh (GIỮ NGUYÊN location).`,
    `- "moment-to-moment": khoảnh khắc chậm liên tiếp (nhíu mày, siết tay, giọt mưa rơi).`,
    `- "aspect-to-aspect": lia máy tả không khí/bối cảnh cùng lúc.`,
    charLines ? `\nNHÂN VẬT ĐÃ CÓ (dùng đúng entityId):\n${charLines}` : "",
    blueprintLines ? `\nNHỊP & BEAT SHEET:\n${blueprintLines}` : "",
    ``,
    `QUY TẮC MẠCH TRUYỆN & PHỦ ĐỦ NỘI DUNG:`,
    `1. Từng cảnh/lượt đối thoại/hành động quan trọng đều phải có đủ nhịp Thiết lập (Setup) → Hành động/Lời thoại (Action) → Phản ứng (Reaction), KHÔNG nhảy cóc tình tiết.`,
    `2. "location" phải nhất quán liên tục; chỉ đổi "location" khi "transitionType" là "scene-to-scene".`,
    `3. "storyBeat" (tiếng Việt, 1–2 câu): mô tả hành động thị giác cụ thể (ai làm gì, ở đâu, phản ứng gì).`,
    `4. "layoutType": "wide" | "half" | "tall" | "full" | "splash"; "cameraAngle": "wide_establishing" | "medium" | "close_up" | "over_the_shoulder" | "low_angle" | "high_angle" | "dutch_angle" (đa dạng góc máy, tránh lặp "medium" 3 lần liền).`,
    `5. "bubbles": 0–2 lời thoại/dẫn truyện/SFX tiếng Việt ngắn gọn trích hoặc cô đọng từ chương.`,
    ``,
    `NỘI DUNG CHƯƠNG:`,
    chapterText.slice(0, 22000),
    ``,
    `Trả về JSON array hợp lệ (không markdown fence):`,
    `[{"beatIndex":1,"storyBeat":"...","location":"Thư phòng hoàng cung ban đêm, ánh nến vàng","transitionType":"scene-to-scene","characters":["ent-..."],"emotionalTone":"tense","layoutType":"wide","cameraAngle":"wide_establishing","bubbles":[{"id":"b1","type":"narration","text":"...","speaker":"","x":8,"y":8,"w":42,"h":18,"tailDirection":"none"}]}]`,
  ]
    .filter(Boolean)
    .join("\n");
}

export function parseNarrativeBreakdownOutput(
  rawText: string,
  validEntityIds: string[] = []
): NarrativeBeat[] {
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
  const validSet = new Set(validEntityIds);
  const beats: NarrativeBeat[] = [];
  for (let i = 0; i < parsed.length; i++) {
    const item = parsed[i];
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const storyBeat = String(rec.storyBeat ?? "").trim();
    if (!storyBeat) continue;

    const rawTrans = String(rec.transitionType ?? (i === 0 ? "scene-to-scene" : "action-to-action")) as MangaPanelTransitionType;
    const transitionType: MangaPanelTransitionType = VALID_TRANSITIONS.has(rawTrans)
      ? rawTrans
      : i === 0
        ? "scene-to-scene"
        : "action-to-action";

    const rawLayout = String(rec.layoutType ?? (i === 0 ? "wide" : "half")) as MangaPanelLayoutType;
    const layoutType: MangaPanelLayoutType = VALID_LAYOUTS.has(rawLayout)
      ? rawLayout
      : "half";

    const rawAngle = String(rec.cameraAngle ?? (i === 0 ? "wide_establishing" : "medium")) as MangaCameraAngle;
    const cameraAngle: MangaCameraAngle = VALID_ANGLES.has(rawAngle)
      ? rawAngle
      : "medium";

    const rawChars = Array.isArray(rec.characters)
      ? rec.characters.map((c) => String(c).trim()).filter(Boolean)
      : [];
    const characters =
      validSet.size > 0
        ? rawChars.filter((id) => validSet.has(id))
        : rawChars;

    beats.push({
      beatIndex: beats.length + 1,
      storyBeat,
      location: String(rec.location ?? "").trim(),
      transitionType,
      characters,
      emotionalTone: String(rec.emotionalTone ?? "dramatic").trim(),
      layoutType,
      cameraAngle,
      bubbles: normalizeBubbles(rec.bubbles, i),
    });
  }
  return beats;
}

export function beatsToPanelDrafts(beats: NarrativeBeat[]): StoryboardPanelDraft[] {
  return beats.map((b, idx) => ({
    panelOrder: idx + 1,
    layoutType: b.layoutType,
    cameraAngle: b.cameraAngle,
    aspectRatio: defaultAspectRatioForLayout(b.layoutType),
    storyBeat: b.storyBeat,
    transitionType: b.transitionType,
    sceneLocation: b.location,
    visualPrompt: "", // Empty until Gate 2 (Generate Prompts) is approved
    characterIds: b.characters,
    bubblesJson: b.bubbles,
  }));
}

export function buildFallbackBeatsOnly(params: {
  chapters: Chapter[];
  characterSheets: MangaCharacterSheet[];
  targetPanels: number;
}): StoryboardPanelDraft[] {
  const base = buildFallbackStoryboard(params);
  return base.map((p, idx) => ({
    ...p,
    transitionType: idx === 0 ? "scene-to-scene" : "action-to-action",
    sceneLocation: "Bối cảnh chương truyện",
    visualPrompt: "",
  }));
}

export function buildBatchPromptsFromApprovedBeatsPrompt(params: {
  novelTitle: string;
  genre: string;
  artStylePrompt: string;
  panels: Array<{
    id: number;
    panelOrder: number;
    storyBeat?: string;
    transitionType?: MangaPanelTransitionType;
    sceneLocation?: string;
    layoutType: MangaPanelLayoutType;
    cameraAngle: MangaCameraAngle;
    characterIds: string[];
    bubblesJson: MangaBubble[];
  }>;
  characterSheets: MangaCharacterSheet[];
}): string {
  const sheetMap = new Map(
    params.characterSheets.map((c) => [c.entityId, c])
  );
  const charLines =
    params.characterSheets.length > 0
      ? params.characterSheets
          .map(
            (c) =>
              `- entityId: "${c.entityId}" | Tên: "${c.characterName}" | Trang phục cố định: ${c.outfitPrompt}`
          )
          .join("\n")
      : "";

  const beatLines = params.panels
    .map((p) => {
      const charNames = p.characterIds
        .map((id) => sheetMap.get(id)?.characterName)
        .filter(Boolean)
        .join(", ");
      const dialogue = p.bubblesJson
        .map((b) => b.text)
        .filter(Boolean)
        .join(" / ");
      return [
        `Panel #${p.panelOrder} [id=${p.id}, transition=${p.transitionType ?? "action-to-action"}, location="${p.sceneLocation ?? ""}", layout=${p.layoutType}, camera=${p.cameraAngle}]`,
        `  Story Beat: ${p.storyBeat ?? ""}`,
        charNames ? `  Nhân vật: ${charNames}` : "",
        dialogue ? `  Thoại: ${dialogue}` : "",
      ]
        .filter(Boolean)
        .join("\n");
    })
    .join("\n");

  return [
    `Bạn là Đạo diễn Hình ảnh (Visual Director) cho Manga "${params.novelTitle}" (${params.genre}).`,
    `Biên tập viên ĐÃ DUYỆT mạch truyện ${params.panels.length} khung bên dưới. Nhiệm vụ của bạn là viết "visualPrompt" TIẾNG ANH liền mạch cho TỪNG KHUNG.`,
    charLines ? `\nNHÂN VẬT:\n${charLines}` : "",
    `\nMẠCH TRUYỆN ĐÃ DUYỆT:\n${beatLines}`,
    ``,
    `QUY TẮC VIẾT VISUAL PROMPT LIỀN MẠCH (CONTINUITY-LOCKED):`,
    `1. CONTINUITY ANCHOR (K-1 → K): Theo dõi trạng thái liên tục [Bối cảnh + Ánh sáng/Thời tiết + Đạo cụ + Trang phục] từ khung K-1 sang K.`,
    `   - Nếu transition KHÔNG PHẢI "scene-to-scene": BẮT BUỘC giữ nguyên chính xác không gian, ánh sáng, thời tiết và đạo cụ từ khung K-1 (ví dụ: vẫn đang mưa đêm ngoài cổng đá, quần áo ướt), chỉ tiếp diễn tư thế hành động, biểu cảm hoặc đổi góc máy mượt mà.`,
    `   - Nếu transition LÀ "scene-to-scene": Thiết lập rõ ràng bối cảnh mới, thời điểm trong ngày và ánh sáng chủ đạo để các khung tiếp theo neo theo.`,
    `2. CẤU TRÚC VISUAL PROMPT (16–28 từ TIẾNG ANH): [Hành động động & tư thế cơ thể] + [Biểu cảm & hướng nhìn] + [Tương tác nhân vật/đạo cụ] + [Bối cảnh & ánh sáng neo từ Continuity Anchor].`,
    `3. NHẤT QUÁN TẠO HÌNH: Không tự ý đổi trang phục hoặc thêm/bớt phụ kiện giữa cảnh; KHÔNG đưa tên riêng tiếng Việt, KHÔNG lặp lại mô tả chi tiết khuôn mặt/kiểu tóc (hệ thống tự ghép Character Anchor sau), KHÔNG chứa chữ hay bong bóng thoại.`,
    `4. NHỊP GÓC MÁY ĐIỆN ẢNH: Điều chỉnh "cameraAngle" / "layoutType" hợp lý để tạo nhịp chuyển mượt (wide_establishing mở cảnh -> medium/over_shoulder tương tác -> close_up cảm xúc/đạo cụ -> low_angle/high_angle cao trào), tránh 3 khung liên tiếp trùng góc "medium".`,
    ``,
    `Trả về JSON array cho đúng ${params.panels.length} panel theo id (không markdown fence):`,
    `[{"id":123,"cameraAngle":"wide_establishing","layoutType":"wide","visualPrompt":"..."}]`,
  ]
    .filter(Boolean)
    .join("\n");
}

export function parseBatchPromptsOutput(rawText: string): Array<{
  id: number;
  cameraAngle?: MangaCameraAngle;
  layoutType?: MangaPanelLayoutType;
  visualPrompt: string;
}> {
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
    throw new Error("Batch prompt output is not a JSON array");
  }
  const results: Array<{
    id: number;
    cameraAngle?: MangaCameraAngle;
    layoutType?: MangaPanelLayoutType;
    visualPrompt: string;
  }> = [];

  for (const item of parsed) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const id = Number(rec.id);
    const visualPrompt = String(rec.visualPrompt ?? "").trim();
    if (!Number.isInteger(id) || !visualPrompt) continue;

    const rawLayout = String(rec.layoutType ?? "") as MangaPanelLayoutType;
    const rawAngle = String(rec.cameraAngle ?? "") as MangaCameraAngle;

    results.push({
      id,
      ...(VALID_LAYOUTS.has(rawLayout) ? { layoutType: rawLayout } : {}),
      ...(VALID_ANGLES.has(rawAngle) ? { cameraAngle: rawAngle } : {}),
      visualPrompt,
    });
  }
  return results;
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
  const isAdaptive = !params.targetPanels || params.targetPanels <= 0;
  const range = estimateRecommendedPanelRange(params.chapters);
  const targetPanels = isAdaptive
    ? range.recommended
    : Math.max(4, Math.min(48, Math.floor(params.targetPanels)));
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
  const recommendedCount =
    params.targetPanels && params.targetPanels > 0
      ? params.targetPanels
      : estimateRecommendedPanelRange(params.chapters).recommended;
  const count = Math.max(
    4,
    Math.min(recommendedCount, Math.max(4, paragraphs.length))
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

