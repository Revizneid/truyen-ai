"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  BookOpen,
  Bot,
  Check,
  Database,
  Download,
  ExternalLink,
  FileText,
  History,
  Info,
  KeyRound,
  ListOrdered,
  LogOut,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  ShieldAlert,
  Tags,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import type { Chapter, ChapterRevision, Novel } from "@/types/novel";
import { NOVELS as BASE_NOVELS } from "@/data/novels";
import {
  analyzeLibraryQuality,
  filterNovels,
  getChapterWordCount,
  isChapterVisible,
  reindexChapters,
} from "@/lib/novels";
import { apiFetch, formatApiErrorMessage } from "@/lib/api-fetch";
import { useReader } from "@/components/ThemeProvider";
import {
  BulkImportModal,
  ChapterEditorModal,
  NovelEditorModal,
  RevisionsModal,
} from "@/components/admin/AdminModals";

interface AdminClientProps {
  initialNovels: Novel[];
  initialGenres: string[];
  dbConnected: boolean;
  authEnabled: boolean;
}

export function AdminClient({
  initialNovels,
  initialGenres,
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
  const [genres, setGenres] = useState<string[]>(initialGenres);
  const [newGenreName, setNewGenreName] = useState("");
  const [activeTab, setActiveTab] = useState<
    "novels" | "genres" | "analytics"
  >("novels");
  const [busy, setBusy] = useState(false);
  const [loadingNovelSlug, setLoadingNovelSlug] = useState<string | null>(null);

  const [query, setQuery] = useState("");
  const [selectedSlug, setSelectedSlug] = useState<string | null>(null);
  const [novelModalOpen, setNovelModalOpen] = useState(false);
  const [editingNovel, setEditingNovel] = useState<Novel | null>(null);
  const [chapterModalOpen, setChapterModalOpen] = useState(false);
  const [editingChapter, setEditingChapter] = useState<Chapter | null>(null);
  const [bulkModalOpen, setBulkModalOpen] = useState(false);
  const [revisionChapterNum, setRevisionChapterNum] = useState<number | null>(
    null
  );

  const [confirmDeleteSlug, setConfirmDeleteSlug] = useState<string | null>(
    null
  );
  const [confirmDeleteChapter, setConfirmDeleteChapter] = useState<
    number | null
  >(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [notices, setNotices] = useState<
    Array<{ id: number; kind: "success" | "error"; text: string }>
  >([]);
  const noticeSeqRef = useRef(0);

  const [passwordModalOpen, setPasswordModalOpen] = useState(false);
  const [passwordResetConfirm, setPasswordResetConfirm] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  const fileInputRef = useRef<HTMLInputElement>(null);

  const novels = dbConnected ? dbNovels : localNovels;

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
        sum + n.chapters.reduce((cSum, ch) => cSum + getChapterWordCount(ch), 0),
      0
    );
    const totalViews = novels.reduce((sum, n) => sum + (n.views ?? 0), 0);
    return {
      totalNovels: novels.length,
      totalChapters,
      totalWords,
      totalViews,
      customCount: customSlugs.size,
    };
  }, [novels, customSlugs]);

  const qualityIssues = useMemo(
    () => analyzeLibraryQuality(novels),
    [novels]
  );

  const topNovelsByViews = useMemo(
    () =>
      [...novels]
        .sort((a, b) => (b.views ?? 0) - (a.views ?? 0))
        .slice(0, 6),
    [novels]
  );

  const showNotice = (msg: string, kind?: "success" | "error") => {
    const resolvedKind =
      kind ??
      (/^(không thể|lỗi|chưa |vui lòng|thiếu|sai )/i.test(msg.trim())
        ? "error"
        : "success");
    const id = ++noticeSeqRef.current;
    setNotices((prev) => [...prev.slice(-3), { id, kind: resolvedKind, text: msg }]);
    if (resolvedKind === "success") {
      setTimeout(() => {
        setNotices((prev) => prev.filter((item) => item.id !== id));
      }, 4000);
    }
  };

  const openNovelChapters = async (novel: Novel) => {
    setSelectedSlug(novel.slug);
    const needsHydration =
      dbConnected &&
      novel.chapters.some(
        (ch) => ch.content.length === 0 && (ch.wordCount ?? 0) > 0
      );
    if (!needsHydration) return;
    setLoadingNovelSlug(novel.slug);
    try {
      const data = await apiFetch<{ novel?: Novel }>(
        `/api/admin/novels/${encodeURIComponent(novel.slug)}`,
        { nextAction: "Tải lại trang nếu không mở được nội dung chương." }
      );
      if (data.novel) {
        setDbNovels((prev) =>
          prev.map((item) => (item.slug === data.novel!.slug ? data.novel! : item))
        );
      }
    } catch (error) {
      showNotice(formatApiErrorMessage(error), "error");
    } finally {
      setLoadingNovelSlug(null);
    }
  };

  const handleExportJson = async () => {
    let exportNovels = novels;
    const needsFullFetch =
      dbConnected &&
      novels.some((n) =>
        n.chapters.some((c) => c.content.length === 0 && (c.wordCount ?? 0) > 0)
      );
    if (needsFullFetch) {
      try {
        setBusy(true);
        const data = await apiFetch<{ novels?: Novel[] }>("/api/admin/novels");
        if (Array.isArray(data.novels)) {
          exportNovels = data.novels;
        }
      } catch (error) {
        showNotice(formatApiErrorMessage(error), "error");
        return;
      } finally {
        setBusy(false);
      }
    }
    const blob = new Blob([JSON.stringify(exportNovels, null, 2)], {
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

  const handleReplaceCatalog = async (
    nextNovels: Novel[],
    successMsg: string
  ) => {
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
        await handleReplaceCatalog(
          valid,
          `Đã nhập ${valid.length} truyện vào PostgreSQL.`
        );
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
      const res = await fetch(
        `/api/admin/novels/${encodeURIComponent(novel.slug)}`,
        { method: "DELETE" }
      );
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
            chapters: [...filtered, chapter].sort(
              (a, b) => a.number - b.number
            ),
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

  const handleBulkImportChapters = async (
    slug: string,
    chapters: Chapter[]
  ) => {
    if (!dbConnected) {
      for (const ch of chapters) {
        upsertChapter(slug, ch);
      }
      setBulkModalOpen(false);
      showNotice(`Đã nhập ${chapters.length} chương.`);
      return;
    }

    setBusy(true);
    try {
      const res = await fetch(
        `/api/admin/novels/${encodeURIComponent(slug)}/chapters/bulk`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ chapters }),
        }
      );
      if (!res.ok) {
        showNotice("Lỗi khi nhập hàng loạt chương.");
        return;
      }
      setDbNovels((prev) =>
        prev.map((n) => {
          if (n.slug !== slug) return n;
          const byNum = new Map(n.chapters.map((c) => [c.number, c]));
          for (const ch of chapters) {
            byNum.set(ch.number, ch);
          }
          return {
            ...n,
            chapters: Array.from(byNum.values()).sort(
              (a, b) => a.number - b.number
            ),
          };
        })
      );
      setBulkModalOpen(false);
      router.refresh();
      showNotice(`Đã nhập ${chapters.length} chương lên PostgreSQL.`);
    } catch {
      showNotice("Không thể kết nối máy chủ.");
    } finally {
      setBusy(false);
    }
  };

  const handleReindexChapters = async (novel: Novel) => {
    if (!dbConnected) {
      upsertNovel({ ...novel, chapters: reindexChapters(novel.chapters) });
      showNotice("Đã đánh lại số chương 1..N.");
      return;
    }

    setBusy(true);
    try {
      const res = await fetch(
        `/api/admin/novels/${encodeURIComponent(novel.slug)}/chapters/reindex`,
        { method: "POST" }
      );
      const data = (await res.json()) as { chapters?: Chapter[] };
      if (!res.ok || !data.chapters) {
        showNotice("Lỗi khi đánh lại số chương.");
        return;
      }
      setDbNovels((prev) =>
        prev.map((n) =>
          n.slug === novel.slug ? { ...n, chapters: data.chapters! } : n
        )
      );
      router.refresh();
      showNotice("Đã đánh lại số chương 1..N.");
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
        `/api/admin/novels/${encodeURIComponent(
          slug
        )}/chapters/${chapterNumber}`,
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

  const handleAddGenre = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newGenreName.trim();
    if (!clean) return;
    if (!dbConnected) {
      if (!genres.includes(clean)) setGenres((prev) => [...prev, clean]);
      setNewGenreName("");
      return;
    }
    setBusy(true);
    try {
      const data = await apiFetch<{ genres?: string[] }>("/api/admin/genres", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: clean }),
      });
      if (data.genres) {
        setGenres(data.genres);
        setNewGenreName("");
        showNotice(`Đã thêm thể loại "${clean}".`, "success");
      }
    } catch (error) {
      showNotice(formatApiErrorMessage(error), "error");
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteGenre = async (name: string) => {
    if (!dbConnected) {
      setGenres((prev) => prev.filter((g) => g !== name));
      return;
    }
    setBusy(true);
    try {
      const data = await apiFetch<{ genres?: string[] }>("/api/admin/genres", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      if (data.genres) {
        setGenres(data.genres);
        showNotice(`Đã xóa thể loại "${name}".`, "success");
      }
    } catch (error) {
      showNotice(formatApiErrorMessage(error), "error");
    } finally {
      setBusy(false);
    }
  };

  const handleRestoreRevision = async (rev: ChapterRevision) => {
    if (!selectedNovel) return;
    const restored: Chapter = {
      number: rev.chapterNumber,
      title: rev.title,
      content: rev.content,
      updatedAt: new Date().toISOString().slice(0, 10),
      isPublished: true,
    };
    await handleSaveChapter(selectedNovel.slug, restored, rev.chapterNumber);
    setRevisionChapterNum(null);
  };

  const handleLogout = async () => {
    await fetch("/api/admin/auth/logout", { method: "POST" });
    router.push("/admin/login");
    router.refresh();
  };

  const handleChangePassword = async () => {
    if (!currentPassword || !newPassword) {
      showNotice("Vui lòng nhập đầy đủ mật khẩu hiện tại và mật khẩu mới.");
      return;
    }
    if (newPassword !== confirmPassword) {
      showNotice("Mật khẩu xác nhận không khớp.");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/admin/auth/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showNotice(data.error || "Không thể đổi mật khẩu.");
        return;
      }
      setPasswordModalOpen(false);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      router.push("/admin/login");
      router.refresh();
    } catch {
      showNotice("Không thể kết nối máy chủ.");
    } finally {
      setBusy(false);
    }
  };

  const handleResetPassword = async () => {
    setBusy(true);
    try {
      const res = await fetch("/api/admin/auth/reset", { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showNotice(data.error || "Không thể reset mật khẩu.");
        return;
      }
      setPasswordResetConfirm(false);
      setPasswordModalOpen(false);
      router.push("/admin/login");
      router.refresh();
    } catch {
      showNotice("Không thể kết nối máy chủ.");
    } finally {
      setBusy(false);
    }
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

          {authEnabled && dbConnected && (
            <button
              type="button"
              onClick={() => {
                setPasswordResetConfirm(false);
                setPasswordModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-md border border-hairline bg-elevated px-3 py-1.5 text-xs text-ink transition-colors hover:bg-surface cursor-pointer"
            >
              <KeyRound className="h-3.5 w-3.5" />
              <span>Đổi mật khẩu</span>
            </button>
          )}
        </div>
      </header>

      {/* Fixed Accessible Toast Region */}
      {notices.length > 0 && (
        <div
          aria-live="polite"
          className="fixed bottom-4 right-4 z-[60] flex w-full max-w-md flex-col gap-2 px-4 sm:px-0"
        >
          {notices.map((item) => (
            <div
              key={item.id}
              role={item.kind === "error" ? "alert" : "status"}
              aria-live={item.kind === "error" ? "assertive" : "polite"}
              className={`flex items-start justify-between gap-3 rounded-lg border px-4 py-3 text-xs shadow-lg backdrop-blur-sm ${
                item.kind === "error"
                  ? "border-red-500/50 bg-elevated text-red-700 dark:border-red-700 dark:text-red-300"
                  : "border-ink/30 bg-elevated text-ink"
              }`}
            >
              <span className="flex items-start gap-2 leading-relaxed">
                {item.kind === "error" ? (
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                ) : (
                  <Check className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                )}
                <span>{item.text}</span>
              </span>
              <button
                type="button"
                aria-label="Đóng thông báo"
                onClick={() =>
                  setNotices((prev) => prev.filter((n) => n.id !== item.id))
                }
                className="rounded p-0.5 text-muted hover:text-ink cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Stats */}
      <section className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatCard label="Tổng số truyện" value={String(stats.totalNovels)} />
        <StatCard label="Tổng số chương" value={String(stats.totalChapters)} />
        <StatCard
          label="Tổng số chữ"
          value={stats.totalWords.toLocaleString("vi-VN")}
        />
        <StatCard
          label={dbConnected ? "Tổng lượt đọc" : "Tùy chỉnh / Mới"}
          value={
            dbConnected
              ? stats.totalViews.toLocaleString("vi-VN")
              : String(stats.customCount)
          }
        />
      </section>

      {/* Admin Navigation Tabs */}
      {!selectedNovel && (
        <div className="mb-6 flex flex-wrap items-center gap-2 border-b border-hairline pb-3 text-xs">
          <button
            type="button"
            onClick={() => setActiveTab("novels")}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium cursor-pointer ${
              activeTab === "novels"
                ? "bg-accent text-accent-contrast"
                : "text-muted hover:bg-surface hover:text-ink"
            }`}
          >
            <BookOpen className="h-3.5 w-3.5" />
            <span>Truyện ({novels.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("genres")}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium cursor-pointer ${
              activeTab === "genres"
                ? "bg-accent text-accent-contrast"
                : "text-muted hover:bg-surface hover:text-ink"
            }`}
          >
            <Tags className="h-3.5 w-3.5" />
            <span>Thể loại ({genres.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("analytics")}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium cursor-pointer ${
              activeTab === "analytics"
                ? "bg-accent text-accent-contrast"
                : "text-muted hover:bg-surface hover:text-ink"
            }`}
          >
            <BarChart3 className="h-3.5 w-3.5" />
            <span>
              Thống kê & Kiểm tra ({qualityIssues.length})
            </span>
          </button>

          <Link
            href="/admin/studio"
            className="inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium text-muted hover:bg-surface hover:text-ink"
          >
            <Bot className="h-3.5 w-3.5" />
            <span>Nhà máy AI / Studio</span>
          </Link>
        </div>
      )}

      {/* Chapter Manager View */}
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

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => handleReindexChapters(selectedNovel)}
                title="Đánh lại số chương 1..N"
                className="inline-flex items-center gap-1.5 rounded-md border border-hairline bg-elevated px-3 py-2 text-xs text-ink hover:bg-surface cursor-pointer"
              >
                <ListOrdered className="h-3.5 w-3.5" />
                <span>Đánh lại số</span>
              </button>
              <button
                type="button"
                onClick={() => setBulkModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-md border border-hairline bg-elevated px-3 py-2 text-xs text-ink hover:bg-surface cursor-pointer"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>Nhập nhiều chương</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditingChapter(null);
                  setChapterModalOpen(true);
                }}
                className="inline-flex items-center justify-center gap-1.5 rounded-md bg-accent px-4 py-2 text-xs font-medium text-accent-contrast hover:opacity-85 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Thêm chương</span>
              </button>
            </div>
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
                  const words = getChapterWordCount(ch);
                  const isConfirming = confirmDeleteChapter === ch.number;
                  const visible = isChapterVisible(ch);
                  const statusText =
                    ch.isPublished === false
                      ? "Nháp"
                      : !visible && ch.publishAt
                        ? `Hẹn giờ: ${new Date(ch.publishAt).toLocaleDateString("vi-VN")}`
                        : "Đã đăng";

                  return (
                    <li
                      key={ch.number}
                      className="flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-baseline gap-2">
                          <span className="font-mono text-xs text-muted shrink-0">
                            Ch.{String(ch.number).padStart(2, "0")}
                          </span>
                          <span className="truncate font-serif text-sm font-semibold text-ink sm:text-base">
                            {ch.title}
                          </span>
                          <span className="rounded border border-hairline bg-surface px-1.5 py-0.5 font-mono text-[10px] text-muted">
                            {statusText}
                          </span>
                        </div>
                        <p className="mt-0.5 text-xs text-muted">
                          {words.toLocaleString("vi-VN")} chữ • Cập nhật{" "}
                          {ch.updatedAt}
                          {ch.views ? ` • ${ch.views} lượt đọc` : ""}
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
                        {dbConnected && (
                          <button
                            type="button"
                            onClick={() => setRevisionChapterNum(ch.number)}
                            title="Lịch sử sửa"
                            className="rounded-md border border-hairline p-2 text-muted transition-colors hover:bg-surface hover:text-ink cursor-pointer"
                          >
                            <History className="h-3.5 w-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={loadingNovelSlug === selectedNovel.slug}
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
                                handleRemoveChapter(
                                  selectedNovel.slug,
                                  ch.number
                                )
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
      ) : activeTab === "genres" ? (
        <section className="space-y-5">
          <form onSubmit={handleAddGenre} className="flex max-w-md gap-2">
            <input
              type="text"
              value={newGenreName}
              onChange={(e) => setNewGenreName(e.target.value)}
              placeholder="Tên thể loại mới (vd: Ngôn Tình, Linh Dị)..."
              className="flex-1 rounded-md border border-hairline bg-elevated px-3 py-2 text-sm text-ink focus:border-ink focus:outline-none"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-md bg-accent px-4 py-2 text-xs font-medium text-accent-contrast hover:opacity-85 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Thêm</span>
            </button>
          </form>

          <ul className="divide-y divide-hairline rounded-lg border border-hairline bg-elevated/60">
            {genres.map((g) => (
              <li
                key={g}
                className="flex items-center justify-between px-4 py-3 text-sm"
              >
                <span className="font-medium text-ink">{g}</span>
                <button
                  type="button"
                  onClick={() => handleDeleteGenre(g)}
                  className="rounded-md border border-hairline p-1.5 text-muted hover:bg-surface hover:text-ink cursor-pointer"
                  title="Xóa thể loại"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : activeTab === "analytics" ? (
        <section className="space-y-8">
          <div>
            <h2 className="mb-3 font-serif text-lg font-semibold text-ink">
              Top truyện theo lượt đọc
            </h2>
            <ul className="divide-y divide-hairline rounded-lg border border-hairline bg-elevated/60">
              {topNovelsByViews.map((n, idx) => (
                <li
                  key={n.slug}
                  className="flex items-center justify-between px-4 py-3 text-xs"
                >
                  <div className="flex items-center gap-3">
                    <span className="font-mono text-muted">
                      #{idx + 1}
                    </span>
                    <span className="font-serif text-sm font-medium text-ink">
                      {n.title}
                    </span>
                    <span className="text-muted">({n.author})</span>
                  </div>
                  <span className="font-mono text-ink">
                    {(n.views ?? 0).toLocaleString("vi-VN")} lượt
                  </span>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <h2 className="mb-3 font-serif text-lg font-semibold text-ink">
              Kiểm tra chất lượng nội dung ({qualityIssues.length})
            </h2>
            {qualityIssues.length === 0 ? (
              <p className="rounded-lg border border-hairline bg-elevated/60 p-6 text-center text-xs text-muted">
                Thư viện ổn định — chưa phát hiện cảnh báo nào.
              </p>
            ) : (
              <ul className="divide-y divide-hairline rounded-lg border border-hairline bg-elevated/60">
                {qualityIssues.map((issue, idx) => (
                  <li
                    key={`${issue.slug}-${idx}`}
                    className="flex items-start justify-between gap-3 p-4 text-xs"
                  >
                    <div className="flex items-start gap-2.5">
                      {issue.level === "warning" ? (
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-ink" />
                      ) : (
                        <Info className="mt-0.5 h-4 w-4 shrink-0 text-muted" />
                      )}
                      <div>
                        <p className="font-serif text-sm font-medium text-ink">
                          {issue.novelTitle}
                        </p>
                        <p className="mt-0.5 text-muted">{issue.message}</p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedSlug(issue.slug)}
                      className="shrink-0 rounded border border-hairline px-2.5 py-1 text-[11px] text-ink hover:bg-surface cursor-pointer"
                    >
                      Mở chương
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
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
                const sourceLabel = dbConnected
                  ? "PostgreSQL"
                  : isCustom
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
                          {novel.views ? ` • ${novel.views} lượt đọc` : ""}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => void openNovelChapters(novel)}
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

      {/* Modals */}
      {novelModalOpen && (
        <NovelEditorModal
          initialNovel={editingNovel}
          genres={genres}
          existingSlugs={new Set(novels.map((n) => n.slug))}
          onClose={() => setNovelModalOpen(false)}
          onSave={handleSaveNovel}
        />
      )}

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

      {bulkModalOpen && selectedNovel && (
        <BulkImportModal
          novel={selectedNovel}
          onClose={() => setBulkModalOpen(false)}
          onImport={(chapters) =>
            handleBulkImportChapters(selectedNovel.slug, chapters)
          }
        />
      )}

      {revisionChapterNum !== null && selectedNovel && (
        <RevisionsModal
          novelSlug={selectedNovel.slug}
          chapterNumber={revisionChapterNum}
          onClose={() => setRevisionChapterNum(null)}
          onRestore={handleRestoreRevision}
        />
      )}

      {passwordModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4">
          <div className="w-full max-w-md rounded-lg border border-hairline bg-elevated p-5 shadow-xl">
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <p className="font-mono text-[10px] uppercase tracking-widest text-muted">
                  Bảo mật quản trị
                </p>
                <h2 className="mt-1 font-serif text-lg font-semibold text-ink">
                  Đổi hoặc reset mật khẩu
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setPasswordModalOpen(false)}
                className="rounded-md p-1.5 text-muted hover:bg-surface hover:text-ink cursor-pointer"
                aria-label="Đóng"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3">
              <label className="block text-xs text-muted">
                Mật khẩu hiện tại
                <input
                  type="password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  autoComplete="current-password"
                  className="mt-1.5 w-full rounded-md border border-hairline bg-page px-3 py-2 text-sm text-ink focus:border-ink focus:outline-none"
                />
              </label>
              <label className="block text-xs text-muted">
                Mật khẩu mới
                <input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  autoComplete="new-password"
                  className="mt-1.5 w-full rounded-md border border-hairline bg-page px-3 py-2 text-sm text-ink focus:border-ink focus:outline-none"
                />
              </label>
              <label className="block text-xs text-muted">
                Nhập lại mật khẩu mới
                <input
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  autoComplete="new-password"
                  className="mt-1.5 w-full rounded-md border border-hairline bg-page px-3 py-2 text-sm text-ink focus:border-ink focus:outline-none"
                />
              </label>
            </div>

            <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-between">
              {!passwordResetConfirm ? (
                <button
                  type="button"
                  onClick={() => setPasswordResetConfirm(true)}
                  className="rounded-md border border-hairline px-3 py-2 text-xs text-muted hover:bg-surface hover:text-ink cursor-pointer"
                >
                  Reset về ADMIN_PASSWORD
                </button>
              ) : (
                <div className="flex items-center gap-2 text-xs text-ink">
                  <span>Xác nhận reset?</span>
                  <button
                    type="button"
                    onClick={handleResetPassword}
                    className="rounded-md bg-accent px-2.5 py-1.5 text-accent-contrast cursor-pointer"
                  >
                    Đồng ý
                  </button>
                  <button
                    type="button"
                    onClick={() => setPasswordResetConfirm(false)}
                    className="text-muted hover:text-ink cursor-pointer"
                  >
                    Hủy
                  </button>
                </div>
              )}

              <button
                type="button"
                onClick={handleChangePassword}
                disabled={busy}
                className="rounded-md bg-accent px-4 py-2 text-xs font-medium text-accent-contrast hover:opacity-85 disabled:opacity-60 cursor-pointer"
              >
                Lưu mật khẩu mới
              </button>
            </div>
          </div>
        </div>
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
