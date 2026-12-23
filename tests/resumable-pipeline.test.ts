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

  it("resumes scene-by-scene chapter generation without re-running completed scenes", async () => {
    const callLog: Array<{ taskType: string; promptSnippet: string }> = [];
    let failOnScene2 = true;

    const stubProvider: LlmProvider = {
      async generate(prompt: string, options: LlmGenerateOptions): Promise<string> {
        const task = options.taskType ?? "unknown";
        callLog.push({ taskType: task, promptSnippet: prompt.slice(0, 80) });
        if (task === "scene_writer") {
          if (prompt.includes("Yêu cầu riêng cho Cảnh 1:")) {
            return "Ngọn đèn dầu chao đảo trên bàn gỗ lim cũ. ".repeat(35);
          }
          if (prompt.includes("Yêu cầu riêng cho Cảnh 2:")) {
            if (failOnScene2) {
              throw new Error("Simulated timeout at scene 2");
            }
            return "Tiếng bước chân dội lại từ hành lang đá ẩm. ".repeat(35);
          }
          if (prompt.includes("Yêu cầu riêng cho Cảnh 3:")) {
            return "Bức thư mật được giấu dưới chân lư hương đồng. ".repeat(35);
          }
        }
        if (task === "summary") {
          return JSON.stringify({
            summary:
              "Ba phân cảnh liên hoàn khép lại tại gian từ đường khi bức thư mật được phát hiện dưới chân lư hương đồng.",
            keyEvents: "Tìm thấy thư mật.",
            characterStates: "Nhân vật chính giữ kín bằng chứng.",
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
      submittedContent: string;
    } = {
      stage: "queued",
      payload: {},
      submittedContent: "",
    };

    const baseJob: ClaimedFactoryJob = {
      id: 99,
      novelSlug: "vox-famiglia",
      targetChapter: 20,
      promptUsed: "Ngữ cảnh thử nghiệm scene-by-scene.",
      scheduledPublishAt: null,
      runner: "cloud",
      workerId: "worker-scene",
      targetWords: 900,
      minWords: 600,
      maxWords: 2000,
      productionMode: "economy",
      enableCritic: false,
      enableContextCache: false,
      structureGuide: "## 1, ## 2, ## 3",
      stage: "queued",
      stagePayload: {},
      promptVersion: CURRENT_PROMPT_VERSION,
      writingMode: "scene-by-scene",
      workingTitle: "Đêm Từ Đường",
      sceneBeats: [
        { sceneNumber: 1, title: "Mở cửa", summary: "Thắp đèn dầu", targetWords: 300 },
        { sceneNumber: 2, title: "Lắng nghe", summary: "Nghe bước chân", targetWords: 300 },
        { sceneNumber: 3, title: "Phát hiện", summary: "Tìm thấy thư mật", targetWords: 300 },
      ],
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
      async submitResult(_jobId: number, input: { content: string }) {
        persisted.submittedContent = input.content;
        return {
          status: "qa_review" as const,
          qaScore: 94,
          qaNotes: "Đạt QA",
          chapterInserted: false,
          idempotent: false,
        };
      },
    };

    const controller = new AbortController();
    await assert.rejects(
      () =>
        executeCloudJobPipeline(baseJob, deps, {
          providerType: "gemini",
          signal: controller.signal,
          timeoutMs: 10_000,
        }),
      /Simulated timeout at scene 2/
    );

    assert.equal(persisted.stage, "outline_done");
    assert.equal(persisted.payload.writingMode, "scene-by-scene");
    assert.equal(persisted.payload.completedScenes, 1);
    assert.equal(persisted.payload.totalScenes, 3);
    assert.deepEqual(
      callLog.map((c) => c.taskType),
      ["scene_writer", "scene_writer"]
    );

    // Resume: must skip scene 1 and generate ONLY scenes 2 and 3 + summary!
    callLog.length = 0;
    failOnScene2 = false;
    const resumed = await executeCloudJobPipeline(
      { ...baseJob, stage: persisted.stage, stagePayload: persisted.payload },
      deps,
      { providerType: "gemini", signal: controller.signal, timeoutMs: 10_000 }
    );

    assert.equal(resumed.status, "qa_review");
    assert.equal(resumed.stage, "summary_done");
    assert.deepEqual(
      callLog.map((c) => c.taskType),
      ["scene_writer", "scene_writer", "summary"]
    );
    assert.ok(persisted.submittedContent.includes("## 1"));
    assert.ok(persisted.submittedContent.includes("## 2"));
    assert.ok(persisted.submittedContent.includes("## 3"));
  });

  it("falls back to standard single-pass writer when scene-by-scene blueprint has fewer than 2 scenes", async () => {
    const tasks: string[] = [];
    const stubProvider: LlmProvider = {
      async generate(_prompt: string, options: LlmGenerateOptions): Promise<string> {
        tasks.push(options.taskType ?? "unknown");
        if (options.taskType === "writer") {
          return "# Chương 21: Đơn Cảnh\n\n" + "Câu văn liền mạch giữ đúng nhịp truyện. ".repeat(120);
        }
        if (options.taskType === "summary") {
          return JSON.stringify({
            summary: "Tóm tắt chương đơn cảnh đầy đủ thông tin.",
            keyEvents: "Sự kiện chính.",
            characterStates: "Bình ổn.",
          });
        }
        return "";
      },
      getLastUsedModel: () => "stub-model",
      getLastUsedKeyLabel: () => "stub-key",
    };

    const result = await executeCloudJobPipeline(
      {
        id: 100,
        novelSlug: "vox-famiglia",
        targetChapter: 21,
        promptUsed: "Ngữ cảnh đơn.",
        scheduledPublishAt: null,
        runner: "cloud",
        workerId: "w-1",
        targetWords: 1200,
        minWords: 800,
        maxWords: 2000,
        productionMode: "economy",
        enableCritic: false,
        enableContextCache: false,
        structureGuide: "",
        stage: "queued",
        stagePayload: {},
        promptVersion: CURRENT_PROMPT_VERSION,
        writingMode: "scene-by-scene",
        sceneBeats: [{ sceneNumber: 1, title: "Chỉ 1 cảnh", summary: "Tóm tắt", targetWords: 1000 }],
      },
      {
        writerProvider: stubProvider,
        utilityProvider: stubProvider,
        async saveStage() {},
        async submitResult() {
          return {
            status: "qa_review" as const,
            qaScore: 90,
            qaNotes: "OK",
            chapterInserted: false,
            idempotent: false,
          };
        },
      },
      { providerType: "gemini", signal: new AbortController().signal, timeoutMs: 10_000 }
    );

    assert.equal(result.status, "qa_review");
    assert.deepEqual(tasks, ["writer", "summary"]);
  });
});

