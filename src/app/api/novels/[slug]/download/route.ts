import { NextResponse } from "next/server";
import { getNovelFromStore } from "@/lib/novel-repo";
import {
  buildPublicNovelDownloadText,
  type PublicDownloadFormat,
} from "@/lib/novels";

export async function GET(
  request: Request,
  context: { params: Promise<{ slug: string }> }
) {
  try {
    const { slug } = await context.params;
    const { searchParams } = new URL(request.url);
    const rawFormat = (searchParams.get("format") || "txt").toLowerCase();
    const format: PublicDownloadFormat = rawFormat === "md" ? "md" : "txt";

    const { novel } = await getNovelFromStore(slug);
    if (!novel) {
      return NextResponse.json(
        { error: "Không tìm thấy truyện" },
        { status: 404 }
      );
    }

    const { content, filename, chapterCount } = buildPublicNovelDownloadText(
      novel,
      format
    );
    if (chapterCount === 0) {
      return NextResponse.json(
        { error: "Truyện chưa có chương công khai để tải về" },
        { status: 404 }
      );
    }

    const contentType =
      format === "md"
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

