import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  getWorkbenchAutosaveKey,
  joinParagraphsToRawText,
  resolveWorkbenchAutosaveState,
  splitRawTextToParagraphs,
} from "../src/lib/workbench-autosave.ts";

describe("Workbench autosave versioning & paragraph helpers", () => {
  const serverDraft = {
    title: "# Chương 12: Giếng Cổ",
    paragraphs: ["Đoạn một.", "Đoạn hai."],
    summary: "Tóm tắt server.",
    keyEvents: "Mở giếng.",
    characterStates: "Tuệ Minh thận trọng.",
    updatedAt: "2026-12-14T10:00:00.000Z",
  };

  it("ignores missing or unchanged local autosave snapshots", () => {
    assert.deepEqual(resolveWorkbenchAutosaveState(null, serverDraft), { kind: "none" });
    assert.deepEqual(
      resolveWorkbenchAutosaveState(
        {
          jobId: 42,
          serverUpdatedAt: "2026-12-14T10:00:00.000Z",
          ...serverDraft,
          savedAt: "2026-12-14T10:01:00.000Z",
        },
        serverDraft
      ),
      { kind: "none" }
    );
  });

  it("auto-restores unsaved local edits when server version has not changed", () => {
    const decision = resolveWorkbenchAutosaveState(
      {
        jobId: 42,
        serverUpdatedAt: "2026-12-14T10:00:00.000Z",
        ...serverDraft,
        paragraphs: ["Đoạn một đã sửa tay.", "Đoạn hai."],
        savedAt: "2026-12-14T10:02:00.000Z",
      },
      serverDraft
    );
    assert.equal(decision.kind, "recoverable");
    if (decision.kind === "recoverable") {
      assert.equal(decision.local.paragraphs[0], "Đoạn một đã sửa tay.");
    }
  });

  it("flags conflict-server-newer when server updatedAt is newer than local base version", () => {
    const decision = resolveWorkbenchAutosaveState(
      {
        jobId: 42,
        serverUpdatedAt: "2026-12-14T09:50:00.000Z",
        ...serverDraft,
        paragraphs: ["Bản sửa cũ trên máy."],
        savedAt: "2026-12-14T09:55:00.000Z",
      },
      serverDraft
    );
    assert.equal(decision.kind, "conflict-server-newer");
  });

  it("formats storage key and round-trips paragraphs <-> raw text", () => {
    assert.equal(getWorkbenchAutosaveKey(99), "mocvan_workbench_draft_v1_99");
    const raw = "Đoạn A.\r\n\r\n  Đoạn B. \n\n\nĐoạn C.";
    const parsed = splitRawTextToParagraphs(raw);
    assert.deepEqual(parsed, ["Đoạn A.", "Đoạn B.", "Đoạn C."]);
    assert.equal(joinParagraphsToRawText(parsed), "Đoạn A.\n\nĐoạn B.\n\nĐoạn C.");
  });
});

