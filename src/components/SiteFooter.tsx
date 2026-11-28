import Link from "next/link";

export function SiteFooter() {
  return (
    <footer className="mt-auto border-t border-hairline py-8 text-xs text-muted">
      <div className="mx-auto flex max-w-4xl flex-col items-center justify-between gap-3 px-4 sm:flex-row sm:px-6">
        <p className="font-serif text-sm text-ink/80">
          Mộc Văn — Không gian đọc truyện chữ tối giản.
        </p>
        <div className="flex items-center gap-4">
          <Link href="/" className="hover:text-ink transition-colors">
            Thư viện
          </Link>
          <Link href="/tu-sach" className="hover:text-ink transition-colors">
            Tủ sách
          </Link>
          <Link href="/admin" className="hover:text-ink transition-colors">
            Quản trị
          </Link>
          <span className="font-mono text-[11px]">MVP v1.0</span>
        </div>
      </div>
    </footer>
  );
}

