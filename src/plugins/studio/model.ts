import {
  getCurrentQueueEntry,
  getPreviousEntries,
  getUpNextEntries,
  normalizeMediaType,
  parseDurationText,
  parseQueueItems,
  reconcileTrack,
  resolveCurrentQueueIndex,
  trackToSearchSongInfo,
  type PlayerQueueEntry,
  type PlayerTrack,
  type RepeatMode,
} from '@/providers/player-view-model-model';

import {
  ProviderNames,
  type ProviderName,
  type ProviderState,
} from '../synced-lyrics/providers';

import type { LineLyrics } from '../synced-lyrics/types';
import type { SongInfo } from '@/providers/song-info';
import type { MusicPlayer } from '@/types/music-player';

export type StudioRepeatMode = RepeatMode;
export type StudioTrack = PlayerTrack;
export type StudioQueueEntry = PlayerQueueEntry;
export type StudioTab = 'queue' | 'lyrics' | 'details';

export {
  getCurrentQueueEntry,
  getPreviousEntries,
  getUpNextEntries,
  normalizeMediaType,
  parseDurationText,
  parseQueueItems,
  reconcileTrack,
  resolveCurrentQueueIndex,
  trackToSearchSongInfo,
};

export interface StudioLyricLine {
  timeInMs: number;
  duration: number;
  text: string;
}

export type StudioLyricsResolution =
  | {
      kind: 'loading';
      provider: ProviderName | null;
      availableProviders: ProviderName[];
    }
  | {
      kind: 'synced';
      provider: ProviderName;
      lines: StudioLyricLine[];
      availableProviders: ProviderName[];
    }
  | {
      kind: 'plain';
      provider: ProviderName;
      lines: string[];
      availableProviders: ProviderName[];
    }
  | {
      kind: 'error';
      provider: ProviderName | null;
      message: string;
      availableProviders: ProviderName[];
    }
  | {
      kind: 'empty';
      provider: ProviderName | null;
      availableProviders: ProviderName[];
    };

const pluralRules = new Intl.PluralRules('en');

