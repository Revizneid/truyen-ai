import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { isAdminAuthenticated } from "@/lib/auth";
import { isDatabaseConfigured } from "@/lib/db";
import { pickAvailableCloudProvider, runSingleCloudFactoryJob } from "@/lib/factory-cloud";
import {
  enqueueFactoryJobsDb,
  getFactoryOverviewFromStore,
} from "@/lib/factory-repo";
import { resolveCloudProvider } from "@/lib/llm-provider";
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

    const overview = await getFactoryOverviewFromStore();
    const pipeline = overview.pipelines.find((p) => p.novelSlug === novelSlug);

    let providerType: "gemini" | "zai-api";
    if (body.provider === "gemini" || body.provider === "zai-api") {
      providerType = body.provider;
    } else if (pipeline?.provider === "gemini" || pipeline?.provider === "zai-api") {
      providerType = pipeline.provider;
    } else {
      const available = pickAvailableCloudProvider();
      if (!available) {
        return NextResponse.json(
          { error: "Chưa cấu hình GEMINI_API_KEY hoặc ZAI_API_KEY trên server." },
          { status: 400 }
        );
      }
      providerType = available.providerType;
    }

    if (!resolveCloudProvider(providerType)) {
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

    const novelJobs = overview.jobs.filter((j) => j.novelSlug === novelSlug);
    const hasPendingCloud = novelJobs.some(
      (j) => j.status === "pending" && j.runner === "cloud"
    );

    if (!hasPendingCloud) {
      const blocking = novelJobs.find((j) =>
        ["pending", "running", "qa_review", "failed"].includes(j.status)
      );
      if (blocking) {
        const reason =
          blocking.status === "qa_review"
            ? `Chương ${blocking.targetChapter} (Job #${blocking.id}) đang chờ duyệt QA. Hãy duyệt hoặc xử lý trước.`
            : blocking.status === "pending" && blocking.runner === "local"
              ? `Job #${blocking.id} (Chương ${blocking.targetChapter}) đang đặt runner Local. Hãy chuyển sang Cloud hoặc lưu Pipeline để đồng bộ.`
              : `Job #${blocking.id} (Chương ${blocking.targetChapter}) đang ở trạng thái ${blocking.status}.`;
        return NextResponse.json({ error: reason }, { status: 409 });
      }
      if (body.autoEnqueue !== false) {
        await enqueueFactoryJobsDb(novelSlug, 1, "cloud");
      }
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

