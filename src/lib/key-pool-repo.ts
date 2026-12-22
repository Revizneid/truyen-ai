import {
  decryptApiKey,
  encryptApiKey,
  fingerprintApiKey,
  getPacificDateKey,
  maskApiKey,
  parseEnvGeminiKeys,
} from "./crypto-keys.ts";
import { ensureSchema, getSql, isDatabaseConfigured } from "./db.ts";
import type {
  AiApiKeySummary,
  AiKeyStatus,
  AiKeyTier,
  AiUsageLogEntry,
} from "../types/novel.ts";

export interface PoolCandidateKey {
  id: number | null;
  source: "db" | "env";
  label: string;
  apiKey: string;
  tier: AiKeyTier;
  priority: number;
  requestsToday: number;
}

interface EphemeralEnvKeyState {
  cooldownUntilMs: number;
  exhaustedModels: Record<string, string>;
  invalid: boolean;
  requestsToday: number;
  tokensToday: number;
  usageDatePt: string;
  lastError: string | null;
  lastUsedAt: string | null;
}

const envKeyRuntimeState = new Map<string, EphemeralEnvKeyState>();

function getEnvRuntimeState(fingerprint: string, todayPt: string): EphemeralEnvKeyState {
  let state = envKeyRuntimeState.get(fingerprint);
  if (!state || state.usageDatePt !== todayPt) {
    state = {
      cooldownUntilMs: 0,
      exhaustedModels: {},
      invalid: false,
      requestsToday: 0,
      tokensToday: 0,
      usageDatePt: todayPt,
      lastError: null,
      lastUsedAt: null,
    };
    envKeyRuntimeState.set(fingerprint, state);
  }
  return state;
}

export function resetEphemeralEnvKeyStateForTest(): void {
  envKeyRuntimeState.clear();
}

function parseJsonObject(value: unknown): Record<string, string> {
  if (!value) return {};
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value) as Record<string, unknown>;
      return parsed && typeof parsed === "object"
        ? Object.fromEntries(
            Object.entries(parsed).filter(([, v]) => typeof v === "string") as Array<[string, string]>
          )
        : {};
    } catch {
      return {};
    }
  }
  if (typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).filter(
        ([, v]) => typeof v === "string"
      ) as Array<[string, string]>
    );
  }
  return {};
}

