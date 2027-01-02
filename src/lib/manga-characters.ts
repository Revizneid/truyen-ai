import type { MangaCharacterSheet, MangaConfig } from "../types/manga.ts";
import type { Chapter, StructuredEntity } from "../types/novel.ts";

export interface ExtractedCharacterVisual {
  entityId: string;
  characterName: string;
  appearancePrompt: string;
  outfitPrompt: string;
}

const VIETNAMESE_STOP_WORDS = new Set([
  "Chương",
  "Phần",
  "Hồi",
  "Quyển",
  "Nhưng",
  "Tuy",
  "Nếu",
  "Khi",
  "Trong",
  "Ngoài",
  "Giữa",
  "Dưới",
  "Trên",
  "Sau",
  "Trước",
  "Một",
  "Hai",
  "Ba",
  "Bốn",
  "Năm",
  "Có",
  "Không",
  "Đó",
  "Đây",
  "Kia",
  "Vậy",
  "Rồi",
  "Thế",
  "Mà",
  "Vì",
  "Nên",
  "Để",
  "Cũng",
  "Vẫn",
  "Đã",
  "Đang",
  "Sẽ",
  "Hãy",
  "Đừng",
  "Chẳng",
  "Chưa",
  "Thật",
  "Quá",
  "Rất",
  "Hơn",
  "Nhất",
  "Mọi",
  "Tất",
  "Cả",
  "Những",
  "Các",
  "Mỗi",
  "Từng",
  "Bỗng",
  "Đột",
  "Chợt",
  "Vừa",
  "Mới",
  "Lúc",
  "Ngày",
  "Đêm",
  "Sáng",
  "Chiều",
  "Tối",
  "Giờ",
  "Phút",
  "Giây",
  "Người",
  "Kẻ",
  "Tên",
  "Gã",
  "Hắn",
  "Nàng",
  "Chàng",
  "Ông",
  "Bà",
  "Cô",
  "Chú",
  "Bác",
  "Anh",
  "Em",
  "Chị",
  "Thầy",
  "Sư",
  "Lão",
  "Gia",
  "Long",
  "Sài",
  "Hà",
  "Việt",
  "Thiên",
  "Công",
  "Bệnh",
  "Trường",
  "Học",
  "Tông",
  "Đại",
  "Tiểu",
  "Quận",
  "Thành",
  "Phố",
  "Đường",
  "Làng",
  "Xã",
  "Tỉnh",
]);

function slugifyEntityId(name: string): string {
  const ascii = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `ent-${ascii || "char"}`;
}

/**
 * 0-token scanner across ALL chapters to detect recurring Vietnamese proper names
 * that may not yet be listed in Story Bible structuredEntities.
 */
export function scanNovelCharacterCandidates(
  chapters: Chapter[],
  excludeNames: string[] = []
): Array<{ id: string; name: string; count: number; sampleContext: string }> {
  const excluded = new Set(excludeNames.map((n) => n.trim().toLowerCase()));
  const counts = new Map<string, { count: number; sampleContext: string }>();

  // Match 2-3 consecutive capitalized Vietnamese words (not preceded by sentence start if possible, or recurring >= 2 times)
  const nameRegex =
    /\b([A-ZÀÁÂÃÈÉÊÌÍÒÓÔÕÙÚĂĐĨŨƠƯẠẢẤẦẨẪẬẮẰẲẴẶẸẺẼỀỀỂỄỆỈỊỌỎỐỒỔỖỘỚỜỞỠỢỤỦỨỪỬỮỰỲỴÝỶỸ][a-zàáâãèéêìíòóôõùúăđĩũơưạảấầẩẫậắằẳẵặẹẻẽềềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵýỷỹ]{1,14}(?:\s+[A-ZÀÁÂÃÈÉÊÌÍÒÓÔÕÙÚĂĐĨŨƠƯẠẢẤẦẨẪẬẮẰẲẴẶẸẺẼỀỀỂỄỆỈỊỌỎỐỒỔỖỘỚỜỞỠỢỤỦỨỪỬỮỰỲỴÝỶỸ][a-zàáâãèéêìíòóôõùúăđĩũơưạảấầẩẫậắằẳẵặẹẻẽềềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵýỷỹ]{1,14}){1,2})\b/g;

  for (const ch of chapters) {
    for (const para of ch.content) {
      let match: RegExpExecArray | null;
      nameRegex.lastIndex = 0;
      while ((match = nameRegex.exec(para)) !== null) {
        const candidate = match[1].trim();
        const firstWord = candidate.split(/\s+/)[0];
        if (VIETNAMESE_STOP_WORDS.has(firstWord)) continue;
        if (excluded.has(candidate.toLowerCase())) continue;

        const prev = counts.get(candidate);
        if (prev) {
          prev.count += 1;
        } else {
          counts.set(candidate, {
            count: 1,
            sampleContext: `Ch.${ch.number}: ${para.slice(0, 140)}`,
          });
        }
      }
    }
  }

  return Array.from(counts.entries())
    .filter(([, info]) => info.count >= 2)
    .sort((a, b) => b[1].count - a[1].count)
    .slice(0, 20)
    .map(([name, info]) => ({
      id: slugifyEntityId(name),
      name,
      count: info.count,
      sampleContext: info.sampleContext,
    }));
}

