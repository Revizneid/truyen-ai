"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { apiFetch, formatApiErrorMessage } from "@/lib/api-fetch";
import {
  clearWorkbenchAutosaveFromStorage,
  readWorkbenchAutosaveFromStorage,
  resolveWorkbenchAutosaveState,
  writeWorkbenchAutosaveToStorage,
  type WorkbenchAutosaveRecord,
  type WorkbenchDraftSnapshot,
} from "@/lib/workbench-autosave";
import { computeEditRatio } from "@/lib/draft-feedback";
import { useStudioToast } from "@/components/studio/StudioToastProvider";
import {
  formatDecisionToastMessage,
  WorkbenchActionBar,
  type WorkbenchAction,
} from "@/components/studio/WorkbenchActionBar";
import { WorkbenchContextPane } from "@/components/studio/WorkbenchContextPane";
import {
  WorkbenchEditorPane,
  type EditorViewMode,
} from "@/components/studio/WorkbenchEditorPane";
import { WorkbenchQaPane } from "@/components/studio/WorkbenchQaPane";
import type {
  ChapterBlueprint,
  ChapterSummary,
  ContinuityCriticReport,
  DraftRevisionSnapshot,
  FactoryProvider,
  LintIssue,
  PostApproveSuggestions,
  StoryBible,
} from "@/types/novel";

type MobileTab = "context" | "editor" | "qa";

