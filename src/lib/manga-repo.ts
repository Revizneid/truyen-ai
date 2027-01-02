import { ensureSchema, getSql, isDatabaseConfigured } from "./db.ts";
import {
  DEFAULT_MANGA_ART_STYLE_PROMPT,
  type MangaBubble,
  type MangaCameraAngle,
  type MangaCharacterSheet,
  type MangaColorMode,
  type MangaConfig,
  type MangaEpisode,
  type MangaEpisodeStatus,
  type MangaImageProvider,
  type MangaPanel,
  type MangaPanelImageStatus,
  type MangaPanelLayoutType,
  type MangaPanelTransitionType,
  type MangaReadingFormat,
  type MediaStorageBackend,
  type MediaStoragePreference,
} from "../types/manga.ts";
import type { StoryboardPanelDraft } from "./manga-adapter.ts";
import { getVisibleMangaEpisodes, isMangaEpisodeVisible } from "./manga-visibility.ts";

interface MangaConfigRow {
  novel_slug: string;
  enabled: boolean;
  color_mode: string;
  reading_format: string;
  art_style_prompt: string;
  image_provider: string;
  storage_provider: string;
  default_panels_per_episode: number;
  updated_at: Date | string;
}

interface MangaCharacterSheetRow {
  id: number;
  novel_slug: string;
  entity_id: string;
  character_name: string;
  appearance_prompt: string;
  outfit_prompt: string;
  reference_image_url: string;
  seed: number | null;
  generation_status?: string | null;
  error_message?: string | null;
  updated_at: Date | string;
}

