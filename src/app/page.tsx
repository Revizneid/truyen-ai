import { NOVELS } from "@/data/novels";
import { SiteHeader } from "@/components/SiteHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { NovelCatalog } from "@/components/NovelCatalog";

export default function HomePage() {
  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader />
      <main className="flex-1">
        <NovelCatalog novels={NOVELS} />
      </main>
      <SiteFooter />
    </div>
  );
}
