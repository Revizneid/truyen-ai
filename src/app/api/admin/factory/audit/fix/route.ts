import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { isAdminAuthenticated } from "@/lib/auth";
import { isDatabaseConfigured } from "@/lib/db";
import { updateAuditIssueStatusDb } from "@/lib/audit-repo";
import {
  buildAuditFixPrompt,
  findRelevantParagraphIndices,
  parseAuditFixOutput,
} from "@/lib/continuity-auditor";
import { CURRENT_PROMPT_VERSION } from "@/lib/factory";
import { pickAvailableCloudProvider } from "@/lib/factory-cloud";
import { getFactoryOverviewFromStore } from "@/lib/factory-repo";
import { getNovelFromStore, upsertChapterDb } from "@/lib/novel-repo";
import type { FactoryProvider, StoryAuditIssue } from "@/types/novel";

export const maxDuration = 120;

export async function GET(req: Request) {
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
    const url = new URL(req.url);
    const novelSlug = url.searchParams.get("novelSlug")?.trim();
    const chapterNumber = Number(url.searchParams.get("chapterNumber"));
    const evidence = url.searchParams.get("evidence") ?? "";
    const message = url.searchParams.get("message") ?? "";

    if (!novelSlug || !Number.isInteger(chapterNumber) || chapterNumber <= 0) {
      return NextResponse.json(
        { error: "Thiếu novelSlug hoặc chapterNumber hợp lệ." },
        { status: 400 }
      );
    }

    const { novel } = await getNovelFromStore(novelSlug);
    if (!novel) {
      return NextResponse.json({ error: "Không tìm thấy truyện." }, { status: 404 });
    }
    const chapter = novel.chapters.find((c) => c.number === chapterNumber);
    if (!chapter) {
      return NextResponse.json(
        { error: `Không tìm thấy Chương ${chapterNumber}.` },
        { status: 404 }
      );
    }

    const suggestedParagraphIndices = findRelevantParagraphIndices(
      chapter.content,
      evidence,
      message,
      6
    );

    return NextResponse.json({
      ok: true,
      chapter: {
        number: chapter.number,
        title: chapter.title,
        content: chapter.content,
        updatedAt: chapter.updatedAt,
        isPublished: chapter.isPublished ?? true,
        publishAt: chapter.publishAt ?? null,
      },
      suggestedParagraphIndices,
    });
  } catch (error) {
    console.error(
      "GET /api/admin/factory/audit/fix failed:",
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
    const body = (await req.json().catch(() => ({}))) as {
      novelSlug?: string;
      chapterNumber?: number;
      paragraphs?: string[];
      issue?: Pick<
        StoryAuditIssue,
        "category" | "severity" | "chapterNumbers" | "evidence" | "message" | "suggestion"
      >;
      userInstruction?: string;
      focusParagraphIndices?: number[];
      provider?: FactoryProvider;
    };

    const novelSlug = body.novelSlug?.trim();
    const chapterNumber = Number(body.chapterNumber);
    if (
      !novelSlug ||
      !Number.isInteger(chapterNumber) ||
      chapterNumber <= 0 ||
      !body.issue
    ) {
      return NextResponse.json(
        { error: "Thiếu novelSlug, chapterNumber hoặc thông tin lỗi cần sửa." },
        { status: 400 }
      );
    }

    const [{ novel }, overview] = await Promise.all([
      getNovelFromStore(novelSlug),
      getFactoryOverviewFromStore({ novelSlug, jobLimit: 1 }),
    ]);
    if (!novel) {
      return NextResponse.json({ error: "Không tìm thấy truyện." }, { status: 404 });
    }
    const chapter = novel.chapters.find((c) => c.number === chapterNumber);
    if (!chapter) {
      return NextResponse.json(
        { error: `Không tìm thấy Chương ${chapterNumber}.` },
        { status: 404 }
      );
    }

    const paragraphs =
      Array.isArray(body.paragraphs) && body.paragraphs.length > 0
        ? body.paragraphs.map((p) => String(p ?? ""))
        : chapter.content;

    const bible = overview.bibles.find((b) => b.novelSlug === novelSlug) ?? null;
    const pipeline = overview.pipelines.find((p) => p.novelSlug === novelSlug) ?? null;
    const summaries = overview.summaries.filter((s) => s.novelSlug === novelSlug);

    const relatedNums = new Set(
      (body.issue.chapterNumbers ?? []).filter((n) => n !== chapterNumber)
    );
    relatedNums.add(chapterNumber - 1);
    relatedNums.add(chapterNumber + 1);
    const neighborSummaries = summaries
      .filter((s) => relatedNums.has(s.chapterNumber))
      .sort((a, b) => a.chapterNumber - b.chapterNumber)
      .slice(0, 4)
      .map((s) => ({
        chapterNumber: s.chapterNumber,
        summary: s.summary,
        keyEvents: s.keyEvents,
      }));

    const focusParagraphIndices =
      Array.isArray(body.focusParagraphIndices) && body.focusParagraphIndices.length > 0
        ? body.focusParagraphIndices
        : findRelevantParagraphIndices(
            paragraphs,
            body.issue.evidence ?? "",
            body.issue.message ?? "",
            6
          );

    const picked = await pickAvailableCloudProvider(
      body.provider ?? pipeline?.provider,
      {
        role: "writer",
        taskType: "audit",
        novelSlug,
      }
    );
    if (!picked) {
      return NextResponse.json(
        { error: "Chưa cấu hình API key cloud (Gemini hoặc Z.ai API)." },
        { status: 400 }
      );
    }

    const prompt = buildAuditFixPrompt({
      novelTitle: novel.title,
      chapterNumber,
      chapterTitle: chapter.title,
      paragraphs,
      issue: body.issue,
      userInstruction: body.userInstruction,
      bible,
      neighborSummaries,
      focusParagraphIndices,
    });

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 90_000);
    try {
      const raw = await picked.provider.generate(prompt, {
        signal: controller.signal,
        timeoutMs: 85_000,
        temperature: 0.45,
        maxOutputTokens: 8192,
        thinkingBudget: 512,
        responseMimeType: "application/json",
        taskType: "audit",
        promptVersion: CURRENT_PROMPT_VERSION,
      });

      const proposal = parseAuditFixOutput(raw);
      if (!proposal) {
        return NextResponse.json(
          { error: "AI không trả về đề xuất JSON hợp lệ. Vui lòng thử lại." },
          { status: 502 }
        );
      }

      return NextResponse.json({
        ok: true,
        proposal,
        modelUsed: picked.provider.getLastUsedModel?.() ?? picked.providerType,
        keyUsed: picked.provider.getLastUsedKeyLabel?.(),
      });
    } finally {
      clearTimeout(timer);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "AI fix failed";
    console.error("POST /api/admin/factory/audit/fix failed:", message);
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
    const body = (await req.json().catch(() => ({}))) as {
      novelSlug?: string;
      chapterNumber?: number;
      title?: string;
      content?: string[];
      runId?: number;
      issueId?: string;
      markResolved?: boolean;
    };

    const novelSlug = body.novelSlug?.trim();
    const chapterNumber = Number(body.chapterNumber);
    if (!novelSlug || !Number.isInteger(chapterNumber) || chapterNumber <= 0) {
      return NextResponse.json(
        { error: "Thiếu novelSlug hoặc chapterNumber hợp lệ." },
        { status: 400 }
      );
    }
    if (!Array.isArray(body.content) || body.content.length === 0) {
      return NextResponse.json(
        { error: "Nội dung chương không được để trống." },
        { status: 400 }
      );
    }
    if (body.content.length > 2000 || body.content.some((p) => typeof p !== "string" || p.length > 20_000)) {
      return NextResponse.json({ error: "Nội dung đoạn văn vượt giới hạn." }, { status: 400 });
    }

    const { novel } = await getNovelFromStore(novelSlug);
    if (!novel) {
      return NextResponse.json({ error: "Không tìm thấy truyện." }, { status: 404 });
    }
    const existing = novel.chapters.find((c) => c.number === chapterNumber);
    if (!existing) {
      return NextResponse.json(
        { error: `Không tìm thấy Chương ${chapterNumber}.` },
        { status: 404 }
      );
    }

    const cleanParagraphs = body.content.map((p) => p.trim()).filter(Boolean);
    if (cleanParagraphs.length === 0) {
      return NextResponse.json(
        { error: "Nội dung chương không được để trống." },
        { status: 400 }
      );
    }

    // upsertChapterDb automatically archives the previous chapter version in chapter_revisions.
    await upsertChapterDb(novelSlug, {
      number: chapterNumber,
      title: body.title?.trim() || existing.title,
      content: cleanParagraphs,
      updatedAt: new Date().toISOString().slice(0, 10),
      isPublished: existing.isPublished ?? true,
      publishAt: existing.publishAt ?? null,
    });

    let updatedRun = null;
    if (
      body.markResolved &&
      Number.isInteger(body.runId) &&
      (body.runId ?? 0) > 0 &&
      body.issueId?.trim()
    ) {
      updatedRun = await updateAuditIssueStatusDb({
        runId: body.runId!,
        issueId: body.issueId.trim(),
        status: "resolved",
      });
    }

    revalidatePath("/");
    revalidatePath("/tu-sach");
    revalidatePath(`/truyen/${novelSlug}`);
    revalidatePath(`/truyen/${novelSlug}/${chapterNumber}`);

    return NextResponse.json({
      ok: true,
      updatedRun,
      paragraphCount: cleanParagraphs.length,
    });
  } catch (error) {
    console.error(
      "PATCH /api/admin/factory/audit/fix failed:",
      error instanceof Error ? error.message : "unknown error"
    );
    return NextResponse.json({ error: "Database error" }, { status: 500 });
  }
}

