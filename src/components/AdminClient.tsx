"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  BookOpen,
  Check,
  Database,
  Download,
  ExternalLink,
  FileText,
  LogOut,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  ShieldAlert,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import type { Chapter, Genre, Novel, NovelStatus } from "@/types/novel";
import { NOVELS as BASE_NOVELS } from "@/data/novels";
import {
  ACCENT_TONES,
  countWords,
  filterNovels,
  formatParagraphs,
  generateMonogram,
  GENRE_OPTIONS,
  parseParagraphs,
  slugifyTitle,
} from "@/lib/novels";
import { useReader } from "@/components/ThemeProvider";

interface AdminClientProps {
  initialNovels: Novel[];
  dbConnected: boolean;
  authEnabled: boolean;
}

export function AdminClient({
  initialNovels,
  dbConnected,
  authEnabled,
}: AdminClientProps) {
  const router = useRouter();
  const {
    novels: localNovels,
    customSlugs,
    hydrated,
    upsertNovel,
    deleteNovel,
    upsertChapter,
    deleteChapter,
    importNovels,
    resetCatalog,
  } = useReader();

  const [dbNovels, setDbNovels] = useState<Novel[]>(initialNovels);
  const [busy, setBusy] = useState(false);

  const novels = dbConnected ? dbNovels : localNovels;

  const [query, setQuery] = useState("");
  const [selectedSlug, setSelectedSlug] = useState<string | null>(null);
  const [novelModalOpen, setNovelModalOpen] = useState(false);
  const [editingNovel, setEditingNovel] = useState<Novel | null>(null);
  const [chapterModalOpen, setChapterModalOpen] = useState(false);
  const [editingChapter, setEditingChapter] = useState<Chapter | null>(null);
  const [confirmDeleteSlug, setConfirmDeleteSlug] = useState<string | null>(
    null
  );
  const [confirmDeleteChapter, setConfirmDeleteChapter] = useState<
    number | null
  >(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const baseSlugs = useMemo(
    () => new Set(BASE_NOVELS.map((n) => n.slug)),
    []
  );

  const filteredNovels = useMemo(
    () => filterNovels(novels, { query }),
    [novels, query]
  );

  const selectedNovel = useMemo(
    () => novels.find((n) => n.slug === selectedSlug) ?? null,
    [novels, selectedSlug]
  );

  const stats = useMemo(() => {
    const totalChapters = novels.reduce(
      (sum, n) => sum + n.chapters.length,
      0
    );
    const totalWords = novels.reduce(
      (sum, n) =>
        sum + n.chapters.reduce((cSum, ch) => cSum + countWords(ch.content), 0),
      0
    );
    return {
      totalNovels: novels.length,
      totalChapters,
      totalWords,
      customCount: customSlugs.size,
    };
  }, [novels, customSlugs]);

  const showNotice = (msg: string) => {
    setNotice(msg);
    setTimeout(() => {
      setNotice((prev) => (prev === msg ? null : prev));
    }, 3000);
  };

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify(novels, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `mocvan-library-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showNotice("Đã xuất file JSON thư viện.");
  };

  const handleImportJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (!Array.isArray(parsed)) {
        showNotice("File JSON không hợp lệ (cần một mảng truyện).");
        return;
      }
      const valid = parsed.filter(
        (item) =>
          item &&
          typeof item.slug === "string" &&
          typeof item.title === "string" &&
          Array.isArray(item.chapters)
      ) as Novel[];
      if (valid.length === 0) {
        showNotice("Không tìm thấy truyện hợp lệ trong file.");
        return;
      }
      if (dbConnected) {
        await handleReplaceCatalog(valid, `Đã nhập ${valid.length} truyện vào PostgreSQL.`);
      } else {
        importNovels(valid);
        showNotice(`Đã nhập ${valid.length} truyện từ JSON.`);
      }
    } catch {
      showNotice("Không thể đọc file JSON.");
    } finally {
      e.target.value = "";
    }
  };

  const handleReplaceCatalog = async (nextNovels: Novel[], successMsg: string) => {
    setBusy(true);
    try {
      const res = await fetch("/api/admin/novels", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ novels: nextNovels }),
      });
      if (!res.ok) {
        showNotice("Lỗi khi cập nhật cơ sở dữ liệu.");
        return;
      }
      setDbNovels(nextNovels);
      router.refresh();
      showNotice(successMsg);
    } catch {
      showNotice("Không thể kết nối máy chủ.");
    } finally {
      setBusy(false);
    }
  };

  const handleSaveNovel = async (saved: Novel) => {
    if (!dbConnected) {
      upsertNovel(saved);
      setNovelModalOpen(false);
      showNotice(
        editingNovel
          ? `Đã cập nhật "${saved.title}".`
          : `Đã thêm truyện "${saved.title}".`
      );
      return;
    }

    setBusy(true);
    try {
      const res = await fetch("/api/admin/novels", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(saved),
      });
      if (!res.ok) {
        showNotice("Không thể lưu truyện lên PostgreSQL.");
        return;
      }
      setDbNovels((prev) => {
        const exists = prev.some((n) => n.slug === saved.slug);
        return exists
          ? prev.map((n) => (n.slug === saved.slug ? saved : n))
          : [saved, ...prev];
      });
      setNovelModalOpen(false);
      router.refresh();
      showNotice(
        editingNovel
          ? `Đã cập nhật "${saved.title}".`
          : `Đã thêm truyện "${saved.title}".`
      );
    } catch {
      showNotice("Không thể kết nối máy chủ.");
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveNovel = async (novel: Novel) => {
    if (!dbConnected) {
      deleteNovel(novel.slug);
      setConfirmDeleteSlug(null);
      showNotice(`Đã xóa "${novel.title}".`);
      return;
    }

    setBusy(true);
    try {
      const res = await fetch(`/api/admin/novels/${encodeURIComponent(novel.slug)}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        showNotice("Không thể xóa truyện trên PostgreSQL.");
        return;
      }
      setDbNovels((prev) => prev.filter((n) => n.slug !== novel.slug));
      setConfirmDeleteSlug(null);
      router.refresh();
      showNotice(`Đã xóa "${novel.title}".`);
    } catch {
      showNotice("Không thể kết nối máy chủ.");
    } finally {
      setBusy(false);
    }
  };

  const handleSaveChapter = async (
    slug: string,
    chapter: Chapter,
    originalNumber?: number
  ) => {
    if (!dbConnected) {
      upsertChapter(slug, chapter, originalNumber);
      setChapterModalOpen(false);
      showNotice(
        editingChapter
          ? `Đã cập nhật Chương ${chapter.number}.`
          : `Đã thêm Chương ${chapter.number}.`
      );
      return;
    }

    setBusy(true);
    try {
      const res = await fetch(
        `/api/admin/novels/${encodeURIComponent(slug)}/chapters`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ chapter, originalNumber }),
        }
      );
      if (!res.ok) {
        showNotice("Không thể lưu chương lên PostgreSQL.");
        return;
      }
      setDbNovels((prev) =>
        prev.map((n) => {
          if (n.slug !== slug) return n;
          const targetNum = originalNumber ?? chapter.number;
          const filtered = n.chapters.filter(
            (c) => c.number !== targetNum && c.number !== chapter.number
          );
          return {
            ...n,
            chapters: [...filtered, chapter].sort((a, b) => a.number - b.number),
          };
        })
      );
      setChapterModalOpen(false);
      router.refresh();
      showNotice(
        editingChapter
          ? `Đã cập nhật Chương ${chapter.number}.`
          : `Đã thêm Chương ${chapter.number}.`
      );
    } catch {
      showNotice("Không thể kết nối máy chủ.");
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveChapter = async (slug: string, chapterNumber: number) => {
    if (!dbConnected) {
      deleteChapter(slug, chapterNumber);
      setConfirmDeleteChapter(null);
      showNotice(`Đã xóa chương ${chapterNumber}.`);
      return;
    }

    setBusy(true);
    try {
      const res = await fetch(
        `/api/admin/novels/${encodeURIComponent(slug)}/chapters/${chapterNumber}`,
        { method: "DELETE" }
      );
      if (!res.ok) {
        showNotice("Không thể xóa chương trên PostgreSQL.");
        return;
      }
      setDbNovels((prev) =>
        prev.map((n) =>
          n.slug === slug
            ? {
                ...n,
                chapters: n.chapters.filter((c) => c.number !== chapterNumber),
              }
            : n
        )
      );
      setConfirmDeleteChapter(null);
      router.refresh();
      showNotice(`Đã xóa chương ${chapterNumber}.`);
    } catch {
      showNotice("Không thể kết nối máy chủ.");
    } finally {
      setBusy(false);
    }
  };

  const handleLogout = async () => {
    await fetch("/api/admin/auth/logout", { method: "POST" });
    router.push("/admin/login");
    router.refresh();
  };

  if (!dbConnected && !hydrated) {
    return (
      <div className="mx-auto w-full max-w-4xl px-4 py-16 text-center text-xs text-muted">
        Đang tải trang quản trị...
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-10 sm:px-6 sm:py-12">
      {/* Header */}
      <header className="mb-8 flex flex-col justify-between gap-4 border-b border-hairline pb-6 sm:flex-row sm:items-end">
        <div>
          <p className="font-mono text-xs uppercase tracking-widest text-muted">
            Quản trị nội dung
          </p>
          <h1 className="mt-1.5 font-serif text-2xl font-semibold tracking-tight text-ink sm:text-3xl">
            Quản lý truyện & chương
          </h1>
          <p className="mt-1.5 text-xs text-muted sm:text-sm">
            Thêm, chỉnh sửa truyện và biên tập chương trực tiếp.
          </p>
          <div className="mt-2.5 flex flex-wrap items-center gap-2 text-[11px]">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-hairline bg-surface px-2.5 py-0.5 text-ink">
              <Database className="h-3 w-3" />
              {dbConnected
                ? "PostgreSQL đã kết nối"
                : "Chế độ Local (chưa có DATABASE_URL)"}
            </span>
            {!authEnabled && (
              <span className="inline-flex items-center gap-1 rounded-full border border-hairline bg-surface px-2.5 py-0.5 text-muted">
                <ShieldAlert className="h-3 w-3" />
                Chưa đặt ADMIN_PASSWORD
              </span>
            )}
            {busy && <span className="text-muted">Đang đồng bộ...</span>}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json"
            onChange={handleImportJson}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-md border border-hairline bg-elevated px-3 py-1.5 text-xs text-ink transition-colors hover:bg-surface cursor-pointer"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>Nhập JSON</span>
          </button>
          <button
            type="button"
            onClick={handleExportJson}
            className="inline-flex items-center gap-1.5 rounded-md border border-hairline bg-elevated px-3 py-1.5 text-xs text-ink transition-colors hover:bg-surface cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Xuất JSON</span>
          </button>

          {!confirmReset ? (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="inline-flex items-center gap-1.5 rounded-md border border-hairline px-3 py-1.5 text-xs text-muted transition-colors hover:bg-surface hover:text-ink cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Mặc định</span>
            </button>
          ) : (
            <div className="inline-flex items-center gap-1 rounded-md border border-ink bg-surface px-2 py-1 text-xs">
              <span className="text-ink">Khôi phục?</span>
              <button
                type="button"
                onClick={async () => {
                  if (dbConnected) {
                    await handleReplaceCatalog(
                      BASE_NOVELS,
                      "Đã khôi phục thư viện mặc định trên PostgreSQL."
                    );
                  } else {
                    resetCatalog();
                    showNotice("Đã khôi phục thư viện mặc định.");
                  }
                  setSelectedSlug(null);
                  setConfirmReset(false);
                }}
                className="rounded bg-accent px-2 py-0.5 text-[11px] font-medium text-accent-contrast cursor-pointer"
              >
                Đồng ý
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="rounded px-1.5 py-0.5 text-[11px] text-muted hover:text-ink cursor-pointer"
              >
                Hủy
              </button>
            </div>
          )}

          {authEnabled && (
            <button
              type="button"
              onClick={handleLogout}
              title="Đăng xuất"
              className="inline-flex items-center gap-1.5 rounded-md border border-hairline px-3 py-1.5 text-xs text-muted transition-colors hover:bg-surface hover:text-ink cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Thoát</span>
            </button>
          )}
        </div>
      </header>

      {/* Notice toast */}
      {notice && (
        <div className="mb-6 flex items-center justify-between rounded-md border border-ink/30 bg-surface px-4 py-2.5 text-xs text-ink">
          <span className="flex items-center gap-2">
            <Check className="h-3.5 w-3.5" />
            {notice}
          </span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-muted hover:text-ink cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Stats */}
      <section className="mb-8 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatCard label="Tổng số truyện" value={String(stats.totalNovels)} />
        <StatCard label="Tổng số chương" value={String(stats.totalChapters)} />
        <StatCard
          label="Tổng số chữ"
          value={stats.totalWords.toLocaleString("vi-VN")}
        />
        <StatCard
          label="Tùy chỉnh / Mới"
          value={String(stats.customCount)}
        />
      </section>

      {/* Chapter Manager View OR Novel List View */}
      {selectedNovel ? (
        <section>
          <div className="mb-6 flex flex-col justify-between gap-3 border-b border-hairline pb-4 sm:flex-row sm:items-center">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  setSelectedSlug(null);
                  setConfirmDeleteChapter(null);
                }}
                className="inline-flex items-center gap-1.5 rounded-md border border-hairline px-3 py-1.5 text-xs text-muted transition-colors hover:bg-surface hover:text-ink cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Danh sách truyện</span>
              </button>
              <div>
                <h2 className="font-serif text-lg font-semibold text-ink">
                  {selectedNovel.title}
                </h2>
                <p className="text-xs text-muted">
                  {selectedNovel.author} • {selectedNovel.chapters.length} chương
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                setEditingChapter(null);
                setChapterModalOpen(true);
              }}
              className="inline-flex items-center justify-center gap-1.5 rounded-md bg-accent px-4 py-2 text-xs font-medium text-accent-contrast hover:opacity-85 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Thêm chương mới</span>
            </button>
          </div>

          {selectedNovel.chapters.length === 0 ? (
            <div className="rounded-lg border border-dashed border-hairline py-14 text-center">
              <p className="font-serif text-base text-ink">
                Truyện này chưa có chương nào.
              </p>
              <button
                type="button"
                onClick={() => {
                  setEditingChapter(null);
                  setChapterModalOpen(true);
                }}
                className="mt-4 inline-flex items-center gap-1.5 rounded-md bg-accent px-4 py-2 text-xs font-medium text-accent-contrast cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Viết chương 1</span>
              </button>
            </div>
          ) : (
            <ul className="divide-y divide-hairline rounded-lg border border-hairline bg-elevated/60">
              {[...selectedNovel.chapters]
                .sort((a, b) => a.number - b.number)
                .map((ch) => {
                  const words = countWords(ch.content);
                  const isConfirming = confirmDeleteChapter === ch.number;

                  return (
                    <li
                      key={ch.number}
                      className="flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center"
                    >
                      <div className="min-w-0">
                        <div className="flex items-baseline gap-2.5">
                          <span className="font-mono text-xs text-muted shrink-0">
                            Ch.{String(ch.number).padStart(2, "0")}
                          </span>
                          <span className="truncate font-serif text-sm font-semibold text-ink sm:text-base">
                            {ch.title}
                          </span>
                        </div>
                        <p className="mt-0.5 text-xs text-muted">
                          {words.toLocaleString("vi-VN")} chữ • Cập nhật{" "}
                          {ch.updatedAt}
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <Link
                          href={`/truyen/${selectedNovel.slug}/${ch.number}`}
                          title="Đọc thử chương này"
                          className="rounded-md border border-hairline p-2 text-muted transition-colors hover:bg-surface hover:text-ink"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                        </Link>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingChapter(ch);
                            setChapterModalOpen(true);
                          }}
                          title="Sửa chương"
                          className="rounded-md border border-hairline p-2 text-muted transition-colors hover:bg-surface hover:text-ink cursor-pointer"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        {!isConfirming ? (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteChapter(ch.number)}
                            title="Xóa chương"
                            className="rounded-md border border-hairline p-2 text-muted transition-colors hover:bg-surface hover:text-ink cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        ) : (
                          <div className="inline-flex items-center gap-1 rounded-md border border-ink bg-surface px-2 py-1 text-xs">
                            <button
                              type="button"
                              onClick={() =>
                                handleRemoveChapter(selectedNovel.slug, ch.number)
                              }
                              className="rounded bg-accent px-2 py-0.5 text-[11px] font-medium text-accent-contrast cursor-pointer"
                            >
                              Xóa
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteChapter(null)}
                              className="px-1 text-[11px] text-muted hover:text-ink cursor-pointer"
                            >
                              Hủy
                            </button>
                          </div>
                        )}
                      </div>
                    </li>
                  );
                })}
            </ul>
          )}
        </section>
      ) : (
        <section>
          {/* Search & Create Bar */}
          <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative flex-1 max-w-md">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Lọc truyện theo tên hoặc tác giả..."
                className="w-full rounded-md border border-hairline bg-elevated py-2 pl-9 pr-3 text-sm text-ink placeholder:text-muted/70 focus:border-ink focus:outline-none"
              />
            </div>

            <button
              type="button"
              onClick={() => {
                setEditingNovel(null);
                setNovelModalOpen(true);
              }}
              className="inline-flex items-center justify-center gap-1.5 rounded-md bg-accent px-4 py-2 text-xs font-medium text-accent-contrast hover:opacity-85 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Thêm truyện mới</span>
            </button>
          </div>

          {filteredNovels.length === 0 ? (
            <div className="rounded-lg border border-dashed border-hairline py-14 text-center">
              <p className="font-serif text-base text-ink">
                Không có truyện nào phù hợp.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-hairline rounded-lg border border-hairline bg-elevated/60">
              {filteredNovels.map((novel) => {
                const isCustom = customSlugs.has(novel.slug);
                const isBuiltIn = baseSlugs.has(novel.slug);
                const sourceLabel = isCustom
                  ? isBuiltIn
                    ? "Đã sửa"
                    : "Tự tạo"
                  : "Mặc định";
                const isConfirming = confirmDeleteSlug === novel.slug;

                return (
                  <li
                    key={novel.slug}
                    className="flex flex-col justify-between gap-4 p-4 sm:flex-row sm:items-center"
                  >
                    <div className="flex items-start gap-3.5 min-w-0">
                      <div
                        className="flex h-12 w-9 shrink-0 items-center justify-center rounded-sm border border-hairline font-serif text-xs font-semibold text-white/95"
                        style={{ backgroundColor: novel.accentTone }}
                      >
                        {novel.monogram}
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="truncate font-serif text-base font-semibold text-ink">
                            {novel.title}
                          </span>
                          <span className="rounded border border-hairline bg-surface px-1.5 py-0.5 font-mono text-[10px] text-muted">
                            {sourceLabel}
                          </span>
                        </div>
                        <p className="mt-0.5 text-xs text-muted">
                          {novel.author} • {novel.genre} • {novel.status} •{" "}
                          {novel.chapters.length} chương
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => setSelectedSlug(novel.slug)}
                        className="inline-flex items-center gap-1.5 rounded-md border border-hairline bg-page px-3 py-1.5 text-xs font-medium text-ink transition-colors hover:bg-surface cursor-pointer"
                      >
                        <FileText className="h-3.5 w-3.5" />
                        <span>Chương ({novel.chapters.length})</span>
                      </button>

                      <Link
                        href={`/truyen/${novel.slug}`}
                        title="Xem trang truyện"
                        className="rounded-md border border-hairline p-2 text-muted transition-colors hover:bg-surface hover:text-ink"
                      >
                        <BookOpen className="h-3.5 w-3.5" />
                      </Link>

                      <button
                        type="button"
                        onClick={() => {
                          setEditingNovel(novel);
                          setNovelModalOpen(true);
                        }}
                        title="Sửa thông tin truyện"
                        className="rounded-md border border-hairline p-2 text-muted transition-colors hover:bg-surface hover:text-ink cursor-pointer"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>

                      {!isConfirming ? (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteSlug(novel.slug)}
                          title="Xóa truyện"
                          className="rounded-md border border-hairline p-2 text-muted transition-colors hover:bg-surface hover:text-ink cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      ) : (
                        <div className="inline-flex items-center gap-1 rounded-md border border-ink bg-surface px-2 py-1 text-xs">
                          <button
                            type="button"
                            onClick={() => handleRemoveNovel(novel)}
                            className="rounded bg-accent px-2 py-0.5 text-[11px] font-medium text-accent-contrast cursor-pointer"
                          >
                            Xóa
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteSlug(null)}
                            className="px-1 text-[11px] text-muted hover:text-ink cursor-pointer"
                          >
                            Hủy
                          </button>
                        </div>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      {/* Novel Modal */}
      {novelModalOpen && (
        <NovelEditorModal
          initialNovel={editingNovel}
          existingSlugs={new Set(novels.map((n) => n.slug))}
          onClose={() => setNovelModalOpen(false)}
          onSave={handleSaveNovel}
        />
      )}

      {/* Chapter Modal */}
      {chapterModalOpen && selectedNovel && (
        <ChapterEditorModal
          novel={selectedNovel}
          initialChapter={editingChapter}
          onClose={() => setChapterModalOpen(false)}
          onSave={(chapter, originalNumber) =>
            handleSaveChapter(selectedNovel.slug, chapter, originalNumber)
          }
        />
      )}
    </div>
  );
}

function StatCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-hairline bg-elevated/60 p-4">
      <p className="text-[11px] text-muted">{label}</p>
      <p className="mt-1 font-serif text-xl font-semibold text-ink">{value}</p>
    </div>
  );
}

function NovelEditorModal({
  initialNovel,
  existingSlugs,
  onClose,
  onSave,
}: {
  initialNovel: Novel | null;
  existingSlugs: Set<string>;
  onClose: () => void;
  onSave: (novel: Novel) => void;
}) {
  const isEditing = Boolean(initialNovel);
  const [title, setTitle] = useState(initialNovel?.title ?? "");
  const [slug, setSlug] = useState(initialNovel?.slug ?? "");
  const [slugEdited, setSlugEdited] = useState(isEditing);
  const [author, setAuthor] = useState(initialNovel?.author ?? "");
  const [genre, setGenre] = useState<Genre>(
    initialNovel?.genre ?? "Kiếm Hiệp"
  );
  const [status, setStatus] = useState<NovelStatus>(
    initialNovel?.status ?? "Đang ra"
  );
  const [year, setYear] = useState(initialNovel?.year ?? 2026);
  const [monogram, setMonogram] = useState(initialNovel?.monogram ?? "MV");
  const [accentTone, setAccentTone] = useState(
    initialNovel?.accentTone ?? ACCENT_TONES[0]
  );
  const [synopsis, setSynopsis] = useState(initialNovel?.synopsis ?? "");
  const [error, setError] = useState<string | null>(null);

  const handleTitleChange = (val: string) => {
    setTitle(val);
    if (!isEditing && !slugEdited) {
      setSlug(slugifyTitle(val));
      setMonogram(generateMonogram(val));
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = title.trim();
    const cleanSlug = (slug.trim() || slugifyTitle(cleanTitle)).toLowerCase();
    const cleanAuthor = author.trim() || "Khuyết danh";
    const cleanSynopsis = synopsis.trim();

    if (!cleanTitle) {
      setError("Vui lòng nhập tên truyện.");
      return;
    }
    if (!cleanSlug) {
      setError("Slug không hợp lệ.");
      return;
    }
    if (!isEditing && existingSlugs.has(cleanSlug)) {
      setError(`Slug "${cleanSlug}" đã tồn tại, vui lòng chọn slug khác.`);
      return;
    }
    if (!cleanSynopsis) {
      setError("Vui lòng nhập tóm tắt nội dung.");
      return;
    }

    onSave({
      slug: cleanSlug,
      title: cleanTitle,
      author: cleanAuthor,
      genre,
      status,
      year: Number(year) || 2026,
      monogram: (monogram.trim() || generateMonogram(cleanTitle))
        .slice(0, 2)
        .toUpperCase(),
      accentTone,
      synopsis: cleanSynopsis,
      chapters: initialNovel?.chapters ?? [],
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-[1px]">
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-lg border border-hairline bg-elevated p-6 shadow-xl">
        <div className="mb-5 flex items-center justify-between border-b border-hairline pb-3">
          <h2 className="font-serif text-lg font-semibold text-ink">
            {isEditing ? "Chỉnh sửa truyện" : "Thêm truyện mới"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-muted hover:text-ink cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 text-xs">
          {error && (
            <p className="rounded border border-ink/30 bg-surface px-3 py-2 text-ink">
              {error}
            </p>
          )}

          <div>
            <label className="mb-1 block font-medium text-ink">Tên truyện</label>
            <input
              type="text"
              value={title}
              onChange={(e) => handleTitleChange(e.target.value)}
              placeholder="Ví dụ: Gió Qua Đồi Thông"
              className="w-full rounded-md border border-hairline bg-page px-3 py-2 text-sm text-ink focus:border-ink focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-medium text-ink">
                Đường dẫn (Slug)
              </label>
              <input
                type="text"
                value={slug}
                disabled={isEditing}
                onChange={(e) => {
                  setSlugEdited(true);
                  setSlug(e.target.value);
                }}
                placeholder="gio-qua-doi-thong"
                className="w-full rounded-md border border-hairline bg-page px-3 py-2 font-mono text-xs text-ink disabled:opacity-60 focus:border-ink focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block font-medium text-ink">Tác giả</label>
              <input
                type="text"
                value={author}
                onChange={(e) => setAuthor(e.target.value)}
                placeholder="Tên tác giả"
                className="w-full rounded-md border border-hairline bg-page px-3 py-2 text-sm text-ink focus:border-ink focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="mb-1 block font-medium text-ink">Thể loại</label>
              <select
                value={genre}
                onChange={(e) => setGenre(e.target.value as Genre)}
                className="w-full rounded-md border border-hairline bg-page px-2.5 py-2 text-xs text-ink focus:border-ink focus:outline-none"
              >
                {GENRE_OPTIONS.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block font-medium text-ink">
                Trạng thái
              </label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as NovelStatus)}
                className="w-full rounded-md border border-hairline bg-page px-2.5 py-2 text-xs text-ink focus:border-ink focus:outline-none"
              >
                <option value="Đang ra">Đang ra</option>
                <option value="Hoàn thành">Hoàn thành</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block font-medium text-ink">Năm</label>
              <input
                type="number"
                value={year}
                onChange={(e) => setYear(Number(e.target.value))}
                className="w-full rounded-md border border-hairline bg-page px-2.5 py-2 font-mono text-xs text-ink focus:border-ink focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-medium text-ink">
                Ký hiệu bìa (2 ký tự)
              </label>
              <input
                type="text"
                maxLength={2}
                value={monogram}
                onChange={(e) => setMonogram(e.target.value.toUpperCase())}
                className="w-24 rounded-md border border-hairline bg-page px-3 py-2 font-serif text-sm uppercase text-ink focus:border-ink focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block font-medium text-ink">Màu gáy</label>
              <div className="flex flex-wrap gap-1.5 pt-1">
                {ACCENT_TONES.map((tone) => (
                  <button
                    key={tone}
                    type="button"
                    onClick={() => setAccentTone(tone)}
                    style={{ backgroundColor: tone }}
                    className={`h-6 w-6 rounded-sm border cursor-pointer ${
                      accentTone === tone
                        ? "border-ink ring-2 ring-ink/40"
                        : "border-hairline"
                    }`}
                    aria-label={`Chọn màu ${tone}`}
                  />
                ))}
              </div>
            </div>
          </div>

          <div>
            <label className="mb-1 block font-medium text-ink">
              Tóm tắt nội dung
            </label>
            <textarea
              rows={4}
              value={synopsis}
              onChange={(e) => setSynopsis(e.target.value)}
              placeholder="Giới thiệu ngắn gọn về tác phẩm..."
              className="w-full rounded-md border border-hairline bg-page px-3 py-2 text-sm leading-relaxed text-ink focus:border-ink focus:outline-none"
            />
          </div>

          <div className="flex justify-end gap-2 border-t border-hairline pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-hairline px-4 py-2 text-xs text-muted hover:text-ink cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="submit"
              className="rounded-md bg-accent px-5 py-2 text-xs font-medium text-accent-contrast hover:opacity-85 cursor-pointer"
            >
              {isEditing ? "Lưu thay đổi" : "Tạo truyện"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function ChapterEditorModal({
  novel,
  initialChapter,
  onClose,
  onSave,
}: {
  novel: Novel;
  initialChapter: Chapter | null;
  onClose: () => void;
  onSave: (chapter: Chapter, originalNumber?: number) => void;
}) {
  const isEditing = Boolean(initialChapter);
  const nextNumber = useMemo(() => {
    if (novel.chapters.length === 0) return 1;
    return Math.max(...novel.chapters.map((c) => c.number)) + 1;
  }, [novel.chapters]);

  const [number, setNumber] = useState(initialChapter?.number ?? nextNumber);
  const [title, setTitle] = useState(initialChapter?.title ?? "");
  const [rawContent, setRawContent] = useState(
    initialChapter ? formatParagraphs(initialChapter.content) : ""
  );
  const [error, setError] = useState<string | null>(null);

  const paragraphs = useMemo(() => parseParagraphs(rawContent), [rawContent]);
  const words = useMemo(() => countWords(paragraphs), [paragraphs]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = title.trim();
    const num = Math.max(1, Math.floor(Number(number) || 1));

    if (!cleanTitle) {
      setError("Vui lòng nhập tiêu đề chương.");
      return;
    }
    if (paragraphs.length === 0) {
      setError("Vui lòng nhập nội dung chương.");
      return;
    }

    onSave(
      {
        number: num,
        title: cleanTitle,
        content: paragraphs,
        updatedAt: new Date().toISOString().slice(0, 10),
      },
      initialChapter?.number
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-[1px]">
      <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-lg border border-hairline bg-elevated p-6 shadow-xl">
        <div className="mb-5 flex items-center justify-between border-b border-hairline pb-3">
          <div>
            <p className="text-[11px] text-muted">{novel.title}</p>
            <h2 className="font-serif text-lg font-semibold text-ink">
              {isEditing
                ? `Sửa Chương ${initialChapter?.number}`
                : "Thêm chương mới"}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-muted hover:text-ink cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 text-xs">
          {error && (
            <p className="rounded border border-ink/30 bg-surface px-3 py-2 text-ink">
              {error}
            </p>
          )}

          <div className="grid grid-cols-4 gap-3">
            <div>
              <label className="mb-1 block font-medium text-ink">
                Số chương
              </label>
              <input
                type="number"
                min={1}
                value={number}
                onChange={(e) => setNumber(Number(e.target.value))}
                className="w-full rounded-md border border-hairline bg-page px-3 py-2 font-mono text-sm text-ink focus:border-ink focus:outline-none"
              />
            </div>

            <div className="col-span-3">
              <label className="mb-1 block font-medium text-ink">
                Tiêu đề chương
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Ví dụ: Buổi sáng trên triền đồi"
                className="w-full rounded-md border border-hairline bg-page px-3 py-2 text-sm text-ink focus:border-ink focus:outline-none"
              />
            </div>
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between">
              <label className="font-medium text-ink">
                Nội dung (mỗi đoạn xuống dòng)
              </label>
              <span className="font-mono text-[11px] text-muted">
                {paragraphs.length} đoạn • {words.toLocaleString("vi-VN")} chữ
              </span>
            </div>
            <textarea
              rows={13}
              value={rawContent}
              onChange={(e) => setRawContent(e.target.value)}
              placeholder="Nhập nội dung chương tại đây..."
              className="w-full rounded-md border border-hairline bg-page px-3.5 py-3 font-serif text-sm leading-relaxed text-ink focus:border-ink focus:outline-none"
            />
          </div>

          <div className="flex justify-end gap-2 border-t border-hairline pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-hairline px-4 py-2 text-xs text-muted hover:text-ink cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="submit"
              className="rounded-md bg-accent px-5 py-2 text-xs font-medium text-accent-contrast hover:opacity-85 cursor-pointer"
            >
              {isEditing ? "Lưu chương" : "Đăng chương"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

