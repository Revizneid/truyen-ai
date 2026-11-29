import { NextResponse } from "next/server";
import { incrementViewsDb } from "@/lib/novel-repo";

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as {
      slug?: string;
      chapterNumber?: number;
    };
    if (!body?.slug) {
      return NextResponse.json({ error: "Missing slug" }, { status: 400 });
    }
    await incrementViewsDb(body.slug, body.chapterNumber);
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}

