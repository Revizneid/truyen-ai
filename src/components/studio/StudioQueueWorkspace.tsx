"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ExternalLink,
  FileText,
  Terminal,
  Trash2,
} from "lucide-react";
import { apiFetch, formatApiErrorMessage } from "@/lib/api-fetch";
import { ConfirmDialog } from "@/components/admin/ConfirmDialog";
import { StudioDraftReviewPanel } from "@/components/studio/StudioDraftReviewPanel";
import { StudioJobConsoleDrawer } from "@/components/studio/StudioJobConsoleDrawer";
import { StudioJobPromptBox } from "@/components/studio/StudioJobPromptBox";
import { StudioPreRunPreviewDrawer } from "@/components/studio/StudioPreRunPreviewDrawer";
import { StudioQueueProductionBar } from "@/components/studio/StudioQueueProductionBar";
import { StudioScheduleCard } from "@/components/studio/StudioScheduleCard";
import { useStudioToast } from "@/components/studio/StudioToastProvider";
import type {
  FactoryJob,
  FactoryJobStatus,
  FactoryProvider,
  FactoryScheduleDay,
  Novel,
} from "@/types/novel";

const STATUS_BADGE: Record<FactoryJobStatus, { label: string; cls: string }> = {
  pending: {
    label: "Chờ chạy",
    cls: "border-hairline bg-surface text-muted",
  },
  running: {
    label: "Đang chạy",
    cls: "border-sky-500/40 bg-sky-500/10 text-sky-800 dark:text-sky-300",
  },
  qa_review: {
    label: "Chờ duyệt QA",
    cls: "border-amber-500/50 bg-amber-500/15 text-amber-800 dark:text-amber-300",
  },
  completed: {
    label: "Hoàn thành",
    cls: "border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300",
  },
  failed: {
    label: "Lỗi / Từ chối",
    cls: "border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-300",
  },
};

