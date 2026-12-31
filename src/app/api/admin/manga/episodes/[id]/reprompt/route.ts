import { NextResponse } from "next/server";
import { isAdminAuthenticated } from "@/lib/auth";
import { isDatabaseConfigured } from "@/lib/db";
import { getFactoryOverviewFromStore } from "@/lib/factory-repo";
import { resolveCloudProviderWithPool } from "@/lib/llm-provider";
import { buildPanelPromptFromStoryBeatPrompt } from "@/lib/manga-adapter";
import { listMangaCharacterSheetsDb } from "@/lib/manga-repo";
import type { MangaCameraAngle, MangaPanelLayoutType } from "@/types/manga";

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
      novelSlug?: string;
      storyBeat?: string;
      cameraAngle?: MangaCameraAngle;
      layoutType?: MangaPanelLayoutType;
      characterIds?: string[];
      dialoguePreview?: string;
    };

    const novelSlug = body.novelSlug?.trim();
    const storyBeat = body.storyBeat?.trim();
    if (!novelSlug || !storyBeat) {
      return NextResponse.json(
        { error: "Thiếu novelSlug hoặc nội dung Mạch truyện (Story Beat)." },
        { status: 400 }
      );
    }

    const [overview, sheets] = await Promise.all([
      getFactoryOverviewFromStore({ novelSlug, jobLimit: 1 }),
      listMangaCharacterSheetsDb(novelSlug),
    ]);

    const providerPref =
      overview.pipelines.find((p) => p.novelSlug === novelSlug)?.provider ??
      "gemini";
    const llm = await resolveCloudProviderWithPool(
      providerPref === "zai-web" ? "gemini" : providerPref,
      {
        role: "utility",
        taskType: "manga_storyboard",
        novelSlug,
      }
    );

    if (!llm) {
      return NextResponse.json(
        { error: "Chưa cấu hình LLM provider để tạo lại prompt." },
        { status: 503 }
      );
    }

    const sheetMap = new Map(sheets.map((s) => [s.entityId, s.characterName]));
    const characterNames = (body.characterIds ?? [])
      .map((id) => sheetMap.get(id))
      .filter((n): n is string => Boolean(n));

    const prompt = buildPanelPromptFromStoryBeatPrompt({
      storyBeat,
      cameraAngle: body.cameraAngle ?? "medium",
      layoutType: body.layoutType ?? "half",
      characterNames,
      dialoguePreview: body.dialoguePreview,
    });

    const raw = await llm.generate(prompt, {
      signal: req.signal,
      timeoutMs: 25_000,
      temperature: 0.4,
      maxOutputTokens: 256,
      taskType: "manga_storyboard",
    });

    const visualPrompt = raw
      .trim()
      .replace(/^["'`]+|["'`]+$/g, "")
      .replace(/\s+/g, " ");

    return NextResponse.json({ ok: true, visualPrompt });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Reprompt error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

