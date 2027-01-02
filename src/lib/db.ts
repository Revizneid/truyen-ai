import postgres, { type Sql } from "postgres";
import { NOVELS } from "../data/novels.ts";
import { GENRE_OPTIONS } from "./novels.ts";

declare global {
  var __mocvanSql: Sql | undefined;
  var __mocvanSchemaReady: Promise<void> | undefined;
}

export function isDatabaseConfigured(): boolean {
  return Boolean(process.env.DATABASE_URL?.trim());
}

export function buildPostgresClientOptions(url: string) {
  return {
    max: 5,
    idle_timeout: 20,
    connect_timeout: 10,
    prepare: false,
    ssl:
      url.includes("localhost") || url.includes("127.0.0.1")
        ? (false as const)
        : ("require" as const),
  };
}

export function getSql(): Sql {
  const configuredUrl = process.env.DATABASE_URL?.trim();
  if (!configuredUrl) {
    throw new Error("DATABASE_URL is not configured");
  }
  const url = normalizePostgresUrl(configuredUrl);
  if (!globalThis.__mocvanSql) {
    globalThis.__mocvanSql = postgres(url, buildPostgresClientOptions(url));
  }
  return globalThis.__mocvanSql;
}

export async function ensureSchema(): Promise<void> {
  if (!isDatabaseConfigured()) return;
  if (!globalThis.__mocvanSchemaReady) {
    globalThis.__mocvanSchemaReady = initSchemaAndSeed().catch((err) => {
      globalThis.__mocvanSchemaReady = undefined;
      throw err;
    });
  }
  await globalThis.__mocvanSchemaReady;
}

