import type { ProviderName } from '../synced-lyrics/providers';
import type {
  StudioLyricsResolution,
  StudioQueueEntry,
  StudioRepeatMode,
  StudioTab,
  StudioTrack,
} from './model';
import type { TrackActionEndpoints } from '@/providers/player-view-model';
import type { Accessor } from 'solid-js';

export interface StudioConfig {
  enabled: boolean;
  showLauncher: boolean;
  persistentTransport: boolean;
  cadenceShell: boolean;
}

export interface StudioView {
  isOpen: Accessor<boolean>;
  isEntering: Accessor<boolean>;
  activeTab: Accessor<StudioTab>;
  setActiveTab(tab: StudioTab): void;
  track: Accessor<StudioTrack | null>;
  isPlaying: Accessor<boolean>;
  currentTime: Accessor<number>;
  duration: Accessor<number>;
  volume: Accessor<number>;
  muted: Accessor<boolean>;
  shuffle: Accessor<boolean>;
  repeat: Accessor<StudioRepeatMode>;
  liked: Accessor<boolean>;
  queue: Accessor<StudioQueueEntry[]>;
  previousQueue: Accessor<StudioQueueEntry[]>;
  currentQueueEntry: Accessor<StudioQueueEntry | null>;
  upNext: Accessor<StudioQueueEntry[]>;
  accentRgb: Accessor<string>;

  lyrics: Accessor<StudioLyricsResolution>;
  selectedLyricsProvider: Accessor<ProviderName | null>;
  setLyricsProvider(provider: ProviderName | null): void;
  retryLyrics(): void;

  open(animated?: boolean, tab?: StudioTab): void;
  close(): void;
  togglePlay(): void;
  previous(): void;
  next(): void;
  seekTo(seconds: number): void;
  setVolume(value: number): void;
  toggleMute(): void;
  toggleShuffle(): void;
  cycleRepeat(): void;
  toggleLike(): void;

  playQueueIndex(index: number): void;
  moveQueueItem(fromIndex: number, toIndex: number): boolean;
  removeQueueItem(index: number): StudioQueueEntry | null;
  clearUpNext(): StudioQueueEntry[];
  restoreQueueItems(
    videoIds: string[],
    insertAtIndex?: number,
  ): Promise<boolean>;
  getTrackEndpoints(videoId: string, queueIndex?: number): TrackActionEndpoints;
  navigateEndpoint(endpoint: unknown): boolean;
}
