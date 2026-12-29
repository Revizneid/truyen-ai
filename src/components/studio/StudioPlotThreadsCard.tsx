"use client";

import { useState } from "react";
import { GitBranch, Plus, Save, Trash2 } from "lucide-react";
import type {
  PlotThread,
  PlotThreadKind,
  PlotThreadStatus,
} from "@/types/novel";

const KIND_LABELS: Record<PlotThreadKind, string> = {
  main: "Tuyến chính",
  subplot: "Tuyến phụ",
  character_arc: "Tuyến nhân vật",
  mystery: "Bí ẩn dài hạn",
};

const STATUS_LABELS: Record<PlotThreadStatus, string> = {
  planted: "Đã gieo",
  active: "Đang chạy",
  climax: "Cao trào",
  resolved: "Đã giải quyết",
  parked: "Tạm gác",
};

export function StudioPlotThreadsCard({
  threads,
  busy,
  dbConnected,
  onChange,
  onSave,
}: {
  threads: PlotThread[];
  busy: boolean;
  dbConnected: boolean;
  onChange: (next: PlotThread[]) => void;
  onSave: () => void;
}) {
  const [kind, setKind] = useState<PlotThreadKind>("main");
  const [title, setTitle] = useState("");
  const [summary, setSummary] = useState("");
  const [focusCharacters, setFocusCharacters] = useState("");

  const handleAdd = () => {
    const cleanTitle = title.trim();
    if (!cleanTitle) return;
    onChange([
      ...threads,
      {
        id: `thread-${Date.now()}`,
        kind,
        title: cleanTitle,
        ...(summary.trim() ? { summary: summary.trim() } : {}),
        status: "active",
        ...(focusCharacters.trim()
          ? { focusCharacters: focusCharacters.trim() }
          : {}),
      },
    ]);
    setTitle("");
    setSummary("");
    setFocusCharacters("");
  };

  return (
    <section className="space-y-4 rounded-lg border border-hairline bg-elevated/60 p-4 sm:p-5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-3">
        <div className="flex items-center gap-2">
          <GitBranch className="h-4 w-4 text-ink" />
          <h2 className="font-serif text-base font-semibold text-ink">
            Tuyến mạch Chính – Phụ ({threads.length})
          </h2>
        </div>
        <button
          type="button"
          disabled={busy || !dbConnected}
          onClick={onSave}
          className="inline-flex items-center gap-1 rounded bg-accent px-3 py-1.5 font-medium text-accent-contrast hover:opacity-90 disabled:opacity-50 cursor-pointer"
        >
          <Save className="h-3.5 w-3.5" />
          <span>Lưu tuyến mạch</span>
        </button>
      </div>

      <div className="grid grid-cols-1 gap-2 rounded border border-hairline bg-page p-2.5 sm:grid-cols-6">
        <select
          value={kind}
          onChange={(e) => setKind(e.target.value as PlotThreadKind)}
          className="rounded border border-hairline bg-surface px-2 py-1.5 text-ink"
        >
          {(Object.keys(KIND_LABELS) as PlotThreadKind[]).map((k) => (
            <option key={k} value={k}>
              {KIND_LABELS[k]}
            </option>
          ))}
        </select>
        <input
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Tên tuyến truyện..."
          className="rounded border border-hairline bg-surface px-2.5 py-1.5 text-ink sm:col-span-2"
        />
        <input
          type="text"
          value={focusCharacters}
          onChange={(e) => setFocusCharacters(e.target.value)}
          placeholder="Nhân vật trọng tâm..."
          className="rounded border border-hairline bg-surface px-2.5 py-1.5 text-ink"
        />
        <input
          type="text"
          value={summary}
          onChange={(e) => setSummary(e.target.value)}
          placeholder="Mục tiêu / hướng phát triển..."
          className="rounded border border-hairline bg-surface px-2.5 py-1.5 text-ink"
        />
        <button
          type="button"
          onClick={handleAdd}
          className="inline-flex items-center justify-center gap-1 rounded border border-hairline bg-elevated px-2.5 py-1.5 font-medium text-ink hover:bg-surface cursor-pointer"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>Thêm</span>
        </button>
      </div>

      {threads.length === 0 ? (
        <p className="text-[11px] text-muted">
          Chưa có tuyến truyện nào. Thêm tuyến chính và tuyến phụ để gắn vào từng Beat Sheet và cảnh báo khi bị bỏ quên.
        </p>
      ) : (
        <ul className="grid grid-cols-1 gap-2 md:grid-cols-2">
          {threads.map((t) => (
            <li
              key={t.id}
              className="flex items-start justify-between gap-2 rounded border border-hairline bg-page p-2.5"
            >
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="rounded border border-hairline bg-surface px-1.5 py-0.5 text-[10px] text-muted">
                    {KIND_LABELS[t.kind]}
                  </span>
                  <span className="font-medium text-ink">{t.title}</span>
                  <select
                    value={t.status}
                    onChange={(e) =>
                      onChange(
                        threads.map((item) =>
                          item.id === t.id
                            ? {
                                ...item,
                                status: e.target.value as PlotThreadStatus,
                              }
                            : item
                        )
                      )
                    }
                    className="rounded border border-hairline bg-surface px-1.5 py-0.5 text-[10px] text-ink"
                  >
                    {(Object.keys(STATUS_LABELS) as PlotThreadStatus[]).map((s) => (
                      <option key={s} value={s}>
                        {STATUS_LABELS[s]}
                      </option>
                    ))}
                  </select>
                </div>
                {t.focusCharacters && (
                  <p className="text-[11px] text-muted">
                    Nhân vật: {t.focusCharacters}
                  </p>
                )}
                {t.summary && (
                  <p className="text-[11px] text-ink/85">{t.summary}</p>
                )}
              </div>
              <button
                type="button"
                aria-label={`Xóa tuyến ${t.title}`}
                onClick={() => onChange(threads.filter((item) => item.id !== t.id))}
                className="rounded border border-hairline p-1 text-muted hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