interface MangaEpisodeRow {
  id: number;
  novel_slug: string;
  episode_number: number;
  source_chapter_from: number;
  source_chapter_to: number;
  title: string;
  status: string;
  storyboard_json: unknown;
  publish_at: Date | string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

function toIso(value: Date | string | null | undefined): string {
  if (!value) return new Date(0).toISOString();
  return value instanceof Date ? value.toISOString() : String(value);
}

function normalizeImageProvider(raw?: string | null): MangaImageProvider {
  if (
    raw === "cloudflare-workers-ai" ||
    raw === "pollinations" ||
    raw === "comfyui-worker"
  ) {
    return raw;
  }
  return "gemini-image";
}

function mapConfigRow(row: MangaConfigRow): MangaConfig {
  return {
    novelSlug: row.novel_slug,
    enabled: Boolean(row.enabled),
    colorMode: (row.color_mode === "full_color" ? "full_color" : "monochrome") as MangaColorMode,
    readingFormat: (row.reading_format === "webtoon_scroll" ? "webtoon_scroll" : "manga_page") as MangaReadingFormat,
    artStylePrompt: row.art_style_prompt || DEFAULT_MANGA_ART_STYLE_PROMPT,
    imageProvider: normalizeImageProvider(row.image_provider),
    storageProvider: (row.storage_provider === "vercel-blob" || row.storage_provider === "cloudflare-r2"
      ? row.storage_provider
      : "auto") as MediaStoragePreference,
    defaultPanelsPerEpisode: Number(row.default_panels_per_episode) || 16,
    updatedAt: toIso(row.updated_at),
  };
}

function mapCharacterRow(row: MangaCharacterSheetRow): MangaCharacterSheet {
  const status =
    row.generation_status === "pending" ||
      row.generation_status === "generating" ||
      row.generation_status === "failed"
      ? row.generation_status
      : "idle";
  return {
    id: Number(row.id),
    novelSlug: row.novel_slug,
    entityId: row.entity_id,
    characterName: row.character_name,
    appearancePrompt: row.appearance_prompt,
    outfitPrompt: row.outfit_prompt,
    referenceImageUrl: row.reference_image_url,
    seed: row.seed === null || row.seed === undefined ? null : Number(row.seed),
    generationStatus: status,
    errorMessage: row.error_message || "",
    updatedAt: toIso(row.updated_at),
  };
}

function mapEpisodeRow(row: MangaEpisodeRow): MangaEpisode {
  return {
    id: Number(row.id),
    novelSlug: row.novel_slug,
    episodeNumber: Number(row.episode_number),
    sourceChapterFrom: Number(row.source_chapter_from),
    sourceChapterTo: Number(row.source_chapter_to),
    title: row.title,
    status: (row.status || "storyboard_draft") as MangaEpisodeStatus,
    storyboardJson: Array.isArray(row.storyboard_json) ? row.storyboard_json : [],
    publishAt: row.publish_at ? toIso(row.publish_at) : null,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

export function buildDefaultMangaConfig(novelSlug: string): MangaConfig {
  return {
    novelSlug,
    enabled: true,
    colorMode: "monochrome",
    readingFormat: "manga_page",
    artStylePrompt: DEFAULT_MANGA_ART_STYLE_PROMPT,
    imageProvider: "gemini-image",
    storageProvider: "auto",
    defaultPanelsPerEpisode: 16,
    updatedAt: new Date().toISOString(),
  };
}

export async function getMangaConfigDb(novelSlug: string): Promise<MangaConfig | null> {
  if (!isDatabaseConfigured()) return null;
  await ensureSchema();
  const sql = getSql();
  const rows = await sql<MangaConfigRow[]>`
    SELECT novel_slug, enabled, color_mode, reading_format, art_style_prompt,
           image_provider, storage_provider, default_panels_per_episode, updated_at
    FROM manga_configs
    WHERE novel_slug = ${novelSlug}
    LIMIT 1
  `;
  return rows[0] ? mapConfigRow(rows[0]) : null;
}

export async function upsertMangaConfigDb(input: {
  novelSlug: string;
  enabled?: boolean;
  colorMode?: MangaColorMode;
  readingFormat?: MangaReadingFormat;
  artStylePrompt?: string;
  imageProvider?: MangaImageProvider;
  storageProvider?: MediaStoragePreference;
  defaultPanelsPerEpisode?: number;
}): Promise<MangaConfig> {
  if (!isDatabaseConfigured()) {
    throw new Error("DATABASE_URL is not configured");
  }
  await ensureSchema();
  const sql = getSql();
  const existing = await getMangaConfigDb(input.novelSlug);
  const base = existing ?? buildDefaultMangaConfig(input.novelSlug);

  const enabled = input.enabled ?? base.enabled;
  const colorMode = input.colorMode ?? base.colorMode;
  const readingFormat = input.readingFormat ?? base.readingFormat;
  const artStylePrompt = (input.artStylePrompt ?? base.artStylePrompt).trim() || DEFAULT_MANGA_ART_STYLE_PROMPT;
  const imageProvider = input.imageProvider ?? base.imageProvider;
  const storageProvider = input.storageProvider ?? base.storageProvider;
  const defaultPanelsPerEpisode = Math.max(
    4,
    Math.min(40, Number(input.defaultPanelsPerEpisode ?? base.defaultPanelsPerEpisode) || 16)
  );

  const rows = await sql<MangaConfigRow[]>`
    INSERT INTO manga_configs (
      novel_slug, enabled, color_mode, reading_format, art_style_prompt,
      image_provider, storage_provider, default_panels_per_episode, updated_at
    )
    VALUES (
      ${input.novelSlug}, ${enabled}, ${colorMode}, ${readingFormat}, ${artStylePrompt},
      ${imageProvider}, ${storageProvider}, ${defaultPanelsPerEpisode}, NOW()
    )
    ON CONFLICT (novel_slug) DO UPDATE SET
      enabled = EXCLUDED.enabled,
      color_mode = EXCLUDED.color_mode,
      reading_format = EXCLUDED.reading_format,
      art_style_prompt = EXCLUDED.art_style_prompt,
      image_provider = EXCLUDED.image_provider,
      storage_provider = EXCLUDED.storage_provider,
      default_panels_per_episode = EXCLUDED.default_panels_per_episode,
      updated_at = NOW()
    RETURNING novel_slug, enabled, color_mode, reading_format, art_style_prompt,
              image_provider, storage_provider, default_panels_per_episode, updated_at
  `;

  return mapConfigRow(rows[0]);
}

export async function listMangaCharacterSheetsDb(
  novelSlug: string
): Promise<MangaCharacterSheet[]> {
  if (!isDatabaseConfigured()) return [];
  await ensureSchema();
  const sql = getSql();
  const rows = await sql<MangaCharacterSheetRow[]>`
    SELECT id, novel_slug, entity_id, character_name, appearance_prompt,
           outfit_prompt, reference_image_url, seed, generation_status, error_message, updated_at
    FROM manga_character_sheets
    WHERE novel_slug = ${novelSlug}
    ORDER BY id ASC
  `;
  return rows.map(mapCharacterRow);
}

export async function upsertMangaCharacterSheetDb(input: {
  novelSlug: string;
  entityId: string;
  characterName: string;
  appearancePrompt: string;
  outfitPrompt: string;
  referenceImageUrl?: string;
  seed?: number | null;
}): Promise<MangaCharacterSheet> {
  if (!isDatabaseConfigured()) {
    throw new Error("DATABASE_URL is not configured");
  }
  await ensureSchema();
  const sql = getSql();
  const cleanName = input.characterName.trim();
  const cleanEntityId = input.entityId.trim();

  // Deduplicate by characterName (case-insensitive) to avoid duplicate sheets
  // when Story Bible entity_id differs from extracted ent-* slug.
  const existingByName = await sql<MangaCharacterSheetRow[]>`
    SELECT id, novel_slug, entity_id, character_name, appearance_prompt,
           outfit_prompt, reference_image_url, seed, updated_at
    FROM manga_character_sheets
    WHERE novel_slug = ${input.novelSlug}
      AND LOWER(TRIM(character_name)) = LOWER(${cleanName})
    ORDER BY id ASC
    LIMIT 1
  `;

  if (existingByName[0] && existingByName[0].entity_id !== cleanEntityId) {
    const updated = await sql<MangaCharacterSheetRow[]>`
      UPDATE manga_character_sheets
      SET appearance_prompt = CASE
            WHEN ${input.appearancePrompt.trim()} <> '' THEN ${input.appearancePrompt.trim()}
            ELSE appearance_prompt
          END,
          outfit_prompt = CASE
            WHEN ${input.outfitPrompt.trim()} <> '' THEN ${input.outfitPrompt.trim()}
            ELSE outfit_prompt
          END,
          reference_image_url = CASE
            WHEN ${(input.referenceImageUrl ?? "").trim()} <> '' THEN ${(input.referenceImageUrl ?? "").trim()}
            ELSE reference_image_url
          END,
          seed = COALESCE(${input.seed ?? null}, seed),
          updated_at = NOW()
      WHERE id = ${existingByName[0].id}
      RETURNING id, novel_slug, entity_id, character_name, appearance_prompt,
                outfit_prompt, reference_image_url, seed, updated_at
    `;
    return mapCharacterRow(updated[0]);
  }

  const rows = await sql<MangaCharacterSheetRow[]>`
    INSERT INTO manga_character_sheets (
      novel_slug, entity_id, character_name, appearance_prompt,
      outfit_prompt, reference_image_url, seed, updated_at
    )
    VALUES (
      ${input.novelSlug},
      ${cleanEntityId},
      ${cleanName},
      ${input.appearancePrompt.trim()},
      ${input.outfitPrompt.trim()},
      ${(input.referenceImageUrl ?? "").trim()},
      ${input.seed ?? null},
      NOW()
    )
    ON CONFLICT (novel_slug, entity_id) DO UPDATE SET
      character_name = EXCLUDED.character_name,
      appearance_prompt = EXCLUDED.appearance_prompt,
      outfit_prompt = EXCLUDED.outfit_prompt,
      reference_image_url = CASE
        WHEN EXCLUDED.reference_image_url <> '' THEN EXCLUDED.reference_image_url
        ELSE manga_character_sheets.reference_image_url
      END,
      seed = COALESCE(EXCLUDED.seed, manga_character_sheets.seed),
      updated_at = NOW()
    RETURNING id, novel_slug, entity_id, character_name, appearance_prompt,
              outfit_prompt, reference_image_url, seed, updated_at
  `;
  return mapCharacterRow(rows[0]);
}

export async function updateMangaCharacterSheetByIdDb(input: {
  id: number;
  novelSlug: string;
  characterName?: string;
  appearancePrompt?: string;
  outfitPrompt?: string;
  referenceImageUrl?: string;
  seed?: number | null;
}): Promise<MangaCharacterSheet | null> {
  if (!isDatabaseConfigured()) {
    throw new Error("DATABASE_URL is not configured");
  }
  await ensureSchema();
  const sql = getSql();
  const existingRows = await sql<MangaCharacterSheetRow[]>`
    SELECT id, novel_slug, entity_id, character_name, appearance_prompt,
           outfit_prompt, reference_image_url, seed, updated_at
    FROM manga_character_sheets
    WHERE id = ${input.id} AND novel_slug = ${input.novelSlug}
    LIMIT 1
  `;
  const existing = existingRows[0];
  if (!existing) return null;

  const rows = await sql<MangaCharacterSheetRow[]>`
    UPDATE manga_character_sheets
    SET character_name = ${input.characterName !== undefined ? input.characterName.trim() : existing.character_name},
        appearance_prompt = ${input.appearancePrompt !== undefined ? input.appearancePrompt.trim() : existing.appearance_prompt},
        outfit_prompt = ${input.outfitPrompt !== undefined ? input.outfitPrompt.trim() : existing.outfit_prompt},
        reference_image_url = ${input.referenceImageUrl !== undefined ? input.referenceImageUrl.trim() : existing.reference_image_url},
        seed = ${input.seed !== undefined ? input.seed : existing.seed},
        generation_status = ${input.referenceImageUrl !== undefined ? "idle" : (existing.generation_status || "idle")},
        error_message = ${input.referenceImageUrl !== undefined ? "" : (existing.error_message || "")},
        updated_at = NOW()
    WHERE id = ${input.id} AND novel_slug = ${input.novelSlug}
    RETURNING id, novel_slug, entity_id, character_name, appearance_prompt,
              outfit_prompt, reference_image_url, seed, generation_status, error_message, updated_at
  `;
  return rows[0] ? mapCharacterRow(rows[0]) : null;
}

export async function getMangaCharacterSheetByIdDb(
  id: number
): Promise<MangaCharacterSheet | null> {
  if (!isDatabaseConfigured()) return null;
  await ensureSchema();
  const sql = getSql();
  const rows = await sql<MangaCharacterSheetRow[]>`
    SELECT id, novel_slug, entity_id, character_name, appearance_prompt,
           outfit_prompt, reference_image_url, seed, generation_status, error_message, updated_at
    FROM manga_character_sheets
    WHERE id = ${id}
    LIMIT 1
  `;
  return rows[0] ? mapCharacterRow(rows[0]) : null;
}

export async function enqueueMangaCharacterSheetDb(input: {
  id: number;
  novelSlug: string;
}): Promise<MangaCharacterSheet | null> {
  if (!isDatabaseConfigured()) {
    throw new Error("DATABASE_URL is not configured");
  }
  await ensureSchema();
  const sql = getSql();
  const rows = await sql<MangaCharacterSheetRow[]>`
    UPDATE manga_character_sheets
    SET generation_status = 'pending',
        error_message = '',
        updated_at = NOW()
    WHERE id = ${input.id} AND novel_slug = ${input.novelSlug}
    RETURNING id, novel_slug, entity_id, character_name, appearance_prompt,
              outfit_prompt, reference_image_url, seed, generation_status, error_message, updated_at
  `;
  return rows[0] ? mapCharacterRow(rows[0]) : null;
}

export async function enqueueAllMissingCharacterSheetsDb(
  novelSlug: string
): Promise<number> {
  if (!isDatabaseConfigured()) {
    throw new Error("DATABASE_URL is not configured");
  }
  await ensureSchema();
  const sql = getSql();
  const rows = await sql<{ id: number }[]>`
    UPDATE manga_character_sheets
    SET generation_status = 'pending',
        error_message = '',
        updated_at = NOW()
    WHERE novel_slug = ${novelSlug}
      AND COALESCE(TRIM(reference_image_url), '') = ''
      AND generation_status NOT IN ('pending', 'generating')
    RETURNING id
  `;
  return rows.length;
}

export async function claimPendingMangaCharacterSheetDb(novelSlug?: string): Promise<{
  sheet: MangaCharacterSheet;
  config: MangaConfig;
} | null> {
  if (!isDatabaseConfigured()) {
    throw new Error("DATABASE_URL is not configured");
  }
  await ensureSchema();
  const sql = getSql();

  const claimed = await sql.begin(async (tx) => {
    const candidateRows = novelSlug
      ? await tx<MangaCharacterSheetRow[]>`
          SELECT s.id, s.novel_slug, s.entity_id, s.character_name, s.appearance_prompt,
                 s.outfit_prompt, s.reference_image_url, s.seed, s.generation_status, s.error_message, s.updated_at
          FROM manga_character_sheets s
          WHERE s.generation_status = 'pending'
            AND s.novel_slug = ${novelSlug}
          ORDER BY s.id ASC
          LIMIT 1
          FOR UPDATE OF s SKIP LOCKED
        `
      : await tx<MangaCharacterSheetRow[]>`
          SELECT s.id, s.novel_slug, s.entity_id, s.character_name, s.appearance_prompt,
                 s.outfit_prompt, s.reference_image_url, s.seed, s.generation_status, s.error_message, s.updated_at
          FROM manga_character_sheets s
          JOIN manga_configs c ON c.novel_slug = s.novel_slug
          WHERE s.generation_status = 'pending'
            AND c.image_provider = 'comfyui-worker'
          ORDER BY s.id ASC
          LIMIT 1
          FOR UPDATE OF s SKIP LOCKED
        `;

    const row = candidateRows[0];
    if (!row) return null;

    const updated = await tx<MangaCharacterSheetRow[]>`
      UPDATE manga_character_sheets
      SET generation_status = 'generating',
          error_message = '',
          updated_at = NOW()
      WHERE id = ${row.id}
      RETURNING id, novel_slug, entity_id, character_name, appearance_prompt,
                outfit_prompt, reference_image_url, seed, generation_status, error_message, updated_at
    `;
    return mapCharacterRow(updated[0]);
  });

  if (!claimed) return null;
  const config =
    (await getMangaConfigDb(claimed.novelSlug)) ??
    buildDefaultMangaConfig(claimed.novelSlug);
  return { sheet: claimed, config };
}

export async function failMangaCharacterSheetDb(
  id: number,
  errorMessage: string
): Promise<void> {
  if (!isDatabaseConfigured()) return;
  await ensureSchema();
  const sql = getSql();
  await sql`
    UPDATE manga_character_sheets
    SET generation_status = 'failed',
        error_message = ${errorMessage.slice(0, 400)},
        updated_at = NOW()
    WHERE id = ${id}
  `;
}

export async function deleteMangaCharacterSheetDb(
  id: number,
  novelSlug: string
): Promise<boolean> {
  if (!isDatabaseConfigured()) {
    throw new Error("DATABASE_URL is not configured");
  }
  await ensureSchema();
  const sql = getSql();
  const rows = await sql<{ id: number }[]>`
    DELETE FROM manga_character_sheets
    WHERE id = ${id} AND novel_slug = ${novelSlug}
    RETURNING id
  `;
  return rows.length > 0;
}

export async function listMangaEpisodesDb(
  novelSlug: string
): Promise<MangaEpisode[]> {
  if (!isDatabaseConfigured()) return [];
  await ensureSchema();
  const sql = getSql();
  const rows = await sql<MangaEpisodeRow[]>`
    SELECT id, novel_slug, episode_number, source_chapter_from, source_chapter_to,
           title, status, storyboard_json, publish_at, created_at, updated_at
    FROM manga_episodes
    WHERE novel_slug = ${novelSlug}
    ORDER BY episode_number ASC
  `;
  return rows.map(mapEpisodeRow);
}

export async function loadMangaWorkspaceDataDb(novelSlug: string) {
  const [config, characterSheets, episodes] = await Promise.all([
    getMangaConfigDb(novelSlug),
    listMangaCharacterSheetsDb(novelSlug),
    listMangaEpisodesDb(novelSlug),
  ]);
  return {
    config: config ?? buildDefaultMangaConfig(novelSlug),
    characterSheets,
    episodes,
  };
}

interface MangaPanelRow {
  id: number;
  episode_id: number;
  panel_order: number;
  layout_type: string;
  camera_angle: string;
  aspect_ratio: string;
  story_beat?: string;
  transition_type?: string;
  scene_location?: string;
  visual_prompt: string;
  character_ids: unknown;
  image_url: string;
  storage_provider: string;
  image_status: string;
  error_message: string;
  bubbles_json: unknown;
  updated_at: Date | string;
}

function mapPanelRow(row: MangaPanelRow): MangaPanel {
  return {
    id: Number(row.id),
    episodeId: Number(row.episode_id),
    panelOrder: Number(row.panel_order),
    layoutType: (row.layout_type || "half") as MangaPanelLayoutType,
    cameraAngle: (row.camera_angle || "medium") as MangaCameraAngle,
    aspectRatio: row.aspect_ratio || "3:4",
    storyBeat: row.story_beat || "",
    transitionType: (row.transition_type || "action-to-action") as MangaPanelTransitionType,
    sceneLocation: row.scene_location || "",
    visualPrompt: row.visual_prompt || "",
    characterIds: Array.isArray(row.character_ids)
      ? row.character_ids.map((x) => String(x))
      : [],
    imageUrl: row.image_url || "",
    storageProvider: (row.storage_provider === "vercel-blob" ||
      row.storage_provider === "cloudflare-r2"
      ? row.storage_provider
      : "") as MediaStorageBackend | "",
    imageStatus: (row.image_status || "pending") as MangaPanelImageStatus,
    errorMessage: row.error_message || "",
    bubblesJson: Array.isArray(row.bubbles_json)
      ? (row.bubbles_json as MangaBubble[])
      : [],
    updatedAt: toIso(row.updated_at),
  };
}

export async function getMangaEpisodeWithPanelsDb(
  episodeId: number,
  novelSlug: string
): Promise<{ episode: MangaEpisode; panels: MangaPanel[] } | null> {
  if (!isDatabaseConfigured()) return null;
  await ensureSchema();
  const sql = getSql();
  const epRows = await sql<MangaEpisodeRow[]>`
    SELECT id, novel_slug, episode_number, source_chapter_from, source_chapter_to,
           title, status, storyboard_json, publish_at, created_at, updated_at
    FROM manga_episodes
    WHERE id = ${episodeId} AND novel_slug = ${novelSlug}
    LIMIT 1
  `;
  const ep = epRows[0];
  if (!ep) return null;

  const panelRows = await sql<MangaPanelRow[]>`
    SELECT id, episode_id, panel_order, layout_type, camera_angle, aspect_ratio,
           story_beat, transition_type, scene_location, visual_prompt, character_ids, image_url, storage_provider,
           image_status, error_message, bubbles_json, updated_at
    FROM manga_panels
    WHERE episode_id = ${episodeId}
    ORDER BY panel_order ASC, id ASC
  `;

  return {
    episode: mapEpisodeRow(ep),
    panels: panelRows.map(mapPanelRow),
  };
}

export async function createMangaEpisodeWithPanelsDb(input: {
  novelSlug: string;
  sourceChapterFrom: number;
  sourceChapterTo: number;
  title: string;
  status?: MangaEpisodeStatus;
  panels: StoryboardPanelDraft[];
  episodeNumber?: number;
}): Promise<{ episode: MangaEpisode; panels: MangaPanel[] }> {
  if (!isDatabaseConfigured()) {
    throw new Error("DATABASE_URL is not configured");
  }
  await ensureSchema();
  const sql = getSql();

  return await sql.begin(async (tx) => {
    let episodeNumber = input.episodeNumber;
    if (!episodeNumber || episodeNumber <= 0) {
      const [{ maxEp }] = await tx<[{ maxEp: number | null }]>`
        SELECT COALESCE(MAX(episode_number), 0)::int AS "maxEp"
        FROM manga_episodes
        WHERE novel_slug = ${input.novelSlug}
      `;
      episodeNumber = (maxEp ?? 0) + 1;
    }

    const epRows = await tx<MangaEpisodeRow[]>`
      INSERT INTO manga_episodes (
        novel_slug, episode_number, source_chapter_from, source_chapter_to,
        title, status, storyboard_json, created_at, updated_at
      )
      VALUES (
        ${input.novelSlug},
        ${episodeNumber},
        ${input.sourceChapterFrom},
        ${input.sourceChapterTo},
        ${input.title.trim() || `Tập ${episodeNumber}`},
        ${input.status ?? "storyboard_draft"},
        ${JSON.stringify(input.panels)}::jsonb,
        NOW(),
        NOW()
      )
      RETURNING id, novel_slug, episode_number, source_chapter_from, source_chapter_to,
                title, status, storyboard_json, publish_at, created_at, updated_at
    `;
    const episode = mapEpisodeRow(epRows[0]);

    const insertedPanels: MangaPanel[] = [];
    for (let i = 0; i < input.panels.length; i++) {
      const p = input.panels[i];
      const pRows = await tx<MangaPanelRow[]>`
        INSERT INTO manga_panels (
          episode_id, panel_order, layout_type, camera_angle, aspect_ratio,
          story_beat, transition_type, scene_location, visual_prompt, character_ids, bubbles_json, image_status, updated_at
        )
        VALUES (
          ${episode.id},
          ${i + 1},
          ${p.layoutType},
          ${p.cameraAngle},
          ${p.aspectRatio},
          ${p.storyBeat ?? ""},
          ${p.transitionType ?? "action-to-action"},
          ${p.sceneLocation ?? ""},
          ${p.visualPrompt},
          ${JSON.stringify(p.characterIds)}::jsonb,
          ${JSON.stringify(p.bubblesJson)}::jsonb,
          'pending',
          NOW()
        )
        RETURNING id, episode_id, panel_order, layout_type, camera_angle, aspect_ratio,
                  story_beat, transition_type, scene_location, visual_prompt, character_ids, image_url, storage_provider,
                  image_status, error_message, bubbles_json, updated_at
      `;
      insertedPanels.push(mapPanelRow(pRows[0]));
    }

    return { episode, panels: insertedPanels };
  });
}

export async function saveMangaStoryboardDb(input: {
  episodeId: number;
  novelSlug: string;
  title?: string;
  status?: MangaEpisodeStatus;
  panels: Array<{
    id?: number;
    layoutType: MangaPanelLayoutType;
    cameraAngle: MangaCameraAngle;
    aspectRatio: string;
    storyBeat?: string;
    transitionType?: MangaPanelTransitionType;
    sceneLocation?: string;
    visualPrompt: string;
    characterIds: string[];
    bubblesJson: MangaBubble[];
    imageUrl?: string;
    storageProvider?: MediaStorageBackend | "";
    imageStatus?: MangaPanelImageStatus;
  }>;
}): Promise<{ episode: MangaEpisode; panels: MangaPanel[] } | null> {
  if (!isDatabaseConfigured()) {
    throw new Error("DATABASE_URL is not configured");
  }
  await ensureSchema();
  const sql = getSql();

  return await sql.begin(async (tx) => {
    const epRows = await tx<MangaEpisodeRow[]>`
      SELECT id, novel_slug, episode_number, source_chapter_from, source_chapter_to,
             title, status, storyboard_json, publish_at, created_at, updated_at
      FROM manga_episodes
      WHERE id = ${input.episodeId} AND novel_slug = ${input.novelSlug}
      LIMIT 1
    `;
    const existingEp = epRows[0];
    if (!existingEp) return null;

    const updatedEpRows = await tx<MangaEpisodeRow[]>`
      UPDATE manga_episodes
      SET title = ${input.title !== undefined ? input.title.trim() || existingEp.title : existingEp.title},
          status = ${input.status ?? existingEp.status},
          updated_at = NOW()
      WHERE id = ${input.episodeId} AND novel_slug = ${input.novelSlug}
      RETURNING id, novel_slug, episode_number, source_chapter_from, source_chapter_to,
                title, status, storyboard_json, publish_at, created_at, updated_at
    `;

    // Replace panels atomically while preserving existing image_url/status if id matches
    const keepIds = input.panels
      .map((p) => p.id)
      .filter((id): id is number => Number.isInteger(id) && (id ?? 0) > 0);

    if (keepIds.length > 0) {
      await tx`
        DELETE FROM manga_panels
        WHERE episode_id = ${input.episodeId}
          AND id <> ALL(${keepIds})
      `;
    } else {
      await tx`
        DELETE FROM manga_panels
        WHERE episode_id = ${input.episodeId}
      `;
    }

    const resultPanels: MangaPanel[] = [];
    for (let i = 0; i < input.panels.length; i++) {
      const p = input.panels[i];
      const order = i + 1;
      if (p.id && p.id > 0) {
        const updated = await tx<MangaPanelRow[]>`
          UPDATE manga_panels
          SET panel_order = ${order},
              layout_type = ${p.layoutType},
              camera_angle = ${p.cameraAngle},
              aspect_ratio = ${p.aspectRatio},
              story_beat = ${p.storyBeat ?? ""},
              transition_type = ${p.transitionType ?? "action-to-action"},
              scene_location = ${p.sceneLocation ?? ""},
              visual_prompt = ${p.visualPrompt},
              character_ids = ${JSON.stringify(p.characterIds)}::jsonb,
              bubbles_json = ${JSON.stringify(p.bubblesJson)}::jsonb,
              updated_at = NOW()
          WHERE id = ${p.id} AND episode_id = ${input.episodeId}
          RETURNING id, episode_id, panel_order, layout_type, camera_angle, aspect_ratio,
                    story_beat, transition_type, scene_location, visual_prompt, character_ids, image_url, storage_provider,
                    image_status, error_message, bubbles_json, updated_at
        `;
        if (updated[0]) {
          resultPanels.push(mapPanelRow(updated[0]));
          continue;
        }
      }

      const inserted = await tx<MangaPanelRow[]>`
        INSERT INTO manga_panels (
          episode_id, panel_order, layout_type, camera_angle, aspect_ratio,
          story_beat, transition_type, scene_location, visual_prompt, character_ids, bubbles_json, image_url, storage_provider,
          image_status, updated_at
        )
        VALUES (
          ${input.episodeId},
          ${order},
          ${p.layoutType},
          ${p.cameraAngle},
          ${p.aspectRatio},
          ${p.storyBeat ?? ""},
          ${p.transitionType ?? "action-to-action"},
          ${p.sceneLocation ?? ""},
          ${p.visualPrompt},
          ${JSON.stringify(p.characterIds)}::jsonb,
          ${JSON.stringify(p.bubblesJson)}::jsonb,
          ${p.imageUrl ?? ""},
          ${p.storageProvider ?? ""},
          ${p.imageStatus ?? "pending"},
          NOW()
        )
        RETURNING id, episode_id, panel_order, layout_type, camera_angle, aspect_ratio,
                  story_beat, transition_type, scene_location, visual_prompt, character_ids, image_url, storage_provider,
                  image_status, error_message, bubbles_json, updated_at
      `;
      resultPanels.push(mapPanelRow(inserted[0]));
    }

    return {
      episode: mapEpisodeRow(updatedEpRows[0]),
      panels: resultPanels,
    };
  });
}

export async function deleteMangaEpisodeDb(
  episodeId: number,
  novelSlug: string
): Promise<boolean> {
  if (!isDatabaseConfigured()) {
    throw new Error("DATABASE_URL is not configured");
  }
  await ensureSchema();
  const sql = getSql();
  const rows = await sql<{ id: number }[]>`
    DELETE FROM manga_episodes
    WHERE id = ${episodeId} AND novel_slug = ${novelSlug}
    RETURNING id
  `;
  return rows.length > 0;
}

export async function updateMangaPanelImageResultDb(input: {
  panelId: number;
  episodeId: number;
  imageUrl?: string;
  storageProvider?: MediaStorageBackend | "";
  imageStatus: MangaPanelImageStatus;
  errorMessage?: string;
}): Promise<MangaPanel | null> {
  if (!isDatabaseConfigured()) {
    throw new Error("DATABASE_URL is not configured");
  }
  await ensureSchema();
  const sql = getSql();
  const rows = await sql<MangaPanelRow[]>`
    UPDATE manga_panels
    SET image_url = COALESCE(${input.imageUrl !== undefined ? input.imageUrl : null}, image_url),
        storage_provider = COALESCE(${input.storageProvider !== undefined ? input.storageProvider : null}, storage_provider),
        image_status = ${input.imageStatus},
        error_message = ${input.errorMessage ?? ""},
        updated_at = NOW()
    WHERE id = ${input.panelId} AND episode_id = ${input.episodeId}
    RETURNING id, episode_id, panel_order, layout_type, camera_angle, aspect_ratio,
              visual_prompt, character_ids, image_url, storage_provider,
              image_status, error_message, bubbles_json, updated_at
  `;
  return rows[0] ? mapPanelRow(rows[0]) : null;
}

export async function updateMangaEpisodeStatusDb(input: {
  episodeId: number;
  novelSlug: string;
  status: MangaEpisodeStatus;
  publishAt?: string | null;
}): Promise<MangaEpisode | null> {
  if (!isDatabaseConfigured()) {
    throw new Error("DATABASE_URL is not configured");
  }
  await ensureSchema();
  const sql = getSql();
  const rows = await sql<MangaEpisodeRow[]>`
    UPDATE manga_episodes
    SET status = ${input.status},
        publish_at = ${input.publishAt !== undefined ? input.publishAt : null},
        updated_at = NOW()
    WHERE id = ${input.episodeId} AND novel_slug = ${input.novelSlug}
    RETURNING id, novel_slug, episode_number, source_chapter_from, source_chapter_to,
              title, status, storyboard_json, publish_at, created_at, updated_at
  `;
  return rows[0] ? mapEpisodeRow(rows[0]) : null;
}

export async function listPublishedMangaEpisodesDb(
  novelSlug: string
): Promise<MangaEpisode[]> {
  const all = await listMangaEpisodesDb(novelSlug);
  return getVisibleMangaEpisodes(all);
}

export async function getPublishedMangaEpisodeWithPanelsDb(
  novelSlug: string,
  episodeNumber: number
): Promise<{
  episode: MangaEpisode;
  panels: MangaPanel[];
  config: MangaConfig;
  visibleEpisodes: MangaEpisode[];
} | null> {
  if (!isDatabaseConfigured()) return null;
  await ensureSchema();
  const sql = getSql();

  const [epRows, configRaw, allEpisodes] = await Promise.all([
    sql<MangaEpisodeRow[]>`
      SELECT id, novel_slug, episode_number, source_chapter_from, source_chapter_to,
             title, status, storyboard_json, publish_at, created_at, updated_at
      FROM manga_episodes
      WHERE novel_slug = ${novelSlug} AND episode_number = ${episodeNumber}
      LIMIT 1
    `,
    getMangaConfigDb(novelSlug),
    listMangaEpisodesDb(novelSlug),
  ]);

  const epRow = epRows[0];
  if (!epRow) return null;
  const episode = mapEpisodeRow(epRow);
  if (!isMangaEpisodeVisible(episode)) return null;

  const panelRows = await sql<MangaPanelRow[]>`
    SELECT id, episode_id, panel_order, layout_type, camera_angle, aspect_ratio,
           story_beat, transition_type, scene_location, visual_prompt, character_ids, image_url, storage_provider,
           image_status, error_message, bubbles_json, updated_at
    FROM manga_panels
    WHERE episode_id = ${episode.id}
    ORDER BY panel_order ASC, id ASC
  `;

  return {
    episode,
    panels: panelRows.map(mapPanelRow),
    config: configRaw ?? buildDefaultMangaConfig(novelSlug),
    visibleEpisodes: getVisibleMangaEpisodes(allEpisodes),
  };
}

export async function claimPendingMangaPanelDb(novelSlug?: string): Promise<{
  panel: MangaPanel;
  episode: MangaEpisode;
  config: MangaConfig;
  characterSheets: MangaCharacterSheet[];
} | null> {
  if (!isDatabaseConfigured()) {
    throw new Error("DATABASE_URL is not configured");
  }
  await ensureSchema();
  const sql = getSql();

  const claimed = await sql.begin(async (tx) => {
    const candidateRows = novelSlug
      ? await tx<MangaPanelRow[]>`
          SELECT p.id, p.episode_id, p.panel_order, p.layout_type, p.camera_angle, p.aspect_ratio,
                 p.story_beat, p.visual_prompt, p.character_ids, p.image_url, p.storage_provider,
                 p.image_status, p.error_message, p.bubbles_json, p.updated_at
          FROM manga_panels p
          JOIN manga_episodes e ON e.id = p.episode_id
          WHERE p.image_status = 'pending'
            AND e.status = 'generating'
            AND COALESCE(TRIM(p.visual_prompt), '') <> ''
            AND e.novel_slug = ${novelSlug}
          ORDER BY e.episode_number ASC, p.panel_order ASC
          LIMIT 1
          FOR UPDATE OF p SKIP LOCKED
        `
      : await tx<MangaPanelRow[]>`
          SELECT p.id, p.episode_id, p.panel_order, p.layout_type, p.camera_angle, p.aspect_ratio,
                 p.story_beat, p.visual_prompt, p.character_ids, p.image_url, p.storage_provider,
                 p.image_status, p.error_message, p.bubbles_json, p.updated_at
          FROM manga_panels p
          JOIN manga_episodes e ON e.id = p.episode_id
          JOIN manga_configs c ON c.novel_slug = e.novel_slug
          WHERE p.image_status = 'pending'
            AND e.status = 'generating'
            AND COALESCE(TRIM(p.visual_prompt), '') <> ''
            AND c.image_provider = 'comfyui-worker'
          ORDER BY e.episode_number ASC, p.panel_order ASC
          LIMIT 1
          FOR UPDATE OF p SKIP LOCKED
        `;

    const row = candidateRows[0];
    if (!row) return null;

    const updatedRows = await tx<MangaPanelRow[]>`
      UPDATE manga_panels
      SET image_status = 'generating',
          error_message = '',
          updated_at = NOW()
      WHERE id = ${row.id}
      RETURNING id, episode_id, panel_order, layout_type, camera_angle, aspect_ratio,
                visual_prompt, character_ids, image_url, storage_provider,
                image_status, error_message, bubbles_json, updated_at
    `;

    const epRows = await tx<MangaEpisodeRow[]>`
      UPDATE manga_episodes
      SET status = 'generating',
          updated_at = NOW()
      WHERE id = ${row.episode_id}
      RETURNING id, novel_slug, episode_number, source_chapter_from, source_chapter_to,
                title, status, storyboard_json, publish_at, created_at, updated_at
    `;

    return {
      panel: mapPanelRow(updatedRows[0]),
      episode: mapEpisodeRow(epRows[0]),
    };
  });

  if (!claimed) return null;

  const [configRaw, characterSheets] = await Promise.all([
    getMangaConfigDb(claimed.episode.novelSlug),
    listMangaCharacterSheetsDb(claimed.episode.novelSlug),
  ]);

  return {
    panel: claimed.panel,
    episode: claimed.episode,
    config: configRaw ?? buildDefaultMangaConfig(claimed.episode.novelSlug),
    characterSheets,
  };
}

export async function getMangaPanelWithEpisodeDb(panelId: number): Promise<{
  panel: MangaPanel;
  episode: MangaEpisode;
  config: MangaConfig;
} | null> {
  if (!isDatabaseConfigured()) return null;
  await ensureSchema();
  const sql = getSql();
  const panelRows = await sql<MangaPanelRow[]>`
    SELECT id, episode_id, panel_order, layout_type, camera_angle, aspect_ratio,
           story_beat, transition_type, scene_location, visual_prompt, character_ids, image_url, storage_provider,
           image_status, error_message, bubbles_json, updated_at
    FROM manga_panels
    WHERE id = ${panelId}
    LIMIT 1
  `;
  const panelRow = panelRows[0];
  if (!panelRow) return null;

  const epRows = await sql<MangaEpisodeRow[]>`
    SELECT id, novel_slug, episode_number, source_chapter_from, source_chapter_to,
           title, status, storyboard_json, publish_at, created_at, updated_at
    FROM manga_episodes
    WHERE id = ${panelRow.episode_id}
    LIMIT 1
  `;
  if (!epRows[0]) return null;
  const episode = mapEpisodeRow(epRows[0]);
  const configRaw = await getMangaConfigDb(episode.novelSlug);

  return {
    panel: mapPanelRow(panelRow),
    episode,
    config: configRaw ?? buildDefaultMangaConfig(episode.novelSlug),
  };
}

export async function refreshMangaEpisodeGenerationStatusDb(
  episodeId: number,
  novelSlug: string
): Promise<MangaEpisode | null> {
  const data = await getMangaEpisodeWithPanelsDb(episodeId, novelSlug);
  if (!data) return null;

  const remainingPending = data.panels.filter(
    (p) => p.imageStatus === "pending" || p.imageStatus === "generating"
  ).length;
  const anyFailed = data.panels.some((p) => p.imageStatus === "failed");

  const nextStatus: MangaEpisodeStatus =
    remainingPending === 0 && !anyFailed
      ? "qa_review"
      : remainingPending === 0 && anyFailed
        ? "failed"
        : "generating";

  return updateMangaEpisodeStatusDb({
    episodeId,
    novelSlug,
    status: nextStatus,
  });
}

