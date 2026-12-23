"use client";

import { useState } from "react";
import Link from "next/link";
import { Check, Copy, Eye, Play, Plus, RefreshCw } from "lucide-react";
import { useStudioToast } from "@/components/studio/StudioToastProvider";
import type { FactoryProvider, NovelStatus } from "@/types/novel";

export function StudioQueueProductionBar({
  novelSlug,
  novelStatus = "Đang ra",
  provider,
  dbConnected,
  busy,
  batchCount,
  enqueueCount,
  onBatchCountChange,
  onEnqueueCountChange,
  onRunOnce,
  onRunBatch,
  onEnqueue,
  onRefresh,
  onPreviewPrompt,
}: {
  novelSlug: string;
  novelStatus?: NovelStatus;
  provider: FactoryProvider;
  dbConnected: boolean;
  busy: boolean;
  batchCount: number;
  enqueueCount: number;
  onBatchCountChange: (value: number) => void;
  onEnqueueCountChange: (value: number) => void;
  onRunOnce: () => void;
  onRunBatch: () => void;
  onEnqueue: () => void;
  onRefresh: () => void;
  onPreviewPrompt?: () => void;
}) {
  const { showNotice } = useStudioToast();
  const [copiedCommand, setCopiedCommand] = useState(false);
  const isCompleted = novelStatus === "Hoàn thành";

  return (
    <section className="space-y-2 rounded-lg border border-hairline bg-elevated/60 p-4 text-xs">
      {isCompleted && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-[11px] text-ink">
          <span>
            Truyện đang ở trạng thái <strong>Hoàn thành</strong>. Nút tạo chương mới tạm khóa.
          </span>
          <Link
            href={`/admin/studio/${encodeURIComponent(novelSlug)}/plan`}
            className="font-medium underline underline-offset-2 hover:opacity-80"
          >
            Mở lại &ldquo;Đang ra&rdquo; tại Kế hoạch →
          </Link>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy || !dbConnected || provider === "zai-web" || isCompleted}
            onClick={onRunOnce}
            className="inline-flex items-center gap-1.5 rounded bg-accent px-3.5 py-2 font-medium text-accent-contrast hover:opacity-90 disabled:opacity-50 cursor-pointer"
          >
            <Play className="h-3.5 w-3.5" />
            <span>Viết ngay 1 chương ({provider})</span>
          </button>

          <div className="flex items-center gap-1.5 rounded border border-hairline bg-page px-2 py-1">
            <span className="text-muted">Batch:</span>
            <input
              type="number"
              min={1}
              max={10}
              disabled={isCompleted}
              aria-label="Số chương chạy Batch"
              value={batchCount}
              onChange={(e) =>
                onBatchCountChange(Math.min(10, Math.max(1, Number(e.target.value) || 1)))
              }
              className="w-12 rounded border border-hairline bg-surface px-1.5 py-0.5 text-center text-ink disabled:opacity-50"
            />
            <button
              type="button"
              disabled={busy || !dbConnected || provider === "zai-web" || isCompleted}
              onClick={onRunBatch}
              className="rounded border border-hairline bg-elevated px-2.5 py-1 font-medium text-ink hover:bg-surface disabled:opacity-50 cursor-pointer"
            >
              Chạy Batch
            </button>
          </div>

          {onPreviewPrompt && (
            <button
              type="button"
              disabled={!dbConnected}
              onClick={onPreviewPrompt}
              className="inline-flex items-center gap-1 rounded border border-hairline bg-page px-3 py-1.5 font-medium text-ink hover:bg-surface disabled:opacity-50 cursor-pointer"
            >
              <Eye className="h-3.5 w-3.5" />
              <span>Xem trước Prompt & Token</span>
            </button>
          )}

          {provider === "zai-web" && !isCompleted && (
            <div className="flex flex-wrap items-center gap-1.5 rounded border border-hairline bg-page px-2.5 py-1">
              <code className="font-mono text-[11px] text-ink">
                npm run auto:zai -- --watch --once --slug {novelSlug}
              </code>
              <button
                type="button"
                onClick={() => {
                  const cmd = `npm run auto:zai -- --watch --once --slug ${novelSlug}`;
                  navigator.clipboard?.writeText(cmd).then(
                    () => {
                      setCopiedCommand(true);
                      showNotice("Đã sao chép lệnh worker Z.ai Web.");
                      window.setTimeout(() => setCopiedCommand(false), 2000);
                    },
                    () => showNotice(`Chạy lệnh: ${cmd}`)
                  );
                }}
                className="inline-flex items-center gap-1 rounded border border-hairline px-2 py-0.5 text-[11px] text-ink hover:bg-surface cursor-pointer"
              >
                {copiedCommand ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                <span>{copiedCommand ? "Đã chép" : "Chép lệnh"}</span>
              </button>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="number"
            min={1}
            max={10}
            disabled={isCompleted}
            aria-label="Số chương đặt hàng"
            value={enqueueCount}
            onChange={(e) =>
              onEnqueueCountChange(Math.min(10, Math.max(1, Number(e.target.value) || 1)))
            }
            className="w-14 rounded border border-hairline bg-page px-2 py-1.5 text-center text-ink disabled:opacity-50"
          />
          <button
            type="button"
            disabled={busy || !dbConnected || isCompleted}
            onClick={onEnqueue}
            className="inline-flex items-center gap-1 rounded border border-hairline bg-page px-3 py-1.5 font-medium text-ink hover:bg-surface disabled:opacity-50 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Đặt hàng</span>
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onRefresh}
            className="inline-flex items-center gap-1 rounded border border-hairline bg-page px-2.5 py-1.5 text-muted hover:text-ink cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Làm mới</span>
          </button>
        </div>
      </div>
    </section>
  );
}

