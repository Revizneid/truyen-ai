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

export function resolvePanelCharacters(
  panel: Pick<MangaPanel, "characterIds" | "visualPrompt"> & {
    bubblesJson?: MangaPanel["bubblesJson"];
  },
  characterSheets: MangaCharacterSheet[]
): MangaCharacterSheet[] {
  const byEntityId = new Map(
    characterSheets.map((c) => [c.entityId, c])
  );
  const selected = new Map<string, MangaCharacterSheet>();

  for (const id of panel.characterIds) {
    const sheet = byEntityId.get(id);
    if (sheet) selected.set(sheet.entityId, sheet);
  }

  // Auto-match characters mentioned in visualPrompt or dialogue bubbles if not tagged
  const haystacks = [
    panel.visualPrompt,
    ...(panel.bubblesJson ?? []).flatMap((b) => [b.speaker ?? "", b.text]),
  ]
    .join(" ")
    .toLowerCase();

  for (const sheet of characterSheets) {
    if (selected.has(sheet.entityId)) continue;
    const name = sheet.characterName.trim().toLowerCase();
    if (name.length >= 2 && haystacks.includes(name)) {
      selected.set(sheet.entityId, sheet);
    }
  }

  return Array.from(selected.values());
}

export function buildMangaPanelImagePrompt(params: {
  panel: Pick<
    MangaPanel,
    "visualPrompt" | "cameraAngle" | "aspectRatio" | "characterIds"
  > & { bubblesJson?: MangaPanel["bubblesJson"] };
  config: Pick<MangaConfig, "artStylePrompt" | "colorMode">;
  characterSheets: MangaCharacterSheet[];
}): string {
  const styleBase =
    params.config.artStylePrompt?.trim() || DEFAULT_MANGA_ART_STYLE_PROMPT;

  const colorDirective =
    params.config.colorMode === "monochrome"
      ? "monochrome black and white manga panel, crisp black ink lineart, screentone halftone shading, consistent ink weight, NO color"
      : "full color webtoon illustration, rich cel shading, consistent palette";

  const cameraDirective = mapCameraAngleToPrompt(params.panel.cameraAngle);
  const activeCharacters = resolvePanelCharacters(
    params.panel,
    params.characterSheets
  );

  const hasRefImages = activeCharacters.some((c) =>
    Boolean(c.referenceImageUrl?.trim())
  );

  const characterBlock =
    activeCharacters.length > 0
      ? `Characters (maintain exact face, hair, and outfit): ${activeCharacters
          .map(
            (c) =>
              `[${c.characterName}: ${c.appearancePrompt}; wearing ${c.outfitPrompt}]`
          )
          .join(" | ")}.`
      : "";

  const refDirective = hasRefImages
    ? "Strictly match the attached character reference sheet(s) for facial features, hairstyle, and clothing."
    : "";

  const negativeGuard =
    "STRICTLY clean artwork only: NO speech bubbles, NO text, NO captions, NO sound effects, NO watermarks, NO borders.";

  return [
    `${styleBase}, ${colorDirective}.`,
    characterBlock,
    refDirective,
    `Framing: ${cameraDirective}, aspect ratio ${params.panel.aspectRatio || "3:4"}.`,
    `Scene & Action: ${params.panel.visualPrompt.trim()}.`,
    negativeGuard,
  ]
    .filter(Boolean)
    .join(" ");
}

export function collectCharacterReferenceUrls(
  panel: Pick<MangaPanel, "characterIds" | "visualPrompt"> & {
    bubblesJson?: MangaPanel["bubblesJson"];
  },
  characterSheets: MangaCharacterSheet[],
  maxRefs = 3
): string[] {
  const active = resolvePanelCharacters(panel, characterSheets);
  const urls: string[] = [];
  for (const sheet of active) {
    if (sheet.referenceImageUrl?.trim()) {
      urls.push(sheet.referenceImageUrl.trim());
      if (urls.length >= maxRefs) break;
    }
  }
  return urls;
}