export function buildCharacterSheetImagePrompt(params: {
  sheet: Pick<
    MangaCharacterSheet,
    "characterName" | "appearancePrompt" | "outfitPrompt"
  >;
  config: Pick<MangaConfig, "artStylePrompt" | "colorMode">;
}): string {
  const rawStyle = params.config.artStylePrompt?.trim();
  const colorTags =
    params.config.colorMode === "full_color"
      ? "full color, cel shading, vibrant anime illustration"
      : "monochrome, greyscale, black and white manga, crisp ink lineart, screentone";
  const styleTags = rawStyle
    ? `${colorTags}, ${rawStyle.replace(/\bNO color\b/gi, "").trim()}`
    : colorTags;

  const appearance = params.sheet.appearancePrompt.trim();
  const outfit = params.sheet.outfitPrompt.trim();

  // Keep total prompt <= ~70 tokens so SD1.5/AnythingV5 CLIP never truncates appearance/outfit.
  return [
    "masterpiece, best quality, absurdres, character sheet, reference sheet, model sheet",
    appearance,
    outfit ? `wearing ${outfit}` : "",
    "multiple views, turnaround, full body, front view, side view, upper body portrait, standing",
    "simple background, plain white background, clean lineart, flat shading",
    styleTags,
  ]
    .filter(Boolean)
    .join(", ");
}

