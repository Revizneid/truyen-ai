"use client";

import { useState } from "react";
import { Check, Copy, Play, Plus, RefreshCw } from "lucide-react";
import { useStudioToast } from "@/components/studio/StudioToastProvider";
import type { FactoryProvider } from "@/types/novel";

export function StudioQueueProductionBar({
  novelSlug,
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
}: {
  novelSlug: string;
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
}) {
  const { showNotice } = useStudioToast();
  const [copiedCommand, setCopiedCommand] = useState(false);

  return (
    <section className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-hairline bg-elevated/60 p-4 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={busy || !dbConnected || provider === "zai-web"}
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
            aria-label="Số chương chạy Batch"
            value={batchCount}
            onChange={(e) =>
              onBatchCountChange(Math.min(10, Math.max(1, Number(e.target.value) || 1)))
            }
            className="w-12 rounded border border-hairline bg-surface px-1.5 py-0.5 text-center text-ink"
          />
          <button
            type="button"
            disabled={busy || !dbConnected || provider === "zai-web"}
            onClick={onRunBatch}
            className="rounded border border-hairline bg-elevated px-2.5 py-1 font-medium text-ink hover:bg-surface disabled:opacity-50 cursor-pointer"
          >
            Chạy Batch
          </button>
        </div>

        {provider === "zai-web" && (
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
          aria-label="Số chương đặt hàng"
          value={enqueueCount}
          onChange={(e) =>
            onEnqueueCountChange(Math.min(10, Math.max(1, Number(e.target.value) || 1)))
          }
          className="w-14 rounded border border-hairline bg-page px-2 py-1.5 text-center text-ink"
        />
        <button
          type="button"
          disabled={busy || !dbConnected}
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
    </section>
  );
}