export function StudioQueueWorkspace({
  novel,
  initialJobs,
  provider,
  publishTimeLocal = "20:00",
  dbConnected,
  scheduleDays,
}: {
  novel: Novel;
  initialJobs: FactoryJob[];
  provider: FactoryProvider;
  publishTimeLocal?: string;
  dbConnected: boolean;
  scheduleDays: FactoryScheduleDay[];
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { showNotice } = useStudioToast();

  const [jobsOverride, setJobsOverride] = useState<{
    base: FactoryJob[];
    jobs: FactoryJob[];
  } | null>(null);
  const jobs =
    jobsOverride && jobsOverride.base === initialJobs
      ? jobsOverride.jobs
      : initialJobs;
  const setJobs = (
    updater: FactoryJob[] | ((prev: FactoryJob[]) => FactoryJob[])
  ) => {
    setJobsOverride((prev) => {
      const current = prev && prev.base === initialJobs ? prev.jobs : initialJobs;
      const next = typeof updater === "function" ? updater(current) : updater;
      return { base: initialJobs, jobs: next };
    });
  };
  const [enqueueCount, setEnqueueCount] = useState(1);
  const [batchCount, setBatchCount] = useState(3);
  const [busy, setBusy] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [promptJobId, setPromptJobId] = useState<number | null>(null);
  const [consoleJobId, setConsoleJobId] = useState<number | null>(null);
  const [preRunPreviewOpen, setPreRunPreviewOpen] = useState(false);

  const derivedRunner = provider === "zai-web" ? "local" : "cloud";

  const [statusFilter, setStatusFilter] = useState<"all" | FactoryJobStatus>(
    () => (searchParams.get("status") || "all") as "all" | FactoryJobStatus
  );
  const [openJobId, setOpenJobId] = useState<number | null>(() => {
    const parsed = Number(searchParams.get("job") || "0");
    return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
  });

  const updateUrlParams = (patch: { status?: string | null; job?: number | null }) => {
    const params = new URLSearchParams(window.location.search);
    if (patch.status !== undefined) {
      const nextStatus = (patch.status || "all") as "all" | FactoryJobStatus;
      setStatusFilter(nextStatus);
      if (nextStatus === "all") params.delete("status");
      else params.set("status", nextStatus);
    }
    if (patch.job !== undefined) {
      setOpenJobId(patch.job ?? null);
      if (!patch.job) params.delete("job");
      else params.set("job", String(patch.job));
    }
    const qs = params.toString();
    const base = `/admin/studio/${encodeURIComponent(novel.slug)}/queue`;
    window.history.replaceState(null, "", qs ? `${base}?${qs}` : base);
  };

  const refreshQueue = async () => {
    try {
      const data = await apiFetch<{ jobs: FactoryJob[] }>(
        `/api/admin/factory?novelSlug=${encodeURIComponent(novel.slug)}&limit=80`,
        { cache: "no-store" }
      );
      setJobs(data.jobs);
      router.refresh();
    } catch (error) {
      showNotice(formatApiErrorMessage(error), "error");
    }
  };

  const filteredJobs = useMemo(
    () =>
      statusFilter === "all"
        ? jobs
        : jobs.filter((j) => j.status === statusFilter),
    [jobs, statusFilter]
  );

  const handleEnqueue = async () => {
    if (!dbConnected) return;
    setBusy(true);
    try {
      const runner = provider === "zai-web" ? "local" : "cloud";
      await apiFetch("/api/admin/factory/jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          novelSlug: novel.slug,
          count: enqueueCount,
          runner,
        }),
      });
      showNotice(`Đã xếp hàng ${enqueueCount} chương.`);
      await refreshQueue();
    } catch (error) {
      showNotice(formatApiErrorMessage(error), "error");
    } finally {
      setBusy(false);
    }
  };

  const handleRunCloudOnce = async () => {
    if (!dbConnected || provider === "zai-web") {
      showNotice("Chế độ Z.ai Web chạy qua Chrome local; dùng Gemini hoặc Z.ai API để chạy ngay trên server.", "error");
      return;
    }
    setBusy(true);
    try {
      const res = await apiFetch<{
        targetChapter?: number;
        status?: string;
        qaScore?: number;
      }>("/api/admin/factory/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          novelSlug: novel.slug,
          provider,
          autoEnqueue: true,
        }),
      });
      showNotice(
        `Đã sinh xong Chương ${res.targetChapter ?? ""} (${res.status ?? ""}, QA ${res.qaScore ?? "—"}).`
      );
      await refreshQueue();
    } catch (error) {
      showNotice(formatApiErrorMessage(error), "error");
    } finally {
      setBusy(false);
    }
  };

  const handleBatchCloud = async () => {
    if (!dbConnected || provider === "zai-web") {
      showNotice("Batch server chỉ hỗ trợ Gemini hoặc Z.ai API.", "error");
      return;
    }
    setBusy(true);
    let done = 0;
    try {
      for (let i = 0; i < batchCount; i++) {
        await apiFetch("/api/admin/factory/run", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            novelSlug: novel.slug,
            provider,
            autoEnqueue: true,
          }),
        });
        done += 1;
      }
      showNotice(`Batch hoàn tất ${done}/${batchCount} chương.`);
      await refreshQueue();
    } catch (error) {
      showNotice(formatApiErrorMessage(error, `Đã chạy ${done}/${batchCount} chương.`), "error");
      await refreshQueue();
    } finally {
      setBusy(false);
    }
  };

  const handleRetryOrSwitch = async (
    jobId: number,
    patch: { status?: FactoryJobStatus; runner?: "local" | "cloud"; errorLog?: string | null }
  ) => {
    setBusy(true);
    try {
      await apiFetch("/api/admin/factory/jobs", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: jobId, ...patch }),
      });
      showNotice("Đã cập nhật trạng thái job.");
      await refreshQueue();
    } catch (error) {
      showNotice(formatApiErrorMessage(error), "error");
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteJob = async (jobId: number) => {
    setBusy(true);
    try {
      await apiFetch("/api/admin/factory/jobs", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: jobId }),
      });
      if (openJobId === jobId) updateUrlParams({ job: null });
      showNotice(`Đã xóa job #${jobId}.`);
      await refreshQueue();
    } catch (error) {
      showNotice(formatApiErrorMessage(error), "error");
    } finally {
      setBusy(false);
      setConfirmDeleteId(null);
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-5 px-4 py-6 sm:px-6">
      <StudioQueueProductionBar
        novelSlug={novel.slug}
        novelStatus={novel.status}
        provider={provider}
        dbConnected={dbConnected}
        busy={busy}
        batchCount={batchCount}
        enqueueCount={enqueueCount}
        onBatchCountChange={setBatchCount}
        onEnqueueCountChange={setEnqueueCount}
        onRunOnce={() => void handleRunCloudOnce()}
        onRunBatch={() => void handleBatchCloud()}
        onEnqueue={() => void handleEnqueue()}
        onRefresh={() => void refreshQueue()}
        onPreviewPrompt={() => setPreRunPreviewOpen(true)}
      />

      {/* Open Draft Review Panel or Prompt Preview */}
      {openJobId !== null && (
        <StudioDraftReviewPanel
          key={openJobId}
          novelSlug={novel.slug}
          jobId={openJobId}
          preferredProvider={provider}
          onClose={() => updateUrlParams({ job: null })}
          onUpdated={() => void refreshQueue()}
        />
      )}
      {promptJobId !== null && (
        <StudioJobPromptBox
          key={promptJobId}
          jobId={promptJobId}
          initialPrompt={jobs.find((j) => j.id === promptJobId)?.promptUsed}
          onClose={() => setPromptJobId(null)}
        />
      )}

      {/* Status Filter */}
      <div className="flex flex-wrap gap-1.5 text-xs">
        {(
          [
            ["all", `Tất cả (${jobs.length})`],
            ["qa_review", `Chờ QA (${jobs.filter((j) => j.status === "qa_review").length})`],
            ["pending", `Chờ chạy (${jobs.filter((j) => j.status === "pending").length})`],
            ["failed", `Lỗi (${jobs.filter((j) => j.status === "failed").length})`],
            ["completed", `Hoàn thành (${jobs.filter((j) => j.status === "completed").length})`],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => updateUrlParams({ status: key })}
            className={`rounded-md border px-2.5 py-1 font-medium cursor-pointer ${
              statusFilter === key
                ? "border-ink bg-accent text-accent-contrast"
                : "border-hairline bg-page text-muted hover:text-ink"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Jobs List */}
      {filteredJobs.length === 0 ? (
        <p className="rounded-lg border border-hairline bg-elevated/40 py-10 text-center text-xs text-muted">
          Không có job nào trong mục này.
        </p>
      ) : (
        <ul className="divide-y divide-hairline rounded-lg border border-hairline bg-elevated/60 text-xs">
          {filteredJobs.map((job) => {
            const badge = STATUS_BADGE[job.status];
            return (
              <li
                key={job.id}
                className="flex flex-col justify-between gap-2.5 p-3.5 sm:flex-row sm:items-center"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-semibold text-ink">
                      Ch.{job.targetChapter}
                    </span>
                    <span className={`rounded border px-1.5 py-0.5 font-mono text-[10px] ${badge.cls}`}>
                      {badge.label}
                    </span>
                    <span className="rounded border border-hairline bg-page px-1.5 py-0.5 font-mono text-[10px] text-muted">
                      {job.runner} • {job.stage || "queued"} • {job.promptVersion || "v1"}
                    </span>
                    {(job.status === "pending" || job.status === "failed") &&
                      job.runner !== derivedRunner && (
                        <span className="rounded border border-amber-500/50 px-1.5 py-0.5 font-mono text-[10px] text-amber-800 dark:text-amber-300">
                          lệch nguồn đang chọn
                        </span>
                      )}
                    {job.qaScore !== null && (
                      <span className="font-mono text-[11px] text-muted">
                        QA: {job.qaScore}/100
                      </span>
                    )}
                  </div>
                  {(job.qaNotes || job.lastError) && (
                    <p className="line-clamp-2 text-[11px] text-muted">
                      {job.qaNotes || job.lastError}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  {job.status === "qa_review" && (
                    <>
                      <Link
                        href={`/admin/studio/${encodeURIComponent(novel.slug)}/workbench/${job.id}`}
                        className="inline-flex items-center gap-1 rounded bg-accent px-2.5 py-1 font-medium text-accent-contrast hover:opacity-90"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        <span>Mở Workbench</span>
                      </Link>
                      <button
                        type="button"
                        onClick={() =>
                          updateUrlParams({ job: openJobId === job.id ? null : job.id })
                        }
                        className="inline-flex items-center gap-1 rounded border border-hairline bg-page px-2.5 py-1 font-medium text-ink hover:bg-surface cursor-pointer"
                      >
                        <FileText className="h-3.5 w-3.5" />
                        <span>{openJobId === job.id ? "Đang mở" : "Xem nhanh"}</span>
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => setConsoleJobId(job.id)}
                    className="inline-flex items-center gap-1 rounded border border-hairline bg-page px-2.5 py-1 text-ink hover:bg-surface cursor-pointer"
                  >
                    <Terminal className="h-3.5 w-3.5" />
                    <span>Console</span>
                  </button>
                  {job.status !== "qa_review" && (
                    <button
                      type="button"
                      onClick={() =>
                        setPromptJobId((cur) => (cur === job.id ? null : job.id))
                      }
                      className="rounded border border-hairline bg-page px-2.5 py-1 text-ink hover:bg-surface cursor-pointer"
                    >
                      {promptJobId === job.id ? "Ẩn prompt" : "Xem prompt"}
                    </button>
                  )}
                  {job.status === "running" && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void handleRetryOrSwitch(job.id, {
                          status: "pending",
                          errorLog: "Admin trả job về hàng đợi.",
                        })
                      }
                      className="rounded border border-hairline bg-page px-2.5 py-1 text-ink hover:bg-surface disabled:opacity-50 cursor-pointer"
                    >
                      Trả về hàng đợi
                    </button>
                  )}
                  {(job.status === "failed" || job.status === "pending") && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void handleRetryOrSwitch(job.id, {
                          status: job.status === "failed" ? "pending" : undefined,
                          runner: job.runner === "local" ? "cloud" : "local",
                        })
                      }
                      className="rounded border border-hairline bg-page px-2.5 py-1 text-ink hover:bg-surface cursor-pointer"
                    >
                      {job.status === "failed"
                        ? "Chạy lại"
                        : `Đổi sang ${job.runner === "local" ? "cloud" : "local"}`}
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setConfirmDeleteId(job.id)}
                    aria-label={`Xóa job ${job.id}`}
                    className="rounded border border-hairline p-1.5 text-muted hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <StudioScheduleCard
        novelSlug={novel.slug}
        initialDays={scheduleDays}
        dbConnected={dbConnected}
        publishTimeLocal={publishTimeLocal}
      />

      <StudioJobConsoleDrawer
        jobId={consoleJobId}
        onClose={() => setConsoleJobId(null)}
      />

      <StudioPreRunPreviewDrawer
        open={preRunPreviewOpen}
        novelSlug={novel.slug}
        onClose={() => setPreRunPreviewOpen(false)}
      />

      <ConfirmDialog
        open={confirmDeleteId !== null}
        title="Xóa job khỏi hàng đợi?"
        description="Job và bản nháp chưa duyệt gắn với job này sẽ bị xóa vĩnh viễn."
        confirmLabel="Xóa job"
        tone="danger"
        busy={busy}
        onCancel={() => setConfirmDeleteId(null)}
        onConfirm={() => {
          if (confirmDeleteId !== null) void handleDeleteJob(confirmDeleteId);
        }}
      />
    </div>
  );
}
