"use client";

import { BookOpen, History, ListChecks, RotateCcw } from "lucide-react";
import type {
  ChapterBlueprint,
  ChapterSummary,
  DraftRevisionSnapshot,
  StoryBible,
} from "@/types/novel";

export function WorkbenchContextPane({
  targetChapter,
  previousEnding,
  bible,
  blueprint,
  recentSummaries,
  revisionHistory,
  onRestoreRevision,
}: {
  targetChapter: number;
  previousEnding: string;
  bible: StoryBible | null;
  blueprint: ChapterBlueprint | null;
  recentSummaries: ChapterSummary[];
  revisionHistory: DraftRevisionSnapshot[];
  onRestoreRevision: (snapshot: DraftRevisionSnapshot) => void;
}) {
  return (
    <aside className="space-y-4 text-xs">
      {/* Beat Sheet for current chapter */}
      <section className="rounded-lg border border-hairline bg-elevated/60 p-3.5">
        <div className="mb-2 flex items-center gap-1.5 font-medium text-ink">
          <ListChecks className="h-3.5 w-3.5" />
          <span>Beat Sheet Chương {targetChapter}</span>
        </div>
        {!blueprint ? (
          <p className="text-[11px] text-muted">
            Chưa lập Beat Sheet cho chương này.
          </p>
        ) : (
          <div className="space-y-2">
            {blueprint.workingTitle && (
              <p className="font-medium text-ink">{blueprint.workingTitle}</p>
            )}
            <ol className="space-y-1.5 text-[11px]">
              {blueprint.sceneBeats.map((beat) => (
                <li
                  key={beat.sceneNumber}
                  className="rounded border border-hairline bg-page p-2"
                >
                  <p className="font-medium text-ink">
                    Cảnh {beat.sceneNumber}: {beat.title} (~{beat.targetWords} chữ)
                  </p>
                  <p className="mt-0.5 text-muted">{beat.summary}</p>
                </li>
              ))}
            </ol>
            {blueprint.mustIncludeHooks && (
              <p className="text-[11px] text-muted">
                <strong className="text-ink">Ngòi nổ cần có:</strong>{" "}
                {blueprint.mustIncludeHooks}
              </p>
            )}
          </div>
        )}
      </section>

      {/* Previous Chapter Tail */}
      {previousEnding && (
        <section className="rounded-lg border border-hairline bg-elevated/60 p-3.5">
          <p className="mb-1.5 font-medium text-ink">
            Mạch kết Chương {targetChapter - 1}
          </p>
          <p className="max-h-48 overflow-y-auto whitespace-pre-line text-[11px] leading-relaxed text-muted">
            {previousEnding}
          </p>
        </section>
      )}

      {/* Story Bible & Xưng hô */}
      {bible && (
        <section className="space-y-2 rounded-lg border border-hairline bg-elevated/60 p-3.5">
          <div className="flex items-center gap-1.5 font-medium text-ink">
            <BookOpen className="h-3.5 w-3.5" />
            <span>Story Bible & Xưng hô</span>
          </div>
          {bible.pronounMatrix && bible.pronounMatrix.length > 0 && (
            <div>
              <p className="text-[10px] font-medium uppercase tracking-wide text-muted">
                Ma trận Xưng hô ({bible.pronounMatrix.length})
              </p>
              <ul className="max-h-28 space-y-1 overflow-y-auto text-[11px] text-ink">
                {bible.pronounMatrix.slice(0, 8).map((r) => (
                  <li key={r.id}>
                    {r.from} → {r.to}: &quot;{r.callAs}&quot; / &quot;{r.selfAs}&quot;
                  </li>
                ))}
              </ul>
            </div>
          )}
          {bible.structuredEntities && bible.structuredEntities.length > 0 ? (
            <div>
              <p className="text-[10px] font-medium uppercase tracking-wide text-muted">
                Thực thể ({bible.structuredEntities.length})
              </p>
              <ul className="max-h-32 space-y-1 overflow-y-auto text-[11px] text-ink">
                {bible.structuredEntities.slice(0, 8).map((e) => (
                  <li key={e.id}>
                    <strong>{e.name}</strong>
                    {e.currentState ? `: ${e.currentState}` : ""}
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            bible.characters && (
              <div>
                <p className="text-[10px] font-medium uppercase tracking-wide text-muted">
                  Nhân vật
                </p>
                <p className="max-h-32 overflow-y-auto whitespace-pre-line text-[11px] text-ink">
                  {bible.characters}
                </p>
              </div>
            )
          )}
          {bible.loreGlossary && (
            <div>
              <p className="text-[10px] font-medium uppercase tracking-wide text-muted">
                Lore Glossary
              </p>
              <p className="max-h-28 overflow-y-auto whitespace-pre-line text-[11px] text-muted">
                {bible.loreGlossary}
              </p>
            </div>
          )}
        </section>
      )}

      {/* Recent Summaries */}
      {recentSummaries.length > 0 && (
        <section className="space-y-1.5 rounded-lg border border-hairline bg-elevated/60 p-3.5">
          <p className="font-medium text-ink">Tóm tắt gần nhất</p>
          <ul className="space-y-1.5 text-[11px] text-muted">
            {recentSummaries.map((s) => (
              <li key={s.chapterNumber} className="rounded border border-hairline bg-page p-2">
                <strong className="text-ink">Ch.{s.chapterNumber}:</strong>{" "}
                {s.summary}
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Revision History */}
      {revisionHistory.length > 0 && (
        <section className="space-y-2 rounded-lg border border-hairline bg-elevated/60 p-3.5">
          <div className="flex items-center gap-1.5 font-medium text-ink">
            <History className="h-3.5 w-3.5" />
            <span>Bản lưu trước khi Polish ({revisionHistory.length})</span>
          </div>
          <ul className="space-y-1.5 text-[11px]">
            {revisionHistory.map((rev, idx) => (
              <li
                key={`${rev.savedAt}-${idx}`}
                className="flex items-center justify-between gap-2 rounded border border-hairline bg-page p-2"
              >
                <div className="min-w-0">
                  <p className="truncate font-medium text-ink">
                    {rev.instruction || `Bản #${idx + 1}`}
                  </p>
                  <p className="text-[10px] text-muted">
                    {rev.wordCount} chữ • {new Date(rev.savedAt).toLocaleString("vi-VN")}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onRestoreRevision(rev)}
                  className="inline-flex shrink-0 items-center gap-1 rounded border border-hairline bg-surface px-2 py-1 text-[10px] text-ink hover:bg-elevated cursor-pointer"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>Khôi phục</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </aside>
  );
}

