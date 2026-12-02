import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

export const ADMIN_COOKIE_NAME = "mocvan_admin_session";
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export function verifyPasswordMatch(
  candidate: string,
  expected: string
): boolean {
  const a = Buffer.from(candidate);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export function signSessionToken(
  secret: string,
  nowMs = Date.now()
): string {
  const exp = String(nowMs + SESSION_TTL_MS);
  const sig = createHmac("sha256", secret).update(exp).digest("hex");
  return `${exp}.${sig}`;
}

export function verifySessionToken(
  token: string,
  secret: string,
  nowMs = Date.now()
): boolean {
  const parts = token.split(".");
  if (parts.length !== 2) return false;
  const [expStr, sig] = parts;
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || exp < nowMs) return false;

  const expectedSig = createHmac("sha256", secret).update(expStr).digest("hex");
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export function isWorkerAuthenticated(req: Request): { ok: true } | { ok: false; reason: "missing-config" | "unauthorized" } {
  const workerToken = process.env.FACTORY_WORKER_TOKEN?.trim();
  if (!workerToken) return { ok: false, reason: "missing-config" };
  const authHeader = req.headers.get("authorization") ?? "";
  if (!authHeader.startsWith("Bearer ")) return { ok: false, reason: "unauthorized" };
  const candidate = authHeader.slice(7).trim();
  return verifyPasswordMatch(candidate, workerToken)
    ? { ok: true }
    : { ok: false, reason: "unauthorized" };
}

// Bổ sung hàm hashPassword sử dụng scrypt
export function hashPassword(password: string): { hash: string; salt: string } {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(password, salt, 64).toString("hex");
  return { hash, salt };
}

// Bổ sung hàm verifyPassword để kiểm tra password và hash
export function verifyPassword(
  password: string,
  hashedPassword: string
): boolean {
  const [hash, salt] = hashedPassword.split(".");
  const verifyHash = scryptSync(password, salt, 64);
  return verifyHash.toString("hex") === hash;
}

export function verifyStoredPassword(
  candidate: string,
  hash: string,
  salt: string
): boolean {
  try {
    const a = Buffer.from(scryptSync(candidate, salt, 64).toString("hex"), "hex");
    const b = Buffer.from(hash, "hex");
    return a.length === b.length && timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

