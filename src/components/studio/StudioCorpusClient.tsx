"use client";

import { useMemo, useState } from "react";
import {
  BookMarked,
  FileText,
  Globe,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
} from "lucide-react";
import { apiFetch, formatApiErrorMessage } from "@/lib/api-fetch";
import { REFERENCE_PATTERN_KIND_LABELS } from "@/lib/reference-corpus";
import { StudioShellHeader } from "@/components/studio/StudioShellHeader";
import { useStudioToast } from "@/components/studio/StudioToastProvider";
import type {
  CorpusDiscoveryCandidate,
  ReferencePattern,
  ReferencePatternKind,
  ReferenceWork,
} from "@/types/novel";

const GENRE_FILTERS = [
  "Tất cả",
  "Huyền Huyễn",
  "Đô Thị",
  "Trinh Thám",
  "Lịch Sử",
  "Khoa Huyễn",
  "Ngôn Tình",
];

const KIND_FILTERS: Array<{ id: "all" | ReferencePatternKind; label: string }> = [
  { id: "all", label: "Tất cả loại mẫu" },
  { id: "pacing_pattern", label: "Nhịp truyện" },
  { id: "beat_template", label: "Khung phân cảnh" },
  { id: "character_archetype", label: "Hình mẫu nhân vật" },
  { id: "world_motif", label: "Hệ thống thế giới" },
  { id: "style_fingerprint", label: "Văn phong" },
];