export function buildCharacterSheetNegativePrompt(
  colorMode: MangaConfig["colorMode"]
): string {
  const base = [
    "lowres",
    "bad anatomy",
    "bad hands",
    "missing fingers",
    "extra digit",
    "fewer digits",
    "cropped",
    "worst quality",
    "low quality",
    "normal quality",
    "jpeg artifacts",
    "signature",
    "watermark",
    "username",
    "blurry",
    "text",
    "artist name",
    "speech bubble",
    "complex background",
    "scenery",
    "gradient background",
    "shadow on background",
    "multiple characters",
    "3d",
    "realistic",
    "photorealistic",
  ];
  if (colorMode === "monochrome") {
    base.push("color", "colorful", "chromatic");
  }
  return base.join(", ");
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
    `Hãy chuyển đổi danh sách nhân vật sau thành mô tả tạo hình (Visual Sheet) bằng TIẾNG ANH dạng tag ngắn gọn (chuẩn Danbooru/SD1.5/Flux) để sinh ảnh nhất quán.`,
    `Yêu cầu cho mỗi nhân vật:`,
    `1. "appearancePrompt": 12–22 từ TIẾNG ANH dạng tag phân tách bằng dấu phẩy, BẮT ĐẦU bằng "1girl, solo" hoặc "1boy, solo", tiếp theo là độ tuổi/vóc dáng, màu & kiểu tóc, màu mắt, dấu ấn đặc trưng (ví dụ: "1girl, solo, young woman, slender, long straight black hair, sharp dark eyes, beauty mark under eye"). KHÔNG viết câu văn dài, KHÔNG đưa tên riêng tiếng Việt.`,
    `2. "outfitPrompt": 8–16 từ TIẾNG ANH dạng tag trang phục + phụ kiện cụ thể (ví dụ: "dark navy high-collared coat, beige knit shirt, cargo pants, brown boots").`,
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
  plotOutline?: string;
  summariesText?: string;
  scannedCandidatesText?: string;
  sampleChapterText: string;
  existingNames?: string[];
}): string {
  return [
    `Bạn là Art Director chuyển thể tiểu thuyết "${params.novelTitle}" (thể loại: ${params.genre}) sang Manga.`,
    `Phong cách nét vẽ chủ đạo: ${params.artStylePrompt}`,
    ``,
    `Hãy quét TOÀN BỘ dữ liệu truyện bên dưới (hồ sơ nhân vật, tóm tắt các chương, danh sách tên riêng xuất hiện nhiều lần và trích đoạn) để xác định ĐẦY ĐỦ tất cả nhân vật có tên riêng xuất hiện trong truyện (tối đa 20 nhân vật quan trọng nhất) và tạo Character Visual Sheet bằng TIẾNG ANH súc tích cho từng nhân vật.`,
    `QUY TẮC CHỐNG TRÙNG & LỌC TÊN RIÊNG:`,
    `- CHỈ trích xuất NHÂN VẬT (con người / sinh vật có tên riêng), TUYỆT ĐỐI KHÔNG trích xuất địa danh (Gia Định, Long Địa, Sài Gòn...), tổ chức, gia tộc, hoặc thuật ngữ.`,
    `- Mỗi nhân vật chỉ xuất hiện 1 LẦN duy nhất (không tách cùng 1 người thành 2 tên như "Minh" và "Tuệ Minh").`,
    params.existingNames && params.existingNames.length > 0
      ? `- Các nhân vật ĐÃ CÓ (KHÔNG tạo trùng lặp; giữ nguyên tên nếu cập nhật): ${params.existingNames.join(", ")}`
      : "",
    `Yêu cầu cho mỗi nhân vật:`,
    `1. "entityId": slug không dấu viết thường dạng "ent-ten-nhan-vat" (ví dụ: "ent-tue-minh").`,
    `2. "characterName": tên tiếng Việt chính xác của nhân vật.`,
    `3. "appearancePrompt": 12–22 từ TIẾNG ANH dạng tag phân tách bằng dấu phẩy, BẮT ĐẦU bằng "1girl, solo" hoặc "1boy, solo", tiếp theo là độ tuổi/vóc dáng, kiểu & màu tóc, màu mắt, dấu ấn đặc trưng (sẹo, kính, khuyên tai...). KHÔNG viết câu văn dài, KHÔNG đưa tên riêng tiếng Việt.`,
    `4. "outfitPrompt": 8–16 từ TIẾNG ANH dạng tag trang phục mặc định + phụ kiện đặc trưng (màu sắc & chất liệu cụ thể).`,
    ``,
    params.charactersText ? `HỒ SƠ NHÂN VẬT:\n${params.charactersText.slice(0, 4000)}\n` : "",
    params.synopsis ? `TÓM TẮT TRUYỆN:\n${params.synopsis.slice(0, 1500)}\n` : "",
    params.plotOutline ? `ĐỀ CƯƠNG CỐT TRUYỆN:\n${params.plotOutline.slice(0, 2000)}\n` : "",
    params.summariesText ? `TÓM TẮT CÁC CHƯƠNG:\n${params.summariesText.slice(0, 6000)}\n` : "",
    params.scannedCandidatesText ? `TÊN RIÊNG QUÉT TỪ TOÀN BỘ CHƯƠNG:\n${params.scannedCandidatesText.slice(0, 3000)}\n` : "",
    params.sampleChapterText ? `TRÍCH ĐOẠN CÁC CHƯƠNG:\n${params.sampleChapterText.slice(0, 5000)}\n` : "",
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