async function initSchemaAndSeed(): Promise<void> {
  const sql = getSql();

  await sql`
    CREATE TABLE IF NOT EXISTS novels (
      slug TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      author TEXT NOT NULL,
      genre TEXT NOT NULL,
      status TEXT NOT NULL,
      year INTEGER NOT NULL,
      synopsis TEXT NOT NULL,
      monogram TEXT NOT NULL,
      accent_tone TEXT NOT NULL,
      tags JSONB NOT NULL DEFAULT '[]'::jsonb,
      views INTEGER NOT NULL DEFAULT 0,
      sort_order INTEGER NOT NULL DEFAULT 0,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;

  await sql`ALTER TABLE novels ADD COLUMN IF NOT EXISTS tags JSONB NOT NULL DEFAULT '[]'::jsonb`;
  await sql`ALTER TABLE novels ADD COLUMN IF NOT EXISTS views INTEGER NOT NULL DEFAULT 0`;

  await sql`
    CREATE TABLE IF NOT EXISTS chapters (
      novel_slug TEXT NOT NULL REFERENCES novels(slug) ON DELETE CASCADE,
      number INTEGER NOT NULL,
      title TEXT NOT NULL,
      content JSONB NOT NULL,
      updated_at TEXT NOT NULL,
      is_published BOOLEAN NOT NULL DEFAULT true,
      publish_at TEXT,
      views INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (novel_slug, number)
    )
  `;

  await sql`ALTER TABLE chapters ADD COLUMN IF NOT EXISTS is_published BOOLEAN NOT NULL DEFAULT true`;
  await sql`ALTER TABLE chapters ADD COLUMN IF NOT EXISTS publish_at TEXT`;
  await sql`ALTER TABLE chapters ADD COLUMN IF NOT EXISTS views INTEGER NOT NULL DEFAULT 0`;

  await sql`
    CREATE TABLE IF NOT EXISTS genres (
      name TEXT PRIMARY KEY,
      sort_order INTEGER NOT NULL DEFAULT 0
    )
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS chapter_revisions (
      id SERIAL PRIMARY KEY,
      novel_slug TEXT NOT NULL REFERENCES novels(slug) ON DELETE CASCADE,
      chapter_number INTEGER NOT NULL,
      title TEXT NOT NULL,
      content JSONB NOT NULL,
      saved_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS story_bibles (
      novel_slug TEXT PRIMARY KEY REFERENCES novels(slug) ON DELETE CASCADE,
      world_rules TEXT NOT NULL DEFAULT '',
      characters TEXT NOT NULL DEFAULT '',
      plot_outline TEXT NOT NULL DEFAULT '',
      style_guide TEXT NOT NULL DEFAULT '',
      current_arc TEXT NOT NULL DEFAULT '',
      target_words INTEGER NOT NULL DEFAULT 2500,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS chapter_summaries (
      novel_slug TEXT NOT NULL REFERENCES novels(slug) ON DELETE CASCADE,
      chapter_number INTEGER NOT NULL,
      summary TEXT NOT NULL,
      key_events TEXT NOT NULL DEFAULT '',
      character_states TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (novel_slug, chapter_number)
    )
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS factory_pipelines (
      novel_slug TEXT PRIMARY KEY REFERENCES novels(slug) ON DELETE CASCADE,
      enabled BOOLEAN NOT NULL DEFAULT false,
      provider TEXT NOT NULL DEFAULT 'zai-web',
      chat_url TEXT NOT NULL DEFAULT '',
      auto_publish BOOLEAN NOT NULL DEFAULT false,
      publish_interval_hours INTEGER NOT NULL DEFAULT 0,
      min_words INTEGER NOT NULL DEFAULT 1500,
      max_words INTEGER NOT NULL DEFAULT 4000,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS factory_jobs (
      id SERIAL PRIMARY KEY,
      novel_slug TEXT NOT NULL REFERENCES novels(slug) ON DELETE CASCADE,
      target_chapter INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      prompt_used TEXT NOT NULL DEFAULT '',
      qa_score INTEGER,
      qa_notes TEXT,
      attempts INTEGER NOT NULL DEFAULT 0,
      scheduled_publish_at TEXT,
      error_log TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      finished_at TIMESTAMPTZ
    )
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS admin_credentials (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      password_hash TEXT,
      password_salt TEXT,
      revision INTEGER NOT NULL DEFAULT 0,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;

  await sql.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(hashtext('mocvan-factory-sprint2-schema'))`;

    await tx`ALTER TABLE factory_jobs ADD COLUMN IF NOT EXISTS locked_at TIMESTAMPTZ`;
    await tx`ALTER TABLE factory_jobs ADD COLUMN IF NOT EXISTS lease_expires_at TIMESTAMPTZ`;
    await tx`ALTER TABLE factory_jobs ADD COLUMN IF NOT EXISTS worker_id TEXT`;
    await tx`ALTER TABLE factory_jobs ADD COLUMN IF NOT EXISTS runner TEXT NOT NULL DEFAULT 'local'`;
    await tx`ALTER TABLE factory_jobs ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`;
    await tx`ALTER TABLE factory_jobs ADD COLUMN IF NOT EXISTS chapter_number INTEGER`;
    await tx`ALTER TABLE factory_jobs ADD COLUMN IF NOT EXISTS last_error TEXT`;
    await tx`ALTER TABLE factory_jobs ADD COLUMN IF NOT EXISTS next_retry_at TIMESTAMPTZ`;

    await tx`ALTER TABLE factory_pipelines ADD COLUMN IF NOT EXISTS publish_time_local TEXT NOT NULL DEFAULT '20:00'`;
    await tx`ALTER TABLE factory_pipelines ADD COLUMN IF NOT EXISTS production_mode TEXT NOT NULL DEFAULT 'economy'`;
    await tx`ALTER TABLE factory_pipelines ADD COLUMN IF NOT EXISTS planned_chapters INTEGER NOT NULL DEFAULT 0`;
    await tx`ALTER TABLE factory_pipelines ADD COLUMN IF NOT EXISTS structure_template TEXT NOT NULL DEFAULT ''`;
    await tx`ALTER TABLE factory_pipelines ADD COLUMN IF NOT EXISTS enable_critic BOOLEAN NOT NULL DEFAULT false`;
    await tx`ALTER TABLE factory_pipelines ADD COLUMN IF NOT EXISTS enable_context_cache BOOLEAN NOT NULL DEFAULT false`;
    await tx`ALTER TABLE factory_pipelines ADD COLUMN IF NOT EXISTS lint_config JSONB NOT NULL DEFAULT '{}'::jsonb`;
    await tx`ALTER TABLE factory_pipelines ADD COLUMN IF NOT EXISTS recent_chapters_mode TEXT NOT NULL DEFAULT 'auto'`;
    await tx`ALTER TABLE story_bibles ADD COLUMN IF NOT EXISTS lore_glossary TEXT NOT NULL DEFAULT ''`;
    await tx`ALTER TABLE story_bibles ADD COLUMN IF NOT EXISTS structured_entities JSONB NOT NULL DEFAULT '[]'::jsonb`;
    await tx`ALTER TABLE story_bibles ADD COLUMN IF NOT EXISTS pronoun_matrix JSONB NOT NULL DEFAULT '[]'::jsonb`;
    await tx`ALTER TABLE story_bibles ADD COLUMN IF NOT EXISTS continuity_ledger JSONB NOT NULL DEFAULT '[]'::jsonb`;
    await tx`ALTER TABLE story_bibles ADD COLUMN IF NOT EXISTS style_pack JSONB NOT NULL DEFAULT '{}'::jsonb`;
    await tx`ALTER TABLE factory_pipelines ALTER COLUMN auto_publish SET DEFAULT false`;
    await tx`ALTER TABLE chapters ADD COLUMN IF NOT EXISTS source TEXT`;
    await tx`ALTER TABLE factory_jobs ADD COLUMN IF NOT EXISTS stage TEXT NOT NULL DEFAULT 'queued'`;
    await tx`ALTER TABLE factory_jobs ADD COLUMN IF NOT EXISTS stage_payload JSONB NOT NULL DEFAULT '{}'::jsonb`;
    await tx`ALTER TABLE factory_jobs ADD COLUMN IF NOT EXISTS prompt_version TEXT NOT NULL DEFAULT 'v1'`;

    await tx`
      UPDATE factory_jobs
      SET chapter_number = target_chapter
      WHERE chapter_number IS NULL
    `;

    await tx`
      CREATE TABLE IF NOT EXISTS factory_job_drafts (
        job_id INTEGER PRIMARY KEY REFERENCES factory_jobs(id) ON DELETE CASCADE,
        title TEXT NOT NULL DEFAULT '',
        content JSONB NOT NULL DEFAULT '[]'::jsonb,
        summary TEXT NOT NULL DEFAULT '',
        qa_json JSONB NOT NULL DEFAULT '{}'::jsonb,
        initial_title TEXT,
        initial_content JSONB,
        prompt_version TEXT NOT NULL DEFAULT 'v1',
        human_decision TEXT,
        decision_reasons JSONB NOT NULL DEFAULT '[]'::jsonb,
        edit_ratio REAL,
        polish_count INTEGER NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `;

    await tx`ALTER TABLE factory_job_drafts ADD COLUMN IF NOT EXISTS initial_title TEXT`;
    await tx`ALTER TABLE factory_job_drafts ADD COLUMN IF NOT EXISTS initial_content JSONB`;
    await tx`ALTER TABLE factory_job_drafts ADD COLUMN IF NOT EXISTS prompt_version TEXT NOT NULL DEFAULT 'v1'`;
    await tx`ALTER TABLE factory_job_drafts ADD COLUMN IF NOT EXISTS human_decision TEXT`;
    await tx`ALTER TABLE factory_job_drafts ADD COLUMN IF NOT EXISTS decision_reasons JSONB NOT NULL DEFAULT '[]'::jsonb`;
    await tx`ALTER TABLE factory_job_drafts ADD COLUMN IF NOT EXISTS edit_ratio REAL`;
    await tx`ALTER TABLE factory_job_drafts ADD COLUMN IF NOT EXISTS polish_count INTEGER NOT NULL DEFAULT 0`;

    await tx`
      CREATE TABLE IF NOT EXISTS studio_eval_runs (
        id SERIAL PRIMARY KEY,
        novel_slug TEXT NOT NULL,
        target_chapter INTEGER NOT NULL,
        prompt_version TEXT NOT NULL,
        mode TEXT NOT NULL DEFAULT 'dry-run',
        model TEXT NOT NULL DEFAULT 'dry-run',
        prompt_tokens INTEGER NOT NULL DEFAULT 0,
        output_tokens INTEGER NOT NULL DEFAULT 0,
        llm_calls INTEGER NOT NULL DEFAULT 0,
        linter_score INTEGER,
        critic_score INTEGER,
        linter_issues_count INTEGER NOT NULL DEFAULT 0,
        output_preview JSONB NOT NULL DEFAULT '[]'::jsonb,
        prompt_preview_chars INTEGER NOT NULL DEFAULT 0,
        notes TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `;

    await tx`
      CREATE INDEX IF NOT EXISTS studio_eval_runs_case_idx
      ON studio_eval_runs(novel_slug, target_chapter, created_at DESC)
    `;

    await tx`
      CREATE TABLE IF NOT EXISTS story_audit_runs (
        id SERIAL PRIMARY KEY,
        novel_slug TEXT NOT NULL REFERENCES novels(slug) ON DELETE CASCADE,
        scope_label TEXT NOT NULL,
        start_chapter INTEGER NOT NULL,
        end_chapter INTEGER NOT NULL,
        mode TEXT NOT NULL DEFAULT 'static',
        lens TEXT NOT NULL DEFAULT 'full_editor',
        model TEXT NOT NULL DEFAULT 'rule-engine',
        prompt_tokens INTEGER NOT NULL DEFAULT 0,
        output_tokens INTEGER NOT NULL DEFAULT 0,
        summary TEXT NOT NULL DEFAULT '',
        overall_score INTEGER,
        editorial_json JSONB,
        issues_json JSONB NOT NULL DEFAULT '[]'::jsonb,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `;

    await tx`ALTER TABLE story_audit_runs ADD COLUMN IF NOT EXISTS lens TEXT NOT NULL DEFAULT 'full_editor'`;
    await tx`ALTER TABLE story_audit_runs ADD COLUMN IF NOT EXISTS editorial_json JSONB`;

    await tx`
      CREATE INDEX IF NOT EXISTS story_audit_runs_novel_idx
      ON story_audit_runs(novel_slug, created_at DESC)
    `;

    await tx`
      CREATE INDEX IF NOT EXISTS factory_jobs_status_retry_idx
      ON factory_jobs(status, next_retry_at)
    `;

    const [{ violations }] = await tx<{ violations: number }[]>`
      SELECT COUNT(*)::int AS violations
      FROM (
        SELECT novel_slug, target_chapter
        FROM factory_jobs
        WHERE status IN ('pending', 'running', 'qa_review', 'completed')
        GROUP BY novel_slug, target_chapter
        HAVING COUNT(*) > 1
      ) duplicates
    `;

    if (Number(violations) === 0) {
      await tx`
        CREATE UNIQUE INDEX IF NOT EXISTS factory_jobs_active_chapter_unique
        ON factory_jobs(novel_slug, target_chapter)
        WHERE status IN ('pending', 'running', 'qa_review', 'completed')
      `;
    } else {
      console.warn("Factory migration: skipped partial UNIQUE index because duplicate active jobs exist.");
    }

    await tx`
      CREATE INDEX IF NOT EXISTS factory_jobs_claim_idx
      ON factory_jobs(status, runner, next_retry_at, created_at, target_chapter)
    `;

    await tx`
      CREATE TABLE IF NOT EXISTS ai_api_keys (
        id SERIAL PRIMARY KEY,
        provider TEXT NOT NULL DEFAULT 'gemini',
        label TEXT NOT NULL,
        account_hint TEXT NOT NULL DEFAULT '',
        encrypted_key TEXT NOT NULL,
        iv TEXT NOT NULL,
        auth_tag TEXT NOT NULL,
        key_fingerprint TEXT NOT NULL UNIQUE,
        key_preview TEXT NOT NULL,
        tier TEXT NOT NULL DEFAULT 'free',
        priority INTEGER NOT NULL DEFAULT 100,
        enabled BOOLEAN NOT NULL DEFAULT true,
        status TEXT NOT NULL DEFAULT 'active',
        cooldown_until TIMESTAMPTZ,
        exhausted_models JSONB NOT NULL DEFAULT '{}'::jsonb,
        requests_today INTEGER NOT NULL DEFAULT 0,
        tokens_today INTEGER NOT NULL DEFAULT 0,
        usage_date_pt TEXT NOT NULL DEFAULT '',
        consecutive_errors INTEGER NOT NULL DEFAULT 0,
        last_error TEXT,
        last_used_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `;

    await tx`
      CREATE INDEX IF NOT EXISTS ai_api_keys_pool_idx
      ON ai_api_keys(provider, enabled, status, priority, requests_today)
    `;

    await tx`
      CREATE TABLE IF NOT EXISTS ai_usage_logs (
        id BIGSERIAL PRIMARY KEY,
        key_id INTEGER REFERENCES ai_api_keys(id) ON DELETE SET NULL,
        key_label TEXT NOT NULL,
        provider TEXT NOT NULL,
        model TEXT NOT NULL,
        task_type TEXT NOT NULL,
        novel_slug TEXT,
        job_id INTEGER,
        status_code INTEGER NOT NULL,
        prompt_tokens INTEGER NOT NULL DEFAULT 0,
        output_tokens INTEGER NOT NULL DEFAULT 0,
        duration_ms INTEGER NOT NULL DEFAULT 0,
        error_message TEXT,
        prompt_version TEXT NOT NULL DEFAULT 'v1',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `;

    await tx`ALTER TABLE ai_usage_logs ADD COLUMN IF NOT EXISTS prompt_version TEXT NOT NULL DEFAULT 'v1'`;

    await tx`
      CREATE INDEX IF NOT EXISTS ai_usage_logs_created_idx
      ON ai_usage_logs(created_at DESC)
    `;

    await tx`
      CREATE INDEX IF NOT EXISTS ai_usage_logs_novel_created_idx
      ON ai_usage_logs(novel_slug, created_at DESC)
    `;

    await tx`
      CREATE TABLE IF NOT EXISTS story_arcs (
        id SERIAL PRIMARY KEY,
        novel_slug TEXT NOT NULL REFERENCES novels(slug) ON DELETE CASCADE,
        arc_index INTEGER NOT NULL,
        title TEXT NOT NULL,
        start_chapter INTEGER NOT NULL DEFAULT 1,
        end_chapter INTEGER NOT NULL DEFAULT 10,
        goal TEXT NOT NULL DEFAULT '',
        key_conflicts TEXT NOT NULL DEFAULT '',
        resolution_target TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'planned',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (novel_slug, arc_index)
      )
    `;

    await tx`
      CREATE INDEX IF NOT EXISTS story_arcs_novel_idx
      ON story_arcs(novel_slug, arc_index)
    `;

    await tx`
      CREATE TABLE IF NOT EXISTS chapter_blueprints (
        id SERIAL PRIMARY KEY,
        novel_slug TEXT NOT NULL REFERENCES novels(slug) ON DELETE CASCADE,
        chapter_number INTEGER NOT NULL,
        arc_id INTEGER REFERENCES story_arcs(id) ON DELETE SET NULL,
        working_title TEXT NOT NULL DEFAULT '',
        scene_beats JSONB NOT NULL DEFAULT '[]'::jsonb,
        must_include_hooks TEXT NOT NULL DEFAULT '',
        continuity_notes TEXT NOT NULL DEFAULT '',
        pinned_context_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
        excluded_context_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
        writing_mode TEXT NOT NULL DEFAULT 'standard',
        status TEXT NOT NULL DEFAULT 'planned',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (novel_slug, chapter_number)
      )
    `;

    await tx`ALTER TABLE chapter_blueprints ADD COLUMN IF NOT EXISTS pinned_context_ids JSONB NOT NULL DEFAULT '[]'::jsonb`;
    await tx`ALTER TABLE chapter_blueprints ADD COLUMN IF NOT EXISTS excluded_context_ids JSONB NOT NULL DEFAULT '[]'::jsonb`;
    await tx`ALTER TABLE chapter_blueprints ADD COLUMN IF NOT EXISTS writing_mode TEXT NOT NULL DEFAULT 'standard'`;

    await tx`
      CREATE INDEX IF NOT EXISTS chapter_blueprints_novel_idx
      ON chapter_blueprints(novel_slug, chapter_number)
    `;

    await tx`
      CREATE TABLE IF NOT EXISTS reference_works (
        id SERIAL PRIMARY KEY,
        title TEXT NOT NULL,
        author_or_source TEXT NOT NULL DEFAULT '',
        source_type TEXT NOT NULL DEFAULT 'manual',
        source_url TEXT NOT NULL DEFAULT '',
        genre TEXT NOT NULL DEFAULT '',
        tags JSONB NOT NULL DEFAULT '[]'::jsonb,
        summary_notes TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `;

    await tx`
      CREATE TABLE IF NOT EXISTS reference_patterns (
        id SERIAL PRIMARY KEY,
        work_id INTEGER NOT NULL REFERENCES reference_works(id) ON DELETE CASCADE,
        kind TEXT NOT NULL,
        genre TEXT NOT NULL DEFAULT '',
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        structured_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
        quality_rating INTEGER NOT NULL DEFAULT 4,
        usage_count INTEGER NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `;

    await tx`
      CREATE INDEX IF NOT EXISTS reference_patterns_genre_kind_idx
      ON reference_patterns(genre, kind)
    `;

    await tx`ALTER TABLE story_bibles ADD COLUMN IF NOT EXISTS reference_pattern_ids JSONB NOT NULL DEFAULT '[]'::jsonb`;
    await tx`ALTER TABLE story_bibles ADD COLUMN IF NOT EXISTS plot_threads JSONB NOT NULL DEFAULT '[]'::jsonb`;
    await tx`ALTER TABLE chapter_blueprints ADD COLUMN IF NOT EXISTS chapter_role TEXT NOT NULL DEFAULT 'setup'`;
    await tx`ALTER TABLE chapter_blueprints ADD COLUMN IF NOT EXISTS tension_score INTEGER NOT NULL DEFAULT 5`;
    await tx`ALTER TABLE chapter_blueprints ADD COLUMN IF NOT EXISTS pacing_mode TEXT NOT NULL DEFAULT 'balanced'`;
    await tx`ALTER TABLE chapter_blueprints ADD COLUMN IF NOT EXISTS plot_thread_ids JSONB NOT NULL DEFAULT '[]'::jsonb`;
  }).catch((error) => {
    console.warn("Factory Sprint 2 schema migration warning:", error instanceof Error ? error.message : "unknown migration error");
  });

  await sql.begin(async (tx) => {
    await tx`
      CREATE TABLE IF NOT EXISTS manga_configs (
        novel_slug TEXT PRIMARY KEY REFERENCES novels(slug) ON DELETE CASCADE,
        enabled BOOLEAN NOT NULL DEFAULT true,
        color_mode TEXT NOT NULL DEFAULT 'monochrome',
        reading_format TEXT NOT NULL DEFAULT 'manga_page',
        art_style_prompt TEXT NOT NULL DEFAULT 'monochrome japanese manga style, crisp black ink lineart, screentone halftone shading, high contrast black and white, dramatic lighting',
        image_provider TEXT NOT NULL DEFAULT 'gemini-image',
        storage_provider TEXT NOT NULL DEFAULT 'auto',
        default_panels_per_episode INTEGER NOT NULL DEFAULT 16,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `;

    await tx`
      CREATE TABLE IF NOT EXISTS manga_character_sheets (
        id SERIAL PRIMARY KEY,
        novel_slug TEXT NOT NULL REFERENCES novels(slug) ON DELETE CASCADE,
        entity_id TEXT NOT NULL,
        character_name TEXT NOT NULL,
        appearance_prompt TEXT NOT NULL DEFAULT '',
        outfit_prompt TEXT NOT NULL DEFAULT '',
        reference_image_url TEXT NOT NULL DEFAULT '',
        seed INTEGER,
        generation_status TEXT NOT NULL DEFAULT 'idle',
        error_message TEXT NOT NULL DEFAULT '',
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (novel_slug, entity_id)
      )
    `;

    await tx`
      ALTER TABLE manga_character_sheets
      ADD COLUMN IF NOT EXISTS generation_status TEXT NOT NULL DEFAULT 'idle'
    `;
    await tx`
      ALTER TABLE manga_character_sheets
      ADD COLUMN IF NOT EXISTS error_message TEXT NOT NULL DEFAULT ''
    `;

    await tx`
      CREATE TABLE IF NOT EXISTS manga_episodes (
        id SERIAL PRIMARY KEY,
        novel_slug TEXT NOT NULL REFERENCES novels(slug) ON DELETE CASCADE,
        episode_number INTEGER NOT NULL,
        source_chapter_from INTEGER NOT NULL,
        source_chapter_to INTEGER NOT NULL,
        title TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'storyboard_draft',
        storyboard_json JSONB NOT NULL DEFAULT '[]'::jsonb,
        publish_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (novel_slug, episode_number)
      )
    `;

    await tx`
      CREATE TABLE IF NOT EXISTS manga_panels (
        id SERIAL PRIMARY KEY,
        episode_id INTEGER NOT NULL REFERENCES manga_episodes(id) ON DELETE CASCADE,
        panel_order INTEGER NOT NULL,
        layout_type TEXT NOT NULL DEFAULT 'half',
        camera_angle TEXT NOT NULL DEFAULT 'medium',
        aspect_ratio TEXT NOT NULL DEFAULT '3:4',
        visual_prompt TEXT NOT NULL DEFAULT '',
        character_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
        image_url TEXT NOT NULL DEFAULT '',
        storage_provider TEXT NOT NULL DEFAULT '',
        image_status TEXT NOT NULL DEFAULT 'pending',
        error_message TEXT NOT NULL DEFAULT '',
        bubbles_json JSONB NOT NULL DEFAULT '[]'::jsonb,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `;

    await tx`
      CREATE INDEX IF NOT EXISTS manga_panels_episode_order_idx
      ON manga_panels(episode_id, panel_order)
    `;

    await tx`ALTER TABLE manga_panels ADD COLUMN IF NOT EXISTS story_beat TEXT NOT NULL DEFAULT ''`;
    await tx`ALTER TABLE manga_panels ADD COLUMN IF NOT EXISTS transition_type TEXT NOT NULL DEFAULT 'action-to-action'`;
    await tx`ALTER TABLE manga_panels ADD COLUMN IF NOT EXISTS scene_location TEXT NOT NULL DEFAULT ''`;
  }).catch((error) => {
    console.warn("Manga Studio schema migration warning:", error instanceof Error ? error.message : "unknown migration error");
  });

  const [{ genreCount }] = await sql<[{ genreCount: string }]>`
    SELECT COUNT(*)::text AS "genreCount" FROM genres
  `;

  if (Number(genreCount) === 0) {
    for (let i = 0; i < GENRE_OPTIONS.length; i++) {
      await sql`
        INSERT INTO genres (name, sort_order)
        VALUES (${GENRE_OPTIONS[i]}, ${i + 1})
        ON CONFLICT (name) DO NOTHING
      `;
    }
  }

  const [{ count }] = await sql<[{ count: string }]>`
    SELECT COUNT(*)::text AS count FROM novels
  `;

  if (Number(count) === 0) {
    for (let i = 0; i < NOVELS.length; i++) {
      const n = NOVELS[i];
      await sql`
        INSERT INTO novels (slug, title, author, genre, status, year, synopsis, monogram, accent_tone, tags, sort_order)
        VALUES (${n.slug}, ${n.title}, ${n.author}, ${n.genre}, ${n.status}, ${n.year}, ${n.synopsis}, ${n.monogram}, ${n.accentTone}, ${sql.json(n.tags ?? [])}, ${i + 1})
        ON CONFLICT (slug) DO NOTHING
      `;
      for (const ch of n.chapters) {
        await sql`
          INSERT INTO chapters (novel_slug, number, title, content, updated_at, is_published, publish_at)
          VALUES (${n.slug}, ${ch.number}, ${ch.title}, ${sql.json(ch.content)}, ${ch.updatedAt}, ${ch.isPublished ?? true}, ${ch.publishAt ?? null})
          ON CONFLICT (novel_slug, number) DO NOTHING
        `;
      }
    }
  }

  await sql`
    INSERT INTO story_bibles (
      novel_slug,
      world_rules,
      characters,
      plot_outline,
      style_guide,
      current_arc,
      target_words
    )
    SELECT
      'vox-famiglia',
      '',
      '',
      'Tiếp nối cốt truyện từ chương mới nhất và tránh làm thay đổi các sự kiện đã xuất bản.',
      'Viết tiếng Việt văn chương liền mạch, nhất quán nhân vật và bố cục truyện.',
      'Tiếp tục arc hiện tại sau chương mới nhất.',
      2500
    WHERE EXISTS (SELECT 1 FROM novels WHERE slug = 'vox-famiglia')
    ON CONFLICT (novel_slug) DO NOTHING
  `;

  await sql`
    INSERT INTO factory_pipelines (
      novel_slug,
      enabled,
      provider,
      chat_url,
      auto_publish,
      publish_interval_hours,
      publish_time_local,
      min_words,
      max_words
    )
    SELECT
      'vox-famiglia',
      true,
      'zai-web',
      'https://chat.z.ai/c/838cfb03-6604-4356-afcf-2cb41f9753b9',
      false,
      24,
      '20:00',
      1500,
      4000
    WHERE EXISTS (SELECT 1 FROM novels WHERE slug = 'vox-famiglia')
    ON CONFLICT (novel_slug) DO NOTHING
  `;
}

export function normalizePostgresUrl(url: string): string {
  try {
    const parsed = new URL(url);
    parsed.searchParams.delete("channel_binding");
    return parsed.toString();
  } catch {
    return url
      .replace(/([?&])channel_binding=[^&#]*(?:&)?/gi, (match, separator: string) => separator === "?" ? "" : "")
      .replace(/\?&/, "?");
  }
}
