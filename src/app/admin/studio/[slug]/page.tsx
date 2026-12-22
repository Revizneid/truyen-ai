import { Suspense } from "react";
import { redirect } from "next/navigation";
import { requireAdminSession } from "@/lib/studio-server";

async function RedirectToQueue({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  await requireAdminSession();
  const { slug } = await params;
  redirect(`/admin/studio/${encodeURIComponent(decodeURIComponent(slug))}/queue`);
  return null;
}

export default function StudioNovelIndexPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  return (
    <Suspense fallback={null}>
      <RedirectToQueue params={params} />
    </Suspense>
  );
}
