import type { Metadata } from "next";
import { SiteHeader } from "@/components/SiteHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { AdminClient } from "@/components/AdminClient";

export const metadata: Metadata = {
  title: "Quản trị truyện",
  description: "Trang quản lý truyện và chương cho Mộc Văn.",
};

export default function AdminPage() {
  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader />
      <main className="flex-1">
        <AdminClient />
      </main>
      <SiteFooter />
    </div>
  );
}

