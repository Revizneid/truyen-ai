import { NextResponse } from "next/server";
import { isAdminAuthenticated } from "@/lib/auth";
import { isDatabaseConfigured } from "@/lib/db";
import {
  addApiKeysDb,
  deleteApiKeyDb,
  listApiKeysForAdminDb,
  updateApiKeyDb,
} from "@/lib/key-pool-repo";
import type { AiKeyTier } from "@/types/novel";

interface IncomingKeyInput {
  provider?: "gemini" | "zai-api";
  label?: string;
  accountHint?: string;
  apiKey?: string;
  tier?: AiKeyTier;
  priority?: number;
}

export async function GET() {
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    const data = await listApiKeysForAdminDb();
    return NextResponse.json({
      ok: true,
      dbConnected: isDatabaseConfigured(),
      ...data,
    });
  } catch (error) {
    console.error(
      "GET /api/admin/factory/keys failed:",
      error instanceof Error ? error.message : "unknown error"
    );
    return NextResponse.json({ error: "Database error" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!isDatabaseConfigured()) {
    return NextResponse.json(
      { error: "DATABASE_URL is not configured" },
      { status: 503 }
    );
  }

  try {
    const body = (await req.json()) as {
      entries?: IncomingKeyInput[];
      bulkText?: string;
      provider?: "gemini" | "zai-api";
      label?: string;
      accountHint?: string;
      apiKey?: string;
      tier?: AiKeyTier;
      priority?: number;
    };

    const normalized: Array<{
      provider: "gemini" | "zai-api";
      label: string;
      accountHint: string;
      apiKey: string;
      tier: AiKeyTier;
      priority: number;
    }> = [];

    if (typeof body.bulkText === "string" && body.bulkText.trim()) {
      const lines = body.bulkText
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
        .slice(0, 50);

      lines.forEach((line, index) => {
        const parts = line.split("|").map((p) => p.trim());
        if (parts.length >= 2) {
          const [label, apiKey, tierRaw, accountHint] = parts;
          if (apiKey && apiKey.length >= 10) {
            normalized.push({
              provider: body.provider === "zai-api" ? "zai-api" : "gemini",
              label: label || `Tài khoản #${index + 1}`,
              accountHint: accountHint ?? "",
              apiKey,
              tier: tierRaw === "paid" ? "paid" : "free",
              priority: 100 + index,
            });
          }
        } else if (line.length >= 10) {
          normalized.push({
            provider: body.provider === "zai-api" ? "zai-api" : "gemini",
            label: `Gemini Key #${index + 1}`,
            accountHint: "",
            apiKey: line,
            tier: body.tier === "paid" ? "paid" : "free",
            priority: 100 + index,
          });
        }
      });
    } else if (Array.isArray(body.entries)) {
      for (const item of body.entries.slice(0, 50)) {
        if (!item?.apiKey || item.apiKey.trim().length < 10) continue;
        normalized.push({
          provider: item.provider === "zai-api" ? "zai-api" : "gemini",
          label: item.label?.trim() || "Gemini Key",
          accountHint: item.accountHint?.trim() || "",
          apiKey: item.apiKey.trim(),
          tier: item.tier === "paid" ? "paid" : "free",
          priority: Number(item.priority) || 100,
        });
      }
    } else if (typeof body.apiKey === "string" && body.apiKey.trim().length >= 10) {
      normalized.push({
        provider: body.provider === "zai-api" ? "zai-api" : "gemini",
        label: body.label?.trim() || "Gemini Key",
        accountHint: body.accountHint?.trim() || "",
        apiKey: body.apiKey.trim(),
        tier: body.tier === "paid" ? "paid" : "free",
        priority: Number(body.priority) || 100,
      });
    }

    if (normalized.length === 0) {
      return NextResponse.json(
        { error: "Không tìm thấy API key hợp lệ (tối thiểu 10 ký tự)." },
        { status: 400 }
      );
    }

    const result = await addApiKeysDb(normalized);
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    console.error(
      "POST /api/admin/factory/keys failed:",
      error instanceof Error ? error.message : "unknown error"
    );
    return NextResponse.json({ error: "Database error" }, { status: 500 });
  }
}

export async function PATCH(req: Request) {
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!isDatabaseConfigured()) {
    return NextResponse.json(
      { error: "DATABASE_URL is not configured" },
      { status: 503 }
    );
  }

  try {
    const body = (await req.json()) as {
      id?: number;
      label?: string;
      accountHint?: string;
      tier?: AiKeyTier;
      priority?: number;
      enabled?: boolean;
      clearCooldown?: boolean;
    };
    const id = Number(body?.id);
    if (!Number.isInteger(id) || id <= 0) {
      return NextResponse.json({ error: "Invalid key id" }, { status: 400 });
    }
    const ok = await updateApiKeyDb(id, {
      label: body.label,
      accountHint: body.accountHint,
      tier: body.tier,
      priority: body.priority,
      enabled: body.enabled,
      clearCooldown: body.clearCooldown,
    });
    if (!ok) {
      return NextResponse.json({ error: "Key not found" }, { status: 404 });
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error(
      "PATCH /api/admin/factory/keys failed:",
      error instanceof Error ? error.message : "unknown error"
    );
    return NextResponse.json({ error: "Database error" }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!isDatabaseConfigured()) {
    return NextResponse.json(
      { error: "DATABASE_URL is not configured" },
      { status: 503 }
    );
  }

  try {
    const body = (await req.json()) as { id?: number };
    const id = Number(body?.id);
    if (!Number.isInteger(id) || id <= 0) {
      return NextResponse.json({ error: "Invalid key id" }, { status: 400 });
    }
    await deleteApiKeyDb(id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error(
      "DELETE /api/admin/factory/keys failed:",
      error instanceof Error ? error.message : "unknown error"
    );
    return NextResponse.json({ error: "Database error" }, { status: 500 });
  }
}

