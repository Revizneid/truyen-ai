import { NextResponse } from "next/server";
import { isAdminAuthenticated } from "@/lib/auth";
import { isDatabaseConfigured } from "@/lib/db";
import { bootstrapStructuredBibleFromText } from "@/lib/context-packer";
import { getFactoryOverviewFromStore } from "@/lib/factory-repo";
import { resolveCloudProviderWithPool } from "@/lib/llm-provider";
import {
  buildCharacterVisualExtractionPrompt,
  buildFallbackCharacterVisuals,
  buildRawTextCharacterVisualExtractionPrompt,
  parseCharacterVisualExtractionOutput,
  type ExtractedCharacterVisual,
} from "@/lib/manga-characters";
import {
  deleteMangaCharacterSheetDb,
  getMangaConfigDb,
  listMangaCharacterSheetsDb,
  updateMangaCharacterSheetByIdDb,
  upsertMangaCharacterSheetDb,
} from "@/lib/manga-repo";
import { getNovelFromStore } from "@/lib/novel-repo";
import { DEFAULT_MANGA_ART_STYLE_PROMPT } from "@/types/manga";

export async function GET(req: Request) {
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { searchParams } = new URL(req.url);
  const novelSlug = searchParams.get("novelSlug")?.trim() ?? "";
  if (!novelSlug) {
    return NextResponse.json({ error: "Missing novelSlug" }, { status: 400 });
  }
  try {
    const sheets = await listMangaCharacterSheetsDb(novelSlug);
    return NextResponse.json({ sheets });
  } catch (err) {
    console.error("GET /api/admin/manga/characters failed:", err);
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
      action?: "extract" | "upsert";
      novelSlug?: string;
      useLlm?: boolean;
      entityId?: string;
      characterName?: string;
      appearancePrompt?: string;
      outfitPrompt?: string;
      referenceImageUrl?: string;
      seed?: number | null;
    };

    const novelSlug = body.novelSlug?.trim();
    if (!novelSlug) {
      return NextResponse.json({ error: "Missing novelSlug" }, { status: 400 });
    }

    if (body.action === "extract") {
      const [novelResult, overview, mangaConfig] = await Promise.all([
        getNovelFromStore(novelSlug),
        getFactoryOverviewFromStore({ novelSlug, jobLimit: 1 }),
        getMangaConfigDb(novelSlug),
      ]);
      const novel = novelResult.novel;

      if (!novel) {
        return NextResponse.json({ error: "Novel not found" }, { status: 404 });
      }
      const bible = overview.bibles.find((b) => b.novelSlug === novelSlug);
      let entities = (bible?.structuredEntities ?? []).filter(
        (e) => e.status !== "deceased"
      );

      if (entities.length === 0 && bible) {
        const bootstrapped = bootstrapStructuredBibleFromText({ bible });
        entities = bootstrapped.structuredEntities.filter(
          (e) => e.role !== "Thuật ngữ / Địa danh"
        );
      }

      const artStylePrompt =
        mangaConfig?.artStylePrompt ?? DEFAULT_MANGA_ART_STYLE_PROMPT;
      let extracted: ExtractedCharacterVisual[] =
        entities.length > 0 ? buildFallbackCharacterVisuals(entities) : [];
      let extractionMode: "llm" | "fallback" = "fallback";

      if (body.useLlm !== false) {
        const providerPref =
          overview.pipelines.find((p) => p.novelSlug === novelSlug)?.provider ??
          "gemini";
        const llm = await resolveCloudProviderWithPool(
          providerPref === "zai-web" ? "gemini" : providerPref,
          {
            role: "utility",
            taskType: "manga_char_sheet",
            novelSlug,
          }
        );

        if (llm) {
          const prompt =
            entities.length > 0
              ? buildCharacterVisualExtractionPrompt({
                novelTitle: novel.title,
                genre: novel.genre,
                artStylePrompt,
                entities: entities.slice(0, 20),
              })
              : buildRawTextCharacterVisualExtractionPrompt({
                novelTitle: novel.title,
                genre: novel.genre,
                artStylePrompt,
                charactersText: bible?.characters ?? "",
                synopsis: novel.synopsis ?? "",
                sampleChapterText: novel.chapters
                  .slice(0, 2)
                  .map((c) => `Chương ${c.number}: ${c.title}\n${c.content.join("\n")}`)
                  .join("\n\n"),
              });
          const controller = new AbortController();
          const rawText = await llm.generate(prompt, {
            signal: controller.signal,
            timeoutMs: 35_000,
            temperature: 0.4,
            maxOutputTokens: 2048,
            responseMimeType: "application/json",
            taskType: "manga_char_sheet",
          });
          const parsed = parseCharacterVisualExtractionOutput(rawText, entities);
          if (parsed.length > 0) {
            extracted = parsed;
            extractionMode = "llm";
          }
        }
      }

      if (extracted.length === 0) {
        return NextResponse.json(
          {
            error:
              "Không tìm thấy dữ liệu nhân vật trong Story Bible hay nội dung chương. Hãy thêm nhân vật thủ công hoặc bổ sung Story Bible.",
          },
          { status: 400 }
        );
      }

      const saved = [];
      for (const item of extracted) {
        saved.push(
          await upsertMangaCharacterSheetDb({
            novelSlug,
            entityId: item.entityId,
            characterName: item.characterName,
            appearancePrompt: item.appearancePrompt,
            outfitPrompt: item.outfitPrompt,
          })
        );
      }

      return NextResponse.json({
        ok: true,
        extractionMode,
        count: saved.length,
        sheets: saved,
      });
    }

    // Manual upsert
    const entityId =
      body.entityId?.trim() ||
      `char-${Date.now().toString(36)}`;
    const characterName = body.characterName?.trim();
    if (!characterName) {
      return NextResponse.json(
        { error: "Missing characterName" },
        { status: 400 }
      );
    }

    const sheet = await upsertMangaCharacterSheetDb({
      novelSlug,
      entityId,
      characterName,
      appearancePrompt: body.appearancePrompt ?? "",
      outfitPrompt: body.outfitPrompt ?? "",
      referenceImageUrl: body.referenceImageUrl ?? "",
      seed: body.seed ?? null,
    });

    return NextResponse.json({ ok: true, sheet });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Database error";
    console.error("POST /api/admin/manga/characters failed:", err);
    return NextResponse.json({ error: message }, { status: 500 });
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
      novelSlug?: string;
      characterName?: string;
      appearancePrompt?: string;
      outfitPrompt?: string;
      referenceImageUrl?: string;
      seed?: number | null;
    };
    const id = Number(body.id);
    const novelSlug = body.novelSlug?.trim();
    if (!Number.isInteger(id) || id <= 0 || !novelSlug) {
      return NextResponse.json(
        { error: "Missing id or novelSlug" },
        { status: 400 }
      );
    }

    const updated = await updateMangaCharacterSheetByIdDb({
      id,
      novelSlug,
      characterName: body.characterName,
      appearancePrompt: body.appearancePrompt,
      outfitPrompt: body.outfitPrompt,
      referenceImageUrl: body.referenceImageUrl,
      seed: body.seed,
    });

    if (!updated) {
      return NextResponse.json(
        { error: "Character sheet not found" },
        { status: 404 }
      );
    }
    return NextResponse.json({ ok: true, sheet: updated });
  } catch (err) {
    console.error("PATCH /api/admin/manga/characters failed:", err);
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
    const { searchParams } = new URL(req.url);
    const id = Number(searchParams.get("id"));
    const novelSlug = searchParams.get("novelSlug")?.trim() ?? "";
    if (!Number.isInteger(id) || id <= 0 || !novelSlug) {
      return NextResponse.json(
        { error: "Missing id or novelSlug" },
        { status: 400 }
      );
    }
    const deleted = await deleteMangaCharacterSheetDb(id, novelSlug);
    return NextResponse.json({ ok: true, deleted });
  } catch (err) {
    console.error("DELETE /api/admin/manga/characters failed:", err);
    return NextResponse.json({ error: "Database error" }, { status: 500 });
  }
}

