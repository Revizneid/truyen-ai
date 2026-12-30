import type {
  MangaCameraAngle,
  MangaCharacterSheet,
  MangaColorMode,
  MangaConfig,
  MangaPanel,
} from "../types/manga.ts";
import { DEFAULT_MANGA_ART_STYLE_PROMPT } from "../types/manga.ts";

const MONOCHROME_CONFLICT_PATTERNS = [
  /\bmonochrome\b/gi,
  /\bblack\s+and\s+white\b/gi,
  /\bb&w\b/gi,
  /\bgreyscale\b/gi,
  /\bgrayscale\b/gi,
  /\bscreentone(?:\s+halftone)?(?:\s+shading)?\b/gi,
  /\bhalftone(?:\s+shading)?\b/gi,
  /\bno\s+color\b/gi,
  /\bsumi-e\s+ink\s+wash\b/gi,
  /\bcrisp\s+black\s+ink\s+lineart\b/gi,
];

const FULL_COLOR_CONFLICT_PATTERNS = [
  /\bfull[\s-]color\b/gi,
  /\bvibrant\s+(?:rich\s+)?colors?\b/gi,
  /\bcolorful\b/gi,
  /\bcolored\s+lighting\b/gi,
];

export function stripConflictingColorTerms(
  stylePrompt: string,
  colorMode: MangaColorMode
): string {
  let cleaned = stylePrompt;
  const patterns =
    colorMode === "full_color"
      ? MONOCHROME_CONFLICT_PATTERNS
      : FULL_COLOR_CONFLICT_PATTERNS;

  for (const re of patterns) {
    cleaned = cleaned.replace(re, "");
  }

  return cleaned
    .replace(/\s*,\s*,+/g, ",")
    .replace(/^[\s,.;]+|[\s,.;]+$/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

export function resolveColorAndStylePrompt(
  artStylePrompt: string | undefined,
  colorMode: MangaColorMode
): string {
  const rawStyle = artStylePrompt?.trim() || DEFAULT_MANGA_ART_STYLE_PROMPT;
  const cleanedStyle = stripConflictingColorTerms(rawStyle, colorMode);

  if (colorMode === "full_color") {
    const colorLock =
      "full-color vibrant digital webtoon illustration, rich colors, colored lighting, cel-shaded color palette";
    return cleanedStyle ? `${colorLock}, ${cleanedStyle}` : colorLock;
  }

  const monoLock =
    "monochrome black and white manga, crisp black ink lineart, screentone halftone shading, consistent ink weight, NO color";
  return cleanedStyle ? `${monoLock}, ${cleanedStyle}` : monoLock;
}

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
  const styleAndColorLock = resolveColorAndStylePrompt(
    params.config.artStylePrompt,
    params.config.colorMode
  );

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
    `${styleAndColorLock}.`,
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

