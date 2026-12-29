import type {
  CorpusDiscoveryCandidate,
  ReferencePattern,
  ReferencePatternKind,
  ReferenceWork,
} from "../types/novel.ts";

export const REFERENCE_PATTERN_KIND_LABELS: Record<ReferencePatternKind, string> = {
  pacing_pattern: "Nhịp truyện (Pacing Curve)",
  beat_template: "Khung phân cảnh (Beat Template)",
  character_archetype: "Hình mẫu nhân vật (Character Archetype)",
  world_motif: "Hệ thống thế giới (World & Power Motif)",
  style_fingerprint: "Dấu ấn văn phong (Style Fingerprint)",
};

export interface BuiltinCorpusSeedWork {
  work: Omit<ReferenceWork, "id" | "createdAt">;
  patterns: Array<Omit<ReferencePattern, "id" | "workId" | "workTitle" | "usageCount" | "createdAt">>;
}

export const BUILTIN_CORPUS_SEEDS: readonly BuiltinCorpusSeedWork[] = [
  {
    work: {
      title: "Mẫu Chuẩn Tiên Hiệp Cổ Điển (Nén Nhẫn – Bùng Nổ)",
      authorOrSource: "Tổng hợp cấu trúc Phàm Nhân Tu Tiên / Tru Tiên",
      sourceType: "builtin",
      sourceUrl: "",
      genre: "Huyền Huyễn",
      tags: ["tiên hiệp", "cổ điển", "nhịp chậm chắc", "tích lũy"],
      summaryNotes:
        "Nhấn mạnh quá trình tích lũy tài nguyên âm thầm, giữ bí mật át chủ bài, xung đột leo thang có cái giá rõ ràng và đối thoại giữ tôn ti cổ phong.",
    },
    patterns: [
      {
        kind: "pacing_pattern",
        genre: "Huyền Huyễn",
        title: "Chu kỳ 5 chương Nén – Dẫn – Nổ – Lắng",
        description:
          "4 chương tích lũy áp lực & chuẩn bị bí mật, 1 chương bùng nổ dứt khoát rồi lắng lại để thu hoạch và gieo mầm nguy cơ mới.",
        structuredPayload: {
          cycleLength: 5,
          tensionCurve: [4, 6, 7, 9, 3],
          roles: ["setup", "escalation", "escalation", "climax", "aftermath"],
          rule: "Không đánh nhau liên tục quá 3 chương; luôn có 1 chương lắng để nhân vật suy ngẫm và kiểm kê hậu quả.",
        },
        qualityRating: 5,
      },
      {
        kind: "character_archetype",
        genre: "Huyền Huyễn",
        title: "Nhân vật chính Thận Trọng – Có Điểm Yếu Cố Hữu",
        description:
          "Không phô trương sức mạnh; hành động dựa trên lợi ích và bảo toàn tính mạng nhưng vẫn có một chấp niệm khiến nhân vật buộc phải mạo hiểm.",
        structuredPayload: {
          desire: "Sống sót và đạt trường sinh bằng thực lực vững chắc",
          flaw: "Đa nghi quá mức, khó tin tưởng đồng minh mới",
          voiceSignature: "Ngắn gọn, ít bộc lộ cảm xúc, hay quan sát tiểu tiết trước khi đáp",
        },
        qualityRating: 5,
      },
    ],
  },
  {
    work: {
      title: "Mẫu Đô Thị Tâm Lý & Hiện Thực Sắc Bén",
      authorOrSource: "Tổng hợp cấu trúc Đô thị hiện đại / Tâm lý xã hội",
      sourceType: "builtin",
      sourceUrl: "",
      genre: "Đô Thị",
      tags: ["đô thị", "tâm lý", "tối giản", "đối thoại ngầm ý"],
      summaryNotes:
        "Tập trung vào mâu thuẫn đời thường, áp lực kinh tế – gia đình – thể diện, dùng hành động nhỏ và khoảng lặng thay cho giải thích cảm xúc.",
    },
    patterns: [
      {
        kind: "beat_template",
        genre: "Đô Thị",
        title: "3 Cảnh Đời Thường – Va Chạm – Dư Âm Lạnh",
        description:
          "Mở bằng chi tiết sinh hoạt cụ thể, đẩy xung đột qua một cuộc đối thoại có ẩn ý, kết bằng một lựa chọn im lặng.",
        structuredPayload: {
          beats: [
            "Cảnh 1 (Setup): Không gian quen thuộc + một chi tiết vật chất gợi áp lực.",
            "Cảnh 2 (Subtext): Đối thoại hai lớp nghĩa, nhân vật né tránh vấn đề thật.",
            "Cảnh 3 (Aftermath): Hành động nhỏ khép cảnh, để lại câu hỏi tâm lý.",
          ],
          pacingMode: "slow-burn",
        },
        qualityRating: 5,
      },
      {
        kind: "style_fingerprint",
        genre: "Đô Thị",
        title: "Văn phong Tối Giản Thuần Việt",
        description:
          "Câu văn trung bình 10–18 chữ, hạn chế tính từ cảm thán và từ nối thừa, dùng dấu phẩy ngắt nhịp dứt khoát.",
        structuredPayload: {
          avgSentenceWords: "10-18",
          dialogueRatio: "35%-45%",
          avoid: ["từ tiếng Anh lạc quẻ", "tính từ sáo rỗng", "lặp từ nối rồi/và"],
        },
        qualityRating: 5,
      },
    ],
  },
  {
    work: {
      title: "Mẫu Trinh Thám Hồ Sơ & Suy Luận Công Bằng",
      authorOrSource: "Tổng hợp cấu trúc Trinh thám cổ điển & Tâm lý tội phạm",
      sourceType: "builtin",
      sourceUrl: "",
      genre: "Trinh Thám",
      tags: ["trinh thám", "manh mối", "lật kèo", "hồ sơ"],
      summaryNotes:
        "Mọi cú lật đều phải có manh mối vật chứng được đặt ra từ 2–4 chương trước; tránh suy luận cảm tính.",
    },
    patterns: [
      {
        kind: "pacing_pattern",
        genre: "Trinh Thám",
        title: "Nhịp Gieo Manh Mối – Ngõ Cụt – Lật Giả Thuyết",
        description:
          "Mỗi 3 chương phải có 1 manh mối vật lý mới và 1 giả thuyết bị bác bỏ để giữ cảm giác điều tra thật.",
        structuredPayload: {
          cycleLength: 4,
          tensionCurve: [5, 7, 6, 9],
          roles: ["setup", "escalation", "aftermath", "twist"],
          fairPlayRule: "Không giấu manh mối cốt lõi khỏi góc nhìn người đọc trước khi phá án.",
        },
        qualityRating: 5,
      },
    ],
  },
  {
    work: {
      title: "Mẫu Lịch Sử Gia Tộc & Quyền Mưu",
      authorOrSource: "Tổng hợp cấu trúc Lịch sử – Gia đấu – Triều chính",
      sourceType: "builtin",
      sourceUrl: "",
      genre: "Lịch Sử",
      tags: ["lịch sử", "gia tộc", "quyền mưu", "lễ nghi"],
      summaryNotes:
        "Đề cao tôn ti, thứ bậc, lễ nghi thời đại; xung đột diễn ra dưới vỏ bọc hòa nhã nhưng mang hậu quả chính trị/gia tộc nặng nề.",
    },
    patterns: [
      {
        kind: "world_motif",
        genre: "Lịch Sử",
        title: "Cấu trúc Quyền Lực Gia Tộc & Cái Giá Lựa Chọn",
        description:
          "Mỗi quyết định của nhân vật đều kéo theo phản ứng dây chuyền từ trưởng bối, nhánh phụ và thế lực ngoài phủ.",
        structuredPayload: {
          powerLayers: ["Nội trạch", "Tông tộc", "Quan trường địa phương", "Triều đình"],
          conflictRule: "Thắng một trận nhỏ ở nội trạch có thể tạo cái cớ để phe đối lập công kích ở tầng cao hơn.",
        },
        qualityRating: 5,
      },
    ],
  },
];

