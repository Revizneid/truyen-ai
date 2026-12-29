import { NextResponse } from "next/server";
import { isAdminAuthenticated } from "@/lib/auth";
import { isDatabaseConfigured } from "@/lib/db";
import { updateMangaEpisodeStatusDb } from "@/lib/manga-repo";
import type { MangaEpisodeStatus } from "@/types/manga";

const ALLOWED_STATUSES = new Set<MangaEpisodeStatus>([
  "storyboard_draft",
  "qa_review",
  "published",
]);

export async function POST(
  req: Request,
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

  const { id } = await context.params;
  const episodeId = Number(id);
  if (!Number.isInteger(episodeId) || episodeId <= 0) {
    return NextResponse.json({ error: "Invalid episode id" }, { status: 400 });
  }

  try {
    const body = (await req.json()) as {
      novelSlug?: string;
      status?: MangaEpisodeStatus;
      publishAt?: string | null;
    };
    const novelSlug = body.novelSlug?.trim();
    const status = body.status ?? "published";

    if (!novelSlug || !ALLOWED_STATUSES.has(status)) {
      return NextResponse.json(
        { error: "Invalid novelSlug or status" },
        { status: 400 }
      );
    }

    const updated = await updateMangaEpisodeStatusDb({
      episodeId,
      novelSlug,
      status,
      publishAt: body.publishAt ?? null,
    });

    if (!updated) {
      return NextResponse.json({ error: "Episode not found" }, { status: 404 });
    }

    return NextResponse.json({ ok: true, episode: updated });
  } catch (err) {
    console.error("POST /api/admin/manga/episodes/[id]/publish failed:", err);
    return NextResponse.json({ error: "Database error" }, { status: 500 });
  }
}

