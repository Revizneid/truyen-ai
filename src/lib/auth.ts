import { cookies } from "next/headers";
import {
  ADMIN_COOKIE_NAME,
  isWorkerAuthenticated,
  signSessionToken,
  verifyPasswordMatch,
  verifySessionToken,
} from "./auth-token.ts";

export { ADMIN_COOKIE_NAME, isWorkerAuthenticated, verifyPasswordMatch };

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
  if (req) {
    const workerAuth = isWorkerAuthenticated(req);
    if (workerAuth.ok) return true;
  }
  return isAdminAuthenticated();
}
