"use client";

import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { apiFetch, formatApiErrorMessage } from "@/lib/api-fetch";
import { useStudioToast } from "@/components/studio/StudioToastProvider";
import type { FactoryJob } from "@/types/novel";

export function StudioJobPromptBox({
  jobId,
  initialPrompt,
  onClose,
}: {
  jobId: number;
  initialPrompt?: string;
  onClose: () => void;
}) {
  const { showNotice } = useStudioToast();
  const [loading, setLoading] = useState(!initialPrompt);
  const [promptUsed, setPromptUsed] = useState(initialPrompt ?? "");

  useEffect(() => {
    if (initialPrompt) return;
    let active = true;
    apiFetch<{ job?: FactoryJob }>(`/api/admin/factory/jobs/${jobId}`)
      .then((res) => {
        if (!active) return;
        setPromptUsed(res.job?.promptUsed ?? "");
      })
      .catch((error) => {
        if (active) showNotice(formatApiErrorMessage(error), "error");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [jobId, initialPrompt, showNotice]);

  return (
    <section className="space-y-2 rounded-lg border border-hairline bg-elevated/70 p-4 text-xs">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-serif text-sm font-semibold text-ink">
          Prompt của Job #{jobId}
        </h3>
        <button
          type="button"
          onClick={onClose}
          aria-label="Đóng khung xem prompt"
          className="rounded border border-hairline bg-page p-1 text-muted hover:text-ink cursor-pointer"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
      {loading ? (
        <p className="py-4 text-center text-muted">
          Đang tải prompt của Job #{jobId}...
        </p>
      ) : (
        <pre className="max-h-72 overflow-y-auto whitespace-pre-wrap rounded border border-hairline bg-page p-3 font-mono text-[11px] leading-relaxed text-ink/90">
          {promptUsed || "(Không có nội dung prompt hoặc đã được nén khi bảo trì.)"}
        </pre>
      )}
    </section>
  );
}

