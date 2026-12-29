"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowLeft, BookMarked, Bot, FlaskConical, KeyRound, Map } from "lucide-react";

export function StudioShellHeader({
  dbConnected,
  qaPendingTotal,
}: {
  dbConnected: boolean;
  qaPendingTotal?: number;
}) {
  const pathname = usePathname();
  const isKeys = pathname.startsWith("/admin/studio/keys");
  const isRegression = pathname.startsWith("/admin/studio/regression");
  const isCorpus = pathname.startsWith("/admin/studio/corpus");
  const isMap = pathname === "/admin/studio";

  return (
    <div className="border-b border-hairline bg-surface/60">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          <Link
            href="/admin"
            className="inline-flex items-center gap-1.5 rounded-md border border-hairline bg-page px-2.5 py-1.5 text-xs text-muted hover:text-ink"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Quản trị Truyện</span>
          </Link>
          <div className="flex items-center gap-2">
            <Bot className="h-4 w-4 text-ink" />
            <span className="font-serif text-base font-semibold text-ink">
              Mộc Văn Studio
            </span>
          </div>
          {!dbConnected && (
            <span className="rounded border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 font-mono text-[10px] text-amber-800 dark:text-amber-300">
              Chưa kết nối DB
            </span>
          )}
        </div>

        <nav className="flex flex-wrap items-center gap-1.5 text-xs">
          <Link
            href="/admin/studio"
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium transition-colors ${
              isMap
                ? "bg-accent text-accent-contrast"
                : "text-muted hover:bg-page hover:text-ink"
            }`}
          >
            <Map className="h-3.5 w-3.5" />
            <span>Studio Map</span>
            {typeof qaPendingTotal === "number" && qaPendingTotal > 0 && (
              <span className="rounded-full bg-amber-500/20 px-1.5 py-0.2 font-mono text-[10px] text-amber-800 dark:text-amber-300">
                {qaPendingTotal}
              </span>
            )}
          </Link>
          <Link
            href="/admin/studio/keys"
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium transition-colors ${
              isKeys
                ? "bg-accent text-accent-contrast"
                : "text-muted hover:bg-page hover:text-ink"
            }`}
          >
            <KeyRound className="h-3.5 w-3.5" />
            <span>API Keys & Quota</span>
          </Link>
          <Link
            href="/admin/studio/regression"
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium transition-colors ${
              isRegression
                ? "bg-accent text-accent-contrast"
                : "text-muted hover:bg-page hover:text-ink"
            }`}
          >
            <FlaskConical className="h-3.5 w-3.5" />
            <span>Hồi quy</span>
          </Link>
          <Link
            href="/admin/studio/corpus"
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium transition-colors ${
              isCorpus
                ? "bg-accent text-accent-contrast"
                : "text-muted hover:bg-page hover:text-ink"
            }`}
          >
            <BookMarked className="h-3.5 w-3.5" />
            <span>Kho mẫu</span>
          </Link>
        </nav>
      </div>
    </div>
  );
}

