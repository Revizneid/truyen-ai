import { cookies } from "next/headers";
import { ensureSchema, getSql, isDatabaseConfigured } from "./db.ts";
import {
  ADMIN_COOKIE_NAME,
  hashPassword,
  isWorkerAuthenticated,
  signSessionToken,
  verifyPasswordMatch,
  verifySessionToken,
  verifyStoredPassword,
} from "./auth-token.ts";

export {
  ADMIN_COOKIE_NAME,
  hashPassword,
  isWorkerAuthenticated,
  verifyPasswordMatch,
  verifyStoredPassword,
};

export interface AdminCredential {
  passwordHash: string | null;
  passwordSalt: string | null;
  revision: number;
}

export function isAdminAuthEnabled(): boolean {
  return Boolean(process.env.ADMIN_PASSWORD?.trim());
}

export async function getAdminCredential(): Promise<AdminCredential> {
  if (isDatabaseConfigured()) {
    try {
      await ensureSchema();
      const sql = getSql();
      const rows = await sql<Array<{
        password_hash: string | null;
        password_salt: string | null;
        revision: number;
      }>>`
        SELECT password_hash, password_salt, revision
        FROM admin_credentials
        WHERE id = 1
        LIMIT 1
      `;
      if (rows[0]) {
        return {
          passwordHash: rows[0].password_hash,
          passwordSalt: rows[0].password_salt,
          revision: Number(rows[0].revision) || 0,
        };
      }
    } catch {
      // Fail closed to the environment password if the credential table is unavailable.
    }
  }
  return { passwordHash: null, passwordSalt: null, revision: 0 };
}

export async function verifyAdminPassword(candidate: string): Promise<boolean> {
  const credential = await getAdminCredential();
  if (credential.passwordHash && credential.passwordSalt) {
    return verifyStoredPassword(
      candidate,
      credential.passwordHash,
      credential.passwordSalt
    );
  }
  return verifyPasswordMatch(candidate, process.env.ADMIN_PASSWORD?.trim() ?? "");
}

async function getSigningSecret(): Promise<string> {
  const credential = await getAdminCredential();
  const base =
    process.env.ADMIN_SESSION_SECRET?.trim() ||
    process.env.ADMIN_PASSWORD?.trim() ||
    "mocvan-dev-secret";
  return `${base}:admin-password:${credential.revision}`;
}

export async function createAdminSessionCookieValue(): Promise<string> {
  return signSessionToken(await getSigningSecret());
}

export async function isAdminAuthenticated(): Promise<boolean> {
  if (!isAdminAuthEnabled()) return true;
  const cookieStore = await cookies();
  const token = cookieStore.get(ADMIN_COOKIE_NAME)?.value;
  if (!token) return false;
  return verifySessionToken(token, await getSigningSecret());
}

export async function isAdminOrWorkerAuthenticated(
  req?: Request
): Promise<boolean> {
  if (req) {
    const workerAuth = isWorkerAuthenticated(req);
    if (workerAuth.ok) return true;
  }
  return isAdminAuthenticated();
}
