import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildStudioMapData, filterStudioCards } from "../src/lib/studio-map.ts";
import type {
  ChapterBlueprint,
  ChapterSummary,
  FactoryJob,
  FactoryPipeline,
  Novel,
  StoryArc,
  StoryBible,
} from "../src/types/novel.ts";

function makeNovel(overrides: Partial<Novel> & { slug: string; title: string }): Novel {
  return {
    author: "Tác giả",
    genre: "Kỳ Ảo",
    status: "Đang ra",
    year: 2026,
    synopsis: "Tóm tắt",
    monogram: "MV",
    accentTone: "#444444",
    views: 10,
    chapters: [
      {
        number: 1,
        title: "Chương 1",
        content: [],
        wordCount: 2100,
        updatedAt: "2026-12-10",
      },
    ],
    ...overrides,
  };
}

describe("Studio Map & 'What to do next' pure helpers", () => {
  it("computes prioritized next actions across QA pending, missing bible, finale, missing beats, and schedule gaps", () => {
    const novels: Novel[] = [
      makeNovel({ slug: "truyen-qa", title: "Truyện QA" }),
      makeNovel({ slug: "truyen-bible", title: "Truyện Thiếu Bible" }),
      makeNovel({
        slug: "truyen-finale",
        title: "Truyện Đạt Mốc",
        chapters: Array.from({ length: 10 }, (_, idx) => ({
          number: idx + 1,
          title: `Ch.${idx + 1}`,
          content: [],
          wordCount: 2000,
          updatedAt: "2026-12-10",
        })),
      }),
      makeNovel({
        slug: "truyen-hoan-thanh",
        title: "Truyện Đã Xong",
        status: "Hoàn thành",
      }),
    ];

    const bibles: StoryBible[] = [
      {
        novelSlug: "truyen-qa",
        worldRules: "Quy tắc",
        characters: "Nhân vật",
        plotOutline: "",
        styleGuide: "",
        currentArc: "Arc 1",
        targetWords: 2500,
        updatedAt: "2026-12-10",
      },
      {
        novelSlug: "truyen-finale",
        worldRules: "Quy tắc",
        characters: "Nhân vật",
        plotOutline: "",
        styleGuide: "",
        currentArc: "Arc Cuối",
        targetWords: 2500,
        updatedAt: "2026-12-10",
      },
    ];

    const pipelines: FactoryPipeline[] = [
      {
        novelSlug: "truyen-qa",
        enabled: true,
        provider: "gemini",
        chatUrl: "",
        autoPublish: false,
        publishIntervalHours: 0,
        publishTimeLocal: "20:00",
        minWords: 1500,
        maxWords: 4000,
        plannedChapters: 30,
        updatedAt: "2026-12-10",
      },
      {
        novelSlug: "truyen-finale",
        enabled: false,
        provider: "zai-api",
        chatUrl: "",
        autoPublish: false,
        publishIntervalHours: 0,
        publishTimeLocal: "20:00",
        minWords: 1500,
        maxWords: 4000,
        plannedChapters: 10,
        updatedAt: "2026-12-10",
      },
    ];

    const jobs: FactoryJob[] = [
      {
        id: 501,
        novelSlug: "truyen-qa",
        targetChapter: 2,
        chapterNumber: 2,
        status: "qa_review",
        promptUsed: "",
        qaScore: 88,
        qaNotes: "Chờ duyệt",
        attempts: 1,
        scheduledPublishAt: null,
        errorLog: null,
        lastError: null,
        nextRetryAt: null,
        runner: "cloud",
        workerId: null,
        lockedAt: null,
        leaseExpiresAt: null,
        updatedAt: "2026-12-10",
        createdAt: "2026-12-10",
        finishedAt: null,
      },
    ];

    const summaries: ChapterSummary[] = [
      {
        novelSlug: "truyen-qa",
        chapterNumber: 1,
        summary: "Tóm tắt chương 1 hợp lệ.",
        keyEvents: "",
        characterStates: "",
        createdAt: "2026-12-10",
      },
    ];

    const arcs: StoryArc[] = [
      {
        id: 1,
        novelSlug: "truyen-qa",
        arcIndex: 1,
        title: "Khởi đầu",
        startChapter: 1,
        endChapter: 15,
        goal: "Mở thế giới",
        keyConflicts: "",
        resolutionTarget: "",
        status: "active",
        createdAt: "2026-12-10",
        updatedAt: "2026-12-10",
      },
    ];

    const blueprints: ChapterBlueprint[] = [];

    const result = buildStudioMapData({
      novels,
      bibles,
      pipelines,
      jobs,
      summaries,
      arcs,
      blueprints,
      scheduleSlots: [],
      now: new Date("2026-12-14T09:00:00Z"),
    });

    assert.equal(result.totals.totalNovels, 4);
    assert.equal(result.totals.ongoingNovels, 3);
    assert.equal(result.totals.totalQaReview, 1);

    // High priority actions first: QA review & missing bible
    assert.equal(result.nextActions[0].kind, "qa_review");
    assert.equal(result.nextActions[0].priority, "high");
    assert.ok(result.nextActions[0].href.includes("/admin/studio/truyen-qa/workbench/501"));

    assert.ok(result.nextActions.some((a) => a.kind === "missing_bible" && a.novelSlug === "truyen-bible"));
    assert.ok(result.nextActions.some((a) => a.kind === "near_finale" && a.novelSlug === "truyen-finale"));
    assert.ok(result.nextActions.some((a) => a.kind === "missing_beats" && a.novelSlug === "truyen-qa"));
    assert.ok(result.nextActions.some((a) => a.kind === "schedule_gap" && a.novelSlug === "truyen-qa"));

    assert.equal(filterStudioCards(result.cards, "qa_pending").length, 1);
    assert.equal(filterStudioCards(result.cards, "completed").length, 1);
    assert.equal(filterStudioCards(result.cards, "ongoing").length, 3);
  });
});

