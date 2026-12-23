import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { STUDIO_GENRE_PRESETS, getStudioPresetById } from "../src/lib/studio-presets.ts";
import { evaluateFinaleChecklist } from "../src/lib/studio-finale.ts";
import { computeStudioCapacity } from "../src/lib/studio-capacity.ts";
import { buildChapterKanbanColumns } from "../src/lib/studio-kanban.ts";
import { buildSceneDraftPrompt, extractTrailingWords } from "../src/lib/factory.ts";
import { mapChapterBlueprintRow } from "../src/lib/studio.ts";

describe("Studio V2 Wave 3 pure helpers", () => {
  it("provides 6 valid genre presets with banned phrases and sane word bounds", () => {
    assert.equal(STUDIO_GENRE_PRESETS.length, 6);
    for (const preset of STUDIO_GENRE_PRESETS) {
      assert.ok(preset.id && preset.label && preset.genre);
      assert.ok(preset.minWords > 0);
      assert.ok(preset.targetWords >= preset.minWords);
      assert.ok(preset.maxWords >= preset.targetWords);
      assert.ok(preset.bannedPhrases.length >= 4);
      assert.equal(getStudioPresetById(preset.id)?.label, preset.label);
    }
    assert.equal(getStudioPresetById("khong-ton-tai"), undefined);
  });

  it("evaluates Finale checklist with blockers and warnings accurately", () => {
    const blocked = evaluateFinaleChecklist({
      novelSlug: "tieu-vo-han",
      chaptersCount: 28,
      plannedChapters: 30,
      jobs: [{ status: "qa_review" }, { status: "pending" }, { status: "completed" }],
      continuityLedger: [
        { id: "h1", kind: "hook", title: "Chìa khóa đồng", status: "open" },
        { id: "h2", kind: "item", title: "Thư mật", status: "resolved" },
      ],
    });
    assert.equal(blocked.ready, false);
    assert.equal(blocked.blockers, 2);
    assert.equal(blocked.warnings, 2);
    assert.equal(blocked.counts.qaReviewCount, 1);
    assert.equal(blocked.counts.pendingOrRunningCount, 1);
    assert.equal(blocked.counts.openHooksCount, 1);

    const ready = evaluateFinaleChecklist({
      novelSlug: "ban-long",
      chaptersCount: 100,
      plannedChapters: 100,
      jobs: [{ status: "completed" }],
      continuityLedger: [{ id: "h1", kind: "hook", title: "Kết", status: "resolved" }],
    });
    assert.equal(ready.ready, true);
    assert.equal(ready.blockers, 0);
    assert.equal(ready.warnings, 0);
  });

  it("computes capacity planner from real logs including scene_writer and ignores sync_memory", () => {
    const report = computeStudioCapacity({
      days: 14,
      rpdPerKey: 20,
      activeKeys: 3,
      totalKeys: 4,
      completedJobs: [
        { id: 101, novelSlug: "a" },
        { id: 102, novelSlug: "a" },
      ],
      logs: [
        // Job 101: 1 scene_writer + 1 scene_writer + 1 summary = 3 calls
        { novelSlug: "a", jobId: 101, taskType: "scene_writer", statusCode: 200, promptTokens: 2000, outputTokens: 800 },
        { novelSlug: "a", jobId: 101, taskType: "scene_writer", statusCode: 200, promptTokens: 2000, outputTokens: 800 },
        { novelSlug: "a", jobId: 101, taskType: "summary", statusCode: 200, promptTokens: 1000, outputTokens: 200 },
        // Job 102: 1 writer + 1 summary = 2 calls
        { novelSlug: "a", jobId: 102, taskType: "writer", statusCode: 200, promptTokens: 3000, outputTokens: 1200 },
        { novelSlug: "a", jobId: 102, taskType: "summary", statusCode: 200, promptTokens: 1000, outputTokens: 200 },
        // Non-chapter task should be ignored
        { novelSlug: "a", jobId: 102, taskType: "sync_memory", statusCode: 200, promptTokens: 9000, outputTokens: 900 },
      ],
      pipelines: [
        { novelSlug: "a", title: "Truyện A", productionMode: "economy" },
        { novelSlug: "b", title: "Truyện B", productionMode: "studio-quality" },
      ],
    });

    assert.equal(report.dailyRequestBudget, 60);
    assert.equal(report.overallAvgCallsPerChapter, 2.5);
    assert.equal(report.estimatedTotalChaptersPerDay, 24);

    const a = report.byNovel.find((n) => n.novelSlug === "a")!;
    assert.equal(a.source, "measured");
    assert.equal(a.sampleChapters, 2);
    assert.equal(a.avgCallsPerChapter, 2.5);
    assert.equal(a.avgTokensPerChapter, Math.round((6800 + 5400) / 2));

    const b = report.byNovel.find((n) => n.novelSlug === "b")!;
    assert.equal(b.source, "estimated");
    assert.equal(b.avgCallsPerChapter, 4.0);
    assert.equal(b.estimatedChaptersPerDay, 15);
  });

  it("builds 4 Kanban columns without duplicating published chapters", () => {
    const now = new Date("2026-12-22T10:00:00Z");
    const columns = buildChapterKanbanColumns({
      novelSlug: "vox-famiglia",
      now,
      chapters: [
        { number: 1, title: "Mở đầu", isPublished: true, publishAt: null },
        { number: 2, title: "Hẹn đăng", isPublished: false, publishAt: "2026-12-25T13:00:00Z" },
      ],
      blueprints: [
        { chapterNumber: 2, workingTitle: "Hẹn đăng", status: "approved", writingMode: "standard" },
        { chapterNumber: 3, workingTitle: "Chờ QA", status: "drafted", writingMode: "scene-by-scene" },
        { chapterNumber: 4, workingTitle: "Đang lỗi", status: "planned", writingMode: "standard" },
        { chapterNumber: 5, workingTitle: "Kế hoạch mới", status: "planned", writingMode: "scene-by-scene" },
      ],
      jobs: [
        { id: 1, targetChapter: 2, status: "completed", stage: "summary_done", qaScore: 95, scheduledPublishAt: null },
        { id: 2, targetChapter: 3, status: "qa_review", stage: "summary_done", qaScore: 88, scheduledPublishAt: null },
        { id: 3, targetChapter: 4, status: "failed", stage: "outline_done", qaScore: null, scheduledPublishAt: null },
      ],
    });

    assert.equal(columns.length, 4);
    assert.deepEqual(columns[0].cards.map((c) => c.chapterNumber), [5]);
    assert.equal(columns[0].cards[0].writingMode, "scene-by-scene");
    assert.deepEqual(columns[1].cards.map((c) => c.chapterNumber), [4]);
    assert.deepEqual(columns[2].cards.map((c) => c.chapterNumber), [3]);
    assert.equal(columns[2].cards[0].href, "/admin/studio/vox-famiglia/workbench/2");
    assert.deepEqual(columns[3].cards.map((c) => c.chapterNumber), [2, 1]);
    assert.equal(columns[3].cards[0].badge, "Đã hẹn");
    assert.equal(columns[3].cards[1].badge, "Đã đăng");
  });

  it("extracts trailing words and builds focused scene prompts", () => {
    const longText = Array.from({ length: 420 }, (_, i) => `từ${i + 1}`).join(" ");
    const tail = extractTrailingWords(longText, 300);
    assert.equal(tail.split(/\s+/).length, 300);
    assert.ok(tail.startsWith("từ121"));
    assert.ok(tail.endsWith("từ420"));

    const scenes = [
      { sceneNumber: 1, title: "Mở cửa", summary: "Vào nhà cũ", targetWords: 800 },
      { sceneNumber: 2, title: "Đối chất", summary: "Gặp trưởng tộc", targetWords: 900 },
    ];
    const p1 = buildSceneDraftPrompt({
      targetChapter: 10,
      workingTitle: "Bí mật từ đường",
      contextPrompt: "Ngữ cảnh gốc\n\n## Lưu ý chế độ viết\nCũ",
      allScenes: scenes,
      currentScene: scenes[0],
      previousSceneTail: "Không được xuất hiện ở cảnh 1",
    });
    assert.ok(!p1.includes("Lưu ý chế độ viết"));
    assert.ok(!p1.includes("Không được xuất hiện ở cảnh 1"));
    assert.ok(p1.includes("KHÔNG kết thúc chương"));

    const p2 = buildSceneDraftPrompt({
      targetChapter: 10,
      workingTitle: "Bí mật từ đường",
      contextPrompt: "Ngữ cảnh gốc",
      allScenes: scenes,
      currentScene: scenes[1],
      previousSceneTail: "Tiếng chuông đồng vang lên cuối hành lang.",
    });
    assert.ok(p2.includes("Tiếng chuông đồng vang lên cuối hành lang."));
    assert.ok(p2.includes("cảnh CUỐI"));
  });

  it("maps writing_mode from chapter_blueprints rows safely", () => {
    const bpScene = mapChapterBlueprintRow({
      id: 1,
      novel_slug: "vox-famiglia",
      chapter_number: 5,
      arc_id: null,
      working_title: "Cao trào",
      scene_beats: [],
      must_include_hooks: "",
      continuity_notes: "",
      writing_mode: "scene-by-scene",
      status: "planned",
      created_at: new Date(),
      updated_at: new Date(),
    });
    assert.equal(bpScene.writingMode, "scene-by-scene");

    const bpDefault = mapChapterBlueprintRow({
      id: 2,
      novel_slug: "vox-famiglia",
      chapter_number: 6,
      arc_id: null,
      working_title: "Thường",
      scene_beats: [],
      must_include_hooks: "",
      continuity_notes: "",
      status: "planned",
      created_at: new Date(),
      updated_at: new Date(),
    });
    assert.equal(bpDefault.writingMode, "standard");
  });
});