export function ChapterWorkbenchClient({
  draft,
  context,
  provider,
  recentSummaries,
}: {
  draft: {
    jobId: number;
    title: string;
    content: string[];
    summary: string;
    qaJson: Record<string, unknown>;
    initialTitle?: string | null;
    initialContent?: string[] | null;
    promptVersion?: string;
    polishCount?: number;
    updatedAt: string;
  };
  context: {
    novelSlug: string;
    novelTitle: string;
    targetChapter: number;
    status: string;
    previousEnding: string;
    targetWords: number;
    minWords: number;
    maxWords: number;
    bible: StoryBible | null;
    blueprint: ChapterBlueprint | null;
  };
  provider: FactoryProvider;
  recentSummaries: ChapterSummary[];
}) {
  const router = useRouter();
  const { showNotice } = useStudioToast();

  const initialQa = useMemo(() => draft.qaJson ?? {}, [draft.qaJson]);
  const serverSnapshot: WorkbenchDraftSnapshot = useMemo(
    () => ({
      title: draft.title,
      paragraphs: draft.content.length > 0 ? draft.content : [""],
      summary: draft.summary,
      keyEvents: typeof initialQa.keyEvents === "string" ? initialQa.keyEvents : "",
      characterStates:
        typeof initialQa.characterStates === "string" ? initialQa.characterStates : "",
      updatedAt: draft.updatedAt,
    }),
    [draft, initialQa]
  );

  const [serverUpdatedAt, setServerUpdatedAt] = useState(draft.updatedAt);
  const [title, setTitle] = useState(serverSnapshot.title);
  const [paragraphs, setParagraphs] = useState<string[]>(serverSnapshot.paragraphs);
  const [summary, setSummary] = useState(serverSnapshot.summary);
  const [keyEvents, setKeyEvents] = useState(serverSnapshot.keyEvents);
  const [characterStates, setCharacterStates] = useState(serverSnapshot.characterStates);

  const [qaScore, setQaScore] = useState<number | null>(
    typeof initialQa.score === "number" ? initialQa.score : null
  );
  const [softWarnings, setSoftWarnings] = useState<string[]>(
    Array.isArray(initialQa.softWarnings) ? (initialQa.softWarnings as string[]) : []
  );
  const [lintIssues, setLintIssues] = useState<LintIssue[]>(
    Array.isArray(initialQa.lintIssues) ? (initialQa.lintIssues as LintIssue[]) : []
  );
  const [criticReport, setCriticReport] = useState<ContinuityCriticReport | null>(
    initialQa.criticReport && typeof initialQa.criticReport === "object"
      ? (initialQa.criticReport as ContinuityCriticReport)
      : null
  );
  const [revisionHistory, setRevisionHistory] = useState<DraftRevisionSnapshot[]>(
    Array.isArray(initialQa.revisionHistory)
      ? (initialQa.revisionHistory as DraftRevisionSnapshot[])
      : []
  );

  const [mode, setMode] = useState<EditorViewMode>("paragraphs");
  const [mobileTab, setMobileTab] = useState<MobileTab>("editor");
  const [highlightedParagraphIndex, setHighlightedParagraphIndex] = useState<
    number | null
  >(null);
  const [polishInstruction, setPolishInstruction] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmAction, setConfirmAction] = useState<WorkbenchAction | null>(null);
  const [selectedReasons, setSelectedReasons] = useState<string[]>([]);

  const estimatedEditRatio = useMemo(() => {
    const baseline =
      draft.initialContent && draft.initialContent.length > 0
        ? draft.initialContent
        : serverSnapshot.paragraphs;
    return computeEditRatio(baseline, paragraphs);
  }, [draft.initialContent, serverSnapshot.paragraphs, paragraphs]);

  const toggleReason = (reason: string) => {
    setSelectedReasons((prev) =>
      prev.includes(reason) ? prev.filter((r) => r !== reason) : [...prev, reason]
    );
  };

  const [autosaveHydrated, setAutosaveHydrated] = useState(false);
  const [autosaveNote, setAutosaveNote] = useState<string | null>(null);
  const [conflictRecord, setConflictRecord] =
    useState<WorkbenchAutosaveRecord | null>(null);
  const skipNextAutosaveRef = useRef(false);

  // Restore local autosave or detect server-newer conflict on mount
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const local = readWorkbenchAutosaveFromStorage(draft.jobId);
      const decision = resolveWorkbenchAutosaveState(local, serverSnapshot);
      if (decision.kind === "recoverable") {
        skipNextAutosaveRef.current = true;
        setTitle(decision.local.title);
        setParagraphs(
          decision.local.paragraphs.length > 0 ? decision.local.paragraphs : [""]
        );
        setSummary(decision.local.summary);
        setKeyEvents(decision.local.keyEvents);
        setCharacterStates(decision.local.characterStates);
        setAutosaveNote(
          `Đã khôi phục bản tự lưu${
            decision.local.savedAt
              ? ` (${new Date(decision.local.savedAt).toLocaleTimeString("vi-VN")})`
              : ""
          }`
        );
      } else if (decision.kind === "conflict-server-newer") {
        setConflictRecord(decision.local);
      }
      setAutosaveHydrated(true);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [draft.jobId, serverSnapshot]);

  // Debounced autosave to localStorage keyed by jobId + serverUpdatedAt version
  useEffect(() => {
    if (!autosaveHydrated || conflictRecord) return;
    if (skipNextAutosaveRef.current) {
      skipNextAutosaveRef.current = false;
      return;
    }
    const isUnchanged =
      title === serverSnapshot.title &&
      summary === serverSnapshot.summary &&
      keyEvents === serverSnapshot.keyEvents &&
      characterStates === serverSnapshot.characterStates &&
      paragraphs.length === serverSnapshot.paragraphs.length &&
      paragraphs.every((p, i) => p === serverSnapshot.paragraphs[i]);

    if (isUnchanged) return;

    const timer = window.setTimeout(() => {
      const savedAt = new Date().toISOString();
      writeWorkbenchAutosaveToStorage({
        jobId: draft.jobId,
        serverUpdatedAt,
        title,
        paragraphs,
        summary,
        keyEvents,
        characterStates,
        savedAt,
      });
      setAutosaveNote(
        `Đã tự lưu cục bộ lúc ${new Date(savedAt).toLocaleTimeString("vi-VN")}`
      );
    }, 500);

    return () => window.clearTimeout(timer);
  }, [
    autosaveHydrated,
    conflictRecord,
    draft.jobId,
    serverUpdatedAt,
    title,
    paragraphs,
    summary,
    keyEvents,
    characterStates,
    serverSnapshot,
  ]);

  const handleJumpToParagraph = (paragraphIndex: number) => {
    setMode("paragraphs");
    setMobileTab("editor");
    setHighlightedParagraphIndex(paragraphIndex);
  };

  const handleRunCritic = async () => {
    setBusy(true);
    try {
      const res = await apiFetch<{ report: ContinuityCriticReport }>(
        `/api/admin/factory/jobs/${draft.jobId}/critic`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            provider: provider === "zai-api" ? "zai-api" : "gemini",
          }),
        }
      );
      setCriticReport(res.report);
      showNotice(`AI Critic hoàn tất: ${res.report.overallScore}/100.`);
    } catch (error) {
      showNotice(formatApiErrorMessage(error), "error");
    } finally {
      setBusy(false);
    }
  };

  const handleRunPolish = async () => {
    if (!polishInstruction.trim()) {
      showNotice("Vui lòng nhập chỉ dẫn biên tập cho AI.", "error");
      return;
    }
    setBusy(true);
    try {
      const cleanParagraphs = paragraphs.map((p) => p.trim()).filter(Boolean);
      const res = await apiFetch<{
        draft: {
          title: string;
          content: string[];
          summary: string;
          qaJson?: Record<string, unknown>;
        };
      }>(`/api/admin/factory/jobs/${draft.jobId}/polish`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          instruction: polishInstruction.trim(),
          currentTitle: title,
          currentContent: cleanParagraphs,
          provider: provider === "zai-api" ? "zai-api" : "gemini",
        }),
      });
      if (res.draft) {
        setTitle(res.draft.title);
        setParagraphs(res.draft.content.length > 0 ? res.draft.content : [""]);
        setSummary(res.draft.summary);
        const nextQa = res.draft.qaJson ?? {};
        if (typeof nextQa.score === "number") setQaScore(nextQa.score);
        if (Array.isArray(nextQa.softWarnings)) {
          setSoftWarnings(nextQa.softWarnings as string[]);
        }
        if (Array.isArray(nextQa.lintIssues)) {
          setLintIssues(nextQa.lintIssues as LintIssue[]);
        }
        if (Array.isArray(nextQa.revisionHistory)) {
          setRevisionHistory(nextQa.revisionHistory as DraftRevisionSnapshot[]);
        }
      }
      clearWorkbenchAutosaveFromStorage(draft.jobId);
      setServerUpdatedAt(new Date().toISOString());
      setAutosaveNote("Đã đồng bộ bản Polish từ server");
      setPolishInstruction("");
      showNotice("Đã biên tập lại bản nháp và bảo toàn Critic Report.");
    } catch (error) {
      showNotice(formatApiErrorMessage(error), "error");
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDecision = async () => {
    if (!confirmAction) return;
    setBusy(true);
    try {
      const cleanParagraphs = paragraphs.map((p) => p.trim()).filter(Boolean);
      const isApprove =
        confirmAction === "approve_schedule" || confirmAction === "approve_now";
      const apiAction = isApprove
        ? "approve"
        : confirmAction === "rewrite"
          ? "rewrite"
          : "reject";

      const decisionRes = await apiFetch<{
        postApproveSuggestions?: PostApproveSuggestions;
      }>(`/api/admin/factory/jobs/${draft.jobId}/draft`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          isApprove
            ? {
                action: "approve",
                title,
                content: cleanParagraphs,
                summary,
                keyEvents,
                characterStates,
                decisionReasons: selectedReasons,
                publishNow: confirmAction === "approve_now",
              }
            : { action: apiAction, decisionReasons: selectedReasons }
        ),
      });

      clearWorkbenchAutosaveFromStorage(draft.jobId);
      showNotice(formatDecisionToastMessage(confirmAction, decisionRes.postApproveSuggestions));
      router.push(`/admin/studio/${encodeURIComponent(context.novelSlug)}/queue`);
      router.refresh();
    } catch (error) {
      showNotice(formatApiErrorMessage(error), "error");
    } finally {
      setBusy(false);
      setConfirmAction(null);
    }
  };

  return (
    <div className="mx-auto max-w-7xl space-y-4 px-4 py-5 pb-24 sm:px-6 lg:pb-8">
      {/* Workbench Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <Link
            href={`/admin/studio/${encodeURIComponent(context.novelSlug)}/queue`}
            className="inline-flex items-center gap-1 rounded border border-hairline bg-page px-2.5 py-1 text-xs text-muted hover:text-ink"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Hàng đợi</span>
          </Link>
          <div>
            <h1 className="font-serif text-lg font-semibold text-ink">
              Workbench — Chương {context.targetChapter}
            </h1>
            <p className="text-[11px] text-muted">
              {context.novelTitle} • Job #{draft.jobId} • Trạng thái: {context.status}
            </p>
          </div>
        </div>
      </div>

      {/* Mobile 390px 3-tab Switcher (Default: Văn bản) */}
      <div
        role="tablist"
        aria-label="Khu vực Workbench"
        className="grid grid-cols-3 gap-1 rounded-lg border border-hairline bg-elevated p-1 text-xs lg:hidden"
      >
        {(
          [
            ["context", "Ngữ cảnh"],
            ["editor", "Văn bản"],
            ["qa", `QA (${lintIssues.length})`],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={mobileTab === key}
            onClick={() => setMobileTab(key)}
            className={`rounded-md py-1.5 font-medium cursor-pointer ${
              mobileTab === key
                ? "bg-accent text-accent-contrast"
                : "text-muted hover:text-ink"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* 3-Column Desktop / Tabbed Mobile Layout */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className={`${mobileTab === "context" ? "block" : "hidden"} lg:col-span-3 lg:block`}>
          <WorkbenchContextPane
            targetChapter={context.targetChapter}
            previousEnding={context.previousEnding}
            bible={context.bible}
            blueprint={context.blueprint}
            recentSummaries={recentSummaries}
            revisionHistory={revisionHistory}
            onRestoreRevision={(rev) => {
              setTitle(rev.title);
              setParagraphs(rev.content.length > 0 ? rev.content : [""]);
              setSummary(rev.summary);
              setMobileTab("editor");
              showNotice("Đã nạp lại bản lưu trước khi Polish vào trình soạn.");
            }}
          />
        </div>

        <div className={`${mobileTab === "editor" ? "block" : "hidden"} lg:col-span-6 lg:block`}>
          <WorkbenchEditorPane
            title={title}
            paragraphs={paragraphs}
            serverParagraphs={serverSnapshot.paragraphs}
            initialParagraphs={draft.initialContent ?? null}
            revisionHistory={revisionHistory}
            lintIssues={lintIssues}
            criticIssues={criticReport?.issues ?? []}
            summary={summary}
            keyEvents={keyEvents}
            characterStates={characterStates}
            minWords={context.minWords}
            maxWords={context.maxWords}
            mode={mode}
            highlightedParagraphIndex={highlightedParagraphIndex}
            autosaveNote={autosaveNote}
            conflictPrompt={
              conflictRecord
                ? "Bản nháp trên server mới hơn bản tự lưu cục bộ. Bạn muốn dùng bản nào?"
                : null
            }
            onTitleChange={setTitle}
            onParagraphsChange={setParagraphs}
            onSummaryChange={setSummary}
            onKeyEventsChange={setKeyEvents}
            onCharacterStatesChange={setCharacterStates}
            onModeChange={setMode}
            onLoadSuggestionToPolish={(instruction) => {
              setPolishInstruction(instruction);
              setMobileTab("qa");
              showNotice("Đã nạp gợi ý sửa lỗi vào ô Polish AI.");
            }}
            onResolveConflictKeepServer={() => {
              clearWorkbenchAutosaveFromStorage(draft.jobId);
              setConflictRecord(null);
              setAutosaveNote("Đã giữ bản mới nhất trên server");
            }}
            onResolveConflictUseLocal={() => {
              if (!conflictRecord) return;
              setTitle(conflictRecord.title);
              setParagraphs(
                conflictRecord.paragraphs.length > 0 ? conflictRecord.paragraphs : [""]
              );
              setSummary(conflictRecord.summary);
              setKeyEvents(conflictRecord.keyEvents);
              setCharacterStates(conflictRecord.characterStates);
              setConflictRecord(null);
              setAutosaveNote("Đã khôi phục bản tự lưu trên máy");
            }}
            onResetToServer={
              autosaveNote
                ? () => {
                    clearWorkbenchAutosaveFromStorage(draft.jobId);
                    setTitle(serverSnapshot.title);
                    setParagraphs(serverSnapshot.paragraphs);
                    setSummary(serverSnapshot.summary);
                    setKeyEvents(serverSnapshot.keyEvents);
                    setCharacterStates(serverSnapshot.characterStates);
                    setAutosaveNote(null);
                  }
                : undefined
            }
          />
        </div>

        <div className={`${mobileTab === "qa" ? "block" : "hidden"} lg:col-span-3 lg:block`}>
          <WorkbenchQaPane
            qaScore={qaScore}
            softWarnings={softWarnings}
            lintIssues={lintIssues}
            criticReport={criticReport}
            polishInstruction={polishInstruction}
            busy={busy}
            onPolishInstructionChange={setPolishInstruction}
            onJumpToParagraph={handleJumpToParagraph}
            onRunCritic={() => void handleRunCritic()}
            onRunPolish={() => void handleRunPolish()}
            onRequestAction={(action) => setConfirmAction(action)}
          />
        </div>
      </div>

      <WorkbenchActionBar
        busy={busy}
        confirmAction={confirmAction}
        selectedReasons={selectedReasons}
        estimatedEditRatio={estimatedEditRatio}
        onToggleReason={toggleReason}
        onRequestAction={(action) => setConfirmAction(action)}
        onCancelConfirm={() => {
          setConfirmAction(null);
          setSelectedReasons([]);
        }}
        onConfirmDecision={() => void handleConfirmDecision()}
      />
    </div>
  );
}
