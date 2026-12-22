"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Clock, RefreshCw } from "lucide-react";
import { apiFetch, formatApiErrorMessage } from "@/lib/api-fetch";
import { useStudioToast } from "@/components/studio/StudioToastProvider";
import type { FactoryScheduleDay } from "@/types/novel";

function toVietnamDateTimeInput(value: string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}T${get("hour")}:${get("minute")}`;
}

export function StudioScheduleCard({
  novelSlug,
  initialDays,
  dbConnected,
}: {
  novelSlug: string;
  initialDays: FactoryScheduleDay[];
  dbConnected: boolean;
}) {
  const router = useRouter();
  const { showNotice } = useStudioToast();
  const [days, setDays] = useState<FactoryScheduleDay[]>(initialDays);
  const [loading, setLoading] = useState(false);
  const [updatingChapter, setUpdatingChapter] = useState<number | null>(null);
  const [draftAt, setDraftAt] = useState<Record<number, string>>({});

  const refreshSchedule = async () => {
    if (!dbConnected) return;
    setLoading(true);
    try {
      const data = await apiFetch<{ days?: FactoryScheduleDay[] }>(
        `/api/admin/factory/schedule?novelSlug=${encodeURIComponent(novelSlug)}`
      );
      setDays(data.days ?? []);
    } catch (error) {
      showNotice(
        formatApiErrorMessage(error, "Bấm Làm mới để tải lại lịch đăng."),
        "error"
      );
    } finally {
      setLoading(false);
    }
  };

  const handleUpdateSchedule = async (chapterNumber: number, publishAt: string) => {
    if (!dbConnected || !publishAt) return;
    setUpdatingChapter(chapterNumber);
    try {
      await apiFetch("/api/admin/factory/schedule", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          novelSlug,
          chapterNumber,
          publishAt,
        }),
      });
      showNotice(`Đã đổi giờ xuất bản Chương ${chapterNumber}.`);
      await refreshSchedule();
      router.refresh();
    } catch (error) {
      showNotice(formatApiErrorMessage(error), "error");
    } finally {
      setUpdatingChapter(null);
    }
  };

  return (
    <section className="rounded-lg border border-hairline bg-elevated/60 p-4 sm:p-5 text-xs">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-3">
        <div className="flex items-center gap-2">
          <Clock className="h-4 w-4 text-muted" />
          <h3 className="font-serif text-base font-semibold text-ink">
            Lịch xuất bản 7 ngày (giờ VN)
          </h3>
        </div>
        <button
          type="button"
          disabled={loading || !dbConnected}
          onClick={() => void refreshSchedule()}
          className="inline-flex items-center gap-1 rounded border border-hairline bg-page px-2.5 py-1 text-xs text-ink hover:bg-surface disabled:opacity-50 cursor-pointer"
        >
          <RefreshCw className={`h-3 w-3 ${loading ? "animate-spin" : ""}`} />
          <span>Làm mới</span>
        </button>
      </div>

      {loading ? (
        <p className="py-4 text-center text-xs text-muted">
          Đang tải lịch xuất bản...
        </p>
      ) : days.length === 0 ? (
        <p className="py-4 text-center text-xs text-muted">
          Chưa có dữ liệu lịch xuất bản trong 7 ngày tới.
        </p>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {days.map((day) => (
            <div key={day.date} className="rounded-lg border border-hairline bg-page p-3">
              <div className="mb-2 flex items-center justify-between">
                <span className="font-mono text-xs text-muted">
                  {new Date(`${day.date}T00:00:00Z`).toLocaleDateString("vi-VN", {
                    timeZone: "UTC",
                    weekday: "short",
                    month: "numeric",
                    day: "numeric",
                  })}
                </span>
                <span
                  className={`rounded px-2 py-0.5 text-[10px] ${
                    day.empty
                      ? "border border-hairline bg-surface text-muted"
                      : "bg-accent text-accent-contrast"
                  }`}
                >
                  {day.empty ? "Trống" : "Có lịch"}
                </span>
              </div>

              {!day.empty && (
                <div className="space-y-2">
                  {day.entries.map((entry) => (
                    <div
                      key={`${entry.kind}-${entry.novelSlug}-${entry.chapterNumber}`}
                      className="rounded border border-hairline bg-surface p-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <span className="block font-mono text-[11px] text-muted">
                            {entry.kind === "chapter"
                              ? `Chương ${entry.chapterNumber}`
                              : `Job Chương ${entry.chapterNumber}`}
                          </span>
                          <span className="block truncate font-serif text-xs text-ink">
                            {entry.title}
                          </span>
                        </div>
                        <span className="shrink-0 font-mono text-[10px] text-muted">
                          {new Date(entry.publishAt).toLocaleTimeString("vi-VN", {
                            timeZone: "Asia/Ho_Chi_Minh",
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </span>
                      </div>

                      {entry.kind === "chapter" && (
                        <div className="mt-2 flex flex-wrap items-center gap-1.5">
                          <input
                            type="datetime-local"
                            aria-label={`Đổi giờ xuất bản Chương ${entry.chapterNumber}`}
                            value={
                              draftAt[entry.chapterNumber] ??
                              toVietnamDateTimeInput(entry.publishAt)
                            }
                            onChange={(e) =>
                              setDraftAt((prev) => ({
                                ...prev,
                                [entry.chapterNumber]: e.target.value,
                              }))
                            }
                            className="min-w-0 flex-1 rounded border border-hairline bg-page px-2 py-1 text-[11px] text-ink"
                          />
                          <button
                            type="button"
                            disabled={updatingChapter !== null || !dbConnected}
                            onClick={() =>
                              void handleUpdateSchedule(
                                entry.chapterNumber,
                                draftAt[entry.chapterNumber] ??
                                  toVietnamDateTimeInput(entry.publishAt)
                              )
                            }
                            className="rounded border border-hairline bg-page px-2.5 py-1 text-[11px] font-medium text-ink hover:bg-elevated disabled:opacity-50 cursor-pointer"
                          >
                            {updatingChapter === entry.chapterNumber ? "Đang đổi..." : "Đổi"}
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

