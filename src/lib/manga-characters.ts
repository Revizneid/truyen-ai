import type { StructuredEntity } from "../types/novel.ts";

export interface ExtractedCharacterVisual {
  entityId: string;
  characterName: string;
  appearancePrompt: string;
  outfitPrompt: string;
}

export function buildCharacterVisualExtractionPrompt(params: {
  novelTitle: string;
  genre: string;
  artStylePrompt: string;
  entities: StructuredEntity[];
}): string {
  const entityLines = params.entities
    .map(
      (e) =>
        `- id: "${e.id}" | name: "${e.name}" | role: "${e.role ?? ""}" | state: "${e.currentState ?? ""}" | notes: "${e.relationships ?? ""}"`
    )
    .join("\n");

  return [
    `Bạn là Art Director chuyển thể tiểu thuyết "${params.novelTitle}" (thể loại: ${params.genre}) sang Manga đen trắng.`,
    `Phong cách nét vẽ chủ đạo: ${params.artStylePrompt}`,
    ``,
    `Hãy chuyển đổi danh sách nhân vật sau thành mô tả tạo hình (Visual Sheet) bằng TIẾNG ANH súc tích để dùng làm prompt vẽ Manga nhất quán.`,
    `Yêu cầu cho mỗi nhân vật:`,
    `1. "appearancePrompt": mô tả độ tuổi, giới tính, kiểu tóc, màu tóc/sắc độ (black hair, silver hair...), đường nét khuôn mặt, ánh mắt, dấu ấn đặc trưng (sẹo, kính, khuyên tai...). KHÔNG đưa tên riêng tiếng Việt vào prompt.`,
    `2. "outfitPrompt": trang phục mặc định phù hợp bối cảnh truyện (ví dụ: dark scholar robe, tailored black coat, tattered tunic...).`,
    ``,
    `Danh sách nhân vật:`,
    entityLines,
    ``,
    `Trả về JSON array hợp lệ theo đúng cấu trúc sau (không thêm markdown fence hoặc giải thích):`,
    `[{"entityId":"...","characterName":"...","appearancePrompt":"...","outfitPrompt":"..."}]`,
  ].join("\n");
}

export function buildRawTextCharacterVisualExtractionPrompt(params: {
  novelTitle: string;
  genre: string;
  artStylePrompt: string;
  charactersText: string;
  synopsis: string;
  sampleChapterText: string;
}): string {
  return [
    `Bạn là Art Director chuyển thể tiểu thuyết "${params.novelTitle}" (thể loại: ${params.genre}) sang Manga đen trắng.`,
    `Phong cách nét vẽ chủ đạo: ${params.artStylePrompt}`,
    ``,
    `Truyện này chưa có danh sách nhân vật có cấu trúc. Hãy đọc thông tin bên dưới, tự xác định 3–10 nhân vật quan trọng nhất và tạo Character Visual Sheet bằng TIẾNG ANH súc tích cho từng nhân vật.`,
    `Yêu cầu cho mỗi nhân vật:`,
    `1. "entityId": slug không dấu viết thường dạng "ent-ten-nhan-vat" (ví dụ: "ent-tue-minh").`,
    `2. "characterName": tên tiếng Việt của nhân vật.`,
    `3. "appearancePrompt": mô tả độ tuổi, giới tính, kiểu tóc, màu tóc/sắc độ, đường nét khuôn mặt, ánh mắt, dấu ấn đặc trưng bằng TIẾNG ANH. KHÔNG đưa tên riêng tiếng Việt vào prompt.`,
    `4. "outfitPrompt": trang phục mặc định phù hợp bối cảnh truyện bằng TIẾNG ANH.`,
    ``,
    params.charactersText ? `HỒ SƠ NHÂN VẬT CŨ:\n${params.charactersText.slice(0, 4000)}\n` : "",
    params.synopsis ? `TÓM TẮT TRUYỆN:\n${params.synopsis.slice(0, 2000)}\n` : "",
    params.sampleChapterText ? `TRÍCH ĐOẠN MỞ ĐẦU:\n${params.sampleChapterText.slice(0, 5000)}\n` : "",
    `Trả về JSON array hợp lệ theo đúng cấu trúc sau (không thêm markdown fence hoặc giải thích):`,
    `[{"entityId":"ent-...","characterName":"...","appearancePrompt":"...","outfitPrompt":"..."}]`,
  ]
    .filter(Boolean)
    .join("\n");
}

export function parseCharacterVisualExtractionOutput(
  rawText: string,
  fallbackEntities: StructuredEntity[] = []
): ExtractedCharacterVisual[] {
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
    throw new Error("Character visual output is not a JSON array");
  }

  const byId = new Map(fallbackEntities.map((e) => [e.id, e]));
  const results: ExtractedCharacterVisual[] = [];

  for (const item of parsed) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const entityId = String(rec.entityId ?? "").trim();
    if (!entityId) continue;
    const fallback = byId.get(entityId);
    const characterName =
      String(rec.characterName ?? "").trim() || fallback?.name || entityId;
    const appearancePrompt = String(rec.appearancePrompt ?? "").trim();
    const outfitPrompt = String(rec.outfitPrompt ?? "").trim();
    if (!appearancePrompt) continue;

    results.push({
      entityId,
      characterName,
      appearancePrompt,
      outfitPrompt: outfitPrompt || "manga character default outfit",
    });
  }

  return results;
}

export function buildFallbackCharacterVisuals(
  entities: StructuredEntity[]
): ExtractedCharacterVisual[] {
  return entities
    .filter((e) => e.status !== "deceased")
    .map((e) => ({
      entityId: e.id,
      characterName: e.name,
      appearancePrompt: [
        e.role ? `${e.role} character` : "manga character",
        e.currentState ? e.currentState.slice(0, 120) : "",
        "expressive manga eyes, distinct silhouette",
      ]
        .filter(Boolean)
        .join(", "),
      outfitPrompt: "traditional or modern story-appropriate attire",
    }));
}

