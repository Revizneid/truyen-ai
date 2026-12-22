export interface SafeDatabaseResult {
  hostname: string;
  maskedHostname: string;
}

/**
 * Extracts the hostname from a Postgres connection URL without exposing credentials.
 */
export function extractDbHostname(connectionString: string): string {
  const trimmed = connectionString.trim();
  if (!trimmed) {
    throw new Error("Database connection string is empty.");
  }
  try {
    const parsed = new URL(trimmed);
    if (!parsed.hostname) {
      throw new Error("Missing hostname in database connection string.");
    }
    return parsed.hostname.toLowerCase();
  } catch (error) {
    if (error instanceof Error && error.message.includes("Missing hostname")) {
      throw error;
    }
    throw new Error("Invalid database connection string.");
  }
}

/**
 * Masks the randomized endpoint identifier in a Neon/Postgres hostname for safe logging.
 */
export function maskDbHostname(hostname: string): string {
  const parts = hostname.split(".");
  if (parts.length === 0) return "***";
  const first = parts[0];
  const segments = first.split("-");
  if (segments.length >= 4) {
    const prefix = segments.slice(0, 3).join("-");
    const suffix = segments[segments.length - 1] === "pooler" ? "-pooler" : "";
    parts[0] = `${prefix}-********${suffix}`;
    return parts.join(".");
  }
  parts[0] = first.length > 6 ? `${first.slice(0, 4)}****${first.slice(-2)}` : "****";
  return parts.join(".");
}

/**
 * Parses PROTECTED_DB_HOSTS (comma/semicolon/whitespace separated) and checks for matches.
 */
export function isProtectedDbHost(
  hostname: string,
  protectedHostsRaw = process.env.PROTECTED_DB_HOSTS ?? ""
): boolean {
  const normalizedHost = hostname.trim().toLowerCase();
  if (!normalizedHost) return false;
  const entries = protectedHostsRaw
    .split(/[\s,;]+/)
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean);

  return entries.some(
    (entry) => normalizedHost === entry || normalizedHost.includes(entry)
  );
}

/**
 * Refuses execution when the target database hostname is listed in PROTECTED_DB_HOSTS.
 */
export function assertSafeDatabase(
  connectionString = process.env.DATABASE_URL ?? process.env.TEST_DATABASE_URL ?? "",
  protectedHostsRaw = process.env.PROTECTED_DB_HOSTS ?? ""
): SafeDatabaseResult {
  const hostname = extractDbHostname(connectionString);
  const maskedHostname = maskDbHostname(hostname);

  if (isProtectedDbHost(hostname, protectedHostsRaw)) {
    throw new Error(
      `REFUSED: Database host "${maskedHostname}" matches PROTECTED_DB_HOSTS. Aborting to protect Production DB.`
    );
  }

  return { hostname, maskedHostname };
}