export function formatSongCount(count: number): string {
  const safe = Math.max(0, Math.floor(count));
  return `${safe} ${pluralRules.select(safe) === 'one' ? 'song' : 'songs'}`;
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

/**
 * Build a clean canonical track link with no playlist (`list=`), queue
 * (`index=`), or tracking (`si=`, `feature=`) parameters.
 */
export function buildCleanShareUrl(
  videoIdOrUrl: string | null | undefined,
): string | null {
  const raw = videoIdOrUrl?.trim();
  if (!raw) return null;

  let videoId = raw;
  if (/^https?:\/\//i.test(raw)) {
    try {
      const parsed = new URL(raw);
      const fromQuery = parsed.searchParams.get('v');
      if (fromQuery) {
        videoId = fromQuery;
      } else if (parsed.hostname.endsWith('youtu.be')) {
        videoId = parsed.pathname.replace(/^\//, '').split('/')[0] ?? '';
      }
    } catch {
      return null;
    }
  }

  const cleanId = videoId.replace(/[^A-Za-z0-9_-]/g, '');
  if (!cleanId) return null;
  return `https://music.youtube.com/watch?v=${cleanId}`;
}

export function mediaTypeLabel(
  value: string | null | undefined,
): string | null {
  switch (normalizeMediaType(value)) {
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

export function trackFromSongInfo(info: SongInfo): StudioTrack {
  return reconcileTrack({ songInfo: info })!;
}

export function trackFromPlayerApi(api: MusicPlayer): StudioTrack | null {
  return reconcileTrack({
    videoData: api.getVideoData?.() ?? null,
    playerResponse: api.getPlayerResponse?.() ?? null,
    apiDuration: api.getDuration?.() ?? null,
  });
}

export function normalizeSyncedLines(
  lines: LineLyrics[] | undefined,
): StudioLyricLine[] {
  if (!Array.isArray(lines)) return [];

  return lines
    .map((line) => ({
      timeInMs: Number.isFinite(line.timeInMs) ? Math.max(0, line.timeInMs) : 0,
      duration: Number.isFinite(line.duration) ? Math.max(0, line.duration) : 0,
      text: (line.text ?? '').trim(),
    }))
    .filter((line) => line.text.length > 0);
}

export function normalizePlainLyrics(lyrics: string | undefined): string[] {
  if (!lyrics) return [];
  return lyrics
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

export function findActiveLyricIndex(
  lines: StudioLyricLine[],
  currentTimeMs: number,
): number {
  if (lines.length === 0 || !Number.isFinite(currentTimeMs)) return -1;
  if (currentTimeMs < lines[0].timeInMs) return -1;

  let low = 0;
  let high = lines.length - 1;
  let active = -1;

  while (low <= high) {
    const mid = (low + high) >>> 1;
    if (lines[mid].timeInMs <= currentTimeMs) {
      active = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  return active;
}

export function providerDisplayName(provider: ProviderName): string {
  switch (provider) {
    case ProviderNames.YTMusic:
      return 'YouTube Music';
    case ProviderNames.LRCLib:
      return 'LRCLIB';
    case ProviderNames.LyricsGenius:
      return 'Genius';
    default:
      return provider;
  }
}

export function resolveLyricsView(
  states: Record<ProviderName, ProviderState>,
  providerOrder: readonly ProviderName[],
  selectedProvider: ProviderName | null,
): StudioLyricsResolution {
  const availableProviders = providerOrder.filter((name) => {
    const entry = states[name];
    if (!entry || entry.state !== 'done' || !entry.data) return false;
    return (
      normalizeSyncedLines(entry.data.lines).length > 0 ||
      normalizePlainLyrics(entry.data.lyrics).length > 0
    );
  });

  const inspectProvider = (
    name: ProviderName,
  ): StudioLyricsResolution | null => {
    const entry = states[name];
    if (!entry) return null;
    if (entry.state === 'fetching') {
      return { kind: 'loading', provider: name, availableProviders };
    }
    if (entry.state === 'error') {
      return {
        kind: 'error',
        provider: name,
        message: entry.error?.message || 'Could not load lyrics.',
        availableProviders,
      };
    }
    const synced = normalizeSyncedLines(entry.data?.lines);
    if (synced.length > 0) {
      return {
        kind: 'synced',
        provider: name,
        lines: synced,
        availableProviders,
      };
    }
    const plain = normalizePlainLyrics(entry.data?.lyrics);
    if (plain.length > 0) {
      return {
        kind: 'plain',
        provider: name,
        lines: plain,
        availableProviders,
      };
    }
    return null;
  };

  if (selectedProvider && providerOrder.includes(selectedProvider)) {
    const picked = inspectProvider(selectedProvider);
    if (picked) return picked;
    return { kind: 'empty', provider: selectedProvider, availableProviders };
  }

  // Auto mode: prefer any ready synced provider first.
  for (const name of providerOrder) {
    const entry = states[name];
    if (entry?.state === 'done') {
      const synced = normalizeSyncedLines(entry.data?.lines);
      if (synced.length > 0) {
        return {
          kind: 'synced',
          provider: name,
          lines: synced,
          availableProviders,
        };
      }
    }
  }

  // If any provider is still fetching and we haven't found synced lyrics yet,
  // wait for synced providers before settling on plain lyrics or empty.
  const stillFetching = providerOrder.some(
    (name) => states[name]?.state === 'fetching',
  );
  if (stillFetching) {
    // If a plain provider is already ready while synced ones are still loading,
    // wait only if a synced-capable provider (YTMusic/LRCLib) is still fetching.
    const syncedCapableFetching = providerOrder.some(
      (name) =>
        (name === ProviderNames.YTMusic || name === ProviderNames.LRCLib) &&
        states[name]?.state === 'fetching',
    );
    if (syncedCapableFetching) {
      return { kind: 'loading', provider: null, availableProviders };
    }
  }

  // Fallback to plain lyrics once synced-capable providers have settled.
  for (const name of providerOrder) {
    const entry = states[name];
    if (entry?.state === 'done') {
      const plain = normalizePlainLyrics(entry.data?.lyrics);
      if (plain.length > 0) {
        return {
          kind: 'plain',
          provider: name,
          lines: plain,
          availableProviders,
        };
      }
    }
  }

  if (stillFetching) {
    return { kind: 'loading', provider: null, availableProviders };
  }

  const errored = providerOrder.find((name) => states[name]?.state === 'error');
  const allErrored = providerOrder.every(
    (name) => states[name]?.state === 'error',
  );
  if (errored && allErrored) {
    return {
      kind: 'error',
      provider: errored,
      message:
        states[errored]?.error?.message || 'Could not reach lyrics providers.',
      availableProviders,
    };
  }

  return { kind: 'empty', provider: null, availableProviders };
}

export function computeQueueMove(
  upNext: StudioQueueEntry[],
  fromOriginalIndex: number,
  direction: 'up' | 'down',
): { fromIndex: number; toIndex: number } | null {
  const position = upNext.findIndex(
    (entry) => entry.index === fromOriginalIndex,
  );
  if (position < 0) return null;

  const targetPosition = direction === 'up' ? position - 1 : position + 1;
  if (targetPosition < 0 || targetPosition >= upNext.length) return null;

  return {
    fromIndex: upNext[position].index,
    toIndex: upNext[targetPosition].index,
  };
}