export function StudioCorpusClient({
  dbConnected,
  initialWorks,
  initialPatterns,
}: {
  dbConnected: boolean;
  initialWorks: ReferenceWork[];
  initialPatterns: ReferencePattern[];
}) {
  const { showNotice } = useStudioToast();
  const [works, setWorks] = useState<ReferenceWork[]>(initialWorks);
  const [patterns, setPatterns] = useState<ReferencePattern[]>(initialPatterns);
  const [activeTab, setActiveTab] = useState<"patterns" | "discover" | "ingest">(
    "patterns"
  );
  const [genreFilter, setGenreFilter] = useState("Tất cả");
  const [kindFilter, setKindFilter] = useState<"all" | ReferencePatternKind>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [busy, setBusy] = useState(false);

  // AI Top-Novel Discovery state
  const [discoverGenre, setDiscoverGenre] = useState("Huyền Huyễn");
  const [discoverFocus, setDiscoverFocus] = useState("");
  const [candidates, setCandidates] = useState<CorpusDiscoveryCandidate[]>([]);
  const [distillingTitle, setDistillingTitle] = useState<string | null>(null);

  // Manual / File / URL Distill state
  const [ingestTitle, setIngestTitle] = useState("");
  const [ingestAuthor, setIngestAuthor] = useState("");
  const [ingestGenre, setIngestGenre] = useState("Huyền Huyễn");
  const [ingestSourceType, setIngestSourceType] = useState<"upload" | "url" | "manual">("manual");
  const [ingestUrl, setIngestUrl] = useState("");
  const [ingestRawText, setIngestRawText] = useState("");

  const refreshCorpus = async () => {
    try {
      const data = await apiFetch<{
        works: ReferenceWork[];
        patterns: ReferencePattern[];
      }>("/api/admin/factory/corpus", { cache: "no-store" });
      setWorks(data.works);
      setPatterns(data.patterns);
    } catch (error) {
      showNotice(formatApiErrorMessage(error), "error");
    }
  };

  const filteredPatterns = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return patterns.filter((p) => {
      if (genreFilter !== "Tất cả" && p.genre !== genreFilter) return false;
      if (kindFilter !== "all" && p.kind !== kindFilter) return false;
      if (
        q &&
        !`${p.title} ${p.description} ${p.workTitle ?? ""}`.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [patterns, genreFilter, kindFilter, searchQuery]);

  const handleDiscoverTop = async () => {
    setBusy(true);
    try {
      const data = await apiFetch<{
        candidates: CorpusDiscoveryCandidate[];
        providerLabel: string;
      }>("/api/admin/factory/corpus", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "discover_top",
          genre: discoverGenre,
          focus: discoverFocus,
          count: 5,
        }),
      });
      setCandidates(data.candidates);
      showNotice(
        `Đã tìm thấy ${data.candidates.length} tác phẩm tiêu biểu qua ${data.providerLabel}.`
      );
    } catch (error) {
      showNotice(formatApiErrorMessage(error), "error");
    } finally {
      setBusy(false);
    }
  };

  const handleDistillCandidate = async (candidate: CorpusDiscoveryCandidate) => {
    setDistillingTitle(candidate.title);
    try {
      const rawText = [
        `Tác phẩm: ${candidate.title} (${candidate.authorOrSource})`,
        `Lý do nổi bật: ${candidate.whyAcclaimed}`,
        `Tổng hợp Review độc giả: ${candidate.reviewHighlights}`,
        `Nhịp truyện: ${candidate.pacingStructure}`,
        `Nhân vật & xung đột: ${candidate.characterDynamics}`,
        `Thế giới & quy tắc: ${candidate.worldMotifs}`,
        `Văn phong: ${candidate.proseStyle}`,
      ].join("\n\n");

      const data = await apiFetch<{ patterns: ReferencePattern[] }>(
        "/api/admin/factory/corpus",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "distill",
            title: candidate.title,
            authorOrSource: candidate.authorOrSource,
            sourceType: "ai_discovery",
            genre: candidate.genre || discoverGenre,
            rawText,
          }),
        }
      );
      showNotice(
        `Đã chưng cất ${data.patterns.length} Pattern Cards từ "${candidate.title}".`
      );
      await refreshCorpus();
    } catch (error) {
      showNotice(formatApiErrorMessage(error), "error");
    } finally {
      setDistillingTitle(null);
    }
  };

  const handleFileUpload = async (file: File | undefined) => {
    if (!file) return;
    const text = await file.text();
    setIngestSourceType("upload");
    if (!ingestTitle.trim()) {
      setIngestTitle(file.name.replace(/\.[^.]+$/, ""));
    }
    setIngestRawText(text.slice(0, 18_000));
    showNotice(`Đã đọc ${file.name} (${Math.min(text.length, 18_000).toLocaleString("vi-VN")} ký tự).`);
  };

  const handleDistillIngest = async () => {
    if (!ingestTitle.trim()) {
      showNotice("Nhập tên tác phẩm hoặc nguồn tài liệu trước.", "error");
      return;
    }
    setBusy(true);
    try {
      const data = await apiFetch<{ patterns: ReferencePattern[] }>(
        "/api/admin/factory/corpus",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "distill",
            title: ingestTitle.trim(),
            authorOrSource: ingestAuthor.trim(),
            sourceType: ingestSourceType,
            sourceUrl: ingestSourceType === "url" ? ingestUrl.trim() : "",
            genre: ingestGenre,
            rawText: ingestRawText.trim(),
          }),
        }
      );
      showNotice(
        `Đã chưng cất ${data.patterns.length} Pattern Cards và bỏ qua nguyên văn gốc.`
      );
      setIngestTitle("");
      setIngestAuthor("");
      setIngestUrl("");
      setIngestRawText("");
      await refreshCorpus();
      setActiveTab("patterns");
    } catch (error) {
      showNotice(formatApiErrorMessage(error), "error");
    } finally {
      setBusy(false);
    }
  };

  const handleDeletePattern = async (patternId: number) => {
    try {
      await apiFetch("/api/admin/factory/corpus", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "delete_pattern", patternId }),
      });
      setPatterns((prev) => prev.filter((p) => p.id !== patternId));
      showNotice("Đã xóa Pattern Card.");
    } catch (error) {
      showNotice(formatApiErrorMessage(error), "error");
    }
  };

  return (
    <div className="min-h-screen bg-page text-ink">
      <StudioShellHeader dbConnected={dbConnected} />

      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="font-serif text-xl font-semibold text-ink">
              Kho Mẫu Cấu Trúc (Reference Pattern Corpus)
            </h1>
            <p className="mt-1 text-xs text-muted">
              Chưng cất nhịp truyện, hình mẫu nhân vật và review độc giả từ các tác phẩm tiêu biểu thành Pattern Cards (không lưu nguyên văn bản quyền).
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <span className="rounded-md border border-hairline bg-surface px-2.5 py-1 text-muted">
              {works.length} nguồn · {patterns.length} Pattern Cards
            </span>
            <button
              type="button"
              onClick={() => void refreshCorpus()}
              className="inline-flex items-center gap-1.5 rounded-md border border-hairline bg-surface px-3 py-1.5 text-muted hover:text-ink cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Làm mới</span>
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="flex flex-wrap gap-2 border-b border-hairline pb-3 text-xs">
          <button
            type="button"
            onClick={() => setActiveTab("patterns")}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-2 font-medium cursor-pointer ${
              activeTab === "patterns"
                ? "bg-accent text-accent-contrast"
                : "border border-hairline bg-surface text-muted hover:text-ink"
            }`}
          >
            <BookMarked className="h-3.5 w-3.5" />
            <span>Kho Pattern Cards ({patterns.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("discover")}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-2 font-medium cursor-pointer ${
              activeTab === "discover"
                ? "bg-accent text-accent-contrast"
                : "border border-hairline bg-surface text-muted hover:text-ink"
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>Tìm Top truyện & Review (AI)</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("ingest")}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-2 font-medium cursor-pointer ${
              activeTab === "ingest"
                ? "bg-accent text-accent-contrast"
                : "border border-hairline bg-surface text-muted hover:text-ink"
            }`}
          >
            <FileText className="h-3.5 w-3.5" />
            <span>Nạp từ File / Văn bản / URL</span>
          </button>
        </div>

        {/* Tab 1: Pattern Cards */}
        {activeTab === "patterns" && (
          <section className="space-y-4">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Tìm theo tên pattern, mô tả hoặc tác phẩm..."
                  className="w-full rounded-md border border-hairline bg-surface pl-8 pr-3 py-2 text-xs text-ink"
                />
              </div>
              <select
                value={genreFilter}
                onChange={(e) => setGenreFilter(e.target.value)}
                className="rounded-md border border-hairline bg-surface px-2.5 py-2 text-xs text-ink"
              >
                {GENRE_FILTERS.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </select>
              <select
                value={kindFilter}
                onChange={(e) =>
                  setKindFilter(e.target.value as "all" | ReferencePatternKind)
                }
                className="rounded-md border border-hairline bg-surface px-2.5 py-2 text-xs text-ink"
              >
                {KIND_FILTERS.map((k) => (
                  <option key={k.id} value={k.id}>
                    {k.label}
                  </option>
                ))}
              </select>
            </div>

            {filteredPatterns.length === 0 ? (
              <div className="rounded-lg border border-hairline bg-surface/50 p-8 text-center text-xs text-muted">
                Chưa có Pattern Card nào khớp bộ lọc. Hãy chuyển sang tab &ldquo;Tìm Top truyện &amp; Review (AI)&rdquo; để làm giàu kho mẫu.
              </div>
            ) : (
              <div className="grid gap-4 md:grid-cols-2">
                {filteredPatterns.map((p) => (
                  <article
                    key={p.id}
                    className="rounded-lg border border-hairline bg-surface/60 p-4 space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                          <span className="rounded bg-page px-2 py-0.5 font-mono text-muted border border-hairline">
                            {REFERENCE_PATTERN_KIND_LABELS[p.kind]}
                          </span>
                          <span className="rounded bg-page px-2 py-0.5 text-muted border border-hairline">
                            {p.genre}
                          </span>
                        </div>
                        <h3 className="mt-1.5 font-serif text-base font-semibold text-ink">
                          {p.title}
                        </h3>
                        {p.workTitle && (
                          <p className="text-[11px] text-muted">
                            Nguồn: {p.workTitle}
                          </p>
                        )}
                      </div>
                      {p.id > 0 && (
                        <button
                          type="button"
                          onClick={() => void handleDeletePattern(p.id)}
                          title="Xóa Pattern"
                          className="rounded p-1 text-muted hover:bg-page hover:text-red-500 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>

                    <p className="text-xs leading-relaxed text-ink/90">
                      {p.description}
                    </p>

                    {Object.keys(p.structuredPayload).length > 0 && (
                      <pre className="overflow-x-auto rounded border border-hairline bg-page p-2.5 font-mono text-[11px] text-muted">
                        {JSON.stringify(p.structuredPayload, null, 2)}
                      </pre>
                    )}
                  </article>
                ))}
              </div>
            )}
          </section>
        )}

        {/* Tab 2: AI Discovery */}
        {activeTab === "discover" && (
          <section className="space-y-4">
            <div className="rounded-lg border border-hairline bg-surface/60 p-4 space-y-3">
              <p className="text-xs text-muted">
                Dùng LLM API hiện có để tổng hợp top tác phẩm tiêu biểu theo thể loại cùng phân tích review độc giả (nhịp truyện, chiều sâu nhân vật, văn phong), sau đó chưng cất thành Pattern Cards.
              </p>
              <div className="flex flex-wrap items-center gap-3">
                <select
                  value={discoverGenre}
                  onChange={(e) => setDiscoverGenre(e.target.value)}
                  className="rounded-md border border-hairline bg-page px-3 py-2 text-xs text-ink"
                >
                  {GENRE_FILTERS.filter((g) => g !== "Tất cả").map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={discoverFocus}
                  onChange={(e) => setDiscoverFocus(e.target.value)}
                  placeholder="Trọng tâm (VD: nhịp chậm chắc, phản diện có chiều sâu, ít sáo ngữ)..."
                  className="flex-1 min-w-[240px] rounded-md border border-hairline bg-page px-3 py-2 text-xs text-ink"
                />
                <button
                  type="button"
                  disabled={busy || !dbConnected}
                  onClick={() => void handleDiscoverTop()}
                  className="inline-flex items-center gap-1.5 rounded-md bg-accent px-4 py-2 text-xs font-medium text-accent-contrast hover:opacity-90 disabled:opacity-50 cursor-pointer"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>{busy ? "Đang nghiên cứu..." : "Tìm Top truyện & Review"}</span>
                </button>
              </div>
            </div>

            {candidates.length > 0 && (
              <div className="grid gap-4">
                {candidates.map((c) => (
                  <div
                    key={c.title}
                    className="rounded-lg border border-hairline bg-surface/60 p-4 space-y-2 text-xs"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <h3 className="font-serif text-base font-semibold text-ink">
                          {c.title}
                        </h3>
                        <p className="text-muted">
                          {c.authorOrSource} · {c.genre}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={distillingTitle === c.title}
                        onClick={() => void handleDistillCandidate(c)}
                        className="inline-flex items-center gap-1.5 rounded-md bg-accent px-3 py-1.5 text-xs font-medium text-accent-contrast hover:opacity-90 disabled:opacity-50 cursor-pointer"
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                        <span>
                          {distillingTitle === c.title
                            ? "Đang chưng cất..."
                            : "Chưng cất thành Pattern"}
                        </span>
                      </button>
                    </div>
                    <p className="text-ink/90">
                      <strong>Điểm nổi bật:</strong> {c.whyAcclaimed}
                    </p>
                    <p className="text-ink/90">
                      <strong>Review độc giả:</strong> {c.reviewHighlights}
                    </p>
                    <div className="grid gap-2 pt-1 sm:grid-cols-2 text-muted">
                      <p>
                        <strong className="text-ink">Nhịp truyện:</strong>{" "}
                        {c.pacingStructure}
                      </p>
                      <p>
                        <strong className="text-ink">Nhân vật:</strong>{" "}
                        {c.characterDynamics}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {/* Tab 3: Ingest from File / Text / URL */}
        {activeTab === "ingest" && (
          <section className="rounded-lg border border-hairline bg-surface/60 p-4 space-y-4 text-xs">
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="space-y-1">
                <span className="text-muted">Tên tác phẩm / Tài liệu *</span>
                <input
                  type="text"
                  value={ingestTitle}
                  onChange={(e) => setIngestTitle(e.target.value)}
                  placeholder="Ví dụ: Tru Tiên — Phân tích hồi 1"
                  className="w-full rounded-md border border-hairline bg-page px-3 py-2 text-ink"
                />
              </label>
              <label className="space-y-1">
                <span className="text-muted">Tác giả / Nguồn</span>
                <input
                  type="text"
                  value={ingestAuthor}
                  onChange={(e) => setIngestAuthor(e.target.value)}
                  placeholder="Tên tác giả hoặc trang review"
                  className="w-full rounded-md border border-hairline bg-page px-3 py-2 text-ink"
                />
              </label>
              <label className="space-y-1">
                <span className="text-muted">Thể loại</span>
                <select
                  value={ingestGenre}
                  onChange={(e) => setIngestGenre(e.target.value)}
                  className="w-full rounded-md border border-hairline bg-page px-3 py-2 text-ink"
                >
                  {GENRE_FILTERS.filter((g) => g !== "Tất cả").map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex items-center gap-2 rounded-md border border-hairline bg-page px-3 py-2 text-ink cursor-pointer hover:bg-surface">
                <FileText className="h-3.5 w-3.5" />
                <span>Chọn file (.txt / .md)</span>
                <input
                  type="file"
                  accept=".txt,.md,text/plain,text/markdown"
                  className="hidden"
                  onChange={(e) => void handleFileUpload(e.target.files?.[0])}
                />
              </label>
              <div className="flex flex-1 min-w-[240px] items-center gap-2">
                <Globe className="h-4 w-4 shrink-0 text-muted" />
                <input
                  type="url"
                  value={ingestUrl}
                  onChange={(e) => {
                    setIngestUrl(e.target.value);
                    if (e.target.value.trim()) setIngestSourceType("url");
                  }}
                  placeholder="Hoặc dán URL công khai (bài review / tóm tắt mở)..."
                  className="w-full rounded-md border border-hairline bg-page px-3 py-2 text-ink"
                />
              </div>
            </div>

            <label className="block space-y-1">
              <span className="text-muted">
                Nội dung trích đoạn / bài đánh giá để chưng cất (sẽ không lưu nguyên văn sau khi trích xuất Pattern)
              </span>
              <textarea
                rows={7}
                value={ingestRawText}
                onChange={(e) => setIngestRawText(e.target.value)}
                placeholder="Dán bài review, phân tích nhân vật, hoặc trích đoạn mẫu..."
                className="w-full rounded-md border border-hairline bg-page p-3 text-ink"
              />
            </label>

            <div className="flex justify-end">
              <button
                type="button"
                disabled={busy || !dbConnected}
                onClick={() => void handleDistillIngest()}
                className="inline-flex items-center gap-1.5 rounded-md bg-accent px-4 py-2 font-medium text-accent-contrast hover:opacity-90 disabled:opacity-50 cursor-pointer"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>{busy ? "Đang chưng cất..." : "Chưng cất thành Pattern Cards"}</span>
              </button>
            </div>
          </section>
        )}
      </main>
    </div>
  );
}

