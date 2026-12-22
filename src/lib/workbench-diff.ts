export interface DiffSegment {
  type: "equal" | "add" | "remove";
  text: string;
}

export interface ParagraphDiffEntry {
  kind: "unchanged" | "modified" | "added" | "removed";
  baseNumber: number | null;
  currentNumber: number | null;
  baseText: string;
  currentText: string;
  segments?: DiffSegment[];
}

export interface ChapterDiffResult {
  entries: ParagraphDiffEntry[];
  stats: {
    unchanged: number;
    modified: number;
    added: number;
    removed: number;
  };
}

function lcsMatrix<T>(a: T[], b: T[], eq: (x: T, y: T) => boolean): number[][] {
  const m = a.length;
  const n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () =>
    new Array<number>(n + 1).fill(0)
  );
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (eq(a[i], b[j])) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
  }
  return dp;
}

function mergeSegments(segments: DiffSegment[]): DiffSegment[] {
  const merged: DiffSegment[] = [];
  for (const seg of segments) {
    if (!seg.text) continue;
    const prev = merged[merged.length - 1];
    if (prev && prev.type === seg.type) {
      prev.text += seg.text;
    } else {
      merged.push({ ...seg });
    }
  }
  return merged;
}

/**
 * Computes inline word-and-space diff segments between two paragraph strings.
 */
export function diffParagraphInline(baseText: string, currentText: string): DiffSegment[] {
  const baseTokens = baseText.match(/\S+|\s+/g) ?? [];
  const currTokens = currentText.match(/\S+|\s+/g) ?? [];

  // Fallback to whole-block replacement on unusually huge paragraphs to keep O(M*N) bounded
  if (baseTokens.length * currTokens.length > 90_000) {
    return [
      { type: "remove", text: baseText },
      { type: "add", text: currentText },
    ];
  }

  const dp = lcsMatrix(baseTokens, currTokens, (a, b) => a === b);
  const segments: DiffSegment[] = [];
  let i = 0;
  let j = 0;

  while (i < baseTokens.length && j < currTokens.length) {
    if (baseTokens[i] === currTokens[j]) {
      segments.push({ type: "equal", text: baseTokens[i] });
      i += 1;
      j += 1;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      segments.push({ type: "remove", text: baseTokens[i] });
      i += 1;
    } else {
      segments.push({ type: "add", text: currTokens[j] });
      j += 1;
    }
  }
  while (i < baseTokens.length) {
    segments.push({ type: "remove", text: baseTokens[i] });
    i += 1;
  }
  while (j < currTokens.length) {
    segments.push({ type: "add", text: currTokens[j] });
    j += 1;
  }

  return mergeSegments(segments);
}

/**
 * Diffs chapter paragraph arrays using paragraph-level LCS paired with inline token diffs.
 */
export function diffChapterParagraphs(
  baseParagraphs: string[],
  currentParagraphs: string[]
): ChapterDiffResult {
  const base = baseParagraphs.map((p) => p.trim());
  const curr = currentParagraphs.map((p) => p.trim());
  const dp = lcsMatrix(base, curr, (a, b) => a === b);

  type RawOp =
    | { op: "eq"; baseIdx: number; currIdx: number }
    | { op: "del"; baseIdx: number }
    | { op: "ins"; currIdx: number };

  const ops: RawOp[] = [];
  let i = 0;
  let j = 0;
  while (i < base.length && j < curr.length) {
    if (base[i] === curr[j]) {
      ops.push({ op: "eq", baseIdx: i, currIdx: j });
      i += 1;
      j += 1;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      ops.push({ op: "del", baseIdx: i });
      i += 1;
    } else {
      ops.push({ op: "ins", currIdx: j });
      j += 1;
    }
  }
  while (i < base.length) {
    ops.push({ op: "del", baseIdx: i });
    i += 1;
  }
  while (j < curr.length) {
    ops.push({ op: "ins", currIdx: j });
    j += 1;
  }

  const entries: ParagraphDiffEntry[] = [];
  let idx = 0;
  while (idx < ops.length) {
    const cur = ops[idx];
    if (cur.op === "eq") {
      entries.push({
        kind: "unchanged",
        baseNumber: cur.baseIdx + 1,
        currentNumber: cur.currIdx + 1,
        baseText: base[cur.baseIdx],
        currentText: curr[cur.currIdx],
      });
      idx += 1;
      continue;
    }

    const dels: number[] = [];
    const ins: number[] = [];
    while (idx < ops.length && ops[idx].op !== "eq") {
      const item = ops[idx];
      if (item.op === "del") dels.push(item.baseIdx);
      else if (item.op === "ins") ins.push(item.currIdx);
      idx += 1;
    }

    const pairCount = Math.min(dels.length, ins.length);
    for (let k = 0; k < pairCount; k++) {
      const bIdx = dels[k];
      const cIdx = ins[k];
      entries.push({
        kind: "modified",
        baseNumber: bIdx + 1,
        currentNumber: cIdx + 1,
        baseText: base[bIdx],
        currentText: curr[cIdx],
        segments: diffParagraphInline(base[bIdx], curr[cIdx]),
      });
    }
    for (let k = pairCount; k < dels.length; k++) {
      const bIdx = dels[k];
      entries.push({
        kind: "removed",
        baseNumber: bIdx + 1,
        currentNumber: null,
        baseText: base[bIdx],
        currentText: "",
      });
    }
    for (let k = pairCount; k < ins.length; k++) {
      const cIdx = ins[k];
      entries.push({
        kind: "added",
        baseNumber: null,
        currentNumber: cIdx + 1,
        baseText: "",
        currentText: curr[cIdx],
      });
    }
  }

  return {
    entries,
    stats: {
      unchanged: entries.filter((e) => e.kind === "unchanged").length,
      modified: entries.filter((e) => e.kind === "modified").length,
      added: entries.filter((e) => e.kind === "added").length,
      removed: entries.filter((e) => e.kind === "removed").length,
    },
  };
}