export const BUILTIN_REFERENCE_PATTERNS: ReferencePattern[] = BUILTIN_CORPUS_SEEDS.flatMap(
  (seed, workIdx) =>
    seed.patterns.map((p, pIdx) => ({
      id: -(workIdx * 10 + pIdx + 1),
      workId: -(workIdx + 1),
      workTitle: seed.work.title,
      kind: p.kind,
      genre: p.genre,
      title: p.title,
      description: p.description,
      structuredPayload: p.structuredPayload,
      qualityRating: p.qualityRating,
      usageCount: 0,
      createdAt: "2026-01-01T00:00:00.000Z",
    }))
);

function stripJsonFence(rawText: string): string {
  const trimmed = rawText.trim();
  const fence = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fence) return fence[1].trim();
  const firstBrace = trimmed.indexOf("{");
  const lastBrace = trimmed.lastIndexOf("}");
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }
  return trimmed;
}

export function stripHtmlToReadableText(html: string, maxChars = 18_000): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<\/(p|div|li|h[1-6]|tr|article|section|br)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, maxChars);
}

export function buildCorpusDiscoveryPrompt(options: {
  genre: string;
  focus?: string;
  count?: number;
}): string {
  const count = Math.min(Math.max(options.count ?? 5, 3), 8);
  const focusLine = options.focus?.trim()
    ? `\nTrọng tâm tìm kiếm của tác giả: ${options.focus.trim()}`
    : "";

  return [
    `Bạn là Biên tập viên Văn học & Nhà nghiên cứu cấu trúc tiểu thuyết mạng. Hãy tổng hợp ${count} tác phẩm tiểu thuyết tiêu biểu, được độc giả và giới phê bình đánh giá cao nhất thuộc thể loại "${options.genre}" (kết hợp cả văn học mạng Trung/Việt hoặc thế giới tùy độ phù hợp thể loại).${focusLine}`,
    `Mục tiêu KHÔNG phải chép truyện, mà là phân tích bài đánh giá/review từ độc giả để rút ra bài học cấu trúc: nhịp truyện, chiều sâu nhân vật, cách tổ chức tuyến mạch và văn phong.`,
    `Trả về DUY NHẤT một đối tượng JSON hợp lệ (KHÔNG bọc markdown) theo mẫu sau:`,
    `{
  "works": [
    {
      "title": "Tên tác phẩm",
      "authorOrSource": "Tên tác giả",
      "genre": "${options.genre}",
      "tags": ["tag1", "tag2"],
      "whyAcclaimed": "Lý do tác phẩm được đánh giá cao (1-2 câu ngắn)",
      "reviewHighlights": "Tổng hợp điểm khen/chê nổi bật từ đánh giá của độc giả về nhịp, nhân vật, mạch truyện (2-3 câu)",
      "pacingStructure": "Phân tích nhịp truyện đặc trưng (ví dụ chu kỳ cao trào - lắng, tốc độ mở màn)",
      "characterDynamics": "Điểm mạnh trong xây dựng tâm lý nhân vật, phản diện và xung đột quan hệ",
      "worldMotifs": "Cấu trúc thế giới, quy tắc sức mạnh hoặc bối cảnh đặc sắc",
      "proseStyle": "Đặc trưng văn phong, nhịp câu và khẩu khí đối thoại"
    }
  ]
}`,
  ].join("\n\n");
}

