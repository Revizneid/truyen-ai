"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Eye, History, RotateCcw, Upload, X } from "lucide-react";
import { useModalAccessibility } from "@/components/admin/ConfirmDialog";
import type {
  Chapter,
  ChapterRevision,
  Genre,
  Novel,
  NovelStatus,
} from "@/types/novel";
import {
  ACCENT_TONES,
  countWords,
  formatParagraphs,
  generateMonogram,
  parseParagraphs,
  slugifyTitle,
  splitBulkChapters,
} from "@/lib/novels";

export function NovelEditorModal({
  initialNovel,
  genres,
  existingSlugs,
  onClose,
  onSave,
}: {
  initialNovel: Novel | null;
  genres: string[];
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
    initialNovel?.genre ?? genres[0] ?? "Kiếm Hiệp"
  );
  const [status, setStatus] = useState<NovelStatus>(
    initialNovel?.status ?? "Đang ra"
  );
  const [year, setYear] = useState(initialNovel?.year ?? 2026);
  const [monogram, setMonogram] = useState(initialNovel?.monogram ?? "MV");
  const [accentTone, setAccentTone] = useState(
    initialNovel?.accentTone ?? ACCENT_TONES[0]
  );
  const [tagsRaw, setTagsRaw] = useState((initialNovel?.tags ?? []).join(", "));
  const [synopsis, setSynopsis] = useState(initialNovel?.synopsis ?? "");
  const [error, setError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  useModalAccessibility(true, onClose, dialogRef);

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
    const tags = tagsRaw
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);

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
      tags,
      views: initialNovel?.views ?? 0,
      synopsis: cleanSynopsis,
      chapters: initialNovel?.chapters ?? [],
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-[1px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-lg border border-hairline bg-elevated p-6 shadow-xl focus:outline-none"
      >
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
                onChange={(e) => setGenre(e.target.value)}
                className="w-full rounded-md border border-hairline bg-page px-2.5 py-2 text-xs text-ink focus:border-ink focus:outline-none"
              >
                {genres.map((g) => (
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

          <div>
            <label className="mb-1 block font-medium text-ink">
              Nhãn / Tags (cách nhau bằng dấu phẩy)
            </label>
            <input
              type="text"
              value={tagsRaw}
              onChange={(e) => setTagsRaw(e.target.value)}
              placeholder="Ví dụ: Cổ trang, Chậm nhiệt, Triết lý"
              className="w-full rounded-md border border-hairline bg-page px-3 py-2 text-xs text-ink focus:border-ink focus:outline-none"
            />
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

export function ChapterEditorModal({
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

  const draftKey = `mocvan_chapter_draft_${novel.slug}_${
    initialChapter?.number ?? "new"
  }`;

  const [number, setNumber] = useState(initialChapter?.number ?? nextNumber);
  const [title, setTitle] = useState(initialChapter?.title ?? "");
  const [rawContent, setRawContent] = useState(
    initialChapter ? formatParagraphs(initialChapter.content) : ""
  );
  const [isPublished, setIsPublished] = useState(
    initialChapter?.isPublished ?? true
  );
  const [publishAt, setPublishAt] = useState(
    initialChapter?.publishAt ? initialChapter.publishAt.slice(0, 16) : ""
  );
  const [showPreview, setShowPreview] = useState(false);
  const [savedDraftNotice, setSavedDraftNotice] = useState(false);
  const [hasStoredDraft, setHasStoredDraft] = useState(() => {
    try {
      return typeof window !== "undefined" && Boolean(window.localStorage.getItem(draftKey));
    } catch {
      return false;
    }
  });
  const [error, setError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  useModalAccessibility(true, onClose, dialogRef);

  // Auto-save draft while typing
  useEffect(() => {
    if (!title.trim() && !rawContent.trim()) return;
    const timer = setTimeout(() => {
      try {
        window.localStorage.setItem(
          draftKey,
          JSON.stringify({ number, title, rawContent })
        );
        setSavedDraftNotice(true);
      } catch {
        // Ignore
      }
    }, 600);
    return () => clearTimeout(timer);
  }, [draftKey, number, title, rawContent]);

  const restoreDraft = () => {
    try {
      const raw = window.localStorage.getItem(draftKey);
      if (!raw) return;
      const parsed = JSON.parse(raw) as {
        number?: number;
        title?: string;
        rawContent?: string;
      };
      if (parsed.number) setNumber(parsed.number);
      if (parsed.title !== undefined) setTitle(parsed.title);
      if (parsed.rawContent !== undefined) setRawContent(parsed.rawContent);
      setHasStoredDraft(false);
    } catch {
      // Ignore
    }
  };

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

    try {
      window.localStorage.removeItem(draftKey);
    } catch {
      // Ignore
    }

    onSave(
      {
        number: num,
        title: cleanTitle,
        content: paragraphs,
        updatedAt: new Date().toISOString().slice(0, 10),
        isPublished,
        publishAt: publishAt ? new Date(publishAt).toISOString() : null,
        views: initialChapter?.views ?? 0,
      },
      initialChapter?.number
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-[1px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
        className="max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-lg border border-hairline bg-elevated p-6 shadow-xl focus:outline-none"
      >
        <div className="mb-4 flex items-center justify-between border-b border-hairline pb-3">
          <div>
            <p className="text-[11px] text-muted">{novel.title}</p>
            <h2 className="font-serif text-lg font-semibold text-ink">
              {isEditing
                ? `Sửa Chương ${initialChapter?.number}`
                : "Thêm chương mới"}
            </h2>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowPreview((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs cursor-pointer ${
                showPreview
                  ? "border-ink bg-surface text-ink font-medium"
                  : "border-hairline text-muted hover:text-ink"
              }`}
            >
              <Eye className="h-3.5 w-3.5" />
              <span>{showPreview ? "Ẩn xem trước" : "Xem trước"}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded p-1 text-muted hover:text-ink cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {hasStoredDraft && (
          <div className="mb-4 flex items-center justify-between rounded-md border border-hairline bg-surface px-3 py-2 text-xs">
            <span className="text-ink">
              Có bản nháp tự lưu gần đây cho chương này.
            </span>
            <button
              type="button"
              onClick={restoreDraft}
              className="rounded bg-accent px-2.5 py-1 text-[11px] font-medium text-accent-contrast cursor-pointer"
            >
              Khôi phục bản nháp
            </button>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4 text-xs">
          {error && (
            <p className="rounded border border-ink/30 bg-surface px-3 py-2 text-ink">
              {error}
            </p>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
            <div className="sm:col-span-2">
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

            <div className="sm:col-span-5">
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

            <div className="sm:col-span-2">
              <label className="mb-1 block font-medium text-ink">
                Trạng thái
              </label>
              <select
                value={isPublished ? "published" : "draft"}
                onChange={(e) => setIsPublished(e.target.value === "published")}
                className="w-full rounded-md border border-hairline bg-page px-2.5 py-2 text-xs text-ink focus:border-ink focus:outline-none"
              >
                <option value="published">Đã xuất bản</option>
                <option value="draft">Nháp</option>
              </select>
            </div>

            <div className="sm:col-span-3">
              <label className="mb-1 block font-medium text-ink">
                Hẹn giờ đăng (tùy chọn)
              </label>
              <input
                type="datetime-local"
                value={publishAt}
                onChange={(e) => setPublishAt(e.target.value)}
                className="w-full rounded-md border border-hairline bg-page px-2.5 py-2 text-xs text-ink focus:border-ink focus:outline-none"
              />
            </div>
          </div>

          <div
            className={
              showPreview ? "grid grid-cols-1 gap-4 md:grid-cols-2" : "block"
            }
          >
            <div>
              <div className="mb-1 flex items-center justify-between">
                <label className="font-medium text-ink">
                  Nội dung (mỗi đoạn xuống dòng)
                </label>
                <span className="font-mono text-[11px] text-muted">
                  {paragraphs.length} đoạn • {words.toLocaleString("vi-VN")} chữ
                  {savedDraftNotice ? " • Đã tự lưu nháp" : ""}
                </span>
              </div>
              <textarea
                rows={14}
                value={rawContent}
                onChange={(e) => setRawContent(e.target.value)}
                placeholder="Nhập nội dung chương tại đây..."
                className="w-full rounded-md border border-hairline bg-page px-3.5 py-3 font-serif text-sm leading-relaxed text-ink focus:border-ink focus:outline-none"
              />
            </div>

            {showPreview && (
              <div className="flex flex-col">
                <span className="mb-1 font-medium text-muted">
                  Xem trước giao diện đọc
                </span>
                <div className="h-[340px] overflow-y-auto rounded-md border border-hairline bg-page p-5">
                  <p className="font-mono text-[10px] uppercase tracking-widest text-muted text-center">
                    Chương {number}
                  </p>
                  <h3 className="mt-1 mb-5 text-center font-serif text-lg font-semibold text-ink">
                    {title || "Tiêu đề chương"}
                  </h3>
                  <div className="space-y-4 font-serif text-[15px] leading-relaxed text-ink">
                    {paragraphs.length === 0 ? (
                      <p className="text-xs text-muted italic">
                        Chưa có nội dung...
                      </p>
                    ) : (
                      paragraphs.map((p, i) => <p key={i}>{p}</p>)
                    )}
                  </div>
                </div>
              </div>
            )}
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

export function BulkImportModal({
  novel,
  onClose,
  onImport,
}: {
  novel: Novel;
  onClose: () => void;
  onImport: (chapters: Chapter[]) => void;
}) {
  const nextNumber = useMemo(() => {
    if (novel.chapters.length === 0) return 1;
    return Math.max(...novel.chapters.map((c) => c.number)) + 1;
  }, [novel.chapters]);

  const [rawText, setRawText] = useState("");
  const [isPublished, setIsPublished] = useState(true);
  const fileRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  useModalAccessibility(true, onClose, dialogRef);

  const detected = useMemo(
    () => splitBulkChapters(rawText, nextNumber, { isPublished }),
    [rawText, nextNumber, isPublished]
  );

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setRawText(text);
    e.target.value = "";
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-[1px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
        className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-lg border border-hairline bg-elevated p-6 shadow-xl focus:outline-none"
      >
        <div className="mb-4 flex items-center justify-between border-b border-hairline pb-3">
          <div>
            <p className="text-[11px] text-muted">{novel.title}</p>
            <h2 className="font-serif text-lg font-semibold text-ink">
              Nhập hàng loạt chương (Bulk Import)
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

        <div className="space-y-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-muted">
              Hỗ trợ tự tách theo dòng tiêu đề{" "}
              <code className="font-mono text-ink">Chương 1: Tên chương</code>,{" "}
              <code className="font-mono text-ink">Hồi 2 - ...</code>
            </p>
            <div className="flex items-center gap-2">
              <input
                ref={fileRef}
                type="file"
                accept=".txt,.md,text/plain"
                onChange={handleFile}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-md border border-hairline bg-page px-3 py-1.5 text-ink hover:bg-surface cursor-pointer"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>Chọn file .txt / .md</span>
              </button>
            </div>
          </div>

          <textarea
            rows={10}
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            placeholder={`Chương 1: Khởi đầu\nĐoạn văn thứ nhất...\n\nChương 2: Lên đường\nĐoạn văn tiếp theo...`}
            className="w-full rounded-md border border-hairline bg-page px-3.5 py-3 font-serif text-sm leading-relaxed text-ink focus:border-ink focus:outline-none"
          />

          <div className="flex items-center justify-between rounded-md border border-hairline bg-surface/60 px-3 py-2">
            <span>
              Nhận diện được{" "}
              <strong className="text-ink">{detected.length} chương</strong>
            </span>
            <select
              value={isPublished ? "published" : "draft"}
              onChange={(e) => setIsPublished(e.target.value === "published")}
              className="rounded border border-hairline bg-page px-2 py-1 text-xs text-ink"
            >
              <option value="published">Xuất bản ngay</option>
              <option value="draft">Lưu dạng Nháp</option>
            </select>
          </div>

          {detected.length > 0 && (
            <ul className="max-h-36 overflow-y-auto divide-y divide-hairline rounded border border-hairline bg-page px-3">
              {detected.map((ch) => (
                <li
                  key={`${ch.number}-${ch.title}`}
                  className="flex items-center justify-between py-2"
                >
                  <span className="truncate font-serif text-ink">
                    Ch.{ch.number}: {ch.title}
                  </span>
                  <span className="font-mono text-[11px] text-muted shrink-0">
                    {countWords(ch.content)} chữ
                  </span>
                </li>
              ))}
            </ul>
          )}

          <div className="flex justify-end gap-2 border-t border-hairline pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-hairline px-4 py-2 text-xs text-muted hover:text-ink cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="button"
              disabled={detected.length === 0}
              onClick={() => onImport(detected)}
              className="rounded-md bg-accent px-5 py-2 text-xs font-medium text-accent-contrast hover:opacity-85 disabled:opacity-50 cursor-pointer"
            >
              Nhập {detected.length} chương
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function RevisionsModal({
  novelSlug,
  chapterNumber,
  onClose,
  onRestore,
}: {
  novelSlug: string;
  chapterNumber: number;
  onClose: () => void;
  onRestore: (rev: ChapterRevision) => void;
}) {
  const [revisions, setRevisions] = useState<ChapterRevision[]>([]);
  const [loading, setLoading] = useState(true);
  const dialogRef = useRef<HTMLDivElement>(null);
  useModalAccessibility(true, onClose, dialogRef);

  useEffect(() => {
    fetch(
      `/api/admin/novels/${encodeURIComponent(
        novelSlug
      )}/chapters/${chapterNumber}/revisions`
    )
      .then((r) => r.json())
      .then((data: { revisions?: ChapterRevision[] }) => {
        setRevisions(data.revisions ?? []);
      })
      .catch(() => setRevisions([]))
      .finally(() => setLoading(false));
  }, [novelSlug, chapterNumber]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-[1px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
        className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-lg border border-hairline bg-elevated p-6 shadow-xl focus:outline-none"
      >
        <div className="mb-4 flex items-center justify-between border-b border-hairline pb-3">
          <div className="flex items-center gap-2">
            <History className="h-4 w-4 text-muted" />
            <h2 className="font-serif text-lg font-semibold text-ink">
              Lịch sử sửa — Chương {chapterNumber}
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

        {loading ? (
          <p className="py-10 text-center text-xs text-muted">
            Đang tải lịch sử...
          </p>
        ) : revisions.length === 0 ? (
          <p className="py-10 text-center text-xs text-muted">
            Chưa có phiên bản cũ nào được lưu. (Lịch sử tự động lưu mỗi khi bạn
            chỉnh sửa chương trên PostgreSQL.)
          </p>
        ) : (
          <ul className="divide-y divide-hairline rounded border border-hairline bg-page">
            {revisions.map((rev) => (
              <li
                key={rev.id}
                className="flex items-center justify-between gap-3 p-3.5 text-xs"
              >
                <div className="min-w-0">
                  <p className="truncate font-serif font-medium text-ink">
                    {rev.title}
                  </p>
                  <p className="mt-0.5 text-[11px] text-muted">
                    {countWords(rev.content)} chữ • Lưu lúc{" "}
                    {new Date(rev.savedAt).toLocaleString("vi-VN")}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onRestore(rev)}
                  className="inline-flex shrink-0 items-center gap-1 rounded border border-hairline px-2.5 py-1.5 text-[11px] font-medium text-ink hover:bg-surface cursor-pointer"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>Khôi phục</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

