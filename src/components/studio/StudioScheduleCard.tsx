"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, CalendarPlus, Clock, GripVertical, RefreshCw } from "lucide-react";
import { apiFetch, formatApiErrorMessage } from "@/lib/api-fetch";
import { useStudioToast } from "@/components/studio/StudioToastProvider";
import type { FactoryScheduleDay, FactoryScheduleEntry } from "@/types/novel";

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

function getVietnamTimePart(value: string, fallbackTime = "20:00"): string {
  const input = toVietnamDateTimeInput(value);
  const time = input.split("T")[1];
  return time && /^\d{2}:\d{2}$/.test(time) ? time : fallbackTime;
}

function shiftDateKey(dateKey: string, deltaDays: number): string {
  const base = Date.parse(`${dateKey}T00:00:00Z`);
  if (!Number.isFinite(base)) return dateKey;
  return new Date(base + deltaDays * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function entryKey(entry: FactoryScheduleEntry): string {
  return entry.kind === "job" && entry.jobId
    ? `job-${entry.jobId}`
    : `ch-${entry.chapterNumber}`;
}

export function StudioScheduleCard({
  novelSlug,
  initialDays,
  dbConnected,
  publishTimeLocal = "20:00",
}: {
  novelSlug: string;
  initialDays: FactoryScheduleDay[];
  dbConnected: boolean;
  publishTimeLocal?: string;
}) {
  const router = useRouter();
  const { showNotice } = useStudioToast();
  const [daysCount, setDaysCount] = useState<7 | 14>(14);
  const [daysOverride, setDaysOverride] = useState<{
    base: FactoryScheduleDay[];
    days: FactoryScheduleDay[];
  } | null>(null);
  const days =
    daysOverride && daysOverride.base === initialDays
      ? daysOverride.days
      : initialDays;
  const setDays = (nextDays: FactoryScheduleDay[]) => {
    setDaysOverride({ base: initialDays, days: nextDays });
  };
  const [loading, setLoading] = useState(false);
  const [updatingKey, setUpdatingKey] = useState<string | null>(null);
  const [draftAt, setDraftAt] = useState<Record<string, string>>({});
  const [draggingEntry, setDraggingEntry] = useState<FactoryScheduleEntry | null>(null);
  const [dragOverDate, setDragOverDate] = useState<string | null>(null);

  const refreshSchedule = async (targetDays: 7 | 14 = daysCount) => {
    if (!dbConnected) return;
    setLoading(true);
    try {
      const data = await apiFetch<{ days?: FactoryScheduleDay[] }>(
        `/api/admin/factory/schedule?novelSlug=${encodeURIComponent(novelSlug)}&days=${targetDays}`,
        { cache: "no-store" }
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

  const handleToggleDays = (next: 7 | 14) => {
    setDaysCount(next);
    void refreshSchedule(next);
  };

  const handleUpdateSchedule = async (
    entry: FactoryScheduleEntry,
    publishAt: string
  ) => {
    if (!dbConnected || !publishAt) return;
    const key = entryKey(entry);
    setUpdatingKey(key);
    try {
      const body =
        entry.kind === "job" && entry.jobId
          ? { jobId: entry.jobId, publishAt }
          : { novelSlug, chapterNumber: entry.chapterNumber, publishAt };

      await apiFetch("/api/admin/factory/schedule", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      showNotice(
        entry.kind === "job"
          ? `Đã dời lịch Job Chương ${entry.chapterNumber}.`
          : `Đã đổi giờ xuất bản Chương ${entry.chapterNumber}.`
      );
      setDraftAt((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
      await refreshSchedule(daysCount);
      router.refresh();
    } catch (error) {
      showNotice(formatApiErrorMessage(error), "error");
    } finally {
      setUpdatingKey(null);
    }
  };

  const handleMoveToDate = async (entry: FactoryScheduleEntry, targetDateKey: string) => {
    const time = getVietnamTimePart(entry.publishAt, publishTimeLocal);
    const nextValue = `${targetDateKey}T${time}`;
    await handleUpdateSchedule(entry, nextValue);
  };

  const findNextEmptyDate = (currentPublishAt: string): string | null => {
    const currentDate = toVietnamDateTimeInput(currentPublishAt).split("T")[0] ?? "";
    const emptyDay = days.find((d) => d.empty && d.date > currentDate);
    if (emptyDay) return emptyDay.date;
    const anyEmpty = days.find((d) => d.empty);
    return anyEmpty?.date ?? null;
  };

  const visibleDays = days.slice(0, daysCount);

  return (
    <section className="rounded-lg border border-hairline bg-elevated/60 p-4 sm:p-5 text-xs">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-3">
        <div className="flex items-center gap-2">
          <Clock className="h-4 w-4 text-muted" />
          <div>
            <h3 className="font-serif text-base font-semibold text-ink">
              Lịch xuất bản {daysCount} ngày (giờ VN)
            </h3>
            <p className="text-[11px] text-muted">
              Kéo thả thẻ vào ô ngày khác hoặc dùng nút dời nhanh. Hỗ trợ cả chương hẹn giờ và job chờ.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="inline-flex overflow-hidden rounded border border-hairline bg-page">
            {([7, 14] as const).map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => handleToggleDays(n)}
                className={`px-2.5 py-1 text-[11px] font-medium cursor-pointer ${
                  daysCount === n
                    ? "bg-accent text-accent-contrast"
                    : "text-muted hover:text-ink"
                }`}
              >
                {n} ngày
              </button>
            ))}
          </div>
          <button
            type="button"
            disabled={loading || !dbConnected}
            onClick={() => void refreshSchedule(daysCount)}
            className="inline-flex items-center gap-1 rounded border border-hairline bg-page px-2.5 py-1 text-xs text-ink hover:bg-surface disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`h-3 w-3 ${loading ? "animate-spin" : ""}`} />
            <span>Làm mới</span>
          </button>
        </div>
      </div>

      {loading ? (
        <p className="py-4 text-center text-xs text-muted">
          Đang tải lịch xuất bản...
        </p>
      ) : visibleDays.length === 0 ? (
        <p className="py-4 text-center text-xs text-muted">
          Chưa có dữ liệu lịch xuất bản trong {daysCount} ngày tới.
        </p>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {visibleDays.map((day) => {
            const isOver = dragOverDate === day.date;
            return (
              <div
                key={day.date}
                onDragOver={(e) => {
                  if (!draggingEntry) return;
                  e.preventDefault();
                  setDragOverDate(day.date);
                }}
                onDragLeave={() => {
                  if (dragOverDate === day.date) setDragOverDate(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOverDate(null);
                  if (draggingEntry) {
                    void handleMoveToDate(draggingEntry, day.date);
                    setDraggingEntry(null);
                  }
                }}
                className={`rounded-lg border p-3 transition-colors ${
                  isOver
                    ? "border-accent bg-accent/10"
                    : "border-hairline bg-page"
                }`}
              >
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
                    {day.empty ? "Trống" : `${day.entries.length} lịch`}
                  </span>
                </div>

                {day.empty ? (
                  <p className="py-2 text-center text-[10px] text-muted">
                    {isOver ? "Thả vào đây để dời lịch" : "Slot trống"}
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {day.entries.map((entry) => {
                      const key = entryKey(entry);
                      const canReschedule =
                        entry.kind === "chapter" || Boolean(entry.jobId);
                      const nextEmpty = findNextEmptyDate(entry.publishAt);
                      const busy = updatingKey === key;

                      return (
                        <div
                          key={key}
                          draggable={canReschedule && !busy}
                          onDragStart={() => {
                            if (canReschedule) setDraggingEntry(entry);
                          }}
                          onDragEnd={() => {
                            setDraggingEntry(null);
                            setDragOverDate(null);
                          }}
                          className={`rounded border border-hairline bg-surface p-2.5 ${
                            canReschedule ? "cursor-grab active:cursor-grabbing" : ""
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex min-w-0 items-start gap-1.5">
                              {canReschedule && (
                                <GripVertical className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted" />
                              )}
                              <div className="min-w-0">
                                <span className="block font-mono text-[10px] text-muted">
                                  {entry.kind === "chapter"
                                    ? `Chương ${entry.chapterNumber}`
                                    : `Job Ch.${entry.chapterNumber}${entry.status ? ` (${entry.status})` : ""}`}
                                </span>
                                <span className="block truncate font-serif text-xs text-ink">
                                  {entry.title}
                                </span>
                              </div>
                            </div>
                            <span className="shrink-0 font-mono text-[10px] text-muted">
                              {new Date(entry.publishAt).toLocaleTimeString("vi-VN", {
                                timeZone: "Asia/Ho_Chi_Minh",
                                hour: "2-digit",
                                minute: "2-digit",
                              })}
                            </span>
                          </div>

                          {canReschedule && (
                            <div className="mt-2 space-y-1.5">
                              <input
                                type="datetime-local"
                                aria-label={`Đổi giờ xuất bản ${entry.kind === "job" ? "Job " : ""}Chương ${entry.chapterNumber}`}
                                value={
                                  draftAt[key] ??
                                  toVietnamDateTimeInput(entry.publishAt)
                                }
                                onChange={(e) =>
                                  setDraftAt((prev) => ({
                                    ...prev,
                                    [key]: e.target.value,
                                  }))
                                }
                                className="w-full rounded border border-hairline bg-page px-2 py-1 font-mono text-[11px] text-ink"
                              />
                              <div className="flex flex-wrap items-center gap-1">
                                <button
                                  type="button"
                                  disabled={updatingKey !== null || !dbConnected}
                                  onClick={() =>
                                    void handleUpdateSchedule(
                                      entry,
                                      draftAt[key] ??
                                        toVietnamDateTimeInput(entry.publishAt)
                                    )
                                  }
                                  className="rounded border border-hairline bg-page px-2 py-1 text-[10px] font-medium text-ink hover:bg-elevated disabled:opacity-50 cursor-pointer"
                                >
                                  {busy ? "Đang lưu..." : "Lưu giờ"}
                                </button>
                                <button
                                  type="button"
                                  disabled={updatingKey !== null || !dbConnected}
                                  onClick={() =>
                                    void handleMoveToDate(
                                      entry,
                                      shiftDateKey(day.date, 1)
                                    )
                                  }
                                  className="inline-flex items-center gap-0.5 rounded border border-hairline bg-page px-2 py-1 text-[10px] text-muted hover:text-ink disabled:opacity-50 cursor-pointer"
                                  title="Dời sang ngày kế tiếp (giữ nguyên giờ)"
                                >
                                  <ArrowRight className="h-2.5 w-2.5" />
                                  <span>+1 ngày</span>
                                </button>
                                {nextEmpty && (
                                  <button
                                    type="button"
                                    disabled={updatingKey !== null || !dbConnected}
                                    onClick={() =>
                                      void handleMoveToDate(entry, nextEmpty)
                                    }
                                    className="inline-flex items-center gap-0.5 rounded border border-hairline bg-page px-2 py-1 text-[10px] text-muted hover:text-ink disabled:opacity-50 cursor-pointer"
                                    title={`Dời tới ngày trống ${nextEmpty}`}
                                  >
                                    <CalendarPlus className="h-2.5 w-2.5" />
                                    <span>Slot trống</span>
                                  </button>
                                )}
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
