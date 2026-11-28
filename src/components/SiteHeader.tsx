"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { BookMarked, BookOpen, Moon, Sun, Coffee } from "lucide-react";
import { useReader } from "@/components/ThemeProvider";

const THEME_META = {
  light: { label: "Sáng", Icon: Sun },
  sepia: { label: "Giấy", Icon: Coffee },
  dark: { label: "Tối", Icon: Moon },
} as const;

export function SiteHeader() {
  const pathname = usePathname();
  const { settings, cycleTheme, bookmarks, hydrated } = useReader();
  const { label, Icon } = THEME_META[settings.theme];

  return (
    <header className="sticky top-0 z-30 border-b border-hairline bg-page/90 backdrop-blur-md">
      <div className="mx-auto flex h-14 max-w-4xl items-center justify-between px-4 sm:px-6">
        <Link
          href="/"
          className="flex items-center gap-2.5 text-ink transition-opacity hover:opacity-75"
        >
          <BookOpen className="h-4 w-4 stroke-[1.75]" />
          <span className="font-serif text-lg font-semibold tracking-tight">
            Mộc Văn
          </span>
        </Link>

        <nav className="flex items-center gap-2 sm:gap-4 text-sm">
          <Link
            href="/"
            className={`rounded-md px-2.5 py-1.5 transition-colors ${
              pathname === "/"
                ? "text-ink font-medium"
                : "text-muted hover:text-ink"
            }`}
          >
            Thư viện
          </Link>
          <Link
            href="/tu-sach"
            className={`flex items-center gap-1.5 rounded-md px-2.5 py-1.5 transition-colors ${
              pathname === "/tu-sach"
                ? "text-ink font-medium"
                : "text-muted hover:text-ink"
            }`}
          >
            <BookMarked className="h-3.5 w-3.5 stroke-[1.75]" />
            <span>Tủ sách</span>
            {hydrated && bookmarks.length > 0 && (
              <span className="ml-0.5 rounded-full bg-surface px-1.5 py-0.5 font-mono text-[11px] text-muted border border-hairline">
                {bookmarks.length}
              </span>
            )}
          </Link>
          <Link
            href="/admin"
            className={`rounded-md px-2.5 py-1.5 transition-colors ${
              pathname === "/admin"
                ? "text-ink font-medium"
                : "text-muted hover:text-ink"
            }`}
          >
            Quản trị
          </Link>

          <button
            type="button"
            onClick={cycleTheme}
            title={`Chế độ hiển thị: ${label} (Nhấn để đổi)`}
            aria-label={`Đổi giao diện đọc, hiện tại: ${label}`}
            className="flex items-center gap-1.5 rounded-full border border-hairline bg-surface px-2.5 py-1 text-xs text-muted transition-colors hover:text-ink cursor-pointer"
          >
            <Icon className="h-3.5 w-3.5 stroke-[1.75]" />
            <span className="hidden sm:inline">{label}</span>
          </button>
        </nav>
      </div>
    </header>
  );
}

