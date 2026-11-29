import { cookies } from "next/headers";
import {
  ADMIN_COOKIE_NAME,
  signSessionToken,
  verifyPasswordMatch,
  verifySessionToken,
} from "@/lib/auth-token";

export { ADMIN_COOKIE_NAME, verifyPasswordMatch };

export function isAdminAuthEnabled(): boolean {
  return Boolean(process.env.ADMIN_PASSWORD?.trim());
}

function getSigningSecret(): string {
  return (
    process.env.ADMIN_SESSION_SECRET?.trim() ||
    process.env.ADMIN_PASSWORD?.trim() ||
    "mocvan-dev-secret"
  );
}

export function createAdminSessionCookieValue(): string {
  return signSessionToken(getSigningSecret());
}

export async function isAdminAuthenticated(): Promise<boolean> {
  if (!isAdminAuthEnabled()) return true;
  const cookieStore = await cookies();
  const token = cookieStore.get(ADMIN_COOKIE_NAME)?.value;
  if (!token) return false;
  return verifySessionToken(token, getSigningSecret());
}

export async function isAdminOrWorkerAuthenticated(
  req?: Request
): Promise<boolean> {
  const workerToken = process.env.FACTORY_WORKER_TOKEN?.trim();
  if (workerToken && req) {
    const authHeader = req.headers.get("authorization") ?? "";
    if (authHeader.startsWith("Bearer ")) {
      const candidate = authHeader.slice(7).trim();
      if (verifyPasswordMatch(candidate, workerToken)) {
        return true;
      }
    }
  }
  return isAdminAuthenticated();
}
