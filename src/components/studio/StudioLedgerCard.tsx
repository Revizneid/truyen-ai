"use client";

import { useState } from "react";
import { BookmarkCheck, CheckCircle2, CircleDot, Plus, Save, Trash2 } from "lucide-react";
import type { ContinuityLedgerItem } from "@/types/novel";

const KIND_LABELS: Record<ContinuityLedgerItem["kind"], string> = {
  hook: "Ngòi nổ",
  item: "Vật chứng",
  injury: "Thương tích",
  location: "Vị trí",
  promise: "Lời hẹn",
};

export function StudioLedgerCard({
  items,
  busy,
  dbConnected,
  onChange,
  onSave,
}: {
  items: ContinuityLedgerItem[];
  busy: boolean;
  dbConnected: boolean;
  onChange: (next: ContinuityLedgerItem[]) => void;
  onSave: () => void;
}) {
  const [kind, setKind] = useState<ContinuityLedgerItem["kind"]>("hook");
  const [title, setTitle] = useState("");
  const [detail, setDetail] = useState("");
  const [chapter, setChapter] = useState("");
  const [filter, setFilter] = useState<"all" | "open" | "resolved">("open");

  const handleAdd = () => {
    const clean = title.trim();
    if (!clean) return;
    const ch = Number(chapter);
    onChange([
      {
        id: `hook-${Date.now().toString(36)}`,
        kind,
        title: clean,
        ...(detail.trim() ? { detail: detail.trim() } : {}),
        status: "open",
        ...(Number.isInteger(ch) && ch > 0 ? { introducedChapter: ch } : {}),
      },
      ...items,
    ]);
    setTitle("");
    setDetail("");
    setChapter("");
  };

  const visibleItems = items.filter((item) =>
    filter === "all" ? true : item.status === filter
  );
  const openCount = items.filter((i) => i.status === "open").length;

  return (
    <section className="space-y-4 rounded-lg border border-hairline bg-elevated/60 p-4 sm:p-5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-3">
        <div className="flex items-center gap-2">
          <BookmarkCheck className="h-4 w-4 text-ink" />
          <h2 className="font-serif text-base font-semibold text-ink">
            Sổ cái Nhất quán ({openCount} đang mở / {items.length})
          </h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded border border-hairline bg-page p-0.5 text-[11px]">
            {(
              [
                ["open", `Đang mở (${openCount})`],
                ["resolved", `Đã giải quyết (${items.length - openCount})`],
                ["all", "Tất cả"],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setFilter(k)}
                className={`rounded px-2 py-1 cursor-pointer ${
                  filter === k ? "bg-accent text-accent-contrast" : "text-muted hover:text-ink"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <button
            type="button"
            disabled={busy || !dbConnected}
            onClick={onSave}
            className="inline-flex items-center gap-1 rounded bg-accent px-3 py-1.5 font-medium text-accent-contrast hover:opacity-90 disabled:opacity-50 cursor-pointer"
          >
            <Save className="h-3.5 w-3.5" />
            <span>Lưu sổ cái</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-2 rounded border border-hairline bg-page p-2.5 sm:grid-cols-6">
        <select
          aria-label="Loại mục sổ cái"
          value={kind}
          onChange={(e) => setKind(e.target.value as ContinuityLedgerItem["kind"])}
          className="rounded border border-hairline bg-surface px-2 py-1.5 text-ink"
        >
          {Object.entries(KIND_LABELS).map(([k, label]) => (
            <option key={k} value={k}>
              {label}
            </option>
          ))}
        </select>
        <input
          type="text"
          aria-label="Tiêu đề nút thắt hoặc trạng thái"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Ngòi nổ / vật chứng / thương tích..."
          className="rounded border border-hairline bg-surface px-2.5 py-1.5 text-ink sm:col-span-2"
        />
        <input
          type="text"
          aria-label="Chi tiết bổ sung"
          value={detail}
          onChange={(e) => setDetail(e.target.value)}
          placeholder="Chi tiết (tùy chọn)"
          className="rounded border border-hairline bg-surface px-2.5 py-1.5 text-ink"
        />
        <input
          type="number"
          min={1}
          aria-label="Chương xuất hiện"
          value={chapter}
          onChange={(e) => setChapter(e.target.value)}
          placeholder="Từ Ch."
          className="rounded border border-hairline bg-surface px-2.5 py-1.5 text-ink"
        />
        <button
          type="button"
          onClick={handleAdd}
          className="inline-flex items-center justify-center gap-1 rounded border border-hairline bg-elevated px-2.5 py-1.5 font-medium text-ink hover:bg-surface cursor-pointer"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>Thêm mục</span>
        </button>
      </div>

      {visibleItems.length === 0 ? (
        <p className="text-[11px] text-muted">
          Không có mục nào trong bộ lọc hiện tại. Chỉ các mục &quot;Đang mở&quot; mới được bơm tự động vào Context Packer.
        </p>
      ) : (
        <ul className="max-h-72 divide-y divide-hairline overflow-y-auto rounded border border-hairline bg-page">
          {visibleItems.map((item) => (
            <li
              key={item.id}
              className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
            >
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="rounded border border-hairline bg-surface px-1.5 py-0.5 font-mono text-[10px] text-muted">
                    {KIND_LABELS[item.kind]}
                  </span>
                  <span
                    className={`font-medium ${
                      item.status === "resolved" ? "line-through text-muted" : "text-ink"
                    }`}
                  >
                    {item.title}
                  </span>
                  {item.introducedChapter && (
                    <span className="font-mono text-[10px] text-muted">
                      (Ch.{item.introducedChapter})
                    </span>
                  )}
                </div>
                {item.detail && <p className="text-[11px] text-muted">{item.detail}</p>}
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    onChange(
                      items.map((x) =>
                        x.id === item.id
                          ? {
                              ...x,
                              status: x.status === "open" ? "resolved" : "open",
                            }
                          : x
                      )
                    )
                  }
                  className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[10px] font-medium cursor-pointer ${
                    item.status === "open"
                      ? "border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300"
                      : "border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300"
                  }`}
                >
                  {item.status === "open" ? (
                    <>
                      <CircleDot className="h-3 w-3" />
                      <span>Đánh dấu đã giải quyết</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="h-3 w-3" />
                      <span>Mở lại</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  aria-label={`Xóa mục ${item.title}`}
                  onClick={() => onChange(items.filter((x) => x.id !== item.id))}
                  className="rounded border border-hairline p-1 text-muted hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

