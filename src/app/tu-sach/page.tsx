import type { Metadata } from "next";
import { NOVELS } from "@/data/novels";
import { SiteHeader } from "@/components/SiteHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { BookshelfClient } from "@/components/BookshelfClient";

export const metadata: Metadata = {
  title: "Tủ sách",
  description: "Danh sách truyện đang đọc và đã lưu của bạn.",
};

export default function BookshelfPage() {
  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader />
      <main className="flex-1">
        <BookshelfClient novels={NOVELS} />
      </main>
      <SiteFooter />
    </div>
  );
}

