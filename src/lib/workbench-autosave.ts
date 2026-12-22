export interface WorkbenchDraftSnapshot {
  title: string;
  paragraphs: string[];
  summary: string;
  keyEvents: string;
  characterStates: string;
  updatedAt: string;
}

export interface WorkbenchAutosaveRecord {
  jobId: number;
  serverUpdatedAt: string;
  title: string;
  paragraphs: string[];
  summary: string;
  keyEvents: string;
  characterStates: string;
  savedAt: string;
}

export type WorkbenchAutosaveDecision =
  | { kind: "none" }
  | { kind: "recoverable"; local: WorkbenchAutosaveRecord }
  | { kind: "conflict-server-newer"; local: WorkbenchAutosaveRecord };

export function getWorkbenchAutosaveKey(jobId: number): string {
  return `mocvan_workbench_draft_v1_${jobId}`;
}

export function splitRawTextToParagraphs(raw: string): string[] {
  return raw
    .replace(/\r\n/g, "\n")
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
}

export function joinParagraphsToRawText(paragraphs: string[]): string {
  return paragraphs.join("\n\n");
}

function isSameDraftContent(
  local: WorkbenchAutosaveRecord,
  server: WorkbenchDraftSnapshot
): boolean {
  if (local.title !== server.title) return false;
  if (local.summary !== server.summary) return false;
  if (local.keyEvents !== server.keyEvents) return false;
  if (local.characterStates !== server.characterStates) return false;
  if (local.paragraphs.length !== server.paragraphs.length) return false;
  for (let i = 0; i < local.paragraphs.length; i++) {
    if (local.paragraphs[i] !== server.paragraphs[i]) return false;
  }
  return true;
}

/**
 * Decides whether a locally autosaved draft should auto-restore or prompt for conflict resolution.
 */
export function resolveWorkbenchAutosaveState(
  local: WorkbenchAutosaveRecord | null,
  server: WorkbenchDraftSnapshot
): WorkbenchAutosaveDecision {
  if (!local) return { kind: "none" };
  if (isSameDraftContent(local, server)) return { kind: "none" };

  const localBaseMs = Date.parse(local.serverUpdatedAt || "");
  const serverMs = Date.parse(server.updatedAt || "");

  if (
    Number.isFinite(serverMs) &&
    (!Number.isFinite(localBaseMs) || serverMs > localBaseMs)
  ) {
    return { kind: "conflict-server-newer", local };
  }

  return { kind: "recoverable", local };
}

export function readWorkbenchAutosaveFromStorage(
  jobId: number
): WorkbenchAutosaveRecord | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(getWorkbenchAutosaveKey(jobId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<WorkbenchAutosaveRecord>;
    if (
      !parsed ||
      typeof parsed !== "object" ||
      parsed.jobId !== jobId ||
      typeof parsed.title !== "string" ||
      !Array.isArray(parsed.paragraphs)
    ) {
      return null;
    }
    return {
      jobId,
      serverUpdatedAt: typeof parsed.serverUpdatedAt === "string" ? parsed.serverUpdatedAt : "",
      title: parsed.title,
      paragraphs: parsed.paragraphs.map((p) => String(p ?? "")),
      summary: typeof parsed.summary === "string" ? parsed.summary : "",
      keyEvents: typeof parsed.keyEvents === "string" ? parsed.keyEvents : "",
      characterStates:
        typeof parsed.characterStates === "string" ? parsed.characterStates : "",
      savedAt: typeof parsed.savedAt === "string" ? parsed.savedAt : "",
    };
  } catch {
    return null;
  }
}

export function writeWorkbenchAutosaveToStorage(
  record: WorkbenchAutosaveRecord
): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      getWorkbenchAutosaveKey(record.jobId),
      JSON.stringify(record)
    );
  } catch {
    // Ignore quota errors cleanly
  }
}

export function clearWorkbenchAutosaveFromStorage(jobId: number): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(getWorkbenchAutosaveKey(jobId));
  } catch {
    // Ignore cleanly
  }
}

