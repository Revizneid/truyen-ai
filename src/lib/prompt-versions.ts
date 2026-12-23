export type EvalPromptVersionId = "v1-legacy" | "v2.0";

export interface PromptVersionMeta {
  id: EvalPromptVersionId;
  label: string;
  shortLabel: string;
  engine: "legacy" | "context-packer";
  description: string;
  highlights: string[];
}

export const PROMPT_REGISTRY: readonly PromptVersionMeta[] = [
  {
    id: "v1-legacy",
    label: "v1 Legacy (Tuyến tính cũ)",
    shortLabel: "v1-legacy",
    engine: "legacy",
    description:
      "Bộ ghép prompt truyền thống (buildFactoryPrompt): nhồi toàn bộ timeline và tối đa 2 chương liền trước.",
    highlights: [
      "Không nén lịch sử theo Arc",
      "Không chọn lọc thực thể/xưng hô theo Beat Sheet",
      "Dễ vượt 18K–22K tokens ở truyện dài 100+ chương",
    ],
  },
  {
    id: "v2.0",
    label: "v2.0 Context Packer + Style Pack",
    shortLabel: "v2.0",
    engine: "context-packer",
    description:
      "Bộ Context Packer tinh gọn (packStudioContext): thực thể có cấu trúc, ma trận xưng hô, sổ cái mở, Style Pack và cửa sổ trượt 8 chương.",
    highlights: [
      "Gom tóm tắt chương cũ theo Arc",
      "Bơm ma trận xưng hô & hook đang mở theo Beat Sheet",
      "Hỗ trợ Ghim / Bỏ ngữ cảnh và giảm ~60–70% token ở chương 100",
    ],
  },
] as const;

export function listPromptVersions(): readonly PromptVersionMeta[] {
  return PROMPT_REGISTRY;
}

export function getPromptVersionMeta(id: string): PromptVersionMeta | undefined {
  return PROMPT_REGISTRY.find((item) => item.id === id);
}

export function resolveEvalPromptVersion(raw: string | undefined): EvalPromptVersionId {
  if (raw === "v1-legacy" || raw === "v1") return "v1-legacy";
  return "v2.0";
}

