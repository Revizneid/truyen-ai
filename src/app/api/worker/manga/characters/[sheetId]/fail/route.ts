import { NextResponse } from "next/server";
import { isWorkerAuthenticated } from "@/lib/auth";
import { isDatabaseConfigured } from "@/lib/db";
import { failMangaCharacterSheetDb } from "@/lib/manga-repo";

export async function POST(
  req: Request,
  context: { params: Promise<{ sheetId: string }> }
) {
  const auth = isWorkerAuthenticated(req);
  if (!auth.ok) {
    return NextResponse.json(
      {
        error:
          auth.reason === "missing-config"
            ? "Worker authentication is not configured"
            : "Unauthorized",
      },
      { status: auth.reason === "missing-config" ? 503 : 401 }
    );
  }
  if (!isDatabaseConfigured()) {
    return NextResponse.json(
      { error: "DATABASE_URL is not configured" },
      { status: 503 }
    );
  }

  const { sheetId: rawId } = await context.params;
  const sheetId = Number(rawId);
  if (!Number.isInteger(sheetId) || sheetId <= 0) {
    return NextResponse.json({ error: "Invalid sheetId" }, { status: 400 });
  }

  try {
    const body = (await req.json().catch(() => ({}))) as {
      errorMessage?: string;
    };
    const errorMessage =
      body.errorMessage?.trim() || "ComfyUI character sheet generation failed";
    await failMangaCharacterSheetDb(sheetId, errorMessage);
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("POST /api/worker/manga/characters/[sheetId]/fail failed:", err);
    return NextResponse.json(
      { error: "Fail character sheet update failed" },
      { status: 500 }
    );
  }
}

