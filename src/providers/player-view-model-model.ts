import type { SongInfo } from '@/providers/song-info';
import type { QueueItem } from '@/types/datahost-get-state';
import type { GetPlayerResponse } from '@/types/get-player-response';
import type { VideoDetails } from '@/types/video-details';

export type RepeatMode = 'NONE' | 'ALL' | 'ONE';

export interface PlayerTrack {
  videoId: string;
  title: string;
  artist: string;
  album: string | null;
  year: number | null;
  artwork: string | null;
  durationSeconds: number;
  views: number | null;
  uploadDate: string | null;
  sourceUrl: string | null;
  mediaType: string | null;
  tags: string[];
  alternativeTitle?: string;
}

export interface PlayerQueueEntry {
  index: number;
  videoId: string;
  title: string;
  artist: string;
  duration: string;
  thumbnail: string | null;
  selected: boolean;
}

export interface TrackReconciliationInput {
  videoData?: Partial<VideoDetails> | null;
  playerResponse?: GetPlayerResponse | null;
  songInfo?: Partial<SongInfo> | null;
  selectedQueueItem?: PlayerQueueEntry | null;
  videoDuration?: number | null;
  apiDuration?: number | null;
  previous?: PlayerTrack | null;
}

type TextRuns = { runs?: Array<{ text?: string }>; simpleText?: string };

function readText(value: TextRuns | undefined): string {
  if (!value) return '';
  if (value.runs?.length) {
    return value.runs.map((run) => run.text ?? '').join('');
  }
  return value.simpleText ?? '';
}

function getYear(uploadDate: string | null | undefined): number | null {
  if (!uploadDate) return null;
  const date = new Date(uploadDate);
  return Number.isNaN(date.getTime()) ? null : date.getUTCFullYear();
}

export function normalizeMediaType(
  value: string | null | undefined,
): string | null {
  if (!value) return null;
  switch (value) {
    case 'MUSIC_VIDEO_TYPE_ATV':
    case 'AUDIO':
      return 'AUDIO';
    case 'MUSIC_VIDEO_TYPE_OMV':
    case 'ORIGINAL_MUSIC_VIDEO':
      return 'ORIGINAL_MUSIC_VIDEO';
    case 'MUSIC_VIDEO_TYPE_UGC':
    case 'USER_GENERATED_CONTENT':
      return 'USER_GENERATED_CONTENT';
    case 'MUSIC_VIDEO_TYPE_PODCAST_EPISODE':
    case 'PODCAST_EPISODE':
      return 'PODCAST_EPISODE';
    case 'OTHER_VIDEO':
      return 'OTHER_VIDEO';
    default:
      return value;
  }
}

export function parseDurationText(value: string | null | undefined): number {
  if (!value) return 0;
  const parts = value
    .trim()
    .split(':')
    .map((part) => Number(part));
  if (parts.length < 2 || parts.length > 3) return 0;
  if (parts.some((part) => !Number.isFinite(part) || part < 0)) return 0;

  if (parts.length === 3) {
    const hours = parts[0] * 3600;
    const minutes = parts[1] * 60;
    return hours + minutes + parts[2];
  }
  const minutes = parts[0] * 60;
  return minutes + parts[1];
}

function positiveFinite(value: number | null | undefined): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return null;
  }
  return value;
}

function cleanAuthor(value: string | null | undefined): string {
  if (!value) return '';
  return value.replace(/\s*-\s*Topic$/i, '').trim();
}

export function parseQueueItems(
  items: QueueItem[] | undefined,
): PlayerQueueEntry[] {
  if (!Array.isArray(items)) return [];

  const entries: PlayerQueueEntry[] = [];

  for (const [index, item] of items.entries()) {
    const renderer =
      item.playlistPanelVideoRenderer ??
      item.playlistPanelVideoWrapperRenderer?.primaryRenderer
        ?.playlistPanelVideoRenderer;

    if (!renderer?.videoId) continue;

    const thumbnail = renderer.thumbnail?.thumbnails?.at(-1)?.url ?? null;

    entries.push({
      index,
      videoId: renderer.videoId,
      title: readText(renderer.title) || 'Untitled',
      artist: readText(renderer.shortBylineText) || 'Unknown artist',
      duration: readText(renderer.lengthText) || '0:00',
      thumbnail,
      selected: renderer.selected === true,
    });
  }

  return entries;
}

