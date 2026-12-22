"use client";

import { useState } from "react";
import type { ThemeMode } from "@/types/novel";

export function WorkbenchReaderPreview({
  title,
  paragraphs,
  wordCount,
}: {
  title: string;
  paragraphs: string[];
  wordCount: number;
}) {
  const [previewTheme, setPreviewTheme] = useState<ThemeMode | "inherit">("inherit");
  const [fontMode, setFontMode] = useState<"serif" | "sans">("serif");

  const displayTitle = title.replace(/^#\s*/, "").trim();

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-hairline bg-elevated/50 px-3 py-2 text-[11px]">
        <span className="text-muted">
          Chế độ đọc thử như độc giả ({wordCount.toLocaleString("vi-VN")} chữ)
        </span>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded border border-hairline bg-page p-0.5">
            {(
              [
                ["serif", "Lora (Sách)"],
                ["sans", "Inter (Hiện đại)"],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setFontMode(k)}
                className={`rounded px-2 py-0.5 cursor-pointer ${
                  fontMode === k ? "bg-accent text-accent-contrast" : "text-muted"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="flex rounded border border-hairline bg-page p-0.5">
            {(
              [
                ["inherit", "Theo trang"],
                ["light", "Sáng"],
                ["sepia", "Giấy"],
                ["dark", "Tối"],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setPreviewTheme(k)}
                className={`rounded px-2 py-0.5 cursor-pointer ${
                  previewTheme === k ? "bg-accent text-accent-contrast" : "text-muted"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <article
        data-theme={previewTheme === "inherit" ? undefined : previewTheme}
        className={`rounded-xl border border-hairline bg-page px-5 py-7 text-ink sm:px-9 sm:py-9 ${
          fontMode === "serif" ? "font-serif" : "font-sans"
        }`}
      >
        <header className="mb-8 border-b border-hairline pb-5 text-center">
          <h2 className="font-serif text-xl font-semibold tracking-tight text-ink sm:text-2xl">
            {displayTitle || "Chưa có tiêu đề chương"}
          </h2>
          <p className="mt-1.5 font-sans text-xs text-muted">
            ~{Math.max(1, Math.round(wordCount / 220))} phút đọc
          </p>
        </header>

        <div className="mx-auto max-w-[660px] space-y-5 text-[17px] leading-[1.85] text-ink">
          {paragraphs.map((para, idx) => {
            const trimmed = para.trim();
            if (!trimmed) return null;
            const headingMatch = trimmed.match(/^#{1,3}\s*(.+)$/);
            if (headingMatch) {
              return (
                <div
                  key={idx}
                  className="pt-4 pb-1 text-center font-mono text-xs tracking-widest text-muted"
                >
                  • • • {headingMatch[1]} • • •
                </div>
              );
            }
            return <p key={idx}>{trimmed}</p>;
          })}
        </div>
      </article>
    </div>
  );
}

