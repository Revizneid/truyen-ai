import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from "node:crypto";

export interface EncryptedApiKeyPayload {
  encryptedKey: string;
  iv: string;
  authTag: string;
}

export interface ParsedEnvApiKeyEntry {
  label: string;
  key: string;
  fingerprint: string;
  preview: string;
}

export function getApiKeyEncryptionSecret(): string {
  return (
    process.env.API_KEY_ENCRYPTION_SECRET?.trim() ||
    process.env.ADMIN_SESSION_SECRET?.trim() ||
    process.env.ADMIN_PASSWORD?.trim() ||
    "mocvan-dev-api-key-secret"
  );
}

function deriveAes256Key(secret: string): Buffer {
  return createHash("sha256").update(secret, "utf8").digest();
}

export function fingerprintApiKey(plainKey: string): string {
  return createHash("sha256").update(plainKey.trim(), "utf8").digest("hex");
}

export function maskApiKey(plainKey: string): string {
  const trimmed = plainKey.trim();
  if (trimmed.length <= 8) return "••••";
  return `${trimmed.slice(0, 4)}••••${trimmed.slice(-4)}`;
}

export function encryptApiKey(
  plainKey: string,
  secret = getApiKeyEncryptionSecret()
): EncryptedApiKeyPayload {
  const trimmed = plainKey.trim();
  if (!trimmed) {
    throw new Error("API key không được rỗng.");
  }
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", deriveAes256Key(secret), iv);
  const encrypted = Buffer.concat([cipher.update(trimmed, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return {
    encryptedKey: encrypted.toString("base64"),
    iv: iv.toString("base64"),
    authTag: authTag.toString("base64"),
  };
}

export function decryptApiKey(
  payload: EncryptedApiKeyPayload,
  secret = getApiKeyEncryptionSecret()
): string {
  const decipher = createDecipheriv(
    "aes-256-gcm",
    deriveAes256Key(secret),
    Buffer.from(payload.iv, "base64")
  );
  decipher.setAuthTag(Buffer.from(payload.authTag, "base64"));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(payload.encryptedKey, "base64")),
    decipher.final(),
  ]);
  return decrypted.toString("utf8");
}

export function getPacificDateKey(now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

export function parseEnvGeminiKeys(
  rawPool = process.env.GEMINI_API_KEYS ?? "",
  singleKey = process.env.GEMINI_API_KEY ?? ""
): ParsedEnvApiKeyEntry[] {
  const candidates: Array<{ label: string; key: string }> = [];
  const trimmedPool = rawPool.trim();

  if (trimmedPool) {
    if (trimmedPool.startsWith("[")) {
      try {
        const parsed = JSON.parse(trimmedPool) as Array<
          string | { label?: string; key?: string }
        >;
        if (Array.isArray(parsed)) {
          parsed.forEach((item, index) => {
            if (typeof item === "string" && item.trim()) {
              candidates.push({
                label: `Env Key #${index + 1}`,
                key: item.trim(),
              });
            } else if (item && typeof item === "object" && typeof item.key === "string" && item.key.trim()) {
              candidates.push({
                label: item.label?.trim() || `Env Key #${index + 1}`,
                key: item.key.trim(),
              });
            }
          });
        }
      } catch {
        // Ignore malformed JSON and fall through to delimiter parsing.
      }
    }

    if (candidates.length === 0) {
      const tokens = trimmedPool
        .split(/[\r\n,;]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      tokens.forEach((token, index) => {
        const pipe = token.indexOf("|");
        if (pipe > 0) {
          const label = token.slice(0, pipe).trim();
          const key = token.slice(pipe + 1).trim();
          if (key) candidates.push({ label: label || `Env Key #${index + 1}`, key });
        } else {
          candidates.push({ label: `Env Key #${index + 1}`, key: token });
        }
      });
    }
  }

  if (singleKey.trim()) {
    candidates.unshift({
      label: "Env GEMINI_API_KEY",
      key: singleKey.trim(),
    });
  }

  const seen = new Set<string>();
  const result: ParsedEnvApiKeyEntry[] = [];
  for (const item of candidates) {
    const fp = fingerprintApiKey(item.key);
    if (seen.has(fp)) continue;
    seen.add(fp);
    result.push({
      label: item.label,
      key: item.key,
      fingerprint: fp,
      preview: maskApiKey(item.key),
    });
  }
  return result;
}

