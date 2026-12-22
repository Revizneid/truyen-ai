import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { executeCloudJobPipeline } from "../src/lib/factory-cloud.ts";
import {
  CURRENT_PROMPT_VERSION,
  resolveEffectiveStageState,
} from "../src/lib/factory.ts";
import type { ClaimedFactoryJob } from "../src/lib/factory-repo.ts";
import type { LlmGenerateOptions, LlmProvider } from "../src/lib/llm-provider.ts";
import type { FactoryJobStage, FactoryJobStagePayload } from "../src/types/novel.ts";

describe("resumable cloud factory pipeline & task telemetry", () => {
  it("resumes from length_checked after Summary failure calling ONLY 1 summary turn", async () => {
    const callLog: Array<{ taskType: string; promptVersion?: string }> = [];
    let failSummary = true;

    const chapterProse =
      "# Chương 12: Dấu Vết Giếng Cổ\n\n" +
      "Ngọn đèn dầu chao đảo trước gió lạnh ngoài sân gạch cũ. ".repeat(145);

    const stubProvider: LlmProvider = {
      async generate(_prompt: string, options: LlmGenerateOptions): Promise<string> {
        const task = options.taskType ?? "unknown";
        callLog.push({ taskType: task, promptVersion: options.promptVersion });
        if (task === "outline") {
          return "## 1 Mở đầu\nMóc nối từ chương trước.\n## 2 Điều tra\nKhám xét đáy giếng.";
        }
        if (task === "writer") {
          return chapterProse;
        }
        if (task === "word_count") {
          throw new Error("Should not call word_count when inside tolerance!");
        }
        if (task === "summary") {
          if (failSummary) {
            throw new Error("Simulated network error 503 during summary step");
          }
          return JSON.stringify({
            summary:
              "Tuệ Minh và Kiên Định kiểm tra miệng giếng cổ trong sân từ đường, phát hiện ký hiệu khắc chìm trùng khớp hồ sơ thất lạc từ mười năm trước.",
            keyEvents: "Phát hiện ký hiệu cổ trên thành giếng; xác nhận dấu vết mở nắp giếng gần đây.",
            characterStates: "Tuệ Minh thận trọng giữ bí mật với trưởng tộc; Kiên Định tiếp tục canh gác.",
          });
        }
        return "";
      },
      getLastUsedModel: () => "stub-model",
      getLastUsedKeyLabel: () => "stub-key",
    };

    const persisted: {
      stage: FactoryJobStage;
      payload: FactoryJobStagePayload;
      submittedCount: number;
    } = {
      stage: "queued",
      payload: {},
      submittedCount: 0,
    };

    const baseJob: ClaimedFactoryJob = {
      id: 77,
      novelSlug: "vox-famiglia",
      targetChapter: 12,
      promptUsed: "Ngữ cảnh thử nghiệm.",
      scheduledPublishAt: null,
      runner: "cloud",
      workerId: "worker-1",
      targetWords: 2000,
      minWords: 1500,
      maxWords: 4000,
      productionMode: "studio-quality",
      enableCritic: false,
      enableContextCache: false,
      structureGuide: "## 1, ## 2, ## 3",
      stage: "queued",
      stagePayload: {},
      promptVersion: CURRENT_PROMPT_VERSION,
      lintConfig: { wordCountToleranceRatio: 0.1 },
    };

    const deps = {
      writerProvider: stubProvider,
      utilityProvider: stubProvider,
      async saveStage(
        _jobId: number,
        _workerId: string,
        stage: FactoryJobStage,
        payload: FactoryJobStagePayload
      ) {
        persisted.stage = stage;
        persisted.payload = payload;
      },
      async submitResult() {
        persisted.submittedCount += 1;
        return {
          status: "qa_review" as const,
          qaScore: 95,
          qaNotes: "Đạt QA",
          chapterInserted: false,
          idempotent: false,
        };
      },
    };

    // Run 1: fails at summary step after persisting outline_done -> draft_done -> length_checked
    const controller = new AbortController();
    await assert.rejects(
      () =>
        executeCloudJobPipeline(baseJob, deps, {
          providerType: "gemini",
          signal: controller.signal,
          timeoutMs: 10_000,
        }),
      /Simulated network error 503 during summary/
    );

    assert.equal(persisted.stage, "length_checked");
    assert.ok(persisted.payload.outline?.includes("Mở đầu"));
    assert.ok(persisted.payload.draftText?.includes("Chương 12"));
    assert.equal(persisted.submittedCount, 0);
    assert.deepEqual(
      callLog.map((c) => c.taskType),
      ["outline", "writer", "summary"]
    );

    // Run 2: resume from persisted stage & payload -> MUST call ONLY summary!
    callLog.length = 0;
    failSummary = false;
    const resumedJob: ClaimedFactoryJob = {
      ...baseJob,
      stage: persisted.stage,
      stagePayload: persisted.payload,
    };

    const result = await executeCloudJobPipeline(resumedJob, deps, {
      providerType: "gemini",
      signal: controller.signal,
      timeoutMs: 10_000,
    });

    assert.equal(result.status, "qa_review");
    assert.equal(result.stage, "summary_done");
    assert.equal(persisted.submittedCount, 1);
    assert.deepEqual(
      callLog.map((c) => c.taskType),
      ["summary"]
    );
    assert.equal(callLog[0].promptVersion, CURRENT_PROMPT_VERSION);
  });

  it("invalidates stage_payload when prompt_version changes or job is rewritten", () => {
    const stale = resolveEffectiveStageState({
      stage: "length_checked",
      stagePayload: {
        promptVersion: "v1",
        draftText: "Bản cũ",
      },
      promptVersion: "v1",
      expectedPromptVersion: CURRENT_PROMPT_VERSION,
    });

    assert.equal(stale.invalidated, true);
    assert.equal(stale.stage, "queued");
    assert.equal(stale.payload.draftText, undefined);
    assert.equal(stale.payload.promptVersion, CURRENT_PROMPT_VERSION);

    const fresh = resolveEffectiveStageState({
      stage: "draft_done",
      stagePayload: {
        promptVersion: CURRENT_PROMPT_VERSION,
        draftText: "Bản hiện tại",
      },
      promptVersion: CURRENT_PROMPT_VERSION,
      expectedPromptVersion: CURRENT_PROMPT_VERSION,
    });
    assert.equal(fresh.invalidated, false);
    assert.equal(fresh.stage, "draft_done");
    assert.equal(fresh.payload.draftText, "Bản hiện tại");
  });
});

