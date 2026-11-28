import Link from "next/link";
import { SiteHeader } from "@/components/SiteHeader";
import { SiteFooter } from "@/components/SiteFooter";

export default function NotFound() {
  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader />
      <main className="flex flex-1 flex-col items-center justify-center px-4 text-center">
        <p className="font-mono text-xs uppercase tracking-widest text-muted">
          404
        </p>
        <h1 className="mt-2 font-serif text-2xl font-semibold text-ink">
          Trang bạn tìm không tồn tại
        </h1>
        <p className="mt-2 max-w-md text-xs text-muted sm:text-sm">
          Có thể liên kết đã cũ hoặc tác phẩm này chưa được thêm vào thư viện.
        </p>
        <Link
          href="/"
          className="mt-6 rounded-md bg-accent px-4 py-2 text-xs font-medium text-accent-contrast hover:opacity-85"
        >
          Về thư viện
        </Link>
      </main>
      <SiteFooter />
    </div>
  );
}

