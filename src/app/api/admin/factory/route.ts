import { NextResponse } from "next/server";
import { isAdminOrWorkerAuthenticated } from "@/lib/auth";
import { getFactoryOverviewFromStore } from "@/lib/factory-repo";

export async function GET(req: Request) {
  if (!(await isAdminOrWorkerAuthenticated(req))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const overview = await getFactoryOverviewFromStore();
  return NextResponse.json(overview);
}

