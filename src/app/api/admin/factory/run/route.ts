import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { isAdminAuthenticated } from "@/lib/auth";
import { isDatabaseConfigured } from "@/lib/db";
import { pickAvailableCloudProvider, runSingleCloudFactoryJob } from "@/lib/factory-cloud";
import {
  enqueueFactoryJobsDb,
  getFactoryOverviewFromStore,
  prepareCloudJobForImmediateRunDb,
} from "@/lib/factory-repo";
import { resolveCloudProviderWithPool } from "@/lib/llm-provider";
import type { FactoryProvider } from "@/types/novel";

export const maxDuration = 300;

export async function POST(req: Request) {
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!isDatabaseConfigured()) {
    return NextResponse.json(
      { error: "DATABASE_URL is not configured" },
      { status: 503 }
    );
  }

  try {
    const body = (await req.json()) as {
      novelSlug?: string;
      provider?: FactoryProvider;
      autoEnqueue?: boolean;
    };
    const novelSlug = body?.novelSlug?.trim();
    if (!novelSlug) {
      return NextResponse.json({ error: "Missing novelSlug" }, { status: 400 });
    }
    if (body.provider && body.provider !== "gemini" && body.provider !== "zai-api") {
      return NextResponse.json(
        { error: "Chỉ hỗ trợ chạy trực tiếp với provider gemini hoặc zai-api." },
        { status: 400 }
      );
    }

    const overview = await getFactoryOverviewFromStore({ novelSlug });
    const pipeline = overview.pipelines.find((p) => p.novelSlug === novelSlug);

    let providerType: "gemini" | "zai-api";
    if (body.provider === "gemini" || body.provider === "zai-api") {
      providerType = body.provider;
    } else if (pipeline?.provider === "gemini" || pipeline?.provider === "zai-api") {
      providerType = pipeline.provider;
    } else {
      const available = await pickAvailableCloudProvider();
      if (!available) {
        return NextResponse.json(
          { error: "Chưa cấu hình GEMINI_API_KEY hoặc ZAI_API_KEY trên server." },
          { status: 400 }
        );
      }
      providerType = available.providerType;
    }

    if (!(await resolveCloudProviderWithPool(providerType))) {
      return NextResponse.json(
        {
          error:
            providerType === "gemini"
              ? "Chưa cấu hình GEMINI_API_KEY trên server."
              : "Chưa cấu hình ZAI_API_KEY trên server.",
        },
        { status: 400 }
      );
    }

    const novelJobs = [...overview.jobs]
      .filter((j) => j.novelSlug === novelSlug)
      .sort((a, b) => a.targetChapter - b.targetChapter);

    const pendingCloud = novelJobs.find(
      (j) => j.status === "pending" && j.runner === "cloud"
    );
    const blockingEarlier = novelJobs.find(
      (j) =>
        ["pending", "running", "qa_review", "failed"].includes(j.status) &&
        (!pendingCloud || j.targetChapter < pendingCloud.targetChapter)
    );

    if (blockingEarlier && blockingEarlier.id !== pendingCloud?.id) {
      if (blockingEarlier.status === "failed" && body.autoEnqueue !== false) {
        await prepareCloudJobForImmediateRunDb(blockingEarlier.id);
      } else {
        const reason =
          blockingEarlier.status === "qa_review"
            ? `Chương ${blockingEarlier.targetChapter} (Job #${blockingEarlier.id}) đang chờ duyệt QA. Hãy duyệt hoặc xử lý trước.`
            : blockingEarlier.status === "running"
              ? `Job #${blockingEarlier.id} (Chương ${blockingEarlier.targetChapter}) đang được chạy.`
              : blockingEarlier.status === "pending" && blockingEarlier.runner === "local"
                ? `Job #${blockingEarlier.id} (Chương ${blockingEarlier.targetChapter}) đang đặt runner Local. Hãy chuyển sang Cloud hoặc lưu Pipeline để đồng bộ.`
                : `Job #${blockingEarlier.id} (Chương ${blockingEarlier.targetChapter}) đang ở trạng thái ${blockingEarlier.status}.`;
        return NextResponse.json({ error: reason }, { status: 409 });
      }
    } else if (pendingCloud) {
      await prepareCloudJobForImmediateRunDb(pendingCloud.id);
    } else if (body.autoEnqueue !== false) {
      await enqueueFactoryJobsDb(novelSlug, 1, "cloud");
    }

    const controller = new AbortController();
    const timeoutTimer = setTimeout(() => controller.abort(), 240_000);
    const workerId = `admin-cloud-${providerType}-${Date.now()}`;

    try {
      const result = await runSingleCloudFactoryJob({
        novelSlug,
        providerType,
        workerId,
        signal: controller.signal,
        timeoutMs: 180_000,
      });

      if (!result.claimed) {
        return NextResponse.json(
          { error: "Không có job Cloud nào sẵn sàng để chạy (kiểm tra thời gian retry hoặc job đứng trước)." },
          { status: 409 }
        );
      }

      revalidatePath("/");
      revalidatePath("/tu-sach");
      revalidatePath(`/truyen/${novelSlug}`);
      revalidatePath("/truyen/[slug]", "page");
      revalidatePath("/truyen/[slug]/[chapter]", "page");

      if (result.errorCode) {
        return NextResponse.json(
          {
            ok: false,
            providerUsed: providerType,
            ...result,
            error: result.errorMessage || `Lỗi ${result.errorCode}`,
          },
          { status: 502 }
        );
      }

      return NextResponse.json({
        ok: true,
        providerUsed: providerType,
        ...result,
      });
    } finally {
      clearTimeout(timeoutTimer);
    }
  } catch (error) {
    console.error(
      "POST /api/admin/factory/run failed:",
      error instanceof Error ? error.message : "unknown error"
    );
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Cloud run failed" },
      { status: 500 }
    );
  }
}

