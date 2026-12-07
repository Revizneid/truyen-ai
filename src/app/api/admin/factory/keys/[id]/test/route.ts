import { NextResponse } from "next/server";
import { isAdminAuthenticated } from "@/lib/auth";
import { isDatabaseConfigured } from "@/lib/db";
import {
  getDecryptedApiKeyByIdDb,
  recordKeyFailure,
  recordKeySuccess,
} from "@/lib/key-pool-repo";
import {
  GeminiLlmProvider,
  getDefaultGeminiModel,
  isGeminiDailyQuotaError,
  LlmProviderError,
} from "@/lib/llm-provider";

export async function POST(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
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
    const { id } = await context.params;
    const keyId = Number(id);
    if (!Number.isInteger(keyId) || keyId <= 0) {
      return NextResponse.json({ error: "Invalid key id" }, { status: 400 });
    }

    const record = await getDecryptedApiKeyByIdDb(keyId);
    if (!record) {
      return NextResponse.json({ error: "Key not found" }, { status: 404 });
    }
    if (record.provider !== "gemini") {
      return NextResponse.json(
        { error: "Chỉ hỗ trợ test trực tiếp cho Gemini API key." },
        { status: 400 }
      );
    }

    const model = getDefaultGeminiModel();
    const client = new GeminiLlmProvider(record.apiKey, model);
    const startedAt = Date.now();

    try {
      const text = await client.generateSingleModel(model, "Trả lời đúng 1 chữ: OK", {
        signal: new AbortController().signal,
        timeoutMs: 15_000,
        temperature: 0.1,
        maxOutputTokens: 32,
      });
      const latencyMs = Date.now() - startedAt;
      const usage = client.getLastTokenUsage();
      await recordKeySuccess({
        candidate: {
          id: record.id,
          source: "db",
          label: record.label,
          apiKey: record.apiKey,
          tier: "free",
          priority: 100,
          requestsToday: 0,
        },
        model,
        taskType: "key_test",
        promptTokens: usage.promptTokens,
        outputTokens: usage.outputTokens,
        durationMs: latencyMs,
      });

      return NextResponse.json({
        ok: true,
        keyId: record.id,
        label: record.label,
        model,
        latencyMs,
        responseText: text.slice(0, 60),
      });
    } catch (error) {
      const latencyMs = Date.now() - startedAt;
      const message = error instanceof Error ? error.message : "Test failed";
      const status = error instanceof LlmProviderError ? error.status ?? 500 : 500;
      const isDailyQuota = status === 429 && isGeminiDailyQuotaError(message);
      const isInvalidKey =
        status === 401 || status === 403 || /api key not valid/i.test(message);

      await recordKeyFailure({
        candidate: {
          id: record.id,
          source: "db",
          label: record.label,
          apiKey: record.apiKey,
          tier: "free",
          priority: 100,
          requestsToday: 0,
        },
        model,
        taskType: "key_test",
        statusCode: status,
        errorMessage: message,
        isDailyQuota,
        isInvalidKey,
        durationMs: latencyMs,
      });

      return NextResponse.json(
        {
          ok: false,
          keyId: record.id,
          label: record.label,
          model,
          latencyMs,
          error: message,
        },
        { status: status >= 400 && status < 600 ? status : 502 }
      );
    }
  } catch (error) {
    console.error(
      "POST /api/admin/factory/keys/[id]/test failed:",
      error instanceof Error ? error.message : "unknown error"
    );
    return NextResponse.json({ error: "Key test error" }, { status: 500 });
  }
}

