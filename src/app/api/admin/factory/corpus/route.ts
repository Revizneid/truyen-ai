import { NextResponse } from "next/server";
import { isAdminAuthenticated } from "@/lib/auth";
import { isDatabaseConfigured } from "@/lib/db";
import {
  deleteReferencePatternDb,
  deleteReferenceWorkDb,
  discoverTopNovelsForCorpusDb,
  distillAndSaveReferenceWorkDb,
  listReferenceCorpusDb,
  seedBuiltinReferenceCorpusDb,
} from "@/lib/reference-repo";
import type { FactoryProvider, ReferenceWorkSourceType } from "@/types/novel";

export const maxDuration = 180;

export async function GET(req: Request) {
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const { searchParams } = new URL(req.url);
    const data = await listReferenceCorpusDb({
      genre: searchParams.get("genre") ?? undefined,
      kind: searchParams.get("kind") ?? undefined,
      query: searchParams.get("q") ?? undefined,
    });
    return NextResponse.json({ ok: true, ...data });
  } catch (error) {
    console.error(
      "GET /api/admin/factory/corpus failed:",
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
      action?:
        | "seed_builtin"
        | "discover_top"
        | "distill"
        | "delete_work"
        | "delete_pattern";
      genre?: string;
      focus?: string;
      count?: number;
      preferredProvider?: FactoryProvider;
      title?: string;
      authorOrSource?: string;
      sourceType?: ReferenceWorkSourceType;
      sourceUrl?: string;
      rawText?: string;
      workId?: number;
      patternId?: number;
    };

    if (body.action === "seed_builtin") {
      const result = await seedBuiltinReferenceCorpusDb();
      return NextResponse.json({ ok: true, ...result });
    }

    if (body.action === "discover_top") {
      if (!body.genre?.trim()) {
        return NextResponse.json({ error: "Thiếu thể loại" }, { status: 400 });
      }
      const result = await discoverTopNovelsForCorpusDb({
        genre: body.genre.trim(),
        focus: body.focus,
        count: body.count,
        preferredProvider: body.preferredProvider,
      });
      return NextResponse.json({ ok: true, ...result });
    }

    if (body.action === "distill") {
      if (!body.title?.trim() || !body.genre?.trim()) {
        return NextResponse.json(
          { error: "Thiếu tên tác phẩm hoặc thể loại" },
          { status: 400 }
        );
      }
      const result = await distillAndSaveReferenceWorkDb({
        title: body.title.trim(),
        authorOrSource: body.authorOrSource,
        sourceType: body.sourceType ?? "manual",
        sourceUrl: body.sourceUrl,
        genre: body.genre.trim(),
        rawText: body.rawText,
        preferredProvider: body.preferredProvider,
      });
      return NextResponse.json({ ok: true, ...result });
    }

    if (body.action === "delete_work") {
      const workId = Number(body.workId);
      if (!Number.isInteger(workId) || workId <= 0) {
        return NextResponse.json({ error: "workId không hợp lệ" }, { status: 400 });
      }
      await deleteReferenceWorkDb(workId);
      return NextResponse.json({ ok: true });
    }

    if (body.action === "delete_pattern") {
      const patternId = Number(body.patternId);
      if (!Number.isInteger(patternId) || patternId <= 0) {
        return NextResponse.json({ error: "patternId không hợp lệ" }, { status: 400 });
      }
      await deleteReferencePatternDb(patternId);
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: "Action không hợp lệ" }, { status: 400 });
  } catch (error) {
    console.error(
      "POST /api/admin/factory/corpus failed:",
      error instanceof Error ? error.message : "unknown error"
    );
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Không thể xử lý yêu cầu Kho mẫu",
      },
      { status: 400 }
    );
  }
}

