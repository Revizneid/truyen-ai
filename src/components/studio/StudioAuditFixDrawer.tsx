"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  Edit3,
  RotateCcw,
  Save,
  Sparkles,
  X,
} from "lucide-react";
import { apiFetch, formatApiErrorMessage } from "@/lib/api-fetch";
import { useModalAccessibility } from "@/components/admin/ConfirmDialog";
import { useStudioToast } from "@/components/studio/StudioToastProvider";
import {
  applyParagraphReplacements,
  AUDIT_CATEGORY_LABELS,
  EDITORIAL_FIX_PRESETS,
  type AuditFixProposal,
  type AuditFixReplacement,
} from "@/lib/continuity-auditor";
import { diffParagraphInline } from "@/lib/workbench-diff";
import type {
  FactoryProvider,
  StoryAuditIssue,
  StoryAuditRun,
} from "@/types/novel";

interface LoadedChapterResponse {
  chapter: {
    number: number;
    title: string;
    content: string[];
    updatedAt: string;
  };
  suggestedParagraphIndices: number[];
}

export function StudioAuditFixDrawer({
  novelSlug,
  runId,
  issue,
  initialChapter,
  initialInstruction,
  provider,
  onClose,
  onSaved,
}: {
  novelSlug: string;
  runId: number;
  issue: StoryAuditIssue;
  initialChapter: number;
  initialInstruction?: string;
  provider: FactoryProvider;
  onClose: () => void;
  onSaved: (updatedRun: StoryAuditRun | null, chapterNumber: number) => void;
}) {
  const { showNotice } = useStudioToast();
  const drawerRef = useRef<HTMLDivElement>(null);
  const paraRefs = useRef<Map<number, HTMLTextAreaElement>>(new Map());

  const [chapterNumber, setChapterNumber] = useState(initialChapter);
  const [title, setTitle] = useState("");
  const [originalParagraphs, setOriginalParagraphs] = useState<string[]>([]);
  const [paragraphs, setParagraphs] = useState<string[]>([]);
  const [suggestedIndices, setSuggestedIndices] = useState<number[]>([]);
  const [loadedChapterNum, setLoadedChapterNum] = useState<number | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [instruction, setInstruction] = useState(
    initialInstruction?.trim() || issue.suggestion || ""
  );
  const [onlyRelevant, setOnlyRelevant] = useState(false);
  const [markResolved, setMarkResolved] = useState(true);
  const [busyAi, setBusyAi] = useState(false);
  const [saving, setSaving] = useState(false);

  const [proposal, setProposal] = useState<AuditFixProposal | null>(null);
  const [proposalMeta, setProposalMeta] = useState<string>("");
  const [appliedIndices, setAppliedIndices] = useState<Set<number>>(new Set());

  useModalAccessibility(true, () => {
    if (!busyAi && !saving) onClose();
  }, drawerRef);

  useEffect(() => {
    let cancelled = false;
    const params = new URLSearchParams({
      novelSlug,
      chapterNumber: String(chapterNumber),
      evidence: issue.evidence ?? "",
      message: issue.message ?? "",
    });
    apiFetch<LoadedChapterResponse>(`/api/admin/factory/audit/fix?${params.toString()}`)
      .then((res) => {
        if (cancelled) return;
        setTitle(res.chapter.title);
        setOriginalParagraphs(res.chapter.content);
        setParagraphs(res.chapter.content);
        setSuggestedIndices(res.suggestedParagraphIndices ?? []);
        setProposal(null);
        setProposalMeta("");
        setAppliedIndices(new Set());
        setLoadError(null);
        setLoadedChapterNum(res.chapter.number);
        const firstMatch = res.suggestedParagraphIndices?.[0];
        if (firstMatch !== undefined) {
          window.setTimeout(() => {
            paraRefs.current.get(firstMatch)?.scrollIntoView({
              behavior: "smooth",
              block: "center",
            });
          }, 120);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setLoadError(formatApiErrorMessage(err));
          setLoadedChapterNum(chapterNumber);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [novelSlug, chapterNumber, issue.evidence, issue.message]);

  const suggestedSet = useMemo(() => new Set(suggestedIndices), [suggestedIndices]);
  const changedIndices = useMemo(() => {
    const set = new Set<number>();
    for (let i = 0; i < paragraphs.length; i++) {
      if ((paragraphs[i] ?? "").trim() !== (originalParagraphs[i] ?? "").trim()) {
        set.add(i);
      }
    }
    return set;
  }, [paragraphs, originalParagraphs]);

  const visibleIndices = useMemo(() => {
    const all = paragraphs.map((_, idx) => idx);
    if (!onlyRelevant) return all;
    const keep = new Set<number>([...suggestedIndices, ...changedIndices, ...appliedIndices]);
    if (proposal) {
      for (const r of proposal.replacements) {
        const idx = r.paragraphIndex - 1;
        if (idx >= 0 && idx < paragraphs.length) keep.add(idx);
      }
    }
    if (keep.size === 0) return all;
    // Include 1 paragraph of surrounding context for readability
    const withContext = new Set<number>();
    for (const idx of keep) {
      if (idx > 0) withContext.add(idx - 1);
      withContext.add(idx);
      if (idx + 1 < paragraphs.length) withContext.add(idx + 1);
    }
    return Array.from(withContext).sort((a, b) => a - b);
  }, [paragraphs, onlyRelevant, suggestedIndices, changedIndices, appliedIndices, proposal]);

  const handleRequestAiFix = async () => {
    setBusyAi(true);
    try {
      const res = await apiFetch<{
        proposal: AuditFixProposal;
        modelUsed?: string;
        keyUsed?: string;
      }>("/api/admin/factory/audit/fix", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          novelSlug,
          chapterNumber,
          paragraphs,
          issue: {
            category: issue.category,
            severity: issue.severity,
            chapterNumbers: issue.chapterNumbers,
            evidence: issue.evidence,
            message: issue.message,
            suggestion: issue.suggestion,
          },
          userInstruction: instruction.trim(),
          focusParagraphIndices: suggestedIndices,
          provider: provider === "zai-api" ? "zai-api" : "gemini",
        }),
      });
      setProposal(res.proposal);
      setProposalMeta([res.modelUsed, res.keyUsed].filter(Boolean).join(" · "));
      if (res.proposal.replacements.length === 0) {
        showNotice("AI không đề xuất đổi đoạn nào. Hãy thử bổ sung chỉ dẫn rõ hơn.", "error");
      } else {
        showNotice(`AI đã đề xuất sửa ${res.proposal.replacements.length} đoạn văn.`);
      }
    } catch (err) {
      showNotice(formatApiErrorMessage(err), "error");
    } finally {
      setBusyAi(false);
    }
  };

  const applySingleReplacement = (rep: AuditFixReplacement) => {
    const idx = rep.paragraphIndex - 1;
    if (idx < 0 || idx >= paragraphs.length) return;
    setParagraphs((prev) => prev.map((p, i) => (i === idx ? rep.newText : p)));
    setAppliedIndices((prev) => new Set(prev).add(idx));
    setProposal((prev) =>
      prev
        ? {
            ...prev,
            replacements: prev.replacements.filter(
              (r) => r.paragraphIndex !== rep.paragraphIndex
            ),
          }
        : null
    );
    window.setTimeout(() => {
      paraRefs.current.get(idx)?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 60);
  };

  const applyAllReplacements = () => {
    if (!proposal || proposal.replacements.length === 0) return;
    const { nextParagraphs, appliedCount } = applyParagraphReplacements(
      paragraphs,
      proposal.replacements
    );
    setParagraphs(nextParagraphs);
    setAppliedIndices((prev) => {
      const next = new Set(prev);
      for (const rep of proposal.replacements) next.add(rep.paragraphIndex - 1);
      return next;
    });
    setProposal(null);
    showNotice(`Đã áp dụng đề xuất AI vào ${appliedCount} đoạn văn. Hãy kiểm tra rồi bấm Lưu.`);
  };

  const handleSave = async () => {
    const clean = paragraphs.map((p) => p.trim()).filter(Boolean);
    if (clean.length === 0) {
      showNotice("Nội dung chương không được để trống.", "error");
      return;
    }
    setSaving(true);
    try {
      const res = await apiFetch<{ updatedRun: StoryAuditRun | null }>(
        "/api/admin/factory/audit/fix",
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            novelSlug,
            chapterNumber,
            title,
            content: clean,
            runId,
            issueId: issue.id,
            markResolved,
          }),
        }
      );
      showNotice(
        `Đã lưu Chương ${chapterNumber} (bản cũ đã lưu trong chapter_revisions). Nếu sửa tình tiết lớn, nên đồng bộ lại trí nhớ chương.`
      );
      onSaved(res.updatedRun, chapterNumber);
      onClose();
    } catch (err) {
      showNotice(formatApiErrorMessage(err), "error");
    } finally {
      setSaving(false);
    }
  };

  const loading = loadedChapterNum !== chapterNumber;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/55"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busyAi && !saving) onClose();
      }}
    >
      <div
        ref={drawerRef}
        role="dialog"
        aria-modal="true"
        aria-label={`Sửa lỗi logic Chương ${chapterNumber}`}
        tabIndex={-1}
        className="flex h-full w-full max-w-4xl flex-col border-l border-hairline bg-page text-xs shadow-2xl focus:outline-none"
      >
        {/* Drawer Header */}
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-hairline bg-elevated/60 px-4 py-3 sm:px-5">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <Edit3 className="h-4 w-4 text-ink" />
              <h3 className="font-serif text-base font-semibold text-ink">
                Sửa lỗi Logic — Chương {chapterNumber}
              </h3>
              <span className="rounded border border-hairline bg-page px-2 py-0.5 text-[10px] text-muted">
                {AUDIT_CATEGORY_LABELS[issue.category] ?? issue.category}
              </span>
            </div>
            <p className="text-[11px] text-muted">{issue.message}</p>
          </div>
          <button
            type="button"
            disabled={busyAi || saving}
            onClick={onClose}
            aria-label="Đóng khung sửa lỗi"
            className="rounded border border-hairline p-1 text-muted hover:text-ink cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Chapter Switcher (for cross-chapter issues like Ch.7 <-> Ch.8) */}
        {issue.chapterNumbers.length > 1 && (
          <div className="flex flex-wrap items-center gap-1.5 border-b border-hairline bg-surface/50 px-4 py-2 sm:px-5">
            <span className="text-[11px] text-muted">Chọn chương cần sửa:</span>
            {issue.chapterNumbers.map((ch) => (
              <button
                key={ch}
                type="button"
                disabled={busyAi || saving}
                onClick={() => setChapterNumber(ch)}
                className={`rounded border px-2.5 py-1 font-mono text-[11px] cursor-pointer ${
                  ch === chapterNumber
                    ? "border-accent bg-accent text-accent-contrast"
                    : "border-hairline bg-page text-ink hover:bg-elevated"
                }`}
              >
                Ch.{ch}
              </button>
            ))}
          </div>
        )}

        {/* Scrollable Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
          {loading ? (
            <p className="py-10 text-center text-muted">Đang tải nội dung Chương {chapterNumber}...</p>
          ) : loadError ? (
            <p className="rounded border border-red-400/50 bg-red-500/10 p-3 text-red-700 dark:text-red-300">
              {loadError}
            </p>
          ) : (
            <>
              {/* Issue Context + AI Fix Trigger */}
              <div className="space-y-2.5 rounded-lg border border-hairline bg-elevated/50 p-3.5">
                {issue.evidence && (
                  <p className="rounded bg-page px-2.5 py-1.5 font-serif text-[11px] italic text-muted">
                    &ldquo;{issue.evidence}&rdquo;
                  </p>
                )}
                <label className="block text-[11px] font-medium text-ink">
                  Chỉ dẫn sửa cho AI (chọn nhanh phương án từ Biên tập viên hoặc tự nhập):
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {(issue.options ?? []).map((opt, idx) => (
                    <button
                      key={`opt-${idx}`}
                      type="button"
                      onClick={() => setInstruction(opt)}
                      className={`rounded border px-2 py-1 text-left text-[10px] cursor-pointer transition-colors ${
                        instruction === opt
                          ? "border-accent bg-accent/20 font-medium text-ink"
                          : "border-hairline bg-page text-ink hover:bg-surface"
                      }`}
                    >
                      PA {idx + 1}: {opt.length > 72 ? `${opt.slice(0, 72)}…` : opt}
                    </button>
                  ))}
                  {EDITORIAL_FIX_PRESETS.map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() =>
                        setInstruction((prev) =>
                          prev.trim()
                            ? `${prev.trim()} — ${preset.instruction}`
                            : preset.instruction
                        )
                      }
                      className="rounded border border-hairline bg-surface px-2 py-1 text-[10px] text-muted hover:text-ink cursor-pointer"
                    >
                      + {preset.label}
                    </button>
                  ))}
                </div>
                <textarea
                  rows={2}
                  value={instruction}
                  onChange={(e) => setInstruction(e.target.value)}
                  placeholder="Ví dụ: Bỏ đoạn lặp thông báo dời lịch ở đầu cảnh 2, nhấn mạnh vào việc chuẩn bị tỉ thí nội bộ..."
                  className="w-full rounded border border-hairline bg-page p-2 text-xs text-ink focus:border-ink focus:outline-none"
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    disabled={busyAi || saving}
                    onClick={() => void handleRequestAiFix()}
                    className="inline-flex items-center gap-1.5 rounded bg-accent px-3.5 py-1.5 font-medium text-accent-contrast hover:opacity-90 disabled:opacity-50 cursor-pointer"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>
                      {busyAi
                        ? "AI đang phân tích & đề xuất..."
                        : "Nhờ AI đề xuất sửa (1 lượt LLM)"}
                    </span>
                  </button>
                  <span className="text-[11px] text-muted">
                    Chỉ trả về các đoạn cần sửa kèm Diff — không ghi đè khi bạn chưa duyệt.
                  </span>
                </div>
              </div>

              {/* AI Diff Proposal Review */}
              {proposal && proposal.replacements.length > 0 && (
                <div className="space-y-3 rounded-lg border border-emerald-500/40 bg-emerald-500/5 p-3.5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-0.5">
                      <h4 className="font-medium text-ink">
                        Đề xuất sửa từ AI ({proposal.replacements.length} đoạn)
                        {proposalMeta && (
                          <span className="ml-2 font-mono text-[10px] text-muted">
                            {proposalMeta}
                          </span>
                        )}
                      </h4>
                      <p className="text-[11px] text-muted">{proposal.explanation}</p>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={applyAllReplacements}
                        className="inline-flex items-center gap-1 rounded bg-emerald-600 px-3 py-1 text-[11px] font-medium text-white hover:opacity-90 cursor-pointer"
                      >
                        <Check className="h-3 w-3" />
                        <span>Áp dụng tất cả</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setProposal(null)}
                        className="rounded border border-hairline bg-page px-2.5 py-1 text-[11px] text-muted hover:text-ink cursor-pointer"
                      >
                        Bỏ qua đề xuất
                      </button>
                    </div>
                  </div>

                  <ul className="space-y-2.5">
                    {proposal.replacements.map((rep) => {
                      const oldText = paragraphs[rep.paragraphIndex - 1] ?? "";
                      const segments = diffParagraphInline(oldText, rep.newText);
                      return (
                        <li
                          key={rep.paragraphIndex}
                          className="rounded-md border border-hairline bg-page p-3 space-y-2"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono text-[10px] font-semibold text-ink">
                              Đoạn {rep.paragraphIndex}
                            </span>
                            <button
                              type="button"
                              onClick={() => applySingleReplacement(rep)}
                              className="rounded border border-emerald-500/50 bg-emerald-500/10 px-2.5 py-0.5 text-[10px] font-medium text-emerald-800 hover:bg-emerald-500/20 dark:text-emerald-300 cursor-pointer"
                            >
                              Áp dụng đoạn này
                            </button>
                          </div>
                          <p className="whitespace-pre-wrap text-sm leading-relaxed text-ink">
                            {segments.map((seg, sIdx) =>
                              seg.type === "add" ? (
                                <ins
                                  key={sIdx}
                                  className="rounded bg-emerald-500/25 px-0.5 text-emerald-950 no-underline dark:text-emerald-200"
                                >
                                  {seg.text}
                                </ins>
                              ) : seg.type === "remove" ? (
                                <del
                                  key={sIdx}
                                  className="rounded bg-red-500/20 px-0.5 text-red-800 dark:text-red-300"
                                >
                                  {seg.text}
                                </del>
                              ) : (
                                <span key={sIdx}>{seg.text}</span>
                              )
                            )}
                          </p>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}

              {/* Title + Paragraph Filter Controls */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 text-[11px]">
                    <span className="font-medium text-ink">
                      {paragraphs.length} đoạn
                    </span>
                    {suggestedIndices.length > 0 && (
                      <span className="rounded bg-amber-500/15 px-2 py-0.5 text-amber-800 dark:text-amber-300">
                        Gợi ý: {suggestedIndices.map((i) => `Đ.${i + 1}`).join(", ")}
                      </span>
                    )}
                    {changedIndices.size > 0 && (
                      <span className="rounded bg-emerald-500/15 px-2 py-0.5 text-emerald-800 dark:text-emerald-300">
                        Đã sửa: {changedIndices.size} đoạn
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <label className="inline-flex items-center gap-1.5 text-[11px] text-ink cursor-pointer">
                      <input
                        type="checkbox"
                        checked={onlyRelevant}
                        onChange={(e) => setOnlyRelevant(e.target.checked)}
                      />
                      <span>Chỉ hiện đoạn liên quan / đã sửa</span>
                    </label>
                    {changedIndices.size > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setParagraphs(originalParagraphs);
                          setAppliedIndices(new Set());
                        }}
                        className="inline-flex items-center gap-1 rounded border border-hairline px-2 py-0.5 text-[10px] text-muted hover:text-ink cursor-pointer"
                      >
                        <RotateCcw className="h-2.5 w-2.5" />
                        <span>Hoàn nguyên</span>
                      </button>
                    )}
                  </div>
                </div>

                <input
                  type="text"
                  aria-label="Tiêu đề chương"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full rounded-md border border-hairline bg-page px-3 py-2 font-serif text-sm font-semibold text-ink focus:border-ink focus:outline-none"
                />
              </div>

              {/* Manual Paragraph Editor */}
              <div className="space-y-2.5">
                {visibleIndices.map((idx) => {
                  const isSuggested = suggestedSet.has(idx);
                  const isChanged = changedIndices.has(idx);
                  const text = paragraphs[idx] ?? "";
                  const rows = Math.max(2, Math.min(8, Math.ceil(text.length / 85)));
                  return (
                    <div
                      key={idx}
                      className={`rounded-md border p-2.5 transition-colors ${
                        isChanged
                          ? "border-emerald-500/50 bg-emerald-500/5"
                          : isSuggested
                            ? "border-amber-500/60 bg-amber-500/5"
                            : "border-hairline bg-elevated/30"
                      }`}
                    >
                      <div className="mb-1 flex flex-wrap items-center gap-1.5 font-mono text-[10px]">
                        <span className="font-semibold text-muted">Đoạn {idx + 1}</span>
                        {isSuggested && (
                          <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-amber-800 dark:text-amber-300">
                            Liên quan
                          </span>
                        )}
                        {isChanged && (
                          <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-emerald-800 dark:text-emerald-300">
                            Đã chỉnh
                          </span>
                        )}
                      </div>
                      <textarea
                        ref={(el) => {
                          if (el) paraRefs.current.set(idx, el);
                          else paraRefs.current.delete(idx);
                        }}
                        rows={rows}
                        value={text}
                        onChange={(e) => {
                          const nextVal = e.target.value;
                          setParagraphs((prev) =>
                            prev.map((item, i) => (i === idx ? nextVal : item))
                          );
                        }}
                        className="w-full resize-y rounded border border-hairline bg-page p-2 text-sm leading-relaxed text-ink focus:border-ink focus:outline-none"
                      />
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>

        {/* Sticky Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-hairline bg-elevated/70 px-4 py-3 sm:px-5">
          <div className="space-y-0.5">
            <label className="inline-flex items-center gap-2 text-[11px] text-ink cursor-pointer">
              <input
                type="checkbox"
                checked={markResolved}
                onChange={(e) => setMarkResolved(e.target.checked)}
              />
              <span>Tự đánh dấu lưu ý này là &ldquo;Đã sửa&rdquo; sau khi lưu</span>
            </label>
            <p className="text-[10px] text-muted">
              Bản cũ luôn được sao lưu tự động vào <code>chapter_revisions</code> trước khi cập nhật.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={busyAi || saving}
              onClick={onClose}
              className="rounded border border-hairline bg-page px-3 py-1.5 font-medium text-ink hover:bg-surface disabled:opacity-50 cursor-pointer"
            >
              Đóng
            </button>
            <button
              type="button"
              disabled={loading || Boolean(loadError) || busyAi || saving}
              onClick={() => void handleSave()}
              className="inline-flex items-center gap-1.5 rounded bg-accent px-4 py-1.5 font-medium text-accent-contrast hover:opacity-90 disabled:opacity-50 cursor-pointer"
            >
              <Save className="h-3.5 w-3.5" />
              <span>{saving ? "Đang lưu..." : `Lưu Chương ${chapterNumber}`}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

