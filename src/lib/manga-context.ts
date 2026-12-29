import type {
  MangaCameraAngle,
  MangaCharacterSheet,
  MangaConfig,
  MangaPanel,
} from "../types/manga.ts";
import { DEFAULT_MANGA_ART_STYLE_PROMPT } from "../types/manga.ts";

const CAMERA_PROMPT_MAP: Record<MangaCameraAngle, string> = {
  wide_establishing: "wide establishing shot, expansive background environment",
  medium: "medium shot, waist-up framing",
  close_up: "dramatic close-up shot, expressive face and eyes",
  over_the_shoulder: "over-the-shoulder perspective shot",
  low_angle: "dramatic low-angle shot looking up, imposing framing",
  high_angle: "high-angle shot looking down, spatial overview",
  dutch_angle: "dynamic dutch angle tilted framing, tension",
};

export function mapCameraAngleToPrompt(angle: MangaCameraAngle): string {
  return CAMERA_PROMPT_MAP[angle] ?? CAMERA_PROMPT_MAP.medium;
}

export function buildMangaPanelImagePrompt(params: {
  panel: Pick<
    MangaPanel,
    "visualPrompt" | "cameraAngle" | "aspectRatio" | "characterIds"
  >;
  config: Pick<MangaConfig, "artStylePrompt" | "colorMode">;
  characterSheets: MangaCharacterSheet[];
}): string {
  const styleBase =
    params.config.artStylePrompt?.trim() || DEFAULT_MANGA_ART_STYLE_PROMPT;

  const colorDirective =
    params.config.colorMode === "monochrome"
      ? "monochrome black and white manga panel, crisp black ink lineart, screentone halftone shading, NO color"
      : "full color webtoon illustration, rich cel shading";

  const cameraDirective = mapCameraAngleToPrompt(params.panel.cameraAngle);

  const byEntityId = new Map(
    params.characterSheets.map((c) => [c.entityId, c])
  );
  const activeCharacters = params.panel.characterIds
    .map((id) => byEntityId.get(id))
    .filter((c): c is MangaCharacterSheet => Boolean(c));

  const characterBlock =
    activeCharacters.length > 0
      ? `Characters in scene: ${activeCharacters
          .map(
            (c) =>
              `[${c.characterName}: ${c.appearancePrompt}; wearing ${c.outfitPrompt}]`
          )
          .join(" | ")}.`
      : "";

  const negativeGuard =
    "STRICTLY clean artwork only: NO speech bubbles, NO text, NO captions, NO sound effects, NO watermarks, NO borders.";

  return [
    `${styleBase}, ${colorDirective}.`,
    `Framing: ${cameraDirective}, aspect ratio ${params.panel.aspectRatio || "3:4"}.`,
    characterBlock,
    `Scene & Action: ${params.panel.visualPrompt.trim()}.`,
    negativeGuard,
  ]
    .filter(Boolean)
    .join(" ");
}

export function collectCharacterReferenceUrls(
  panel: Pick<MangaPanel, "characterIds">,
  characterSheets: MangaCharacterSheet[],
  maxRefs = 3
): string[] {
  const byId = new Map(characterSheets.map((c) => [c.entityId, c]));
  const urls: string[] = [];
  for (const id of panel.characterIds) {
    const sheet = byId.get(id);
    if (sheet?.referenceImageUrl?.trim()) {
      urls.push(sheet.referenceImageUrl.trim());
      if (urls.length >= maxRefs) break;
    }
  }
  return urls;
}

