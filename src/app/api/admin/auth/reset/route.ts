import { NextResponse } from "next/server";
import {
  ADMIN_COOKIE_NAME,
  getAdminCredential,
  isAdminAuthenticated,
  isAdminAuthEnabled,
} from "@/lib/auth";
import { ensureSchema, getSql, isDatabaseConfigured } from "@/lib/db";

export async function POST() {
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json({ error: "Phiên đăng nhập không hợp lệ." }, { status: 401 });
  }
  if (!isDatabaseConfigured()) {
    return NextResponse.json(
      { error: "Chức năng reset yêu cầu PostgreSQL." },
      { status: 503 }
    );
  }
  if (!isAdminAuthEnabled()) {
    return NextResponse.json(
      { error: "Chưa cấu hình mật khẩu mặc định ADMIN_PASSWORD." },
      { status: 400 }
    );
  }

  try {
    await ensureSchema();
    const credential = await getAdminCredential();
    const sql = getSql();
    await sql`
      INSERT INTO admin_credentials (id, password_hash, password_salt, revision, updated_at)
      VALUES (1, NULL, NULL, ${credential.revision + 1}, NOW())
      ON CONFLICT (id) DO UPDATE SET
        password_hash = NULL,
        password_salt = NULL,
        revision = admin_credentials.revision + 1,
        updated_at = NOW()
    `;

    const res = NextResponse.json({ ok: true, resetToEnvPassword: true });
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
      { error: "Không thể reset mật khẩu quản trị." },
      { status: 500 }
    );
  }
}
