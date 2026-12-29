import type { MangaEpisode } from "../types/manga.ts";

export function isMangaEpisodeVisible(
  episode: Pick<MangaEpisode, "status" | "publishAt">,
  now: Date = new Date()
): boolean {
  if (episode.status !== "published") return false;
  if (episode.publishAt) {
    const publishMs = Date.parse(episode.publishAt);
    if (Number.isFinite(publishMs) && publishMs > now.getTime()) {
      return false;
    }
  }
  return true;
}

export function getVisibleMangaEpisodes<
  T extends Pick<MangaEpisode, "status" | "publishAt">,
>(episodes: T[], now: Date = new Date()): T[] {
  return episodes.filter((ep) => isMangaEpisodeVisible(ep, now));
}

