import { NextResponse } from "next/server";
import { isAdminOrWorkerAuthenticated } from "@/lib/auth";
import { getFactoryOverviewFromStore } from "@/lib/factory-repo";
import { getCloudProviderStatusAsync } from "@/lib/llm-provider";

export async function GET(req: Request) {
  if (!(await isAdminOrWorkerAuthenticated(req))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const url = new URL(req.url);
  const status = url.searchParams.get("status")?.trim() || undefined;
  const novelSlug = url.searchParams.get("novelSlug")?.trim() || undefined;
  const limit = Math.min(100, Math.max(1, Number(url.searchParams.get("limit") || 60) || 60));
  const [overview, cloudProviders] = await Promise.all([
    getFactoryOverviewFromStore(),
    getCloudProviderStatusAsync(),
  ]);
  const jobs = overview.jobs
    .filter((job) => !status || job.status === status)
    .filter((job) => !novelSlug || job.novelSlug === novelSlug)
    .slice(0, limit);
  return NextResponse.json({
    ...overview,
    jobs,
    cloudProviders,
  });
}
