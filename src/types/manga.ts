export type MangaColorMode = "monochrome" | "full_color";

export type MangaReadingFormat = "manga_page" | "webtoon_scroll";

export type MangaImageProvider =
  | "gemini-image"
  | "cloudflare-workers-ai"
  | "pollinations"
  | "comfyui-worker";

export type MediaStorageBackend = "vercel-blob" | "cloudflare-r2";

export type MediaStoragePreference = "auto" | MediaStorageBackend;

export type MangaEpisodeStatus =
  | "beats_draft"
  | "storyboard_draft"
  | "generating"
  | "qa_review"
  | "published"
  | "failed";

export type MangaPanelTransitionType =
  | "scene-to-scene"
  | "action-to-action"
  | "subject-to-subject"
  | "moment-to-moment"
  | "aspect-to-aspect";

export type MangaPanelLayoutType =
  | "full"
  | "wide"
  | "half"
  | "tall"
  | "splash";

export type MangaCameraAngle =
  | "wide_establishing"
  | "medium"
  | "close_up"
  | "over_the_shoulder"
  | "low_angle"
  | "high_angle"
  | "dutch_angle";

export type MangaPanelImageStatus =
  | "pending"
  | "generating"
  | "done"
  | "failed";

export type MangaBubbleType = "speech" | "thought" | "narration" | "sfx";

export type MangaBubbleTailDirection =
  | "none"
  | "top-left"
  | "top-right"
  | "bottom-left"
  | "bottom-right"
  | "left"
  | "right";

export interface MangaBubble {
  id: string;
  type: MangaBubbleType;
  text: string;
  speaker?: string;
  x: number; // percentage 0..100
  y: number; // percentage 0..100
  w: number; // percentage 5..100
  h: number; // percentage 5..100
  tailDirection?: MangaBubbleTailDirection;
  fontSize?: number;
}

export interface MangaConfig {
  novelSlug: string;
  enabled: boolean;
  colorMode: MangaColorMode;
  readingFormat: MangaReadingFormat;
  artStylePrompt: string;
  imageProvider: MangaImageProvider;
  storageProvider: MediaStoragePreference;
  defaultPanelsPerEpisode: number;
  updatedAt: string;
}

export interface MangaCharacterSheet {
  id: number;
  novelSlug: string;
  entityId: string;
  characterName: string;
  appearancePrompt: string;
  outfitPrompt: string;
  referenceImageUrl: string;
  seed: number | null;
  generationStatus?: "idle" | "pending" | "generating" | "failed";
  errorMessage?: string;
  updatedAt: string;
}

export interface MangaEpisode {
  id: number;
  novelSlug: string;
  episodeNumber: number;
  sourceChapterFrom: number;
  sourceChapterTo: number;
  title: string;
  status: MangaEpisodeStatus;
  storyboardJson: unknown[];
  publishAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface MangaPanel {
  id: number;
  episodeId: number;
  panelOrder: number;
  layoutType: MangaPanelLayoutType;
  cameraAngle: MangaCameraAngle;
  aspectRatio: string;
  storyBeat?: string;
  transitionType?: MangaPanelTransitionType;
  sceneLocation?: string;
  visualPrompt: string;
  characterIds: string[];
  imageUrl: string;
  storageProvider: MediaStorageBackend | "";
  imageStatus: MangaPanelImageStatus;
  errorMessage: string;
  bubblesJson: MangaBubble[];
  updatedAt: string;
}

export interface MediaStorageHealth {
  activeDefault: MediaStorageBackend | "none";
  configuredPreference: MediaStoragePreference;
  fallbackBackend: MediaStorageBackend | "none";
  vercelBlobConfigured: boolean;
  r2Configured: boolean;
  r2MissingVars: string[];
}

export const DEFAULT_MANGA_ART_STYLE_PROMPT =
  "monochrome japanese manga style, crisp black ink lineart, screentone halftone shading, high contrast black and white, dramatic lighting";

export const MANGA_ART_STYLE_PRESETS: Array<{
  id: string;
  label: string;
  prompt: string;
}> = [
  {
    id: "seinen",
    label: "Seinen Chi tiết (Tâm lý / Lịch sử)",
    prompt:
      "monochrome seinen manga style, intricate black ink crosshatching, realistic proportions, atmospheric screentone shading, dramatic shadows",
  },
  {
    id: "shonen",
    label: "Shonen Hành động (Tiên hiệp / Huyền huyễn)",
    prompt:
      "monochrome shonen manga style, dynamic speed lines, bold black ink lineart, high contrast screentones, expressive action framing",
  },
  {
    id: "ink-wash",
    label: "Cổ phong Thủy mặc (Kiếm hiệp / Cổ đại)",
    prompt:
      "monochrome sumi-e ink wash manga style, expressive brush strokes, traditional east asian aesthetic, dramatic negative space, fine ink lineart",
  },
];

export const FULL_COLOR_ART_STYLE_PRESETS: Array<{
  id: string;
  label: string;
  prompt: string;
}> = [
  {
    id: "webtoon-modern",
    label: "Webtoon Hiện đại (Đô thị / Tình cảm)",
    prompt:
      "full color korean webtoon style, clean digital lineart, soft cel shading, vibrant atmospheric lighting, cinematic framing",
  },
  {
    id: "manhwa-fantasy",
    label: "Manhwa Huyền huyễn (Tiên hiệp / Hành động)",
    prompt:
      "full color fantasy manhwa style, sharp dynamic lineart, glowing magic aura effects, dramatic rim lighting, rich painted backgrounds",
  },
  {
    id: "anime-cinematic",
    label: "Anime Điện ảnh (Chi tiết cao)",
    prompt:
      "full color cinematic anime illustration style, crisp lineart, Makoto Shinkai inspired lighting, detailed environment",
  },
];

