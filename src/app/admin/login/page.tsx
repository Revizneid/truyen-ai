import type { Metadata } from "next";
import { SiteHeader } from "@/components/SiteHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { AdminLoginClient } from "@/components/AdminLoginClient";

export const metadata: Metadata = {
  title: "Đăng nhập Quản trị",
};

export default function AdminLoginPage() {
  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader />
      <main className="flex-1">
        <AdminLoginClient />
      </main>
      <SiteFooter />
    </div>
  );
}

