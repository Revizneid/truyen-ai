"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { BookOpen, ClipboardList, Image as ImageIcon, ListChecks, Settings2, ShieldCheck } from "lucide-react";
import type { Novel } from "@/types/novel";

const WORKSPACE_TABS = [
  { key: "plan", label: "Kế hoạch & Beat Sheet", icon: ListChecks },
  { key: "queue", label: "Hàng đợi & Duyệt QA", icon: ClipboardList },
  { key: "bible", label: "Story Bible & Trí nhớ", icon: BookOpen },
  { key: "manga", label: "Manga Studio", icon: ImageIcon },
  { key: "audit", label: "Rà soát Logic", icon: ShieldCheck },
  { key: "settings", label: "Nguồn AI & Cài đặt", icon: Settings2 },
] as const;

export function StudioNovelTabs({
  currentSlug,
  novels,
}: {
  currentSlug: string;
  novels: Novel[];
}) {
  const pathname = usePathname();
  const router = useRouter();

  const segments = pathname.split("/").filter(Boolean);
  const currentTab = segments[3] || "queue";
  const safeTab = WORKSPACE_TABS.some((t) => t.key === currentTab)
    ? currentTab
    : "queue";

  const currentNovel = novels.find((n) => n.slug === currentSlug);

  return (
    <div className="border-b border-hairline bg-elevated/50">
      <div className="mx-auto max-w-6xl space-y-3 px-4 py-4 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex w-full min-w-0 flex-wrap items-center gap-2.5 sm:w-auto">
            <label htmlFor="studio-novel-select" className="text-xs font-medium text-muted">
              Dự án:
            </label>
            <select
              id="studio-novel-select"
              value={currentSlug}
              onChange={(e) => {
                const nextSlug = e.target.value;
                if (nextSlug && nextSlug !== currentSlug) {
                  router.push(`/admin/studio/${encodeURIComponent(nextSlug)}/${safeTab}`);
                }
              }}
              className="w-full min-w-0 max-w-full rounded-md border border-hairline bg-page px-3 py-1.5 text-sm font-medium text-ink sm:w-auto"
            >
              {novels.map((n) => (
                <option key={n.slug} value={n.slug}>
                  {n.title} ({n.chapters.length} ch. • {n.status})
                </option>
              ))}
            </select>
            {currentNovel && (
              <Link
                href={`/truyen/${encodeURIComponent(currentNovel.slug)}`}
                className="rounded border border-hairline px-2 py-1 text-[11px] text-muted hover:text-ink"
              >
                Xem trang đọc
              </Link>
            )}
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5 text-xs">
          {WORKSPACE_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = safeTab === tab.key;
            return (
              <Link
                key={tab.key}
                href={`/admin/studio/${encodeURIComponent(currentSlug)}/${tab.key}`}
                className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 font-medium transition-colors ${
                  active
                    ? "border-ink bg-accent text-accent-contrast"
                    : "border-hairline bg-page text-muted hover:bg-surface hover:text-ink"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{tab.label}</span>
              </Link>
            );
          })}
        </div>
      </div>
    </div>
  );
}

