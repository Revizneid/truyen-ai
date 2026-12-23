import type {
  DecisionReasonTag,
  HumanDecision,
  LintIssue,
} from "../types/novel.ts";
import { diffChapterParagraphs } from "./workbench-diff.ts";

export const DECISION_REASON_TAGS: readonly DecisionReasonTag[] = [
  "sai xưng hô",
  "sáo ngữ",
  "lạc Beat Sheet",
  "lệch độ dài",
  "lỗi mạch truyện",
  "khác",
] as const;

export const HUMAN_DECISION_LABELS: Record<HumanDecision, string> = {
  approved_as_is: "Duyệt thẳng",
  minor_manual_edit: "Sửa tay nhẹ",
  major_rewrite: "Sửa lớn (>15%)",
  ai_polished: "Đã Polish AI",
  rewrite_requested: "Yêu cầu viết lại",
  rejected: "Từ chối",
};

/**
 * Sanitizes decision reason tags from untrusted request payloads.
 */
export function normalizeDecisionReasons(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const clean = item.trim().slice(0, 60);
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
    if (out.length >= 6) break;
  }
  return out;
}

/**
 * Computes character-level edit ratio in [0, 1] between initial AI paragraphs
 * and final edited paragraphs using paragraph-aligned LCS diff (0 external deps).
 */
export function computeEditRatio(
  initialParagraphs: string[],
  finalParagraphs: string[]
): number {
  const base = initialParagraphs.map((p) => p.trim()).filter(Boolean);
  const curr = finalParagraphs.map((p) => p.trim()).filter(Boolean);
  if (base.length === 0 && curr.length === 0) return 0;
  if (base.length === 0 || curr.length === 0) return 1;

  const baseJoined = base.join("\n\n");
  const currJoined = curr.join("\n\n");
  if (baseJoined === currJoined) return 0;

  const diff = diffChapterParagraphs(base, curr);
  let changedChars = 0;

  for (const entry of diff.entries) {
    if (entry.kind === "added") {
      changedChars += entry.currentText.length;
    } else if (entry.kind === "removed") {
      changedChars += entry.baseText.length;
    } else if (entry.kind === "modified") {
      if (entry.segments && entry.segments.length > 0) {
        let segChanged = 0;
        for (const seg of entry.segments) {
          if (seg.type !== "equal") {
            segChanged += seg.text.length;
          }
        }
        changedChars += segChanged;
      } else {
        changedChars += Math.max(entry.baseText.length, entry.currentText.length);
      }
    }
  }

  const denom = Math.max(baseJoined.length, currJoined.length, 1);
  // Treat add+remove pair replacements fairly without exceeding 1.0
  const normalized = Math.min(1, changedChars / (denom * 1.0));
  return Number(normalized.toFixed(4));
}

export function classifyHumanDecision(input: {
  action: "approve" | "rewrite" | "reject";
  editRatio: number;
  polishCount: number;
}): HumanDecision {
  if (input.action === "reject") return "rejected";
  if (input.action === "rewrite") return "rewrite_requested";

  if (input.editRatio > 0.15) return "major_rewrite";
  if (input.polishCount > 0) return "ai_polished";
  if (input.editRatio <= 0.02) return "approved_as_is";
  return "minor_manual_edit";
}

/**
 * Converts 0-token ProseLinter findings into a deterministic 0-100 score.
 */
export function computeLinterScore(issues: LintIssue[]): number {
  let score = 100;
  for (const issue of issues) {
    if (issue.severity === "warning") score -= 6;
    else score -= 2;
  }
  return Math.max(0, Math.min(100, score));
}

