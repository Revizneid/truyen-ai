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
      <div className="mx-auto flex h-14 max-w-4xl items-center justify-between gap-2 px-3 sm:px-6">
        <Link
          href="/"
          className="flex shrink-0 items-center gap-2 whitespace-nowrap text-ink transition-opacity hover:opacity-75"
        >
          <BookOpen className="h-4 w-4 shrink-0 stroke-[1.75]" />
          <span className="font-serif text-base font-semibold tracking-tight sm:text-lg">
            Mộc Văn
          </span>
        </Link>

        <nav className="flex flex-wrap items-center justify-end gap-1 text-xs sm:gap-4 sm:text-sm">
          <Link
            href="/"
            className={`whitespace-nowrap rounded-md px-2 py-1.5 transition-colors sm:px-2.5 ${
              pathname === "/"
                ? "text-ink font-medium"
                : "text-muted hover:text-ink"
            }`}
          >
            Thư viện
          </Link>
          <Link
            href="/tu-sach"
            className={`flex items-center gap-1 whitespace-nowrap rounded-md px-2 py-1.5 transition-colors sm:gap-1.5 sm:px-2.5 ${
              pathname === "/tu-sach"
                ? "text-ink font-medium"
                : "text-muted hover:text-ink"
            }`}
          >
            <BookMarked className="h-3.5 w-3.5 shrink-0 stroke-[1.75]" />
            <span>Tủ sách</span>
            {hydrated && bookmarks.length > 0 && (
              <span className="ml-0.5 rounded-full bg-surface px-1.5 py-0.5 font-mono text-[11px] text-muted border border-hairline">
                {bookmarks.length}
              </span>
            )}
          </Link>
          <Link
            href="/admin"
            className={`whitespace-nowrap rounded-md px-2 py-1.5 transition-colors sm:px-2.5 ${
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
            className="flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-hairline bg-surface px-2.5 py-1 text-xs text-muted transition-colors hover:text-ink cursor-pointer"
          >
            <Icon className="h-3.5 w-3.5 stroke-[1.75]" />
            <span className="hidden sm:inline">{label}</span>
          </button>
        </nav>
      </div>
    </header>
  );
}

