import { NextResponse } from "next/server";
import {
  ADMIN_COOKIE_NAME,
  getAdminCredential,
  hashPassword,
  isAdminAuthenticated,
  verifyAdminPassword,
} from "@/lib/auth";
import { ensureSchema, getSql, isDatabaseConfigured } from "@/lib/db";

export async function POST(req: Request) {
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json({ error: "Phiên đăng nhập không hợp lệ." }, { status: 401 });
  }
  if (!isDatabaseConfigured()) {
    return NextResponse.json(
      { error: "Chức năng đổi mật khẩu yêu cầu PostgreSQL." },
      { status: 503 }
    );
  }

  try {
    const body = (await req.json()) as { currentPassword?: string; newPassword?: string };
    const currentPassword = body.currentPassword ?? "";
    const newPassword = body.newPassword ?? "";

    if (newPassword.length < 8 || newPassword.length > 128) {
      return NextResponse.json(
        { error: "Mật khẩu mới phải từ 8 đến 128 ký tự." },
        { status: 400 }
      );
    }
    if (!(await verifyAdminPassword(currentPassword))) {
      return NextResponse.json(
        { error: "Mật khẩu hiện tại không chính xác." },
        { status: 401 }
      );
    }

    await ensureSchema();
    const credential = await getAdminCredential();
    const { hash, salt } = hashPassword(newPassword);
    const sql = getSql();
    await sql`
      INSERT INTO admin_credentials (id, password_hash, password_salt, revision, updated_at)
      VALUES (1, ${hash}, ${salt}, ${credential.revision + 1}, NOW())
      ON CONFLICT (id) DO UPDATE SET
        password_hash = EXCLUDED.password_hash,
        password_salt = EXCLUDED.password_salt,
        revision = admin_credentials.revision + 1,
        updated_at = NOW()
    `;

    const res = NextResponse.json({ ok: true });
    res.cookies.set(ADMIN_COOKIE_NAME, "", {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 0,
    });
    return res;
  } catch {
    return NextResponse.json(
      { error: "Không thể đổi mật khẩu quản trị." },
      { status: 500 }
    );
  }
}
