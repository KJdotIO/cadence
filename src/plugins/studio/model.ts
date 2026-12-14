import type { SongInfo } from '@/providers/song-info';
import type { QueueItem } from '@/types/datahost-get-state';
import type { MusicPlayer } from '@/types/music-player';

export type StudioRepeatMode = 'NONE' | 'ALL' | 'ONE';

export interface StudioTrack {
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
}

export interface StudioQueueEntry {
  index: number;
  videoId: string;
  title: string;
  artist: string;
  duration: string;
  thumbnail: string | null;
  selected: boolean;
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

export function formatTime(seconds: number | null | undefined): string {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds)) return '0:00';

  const total = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const remainder = total % 60;

  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(remainder).padStart(2, '0')}`;
  }

  return `${minutes}:${String(remainder).padStart(2, '0')}`;
}

export function formatCount(count: number | null | undefined): string | null {
  if (typeof count !== 'number' || !Number.isFinite(count)) return null;
  return new Intl.NumberFormat('en', {
    notation: 'compact',
    maximumFractionDigits: 1,
  }).format(count);
}

export function formatDate(value: string | null | undefined): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat('en', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(date);
}

export function mediaTypeLabel(
  value: string | null | undefined,
): string | null {
  switch (value) {
    case 'AUDIO':
      return 'Audio';
    case 'ORIGINAL_MUSIC_VIDEO':
      return 'Music video';
    case 'USER_GENERATED_CONTENT':
      return 'Video';
    case 'PODCAST_EPISODE':
      return 'Podcast episode';
    case 'OTHER_VIDEO':
      return 'Video';
    default:
      return null;
  }
}

export function parseQueueItems(
  items: QueueItem[] | undefined,
): StudioQueueEntry[] {
  if (!Array.isArray(items)) return [];

  const entries: StudioQueueEntry[] = [];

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

export function trackFromSongInfo(info: SongInfo): StudioTrack {
  const uploadDate = info.uploadDate || null;

  return {
    videoId: info.videoId,
    title: info.title || 'Untitled',
    artist: info.artist || 'Unknown artist',
    album: info.album || null,
    year: getYear(uploadDate),
    artwork: info.imageSrc || null,
    durationSeconds: Number(info.songDuration) || 0,
    views:
      typeof info.views === 'number' && Number.isFinite(info.views)
        ? info.views
        : null,
    uploadDate,
    sourceUrl: info.url || null,
    mediaType: info.mediaType || null,
    tags: Array.isArray(info.tags) ? info.tags : [],
  };
}

export function trackFromPlayerApi(api: MusicPlayer): StudioTrack | null {
  const videoData = api.getVideoData();
  const playerResponse = api.getPlayerResponse();
  const details = playerResponse?.videoDetails;
  const videoId = videoData?.video_id || details?.videoId;

  if (!videoId) return null;

  const microformat = playerResponse?.microformat?.microformatDataRenderer;
  const uploadDate = microformat?.uploadDate || null;
  const thumbnails = details?.thumbnail?.thumbnails ?? [];
  const artwork =
    thumbnails.at(-1)?.url ?? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

  return {
    videoId,
    title: videoData?.title || details?.title || 'Untitled',
    artist: videoData?.author || details?.author || 'Unknown artist',
    album: details?.album || null,
    year: getYear(uploadDate),
    artwork,
    durationSeconds: Number(details?.lengthSeconds) || 0,
    views:
      details?.viewCount && Number.isFinite(Number(details.viewCount))
        ? Number(details.viewCount)
        : null,
    uploadDate,
    sourceUrl: microformat?.urlCanonical?.split('&')[0] ?? null,
    mediaType: details?.musicVideoType || null,
    tags: Array.isArray(microformat?.tags) ? microformat.tags : [],
  };
}
