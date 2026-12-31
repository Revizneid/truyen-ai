import type { MangaPanel } from "../types/manga.ts";

export interface StoryboardLintIssue {
  panelOrder: number;
  level: "error" | "warning";
  code:
    | "missing_story_beat"
    | "missing_visual_prompt"
    | "prompt_too_long"
    | "repeated_camera_angle"
    | "abrupt_location_change";
  message: string;
}

export function countWordsRough(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

/**
 * 0-token Storyboard Continuity Linter inspired by manye-storyboard-kit.
 * Validates sequential flow, camera variety, location consistency, and SD1.5 token budget
 * before spending GPU/cloud image credits.
 */
export function lintMangaStoryboard(
  panels: Array<
    Pick<
      MangaPanel,
      | "panelOrder"
      | "storyBeat"
      | "visualPrompt"
      | "cameraAngle"
      | "transitionType"
      | "sceneLocation"
    >
  >
): StoryboardLintIssue[] {
  const issues: StoryboardLintIssue[] = [];
  let consecutiveSameAngle = 1;

  for (let i = 0; i < panels.length; i++) {
    const p = panels[i];
    const prev = i > 0 ? panels[i - 1] : null;
    const order = p.panelOrder || i + 1;

    if (!p.storyBeat?.trim()) {
      issues.push({
        panelOrder: order,
        level: "warning",
        code: "missing_story_beat",
        message: `Khung #${order} chưa có Mạch truyện (Story Beat).`,
      });
    }

    const promptText = p.visualPrompt?.trim() ?? "";
    if (!promptText) {
      issues.push({
        panelOrder: order,
        level: "error",
        code: "missing_visual_prompt",
        message: `Khung #${order} chưa có Visual Prompt (cần chạy Bước 2 Tạo Prompt trước khi sinh ảnh).`,
      });
    } else if (countWordsRough(promptText) > 38) {
      issues.push({
        panelOrder: order,
        level: "warning",
        code: "prompt_too_long",
        message: `Khung #${order} có Visual Prompt hơi dài (${countWordsRough(promptText)} từ) — nên rút gọn dưới 35 từ để tránh tràn 77 token SD 1.5.`,
      });
    }

    if (prev) {
      if (p.cameraAngle === prev.cameraAngle && p.cameraAngle === "medium") {
        consecutiveSameAngle++;
        if (consecutiveSameAngle >= 3) {
          issues.push({
            panelOrder: order,
            level: "warning",
            code: "repeated_camera_angle",
            message: `3+ khung liên tiếp đến Khung #${order} đều dùng góc máy "medium" — nên xen kẽ close-up hoặc wide_establishing.`,
          });
        }
      } else {
        consecutiveSameAngle = 1;
      }

      const prevLoc = prev.sceneLocation?.trim().toLowerCase() ?? "";
      const currLoc = p.sceneLocation?.trim().toLowerCase() ?? "";
      if (
        prevLoc &&
        currLoc &&
        prevLoc !== currLoc &&
        p.transitionType !== "scene-to-scene"
      ) {
        issues.push({
          panelOrder: order,
          level: "warning",
          code: "abrupt_location_change",
          message: `Khung #${order} đổi bối cảnh ("${p.sceneLocation}") nhưng kiểu chuyển tiếp đang là "${p.transitionType ?? "action-to-action"}" (nên đổi sang "scene-to-scene" hoặc giữ nguyên bối cảnh).`,
        });
      }
    }
  }

  return issues;
}

