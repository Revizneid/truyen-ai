import { NextResponse } from "next/server";
import { getNovelFromStore } from "@/lib/novel-repo";
import {
  buildPublicNovelDownloadText,
  type PublicDownloadFormat,
} from "@/lib/novels";

function parseFormat(raw: string | null): PublicDownloadFormat {
  const value = (raw || "txt").toLowerCase();
  if (value === "md") return "md";
  if (value === "html") return "html";
  return "txt";
}

function parsePositiveInt(raw: string | null): number | undefined {
  if (!raw) return undefined;
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : undefined;
}

export async function GET(
  request: Request,
  context: { params: Promise<{ slug: string }> }
) {
  try {
    const { slug } = await context.params;
    const { searchParams } = new URL(request.url);
    const format = parseFormat(searchParams.get("format"));

    const singleChapter = parsePositiveInt(searchParams.get("chapter"));
    const fromChapter = parsePositiveInt(searchParams.get("from"));
    const toChapter = parsePositiveInt(searchParams.get("to"));
    const rawChapters = searchParams.get("chapters");

    const chapterNumbers = singleChapter
      ? [singleChapter]
      : rawChapters
        ? rawChapters
            .split(",")
            .slice(0, 5000)
            .map((part) => Number(part.trim()))
            .filter((n) => Number.isInteger(n) && n > 0)
        : undefined;

    const { novel } = await getNovelFromStore(slug);
    if (!novel) {
      return NextResponse.json(
        { error: "Không tìm thấy truyện" },
        { status: 404 }
      );
    }

    const { content, filename, chapterCount } = buildPublicNovelDownloadText(
      novel,
      {
        format,
        chapterNumbers,
        fromChapter,
        toChapter,
      }
    );
    if (chapterCount === 0) {
      return NextResponse.json(
        { error: "Không có chương công khai phù hợp để tải về" },
        { status: 404 }
      );
    }

    const contentType =
      format === "html"
        ? "text/html; charset=utf-8"
        : format === "md"
          ? "text/markdown; charset=utf-8"
          : "text/plain; charset=utf-8";

    return new NextResponse(content, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    console.error("GET /api/novels/[slug]/download failed:", error);
    return NextResponse.json(
      { error: "Không thể tải truyện lúc này" },
      { status: 500 }
    );
  }
}