export function parseCorpusDiscoveryOutput(
  rawText: string,
  fallbackGenre = ""
): CorpusDiscoveryCandidate[] {
  try {
    const parsed = JSON.parse(stripJsonFence(rawText)) as {
      works?: Array<Partial<CorpusDiscoveryCandidate>>;
    };
    if (!Array.isArray(parsed.works)) return [];

    return parsed.works
      .filter((item) => typeof item?.title === "string" && item.title.trim().length > 0)
      .map((item) => ({
        title: item.title!.trim(),
        authorOrSource: (item.authorOrSource ?? "").trim(),
        genre: (item.genre ?? fallbackGenre).trim() || fallbackGenre,
        tags: Array.isArray(item.tags)
          ? item.tags.map((t) => String(t).trim()).filter(Boolean).slice(0, 8)
          : [],
        whyAcclaimed: (item.whyAcclaimed ?? "").trim(),
        reviewHighlights: (item.reviewHighlights ?? "").trim(),
        pacingStructure: (item.pacingStructure ?? "").trim(),
        characterDynamics: (item.characterDynamics ?? "").trim(),
        worldMotifs: (item.worldMotifs ?? "").trim(),
        proseStyle: (item.proseStyle ?? "").trim(),
      }));
  } catch {
    return [];
  }
}

export interface DistilledCorpusResult {
  summaryNotes: string;
  tags: string[];
  patterns: Array<{
    kind: ReferencePatternKind;
    title: string;
    description: string;
    structuredPayload: Record<string, unknown>;
    qualityRating: number;
  }>;
}

