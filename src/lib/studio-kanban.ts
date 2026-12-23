import type { Chapter, ChapterBlueprint, FactoryJob } from "../types/novel.ts";

export type ChapterKanbanColumnId =
  | "planned"
  | "in_progress"
  | "qa_review"
  | "published_or_scheduled";

export interface ChapterKanbanCard {
  id: string;
  chapterNumber: number;
  title: string;
  column: ChapterKanbanColumnId;
  badge: string;
  writingMode?: ChapterBlueprint["writingMode"];
  jobId?: number;
  jobStatus?: FactoryJob["status"];
  jobStage?: FactoryJob["stage"];
  qaScore?: number | null;
  publishAt?: string | null;
  isScheduled?: boolean;
  href?: string;
}

export interface ChapterKanbanColumn {
  id: ChapterKanbanColumnId;
  label: string;
  cards: ChapterKanbanCard[];
}

export function buildChapterKanbanColumns(input: {
  novelSlug: string;
  chapters: Array<Pick<Chapter, "number" | "title" | "isPublished" | "publishAt">>;
  blueprints: Array<
    Pick<ChapterBlueprint, "chapterNumber" | "workingTitle" | "status" | "writingMode">
  >;
  jobs: Array<
    Pick<FactoryJob, "id" | "targetChapter" | "status" | "stage" | "qaScore" | "scheduledPublishAt">
  >;
  now?: Date;
}): ChapterKanbanColumn[] {
  const nowMs = (input.now ?? new Date()).getTime();
  const slugEnc = encodeURIComponent(input.novelSlug);

  const blueprintByCh = new Map(input.blueprints.map((bp) => [bp.chapterNumber, bp]));
  const chapterNums = new Set<number>();

  const planned: ChapterKanbanCard[] = [];
  const inProgress: ChapterKanbanCard[] = [];
  const qaReview: ChapterKanbanCard[] = [];
  const publishedOrScheduled: ChapterKanbanCard[] = [];

  for (const ch of input.chapters) {
    chapterNums.add(ch.number);
    const publishMs = ch.publishAt ? Date.parse(ch.publishAt) : NaN;
    const isScheduled =
      (Number.isFinite(publishMs) && publishMs > nowMs) || ch.isPublished === false;
    const bp = blueprintByCh.get(ch.number);
    publishedOrScheduled.push({
      id: `ch-${ch.number}`,
      chapterNumber: ch.number,
      title: ch.title || bp?.workingTitle || `Chương ${ch.number}`,
      column: "published_or_scheduled",
      badge: isScheduled ? "Đã hẹn" : "Đã đăng",
      writingMode: bp?.writingMode,
      publishAt: ch.publishAt ?? null,
      isScheduled,
      href: `/truyen/${slugEnc}/${ch.number}`,
    });
  }

  // Latest job per chapter (ignoring completed jobs whose chapter already exists).
  const latestJobByCh = new Map<number, (typeof input.jobs)[number]>();
  for (const job of input.jobs) {
    if (job.status === "completed" && chapterNums.has(job.targetChapter)) {
      continue;
    }
    const existing = latestJobByCh.get(job.targetChapter);
    if (!existing || job.id > existing.id) {
      latestJobByCh.set(job.targetChapter, job);
    }
  }

  for (const job of latestJobByCh.values()) {
    const bp = blueprintByCh.get(job.targetChapter);
    const title = bp?.workingTitle || `Chương ${job.targetChapter}`;

    if (job.status === "qa_review") {
      qaReview.push({
        id: `job-${job.id}`,
        chapterNumber: job.targetChapter,
        title,
        column: "qa_review",
        badge:
          job.qaScore !== null && job.qaScore !== undefined
            ? `QA ${job.qaScore}/100`
            : "Chờ duyệt QA",
        writingMode: bp?.writingMode,
        jobId: job.id,
        jobStatus: job.status,
        jobStage: job.stage,
        qaScore: job.qaScore,
        publishAt: job.scheduledPublishAt,
        href: `/admin/studio/${slugEnc}/workbench/${job.id}`,
      });
    } else if (job.status === "completed") {
      if (!chapterNums.has(job.targetChapter)) {
        publishedOrScheduled.push({
          id: `job-${job.id}`,
          chapterNumber: job.targetChapter,
          title,
          column: "published_or_scheduled",
          badge: "Hoàn thành",
          writingMode: bp?.writingMode,
          jobId: job.id,
          jobStatus: job.status,
          publishAt: job.scheduledPublishAt,
        });
      }
    } else {
      const badge =
        job.status === "running"
          ? "Đang chạy"
          : job.status === "failed"
            ? "Lỗi"
            : "Đang chờ";
      inProgress.push({
        id: `job-${job.id}`,
        chapterNumber: job.targetChapter,
        title,
        column: "in_progress",
        badge,
        writingMode: bp?.writingMode,
        jobId: job.id,
        jobStatus: job.status,
        jobStage: job.stage,
        publishAt: job.scheduledPublishAt,
        href: `/admin/studio/${slugEnc}/queue?status=${job.status}`,
      });
    }
  }

  for (const bp of input.blueprints) {
    if (chapterNums.has(bp.chapterNumber)) continue;
    if (latestJobByCh.has(bp.chapterNumber)) continue;
    planned.push({
      id: `bp-${bp.chapterNumber}`,
      chapterNumber: bp.chapterNumber,
      title: bp.workingTitle || `Chương ${bp.chapterNumber}`,
      column: "planned",
      badge: bp.writingMode === "scene-by-scene" ? "Từng cảnh" : "Kế hoạch",
      writingMode: bp.writingMode,
    });
  }

  planned.sort((a, b) => a.chapterNumber - b.chapterNumber);
  inProgress.sort((a, b) => a.chapterNumber - b.chapterNumber);
  qaReview.sort((a, b) => a.chapterNumber - b.chapterNumber);
  publishedOrScheduled.sort((a, b) => b.chapterNumber - a.chapterNumber);

  return [
    { id: "planned", label: "Kế hoạch Beat", cards: planned },
    { id: "in_progress", label: "Đang viết / Lỗi", cards: inProgress },
    { id: "qa_review", label: "Chờ duyệt QA", cards: qaReview },
    {
      id: "published_or_scheduled",
      label: "Đã hẹn / Đã đăng",
      cards: publishedOrScheduled,
    },
  ];
}

