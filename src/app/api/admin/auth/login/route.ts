import { NextResponse } from "next/server";
import {
  ADMIN_COOKIE_NAME,
  createAdminSessionCookieValue,
  isAdminAuthEnabled,
  verifyPasswordMatch,
} from "@/lib/auth";

export async function POST(req: Request) {
  if (!isAdminAuthEnabled()) {
    return NextResponse.json({ ok: true, authEnabled: false });
  }

  try {
    const body = (await req.json()) as { password?: string };
    const candidate = body.password ?? "";
    const expected = process.env.ADMIN_PASSWORD?.trim() ?? "";

    if (!verifyPasswordMatch(candidate, expected)) {
      return NextResponse.json(
        { error: "Mật khẩu quản trị không chính xác." },
        { status: 401 }
      );
    }

    const token = createAdminSessionCookieValue();
    const res = NextResponse.json({ ok: true, authEnabled: true });
    res.cookies.set(ADMIN_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 7 * 24 * 60 * 60,
    });
    return res;
  } catch {
    return NextResponse.json(
      { error: "Dữ liệu đăng nhập không hợp lệ." },
      { status: 400 }
    );
  }
}