const VALID_PATTERN_KINDS = new Set<ReferencePatternKind>([
  "pacing_pattern",
  "beat_template",
  "character_archetype",
  "world_motif",
  "style_fingerprint",
]);

export function buildPatternDistillPrompt(options: {
  title: string;
  authorOrSource?: string;
  genre: string;
  rawText: string;
}): string {
  const excerpt = options.rawText.trim().slice(0, 18_000);
  return [
    `Hãy đóng vai Nhà phân tích Cấu trúc Tiểu thuyết. Đọc tài liệu tham khảo / bài review / trích đoạn dưới đây của tác phẩm "${options.title}" (${options.genre}${options.authorOrSource ? ` — ${options.authorOrSource}` : ""}) và CHƯNG CẤT thành các Pattern Cards cấu trúc (TUYỆT ĐỐI KHÔNG sao chép nguyên văn dài của tác phẩm).`,
    `Hãy rút ra 3 đến 5 Pattern Cards đa dạng thuộc các loại: "pacing_pattern", "beat_template", "character_archetype", "world_motif", "style_fingerprint".`,
    `Trả về DUY NHẤT một đối tượng JSON hợp lệ (KHÔNG bọc markdown):`,
    `{
  "summaryNotes": "Tóm tắt ngắn 2-3 câu về DNA cốt lõi làm nên sức hút của tác phẩm/tài liệu này",
  "tags": ["tag1", "tag2", "tag3"],
  "patterns": [
    {
      "kind": "pacing_pattern | beat_template | character_archetype | world_motif | style_fingerprint",
      "title": "Tên Pattern ngắn gọn, dễ áp dụng",
      "description": "Giải thích cách vận dụng mẫu này khi lập dàn ý hoặc viết chương (2-3 câu tiếng Việt)",
      "structuredPayload": { "key": "value" },
      "qualityRating": 5
    }
  ]
}`,
    `## Tài liệu tham khảo đầu vào\n${excerpt}`,
  ].join("\n\n");
}

export function parsePatternDistillOutput(rawText: string): DistilledCorpusResult {
  try {
    const parsed = JSON.parse(stripJsonFence(rawText)) as {
      summaryNotes?: unknown;
      tags?: unknown;
      patterns?: Array<{
        kind?: unknown;
        title?: unknown;
        description?: unknown;
        structuredPayload?: unknown;
        qualityRating?: unknown;
      }>;
    };

    const patterns = Array.isArray(parsed.patterns)
      ? parsed.patterns
          .filter(
            (p) =>
              typeof p?.kind === "string" &&
              VALID_PATTERN_KINDS.has(p.kind as ReferencePatternKind) &&
              typeof p?.title === "string" &&
              p.title.trim().length > 0
          )
          .map((p) => ({
            kind: p.kind as ReferencePatternKind,
            title: String(p.title).trim(),
            description: typeof p.description === "string" ? p.description.trim() : "",
            structuredPayload:
              p.structuredPayload &&
              typeof p.structuredPayload === "object" &&
              !Array.isArray(p.structuredPayload)
                ? (p.structuredPayload as Record<string, unknown>)
                : {},
            qualityRating: Math.min(
              5,
              Math.max(1, Math.round(Number(p.qualityRating) || 4))
            ),
          }))
      : [];

    return {
      summaryNotes:
        typeof parsed.summaryNotes === "string" ? parsed.summaryNotes.trim() : "",
      tags: Array.isArray(parsed.tags)
        ? parsed.tags.map((t) => String(t).trim()).filter(Boolean).slice(0, 8)
        : [],
      patterns,
    };
  } catch {
    return { summaryNotes: "", tags: [], patterns: [] };
  }
}

export function formatReferencePatternsForPrompt(
  patterns: ReferencePattern[]
): string {
  if (patterns.length === 0) return "";
  const lines = patterns.slice(0, 6).map((p) => {
    const payloadText = Object.entries(p.structuredPayload)
      .slice(0, 4)
      .map(([k, v]) => `${k}: ${typeof v === "string" ? v : JSON.stringify(v)}`)
      .join(" | ");
    return `- [${REFERENCE_PATTERN_KIND_LABELS[p.kind]}] **${p.title}**: ${p.description}${payloadText ? ` (${payloadText})` : ""}`;
  });
  return `## Mẫu Cấu Trúc Tham Chiếu (Reference Patterns)\n${lines.join("\n")}`;
}

