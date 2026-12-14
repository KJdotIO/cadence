import type { StudioQueueEntry, StudioRepeatMode, StudioTrack } from './model';
import type { Accessor } from 'solid-js';

export interface StudioConfig {
  enabled: boolean;
  showLauncher: boolean;
}

export interface StudioView {
  isOpen: Accessor<boolean>;
  isEntering: Accessor<boolean>;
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
}