interface RawKeyRow {
  id: number;
  provider: string;
  label: string;
  account_hint: string;
  encrypted_key: string;
  iv: string;
  auth_tag: string;
  key_fingerprint: string;
  key_preview: string;
  tier: string;
  priority: number;
  enabled: boolean;
  status: string;
  cooldown_until: Date | string | null;
  exhausted_models: unknown;
  requests_today: number;
  tokens_today: number;
  usage_date_pt: string;
  consecutive_errors: number;
  last_error: string | null;
  last_used_at: Date | string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

function toIso(d: Date | string | null | undefined): string | null {
  if (!d) return null;
  return d instanceof Date ? d.toISOString() : String(d);
}

function mapDbRowToSummary(row: RawKeyRow, todayPt: string): AiApiKeySummary {
  const sameDay = row.usage_date_pt === todayPt;
  const cooldownIso = toIso(row.cooldown_until);
  const cooldownActive = cooldownIso ? Date.parse(cooldownIso) > Date.now() : false;
  const exhaustedModels = sameDay ? parseJsonObject(row.exhausted_models) : {};

  let effectiveStatus: AiKeyStatus =
    row.status === "invalid"
      ? "invalid"
      : cooldownActive
        ? "cooldown"
        : Object.keys(exhaustedModels).length > 0 && row.status === "exhausted"
          ? "exhausted"
          : "active";

  if (row.status === "cooldown" && !cooldownActive) {
    effectiveStatus = "active";
  }

  return {
    id: row.id,
    source: "db",
    provider: row.provider === "zai-api" ? "zai-api" : "gemini",
    label: row.label,
    accountHint: row.account_hint,
    keyPreview: row.key_preview,
    tier: row.tier === "paid" ? "paid" : "free",
    priority: row.priority,
    enabled: row.enabled,
    status: effectiveStatus,
    cooldownUntil: cooldownActive ? cooldownIso : null,
    exhaustedModels,
    requestsToday: sameDay ? row.requests_today : 0,
    tokensToday: sameDay ? row.tokens_today : 0,
    usageDatePt: sameDay ? row.usage_date_pt : todayPt,
    consecutiveErrors: row.consecutive_errors,
    lastError: row.last_error,
    lastUsedAt: toIso(row.last_used_at),
    createdAt: toIso(row.created_at) ?? "",
    updatedAt: toIso(row.updated_at) ?? "",
  };
}

export async function listApiKeysForAdminDb(now = new Date()): Promise<{
  keys: AiApiKeySummary[];
  recentLogs: AiUsageLogEntry[];
  todayPt: string;
}> {
  const todayPt = getPacificDateKey(now);
  const envEntries = parseEnvGeminiKeys();

  if (!isDatabaseConfigured()) {
    const envSummaries: AiApiKeySummary[] = envEntries.map((entry, idx) => {
      const rt = getEnvRuntimeState(entry.fingerprint, todayPt);
      const cooldownActive = rt.cooldownUntilMs > now.getTime();
      return {
        id: null,
        source: "env",
        provider: "gemini",
        label: entry.label,
        accountHint: "Biến môi trường",
        keyPreview: entry.preview,
        tier: "free",
        priority: 200 + idx,
        enabled: true,
        status: rt.invalid ? "invalid" : cooldownActive ? "cooldown" : "active",
        cooldownUntil: cooldownActive ? new Date(rt.cooldownUntilMs).toISOString() : null,
        exhaustedModels: rt.exhaustedModels,
        requestsToday: rt.requestsToday,
        tokensToday: rt.tokensToday,
        usageDatePt: todayPt,
        consecutiveErrors: 0,
        lastError: rt.lastError,
        lastUsedAt: rt.lastUsedAt,
        createdAt: "",
        updatedAt: "",
      };
    });
    return { keys: envSummaries, recentLogs: [], todayPt };
  }

  await ensureSchema();
  const sql = getSql();

  const [rows, logRows] = await Promise.all([
    sql<RawKeyRow[]>`
      SELECT id, provider, label, account_hint, encrypted_key, iv, auth_tag,
             key_fingerprint, key_preview, tier, priority, enabled, status,
             cooldown_until, exhausted_models, requests_today, tokens_today,
             usage_date_pt, consecutive_errors, last_error, last_used_at,
             created_at, updated_at
      FROM ai_api_keys
      ORDER BY priority ASC, id ASC
    `,
    sql<
      Array<{
        id: number;
        key_id: number | null;
        key_label: string;
        provider: string;
        model: string;
        task_type: string;
        novel_slug: string | null;
        job_id: number | null;
        status_code: number;
        prompt_tokens: number;
        output_tokens: number;
        duration_ms: number;
        error_message: string | null;
        prompt_version?: string | null;
        created_at: Date | string;
      }>
    >`
      SELECT id, key_id, key_label, provider, model, task_type,
             novel_slug, job_id, status_code, prompt_tokens, output_tokens,
             duration_ms, error_message, prompt_version, created_at
      FROM ai_usage_logs
      ORDER BY id DESC
      LIMIT 25
    `,
  ]);

  const dbFingerprints = new Set(rows.map((r) => r.key_fingerprint));
  const dbSummaries = rows.map((row) => mapDbRowToSummary(row, todayPt));

  const envOnlySummaries: AiApiKeySummary[] = envEntries
    .filter((entry) => !dbFingerprints.has(entry.fingerprint))
    .map((entry, idx) => {
      const rt = getEnvRuntimeState(entry.fingerprint, todayPt);
      const cooldownActive = rt.cooldownUntilMs > now.getTime();
      return {
        id: null,
        source: "env",
        provider: "gemini",
        label: entry.label,
        accountHint: "Biến môi trường (.env / Vercel)",
        keyPreview: entry.preview,
        tier: "free",
        priority: 500 + idx,
        enabled: true,
        status: rt.invalid ? "invalid" : cooldownActive ? "cooldown" : "active",
        cooldownUntil: cooldownActive ? new Date(rt.cooldownUntilMs).toISOString() : null,
        exhaustedModels: rt.exhaustedModels,
        requestsToday: rt.requestsToday,
        tokensToday: rt.tokensToday,
        usageDatePt: todayPt,
        consecutiveErrors: 0,
        lastError: rt.lastError,
        lastUsedAt: rt.lastUsedAt,
        createdAt: "",
        updatedAt: "",
      };
    });

  const recentLogs: AiUsageLogEntry[] = logRows.map((l) => ({
    id: Number(l.id),
    keyId: l.key_id,
    keyLabel: l.key_label,
    provider: l.provider,
    model: l.model,
    taskType: l.task_type,
    novelSlug: l.novel_slug,
    jobId: l.job_id,
    statusCode: l.status_code,
    promptTokens: l.prompt_tokens,
    outputTokens: l.output_tokens,
    durationMs: l.duration_ms,
    promptVersion: l.prompt_version ?? "v1",
    errorMessage: l.error_message,
    createdAt: toIso(l.created_at) ?? "",
  }));

  return {
    keys: [...dbSummaries, ...envOnlySummaries],
    recentLogs,
    todayPt,
  };
}

export async function addApiKeysDb(
  entries: Array<{
    provider?: "gemini" | "zai-api";
    label: string;
    accountHint?: string;
    apiKey: string;
    tier?: AiKeyTier;
    priority?: number;
  }>
): Promise<{ addedCount: number; skippedDuplicates: number }> {
  if (!isDatabaseConfigured()) {
    throw new Error("DATABASE_URL is not configured");
  }
  await ensureSchema();
  const sql = getSql();
  const todayPt = getPacificDateKey();

  let addedCount = 0;
  let skippedDuplicates = 0;

  for (const entry of entries) {
    const rawKey = entry.apiKey.trim();
    if (rawKey.length < 10) continue;
    const provider = entry.provider === "zai-api" ? "zai-api" : "gemini";
    const label = entry.label.trim().slice(0, 120) || "Gemini Key";
    const accountHint = (entry.accountHint ?? "").trim().slice(0, 160);
    const tier: AiKeyTier = entry.tier === "paid" ? "paid" : "free";
    const priority = Number.isFinite(Number(entry.priority))
      ? Math.max(1, Math.min(9999, Number(entry.priority)))
      : 100;

    const fingerprint = fingerprintApiKey(rawKey);
    const preview = maskApiKey(rawKey);
    const encrypted = encryptApiKey(rawKey);

    const inserted = await sql<{ id: number }[]>`
      INSERT INTO ai_api_keys (
        provider, label, account_hint,
        encrypted_key, iv, auth_tag,
        key_fingerprint, key_preview,
        tier, priority, enabled, status, usage_date_pt
      )
      VALUES (
        ${provider}, ${label}, ${accountHint},
        ${encrypted.encryptedKey}, ${encrypted.iv}, ${encrypted.authTag},
        ${fingerprint}, ${preview},
        ${tier}, ${priority}, true, 'active', ${todayPt}
      )
      ON CONFLICT (key_fingerprint) DO NOTHING
      RETURNING id
    `;
    if (inserted.length > 0) addedCount += 1;
    else skippedDuplicates += 1;
  }

  return { addedCount, skippedDuplicates };
}

export async function updateApiKeyDb(
  id: number,
  patch: {
    label?: string;
    accountHint?: string;
    tier?: AiKeyTier;
    priority?: number;
    enabled?: boolean;
    clearCooldown?: boolean;
  }
): Promise<boolean> {
  if (!isDatabaseConfigured()) throw new Error("DATABASE_URL is not configured");
  await ensureSchema();
  const sql = getSql();

  const updated = await sql<{ id: number }[]>`
    UPDATE ai_api_keys
    SET label = COALESCE(${patch.label?.trim().slice(0, 120) ?? null}, label),
        account_hint = COALESCE(${patch.accountHint?.trim().slice(0, 160) ?? null}, account_hint),
        tier = COALESCE(${patch.tier ?? null}, tier),
        priority = COALESCE(${patch.priority !== undefined ? Math.max(1, Math.min(9999, patch.priority)) : null}, priority),
        enabled = COALESCE(${patch.enabled ?? null}, enabled),
        status = CASE WHEN ${Boolean(patch.clearCooldown)} THEN 'active' ELSE status END,
        cooldown_until = CASE WHEN ${Boolean(patch.clearCooldown)} THEN NULL ELSE cooldown_until END,
        exhausted_models = CASE WHEN ${Boolean(patch.clearCooldown)} THEN '{}'::jsonb ELSE exhausted_models END,
        consecutive_errors = CASE WHEN ${Boolean(patch.clearCooldown)} THEN 0 ELSE consecutive_errors END,
        last_error = CASE WHEN ${Boolean(patch.clearCooldown)} THEN NULL ELSE last_error END,
        updated_at = NOW()
    WHERE id = ${id}
    RETURNING id
  `;
  return updated.length === 1;
}

export async function deleteApiKeyDb(id: number): Promise<void> {
  if (!isDatabaseConfigured()) throw new Error("DATABASE_URL is not configured");
  await ensureSchema();
  const sql = getSql();
  await sql`DELETE FROM ai_api_keys WHERE id = ${id}`;
}

export async function getDecryptedApiKeyByIdDb(id: number): Promise<{
  id: number;
  provider: "gemini" | "zai-api";
  label: string;
  apiKey: string;
} | null> {
  if (!isDatabaseConfigured()) throw new Error("DATABASE_URL is not configured");
  await ensureSchema();
  const sql = getSql();
  const [row] = await sql<RawKeyRow[]>`
    SELECT id, provider, label, account_hint, encrypted_key, iv, auth_tag,
           key_fingerprint, key_preview, tier, priority, enabled, status,
           cooldown_until, exhausted_models, requests_today, tokens_today,
           usage_date_pt, consecutive_errors, last_error, last_used_at,
           created_at, updated_at
    FROM ai_api_keys
    WHERE id = ${id}
    LIMIT 1
  `;
  if (!row) return null;
  const apiKey = decryptApiKey({
    encryptedKey: row.encrypted_key,
    iv: row.iv,
    authTag: row.auth_tag,
  });
  return {
    id: row.id,
    provider: row.provider === "zai-api" ? "zai-api" : "gemini",
    label: row.label,
    apiKey,
  };
}

export async function getCandidatePoolKeys(
  provider: "gemini" | "zai-api",
  model: string,
  now = new Date()
): Promise<PoolCandidateKey[]> {
  const todayPt = getPacificDateKey(now);
  const candidates: PoolCandidateKey[] = [];
  const seenFingerprints = new Set<string>();

  if (isDatabaseConfigured()) {
    await ensureSchema();
    const sql = getSql();

    // Reset daily counters atomically for keys whose Pacific date rolled over.
    await sql`
      UPDATE ai_api_keys
      SET requests_today = 0,
          tokens_today = 0,
          exhausted_models = '{}'::jsonb,
          usage_date_pt = ${todayPt},
          status = CASE WHEN status IN ('exhausted', 'cooldown') THEN 'active' ELSE status END,
          cooldown_until = CASE WHEN status = 'cooldown' THEN NULL ELSE cooldown_until END,
          updated_at = NOW()
      WHERE usage_date_pt <> ${todayPt}
    `;

    const rows = await sql<RawKeyRow[]>`
      SELECT id, provider, label, account_hint, encrypted_key, iv, auth_tag,
             key_fingerprint, key_preview, tier, priority, enabled, status,
             cooldown_until, exhausted_models, requests_today, tokens_today,
             usage_date_pt, consecutive_errors, last_error, last_used_at,
             created_at, updated_at
      FROM ai_api_keys
      WHERE provider = ${provider}
        AND enabled = true
        AND status <> 'invalid'
        AND (cooldown_until IS NULL OR cooldown_until <= NOW())
      ORDER BY priority ASC, requests_today ASC, last_used_at ASC NULLS FIRST, id ASC
    `;

    for (const row of rows) {
      seenFingerprints.add(row.key_fingerprint);
      const exhausted = parseJsonObject(row.exhausted_models);
      if (exhausted[model] === todayPt) continue;

      try {
        const plainKey = decryptApiKey({
          encryptedKey: row.encrypted_key,
          iv: row.iv,
          authTag: row.auth_tag,
        });
        candidates.push({
          id: row.id,
          source: "db",
          label: row.label,
          apiKey: plainKey,
          tier: row.tier === "paid" ? "paid" : "free",
          priority: row.priority,
          requestsToday: row.requests_today,
        });
      } catch {
        // Skip key if encryption secret mismatch prevents decryption.
      }
    }
  }

  if (provider === "gemini") {
    const envEntries = parseEnvGeminiKeys();
    const envCandidates: PoolCandidateKey[] = [];
    envEntries.forEach((entry, idx) => {
      if (seenFingerprints.has(entry.fingerprint)) return;
      const rt = getEnvRuntimeState(entry.fingerprint, todayPt);
      if (rt.invalid) return;
      if (rt.cooldownUntilMs > now.getTime()) return;
      if (rt.exhaustedModels[model] === todayPt) return;

      envCandidates.push({
        id: null,
        source: "env",
        label: entry.label,
        apiKey: entry.key,
        tier: "free",
        priority: 500 + idx,
        requestsToday: rt.requestsToday,
      });
    });

    envCandidates.sort(
      (a, b) => a.requestsToday - b.requestsToday || a.priority - b.priority
    );
    candidates.push(...envCandidates);
  }

  return candidates;
}

export async function recordAiUsageLogDb(options: {
  keyId?: number | null;
  keyLabel?: string;
  provider: "gemini" | "zai-api";
  model: string;
  taskType: string;
  novelSlug?: string;
  jobId?: number;
  statusCode: number;
  promptTokens?: number;
  outputTokens?: number;
  durationMs: number;
  errorMessage?: string | null;
  promptVersion?: string;
}): Promise<void> {
  if (!isDatabaseConfigured()) return;
  await ensureSchema();
  const sql = getSql();
  const safeError = options.errorMessage ? options.errorMessage.slice(0, 400) : null;
  await sql`
    INSERT INTO ai_usage_logs (
      key_id, key_label, provider, model, task_type,
      novel_slug, job_id, status_code, prompt_tokens, output_tokens,
      duration_ms, error_message, prompt_version
    )
    VALUES (
      ${options.keyId ?? null},
      ${options.keyLabel || "env"},
      ${options.provider},
      ${options.model},
      ${options.taskType || "writer"},
      ${options.novelSlug ?? null},
      ${options.jobId ?? null},
      ${options.statusCode},
      ${Math.max(0, Math.floor(options.promptTokens ?? 0))},
      ${Math.max(0, Math.floor(options.outputTokens ?? 0))},
      ${Math.max(0, Math.floor(options.durationMs))},
      ${safeError},
      ${options.promptVersion || "v1"}
    )
  `.catch(() => {});
}

export async function recordKeySuccess(options: {
  candidate: PoolCandidateKey;
  model: string;
  taskType: string;
  novelSlug?: string;
  jobId?: number;
  promptTokens: number;
  outputTokens: number;
  durationMs: number;
  promptVersion?: string;
  now?: Date;
}): Promise<void> {
  const now = options.now ?? new Date();
  const todayPt = getPacificDateKey(now);
  const totalTokens = options.promptTokens + options.outputTokens;

  if (options.candidate.id === null) {
    const fp = fingerprintApiKey(options.candidate.apiKey);
    const rt = getEnvRuntimeState(fp, todayPt);
    rt.requestsToday += 1;
    rt.tokensToday += totalTokens;
    rt.lastError = null;
    rt.lastUsedAt = now.toISOString();
    await recordAiUsageLogDb({
      keyId: null,
      keyLabel: options.candidate.label || "env",
      provider: "gemini",
      model: options.model,
      taskType: options.taskType,
      novelSlug: options.novelSlug,
      jobId: options.jobId,
      statusCode: 200,
      promptTokens: options.promptTokens,
      outputTokens: options.outputTokens,
      durationMs: options.durationMs,
      promptVersion: options.promptVersion,
    });
    return;
  }

  if (!isDatabaseConfigured()) return;
  const sql = getSql();
  await sql`
    UPDATE ai_api_keys
    SET status = 'active',
        cooldown_until = NULL,
        requests_today = CASE WHEN usage_date_pt = ${todayPt} THEN requests_today + 1 ELSE 1 END,
        tokens_today = CASE WHEN usage_date_pt = ${todayPt} THEN tokens_today + ${totalTokens} ELSE ${totalTokens} END,
        usage_date_pt = ${todayPt},
        consecutive_errors = 0,
        last_error = NULL,
        last_used_at = NOW(),
        updated_at = NOW()
    WHERE id = ${options.candidate.id}
  `;

  await recordAiUsageLogDb({
    keyId: options.candidate.id,
    keyLabel: options.candidate.label,
    provider: "gemini",
    model: options.model,
    taskType: options.taskType,
    novelSlug: options.novelSlug,
    jobId: options.jobId,
    statusCode: 200,
    promptTokens: options.promptTokens,
    outputTokens: options.outputTokens,
    durationMs: options.durationMs,
    promptVersion: options.promptVersion,
  });
}

export async function recordKeyFailure(options: {
  candidate: PoolCandidateKey;
  model: string;
  taskType: string;
  novelSlug?: string;
  jobId?: number;
  statusCode: number;
  errorMessage: string;
  isDailyQuota: boolean;
  isInvalidKey: boolean;
  durationMs: number;
  promptVersion?: string;
  now?: Date;
}): Promise<void> {
  const now = options.now ?? new Date();
  const todayPt = getPacificDateKey(now);
  const safeError = options.errorMessage.slice(0, 400);

  if (options.candidate.id === null) {
    const fp = fingerprintApiKey(options.candidate.apiKey);
    const rt = getEnvRuntimeState(fp, todayPt);
    rt.lastError = safeError;
    rt.lastUsedAt = now.toISOString();
    if (options.isInvalidKey) {
      rt.invalid = true;
    } else if (options.isDailyQuota) {
      rt.exhaustedModels[options.model] = todayPt;
    } else if (options.statusCode === 429) {
      rt.cooldownUntilMs = now.getTime() + 65_000;
    }
    await recordAiUsageLogDb({
      keyId: null,
      keyLabel: options.candidate.label || "env",
      provider: "gemini",
      model: options.model,
      taskType: options.taskType,
      novelSlug: options.novelSlug,
      jobId: options.jobId,
      statusCode: options.statusCode,
      durationMs: options.durationMs,
      errorMessage: safeError,
      promptVersion: options.promptVersion,
    });
    return;
  }

  if (!isDatabaseConfigured()) return;
  const sql = getSql();

  const [existing] = await sql<Array<{ exhausted_models: unknown; usage_date_pt: string }>>`
    SELECT exhausted_models, usage_date_pt FROM ai_api_keys WHERE id = ${options.candidate.id}
  `;
  const nextExhausted =
    existing?.usage_date_pt === todayPt ? parseJsonObject(existing.exhausted_models) : {};
  if (options.isDailyQuota) {
    nextExhausted[options.model] = todayPt;
  }

  const nextStatus: AiKeyStatus = options.isInvalidKey
    ? "invalid"
    : options.isDailyQuota
      ? "exhausted"
      : options.statusCode === 429
        ? "cooldown"
        : "active";

  const cooldownUntil =
    !options.isInvalidKey && !options.isDailyQuota && options.statusCode === 429
      ? new Date(now.getTime() + 65_000)
      : null;

  await sql`
    UPDATE ai_api_keys
    SET status = ${nextStatus},
        cooldown_until = ${cooldownUntil},
        exhausted_models = ${sql.json(nextExhausted)},
        usage_date_pt = ${todayPt},
        consecutive_errors = consecutive_errors + 1,
        last_error = ${safeError},
        last_used_at = NOW(),
        updated_at = NOW()
    WHERE id = ${options.candidate.id}
  `;

  await recordAiUsageLogDb({
    keyId: options.candidate.id,
    keyLabel: options.candidate.label,
    provider: "gemini",
    model: options.model,
    taskType: options.taskType,
    novelSlug: options.novelSlug,
    jobId: options.jobId,
    statusCode: options.statusCode,
    durationMs: options.durationMs,
    errorMessage: safeError,
    promptVersion: options.promptVersion,
  });
}

export async function getActivePoolCount(provider: "gemini" | "zai-api"): Promise<{
  totalKeys: number;
  activeKeys: number;
}> {
  const { keys } = await listApiKeysForAdminDb();
  const filtered = keys.filter((k) => k.provider === provider && k.enabled);
  const active = filtered.filter((k) => k.status !== "invalid");
  return { totalKeys: filtered.length, activeKeys: active.length };
}