/**
 * Reconciles track metadata across YouTube Music's live player API, player
 * response, SongInfo IPC, queue selection, and `<video>` element.
 *
 * Only sources whose `videoId` matches the authoritative playing `videoId`
 * contribute fields, preventing stale cross-track contamination during queue
 * jumps and auto-playlist reorders.
 */
export function reconcileTrack(
  input: TrackReconciliationInput,
): PlayerTrack | null {
  const videoDataId = input.videoData?.video_id || null;
  const details = input.playerResponse?.videoDetails ?? null;
  const responseId = details?.videoId || null;
  const queueId = input.selectedQueueItem?.videoId || null;
  const songInfoId = input.songInfo?.videoId || null;

  // Authoritative videoId priority:
  // 1. Live player getVideoData() — reflects the active media pipeline.
  // 2. Selected queue item — updates immediately on queue jumps before API settles.
  // 3. PlayerResponse videoDetails — populated after watch payload resolves.
  // 4. SongInfo IPC — arrives asynchronously from main process.
  const videoId = videoDataId || queueId || responseId || songInfoId;
  if (!videoId) return null;

  const matchedVideoData =
    videoDataId === videoId ? (input.videoData ?? null) : null;
  const matchedResponse =
    responseId === videoId ? (input.playerResponse ?? null) : null;
  const matchedDetails = matchedResponse?.videoDetails ?? null;
  const matchedMicroformat =
    matchedResponse?.microformat?.microformatDataRenderer ?? null;
  const matchedSongInfo =
    songInfoId === videoId ? (input.songInfo ?? null) : null;
  const matchedQueue =
    queueId === videoId ? (input.selectedQueueItem ?? null) : null;
  const matchedPrevious =
    input.previous?.videoId === videoId ? input.previous : null;

  const title =
    matchedSongInfo?.title ||
    matchedQueue?.title ||
    matchedVideoData?.title ||
    matchedDetails?.title ||
    matchedPrevious?.title ||
    'Untitled';

  const artist =
    matchedSongInfo?.artist ||
    matchedQueue?.artist ||
    cleanAuthor(matchedVideoData?.author) ||
    cleanAuthor(matchedDetails?.author) ||
    matchedPrevious?.artist ||
    'Unknown artist';

  // When YouTube Music's queue selection disagrees with the live playing
  // videoId (e.g. after an auto-playlist reorder), song-info-front.ts can stamp
  // the stale watchNextResponse album onto the new videoId. Prefer videoDetails
  // in that case rather than carrying over the wrong album.
  const queueSelectionAgrees = !queueId || queueId === videoId;
  const album =
    (queueSelectionAgrees ? matchedSongInfo?.album : null) ||
    matchedDetails?.album ||
    matchedPrevious?.album ||
    null;

  const uploadDate =
    matchedSongInfo?.uploadDate ||
    matchedMicroformat?.uploadDate ||
    matchedPrevious?.uploadDate ||
    null;

  const responseArtwork =
    matchedDetails?.thumbnail?.thumbnails?.at(-1)?.url ?? null;

  const artwork =
    matchedSongInfo?.imageSrc ||
    responseArtwork ||
    matchedQueue?.thumbnail ||
    matchedPrevious?.artwork ||
    `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

  // Authoritative duration:
  // Prefer metadata strictly keyed to the resolved videoId so a live <video>
  // element still holding the previous track's stream during a track switch
  // cannot overwrite the new song's duration. Only accept live video/API
  // duration when metadata is absent or agrees within 5 seconds.
  const metadataDuration =
    positiveFinite(matchedSongInfo?.songDuration) ??
    positiveFinite(Number(matchedDetails?.lengthSeconds)) ??
    positiveFinite(parseDurationText(matchedQueue?.duration)) ??
    positiveFinite(matchedPrevious?.durationSeconds);

  const liveMatches = !videoDataId || videoDataId === videoId;
  const liveDuration = liveMatches
    ? (positiveFinite(input.apiDuration) ?? positiveFinite(input.videoDuration))
    : null;

  const durationSeconds =
    metadataDuration !== null
      ? liveDuration !== null && Math.abs(liveDuration - metadataDuration) <= 5
        ? liveDuration
        : metadataDuration
      : (liveDuration ?? 0);

  const responseViews =
    matchedDetails?.viewCount &&
    Number.isFinite(Number(matchedDetails.viewCount))
      ? Number(matchedDetails.viewCount)
      : null;

  const views =
    typeof matchedSongInfo?.views === 'number' &&
    Number.isFinite(matchedSongInfo.views) &&
    matchedSongInfo.views > 0
      ? matchedSongInfo.views
      : (responseViews ?? matchedPrevious?.views ?? null);

  const sourceUrl =
    matchedSongInfo?.url ||
    matchedMicroformat?.urlCanonical?.split('&')[0] ||
    matchedPrevious?.sourceUrl ||
    null;

  const mediaType =
    normalizeMediaType(matchedSongInfo?.mediaType) ||
    normalizeMediaType(matchedDetails?.musicVideoType) ||
    matchedPrevious?.mediaType ||
    null;

  const tags =
    Array.isArray(matchedSongInfo?.tags) && matchedSongInfo.tags.length > 0
      ? matchedSongInfo.tags
      : Array.isArray(matchedMicroformat?.tags) &&
          matchedMicroformat.tags.length > 0
        ? matchedMicroformat.tags
        : (matchedPrevious?.tags ?? []);

  const alternativeTitle =
    matchedSongInfo?.alternativeTitle ||
    matchedPrevious?.alternativeTitle ||
    undefined;

  return {
    videoId,
    title,
    artist,
    album,
    year: getYear(uploadDate),
    artwork,
    durationSeconds,
    views,
    uploadDate,
    sourceUrl,
    mediaType,
    tags,
    alternativeTitle,
  };
}

export function trackToSearchSongInfo(track: PlayerTrack): SongInfo {
  return {
    videoId: track.videoId,
    title: track.title,
    alternativeTitle: track.alternativeTitle ?? '',
    artist: track.artist,
    album: track.album,
    views: track.views ?? 0,
    uploadDate: track.uploadDate ?? undefined,
    imageSrc: track.artwork,
    songDuration: track.durationSeconds,
    url: track.sourceUrl ?? undefined,
    mediaType: (track.mediaType ?? 'AUDIO') as SongInfo['mediaType'],
    tags: track.tags,
  };
}

export function getPreviousEntries(
  queue: PlayerQueueEntry[],
  currentVideoId?: string | null,
): PlayerQueueEntry[] {
  const activeIndex = resolveCurrentQueueIndex(queue, currentVideoId);
  return activeIndex > 0 ? queue.slice(0, activeIndex) : [];
}

export function getCurrentQueueEntry(
  queue: PlayerQueueEntry[],
  currentVideoId?: string | null,
): PlayerQueueEntry | null {
  const activeIndex = resolveCurrentQueueIndex(queue, currentVideoId);
  return activeIndex >= 0 ? queue[activeIndex] : null;
}

export function resolveCurrentQueueIndex(
  queue: PlayerQueueEntry[],
  currentVideoId?: string | null,
): number {
  const selectedIndex = queue.findIndex((item) => item.selected);
  if (
    currentVideoId &&
    (selectedIndex < 0 || queue[selectedIndex]?.videoId !== currentVideoId)
  ) {
    const matchedIndex = queue.findIndex(
      (item) => item.videoId === currentVideoId,
    );
    if (matchedIndex >= 0) return matchedIndex;
  }
  return selectedIndex;
}

export function getUpNextEntries(
  queue: PlayerQueueEntry[],
  currentVideoId?: string | null,
): PlayerQueueEntry[] {
  const activeIndex = resolveCurrentQueueIndex(queue, currentVideoId);
  return queue.slice(activeIndex >= 0 ? activeIndex + 1 : 0);
}
