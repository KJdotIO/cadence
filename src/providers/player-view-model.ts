import Color from 'color';
import { FastAverageColor } from 'fast-average-color';
import { createSignal, type Accessor } from 'solid-js';

import { LikeType, type GetState } from '@/types/datahost-get-state';

import {
  getCurrentQueueEntry,
  getPreviousEntries,
  getUpNextEntries,
  parseQueueItems,
  reconcileTrack,
  type PlayerQueueEntry,
  type PlayerTrack,
  type RepeatMode,
} from './player-view-model-model';
import { getSongInfo } from './song-info-front';

import type { SongInfo } from './song-info';
import type { MusicPlayer } from '@/types/music-player';
import type { MusicPlayerAppElement } from '@/types/music-player-app-element';
import type { QueueElement } from '@/types/queue';

type PlayerBarElement = HTMLElement & {
  queue?: { shuffle?: () => void };
  onRepeatButtonClick?: () => void;
  getState?: () => GetState;
};

export interface TrackActionEndpoints {
  startMix: Record<string, unknown> | null;
  album: Record<string, unknown> | null;
  artist: Record<string, unknown> | null;
  saveToPlaylist: Record<string, unknown> | null;
}

export interface PlayerViewModel {
  track: Accessor<PlayerTrack | null>;
  isPlaying: Accessor<boolean>;
  currentTime: Accessor<number>;
  duration: Accessor<number>;
  volume: Accessor<number>;
  muted: Accessor<boolean>;
  shuffle: Accessor<boolean>;
  repeat: Accessor<RepeatMode>;
  liked: Accessor<boolean>;
  queue: Accessor<PlayerQueueEntry[]>;
  previousQueue: Accessor<PlayerQueueEntry[]>;
  currentQueueEntry: Accessor<PlayerQueueEntry | null>;
  upNext: Accessor<PlayerQueueEntry[]>;
  accentRgb: Accessor<string>;

  setApi(api: MusicPlayer): void;
  refresh(): void;
  setHighFrequency(consumerId: string, active: boolean): void;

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
  removeQueueItem(index: number): PlayerQueueEntry | null;
  clearUpNext(): PlayerQueueEntry[];
  restoreQueueItems(
    videoIds: string[],
    insertAtIndex?: number,
  ): Promise<boolean>;
  getTrackEndpoints(videoId: string, queueIndex?: number): TrackActionEndpoints;
  navigateEndpoint(endpoint: unknown): boolean;

  retain(): () => void;
}

const DEFAULT_ACCENT = '255 59 92';

let singletonInstance: PlayerViewModel | null = null;

function createPlayerViewModel(): PlayerViewModel {
  const [track, setTrack] = createSignal<PlayerTrack | null>(null);
  const [isPlaying, setIsPlaying] = createSignal(false);
  const [currentTime, setCurrentTime] = createSignal(0);
  const [volume, setVolume] = createSignal(100);
  const [muted, setMuted] = createSignal(false);
  const [shuffle, setShuffle] = createSignal(false);
  const [repeat, setRepeat] = createSignal<RepeatMode>('NONE');
  const [liked, setLiked] = createSignal(false);
  const [queue, setQueue] = createSignal<PlayerQueueEntry[]>([]);
  const [accentRgb, setAccentRgb] = createSignal(DEFAULT_ACCENT);

  let api: MusicPlayer | null = null;
  let latestSongInfo: Partial<SongInfo> | null = null;
  let lastRawQueueItems: unknown = null;
  let queueSignature = '';
  let accentRequest = 0;
  let lastArtworkForAccent: string | null = null;
  const accentCache = new Map<string, string>();
  let pendingTrackSwitchId: string | null = null;
  let pendingTrackSwitchAt = 0;
  let staleTimeBeforeSwitch = 0;
  let reduxSyncFrame: number | null = null;

  let refCount = 0;
  let attached = false;
  const highFreqConsumers = new Set<string>();
  let fastTimer: ReturnType<typeof setInterval> | null = null;
  let slowTimer: ReturnType<typeof setInterval> | null = null;

  let observedVideo: HTMLVideoElement | null = null;
  let barObserver: MutationObserver | null = null;
  let likeObserver: MutationObserver | null = null;
  let queueUnsubscribe: (() => void) | null = null;
  let observedBar: PlayerBarElement | null = null;
  let observedLike: HTMLElement | null = null;
  let observedQueueEl: QueueElement | null = null;

  const fastAverageColor = new FastAverageColor();

  const getVideo = (): HTMLVideoElement | null => {
    if (observedVideo?.isConnected) return observedVideo;
    return document.querySelector<HTMLVideoElement>('video');
  };

  const getPlayerBar = (): PlayerBarElement | null => {
    if (observedBar?.isConnected) return observedBar;
    return document.querySelector<PlayerBarElement>('ytmusic-player-bar');
  };

  const getLikeEl = (): HTMLElement | null => {
    if (observedLike?.isConnected) return observedLike;
    return document.querySelector<HTMLElement>('#like-button-renderer');
  };

  const getQueueEl = (): QueueElement | null => {
    if (observedQueueEl?.isConnected) return observedQueueEl;
    return document.querySelector<QueueElement>('#queue');
  };

  const duration: Accessor<number> = () => track()?.durationSeconds ?? 0;
  const previousQueue: Accessor<PlayerQueueEntry[]> = () =>
    getPreviousEntries(queue(), track()?.videoId);
  const currentQueueEntry: Accessor<PlayerQueueEntry | null> = () =>
    getCurrentQueueEntry(queue(), track()?.videoId);
  const upNext: Accessor<PlayerQueueEntry[]> = () =>
    getUpNextEntries(queue(), track()?.videoId);

  const updateAccent = async (artwork: string | null) => {
    if (artwork === lastArtworkForAccent) return;
    lastArtworkForAccent = artwork;
    const request = ++accentRequest;

    if (!artwork) {
      setAccentRgb(DEFAULT_ACCENT);
      return;
    }

    const cached = accentCache.get(artwork);
    if (cached) {
      setAccentRgb(cached);
      return;
    }

    // Wait for an idle slice so image decoding never stalls track switches.
    if (typeof requestIdleCallback === 'function') {
      await new Promise<void>((resolve) => {
        requestIdleCallback(() => resolve(), { timeout: 140 });
      });
      if (request !== accentRequest) return;
    }

    try {
      const average = await fastAverageColor.getColorAsync(artwork, {
        mode: 'speed',
        step: 4,
      });
      if (request !== accentRequest) return;

      let accent = Color(average.hex);
      if (accent.luminosity() < 0.26) accent = accent.lighten(0.24);
      if (accent.saturationl() < 18) accent = accent.saturate(0.3);

      const rgb = `${Math.round(accent.red())} ${Math.round(accent.green())} ${Math.round(accent.blue())}`;
      if (accentCache.size >= 64) {
        const oldest = accentCache.keys().next().value;
        if (oldest) accentCache.delete(oldest);
      }
      accentCache.set(artwork, rgb);
      setAccentRgb(rgb);
    } catch {
      if (request === accentRequest) {
        setAccentRgb(DEFAULT_ACCENT);
      }
    }
  };

  const syncQueue = (): PlayerQueueEntry[] => {
    const queueElement = getQueueEl();
    const items = queueElement?.queue?.getItems?.();
    if (items === lastRawQueueItems) {
      return queue();
    }
    lastRawQueueItems = items ?? null;
    const next = parseQueueItems(items);
    const signature = next
      .map((item) => `${item.index}:${item.videoId}:${item.selected ? 1 : 0}`)
      .join('|');

    if (signature !== queueSignature) {
      queueSignature = signature;
      setQueue(next);
    }
    return next;
  };

  const syncTrack = (currentQueue?: PlayerQueueEntry[]) => {
    const entries = currentQueue ?? queue();
    const selectedQueueItem = entries.find((item) => item.selected) ?? null;
    const video = getVideo();
    const globalSongInfo = getSongInfo();
    const songInfo = latestSongInfo?.videoId
      ? latestSongInfo
      : globalSongInfo?.videoId
        ? globalSongInfo
        : null;

    let videoData: ReturnType<MusicPlayer['getVideoData']> | null = null;
    let playerResponse: ReturnType<MusicPlayer['getPlayerResponse']> | null =
      null;
    let apiDuration: number | null = null;

    const previous = track();

    if (api) {
      try {
        videoData = api.getVideoData?.() ?? null;
      } catch {
        videoData = null;
      }

      const incomingId =
        videoData?.video_id ||
        selectedQueueItem?.videoId ||
        songInfo?.videoId ||
        null;
      const needsRichMetadata =
        !previous ||
        previous.videoId !== incomingId ||
        !previous.uploadDate ||
        previous.views === null ||
        previous.durationSeconds <= 0;

      if (needsRichMetadata) {
        try {
          playerResponse = api.getPlayerResponse?.() ?? null;
        } catch {
          playerResponse = null;
        }
      }

      try {
        apiDuration = api.getDuration?.() ?? null;
      } catch {
        apiDuration = null;
      }
    }

    const reconciled = reconcileTrack({
      videoData,
      playerResponse,
      songInfo,
      selectedQueueItem,
      videoDuration: video?.duration ?? null,
      apiDuration,
      previous,
    });

    if (!reconciled) return;

    const changedVideo = previous?.videoId !== reconciled.videoId;
    const changedMeta =
      changedVideo ||
      previous?.title !== reconciled.title ||
      previous?.artist !== reconciled.artist ||
      previous?.album !== reconciled.album ||
      previous?.artwork !== reconciled.artwork ||
      previous?.durationSeconds !== reconciled.durationSeconds ||
      previous?.views !== reconciled.views ||
      previous?.uploadDate !== reconciled.uploadDate ||
      previous?.mediaType !== reconciled.mediaType ||
      previous?.tags.length !== reconciled.tags.length;

    if (changedMeta) {
      setTrack(reconciled);
    }

    if (changedVideo) {
      pendingTrackSwitchId = reconciled.videoId;
      pendingTrackSwitchAt = Date.now();
      staleTimeBeforeSwitch = currentTime();
      setCurrentTime(0);
      updateAccent(reconciled.artwork).catch(() => undefined);
    } else if (
      reconciled.artwork &&
      reconciled.artwork !== lastArtworkForAccent
    ) {
      updateAccent(reconciled.artwork).catch(() => undefined);
    }
  };

  const syncPlaybackClock = () => {
    const video = getVideo();
    let apiTime: number | null = null;
    try {
      const value = api?.getCurrentTime?.();
      if (typeof value === 'number' && Number.isFinite(value)) {
        apiTime = value;
      }
    } catch {
      apiTime = null;
    }

    // Prefer api.getCurrentTime() over video.currentTime: YouTube Music uses
    // gapless MSE playback where <video>.currentTime can accumulate across
    // tracks while the player API reports the true per-track offset.
    const rawTime =
      apiTime !== null
        ? apiTime
        : typeof video?.currentTime === 'number' &&
            Number.isFinite(video.currentTime)
          ? video.currentTime
          : 0;

    const currentVideoId = track()?.videoId ?? null;
    if (pendingTrackSwitchId && pendingTrackSwitchId === currentVideoId) {
      const elapsedSinceSwitch = Date.now() - pendingTrackSwitchAt;
      const looksStale =
        elapsedSinceSwitch < 2500 &&
        rawTime > 4 &&
        Math.abs(rawTime - staleTimeBeforeSwitch) < 6;
      if (looksStale) {
        setCurrentTime(0);
      } else {
        pendingTrackSwitchId = null;
        const maxDuration = duration();
        const clamped =
          maxDuration > 0
            ? Math.max(0, Math.min(rawTime, maxDuration))
            : Math.max(0, rawTime);
        setCurrentTime(clamped);
      }
    } else {
      const maxDuration = duration();
      const clamped =
        maxDuration > 0
          ? Math.max(0, Math.min(rawTime, maxDuration))
          : Math.max(0, rawTime);
      setCurrentTime(clamped);
    }

    const playing = video
      ? !video.paused && !video.ended
      : api?.getPlayerState?.() === 1;
    setIsPlaying(playing);
  };

  const syncControls = () => {
    const bar = getPlayerBar();
    const likeEl = getLikeEl();

    const nextVolume = api?.getVolume?.();
    if (typeof nextVolume === 'number' && Number.isFinite(nextVolume)) {
      setVolume(Math.max(0, Math.min(100, nextVolume)));
    }

    if (api?.isMuted) {
      setMuted(Boolean(api.isMuted()));
    }

    setShuffle(bar?.hasAttribute('shuffle-on') ?? false);

    const state = bar?.getState?.();
    const mode = state?.queue?.repeatMode;
    if (mode === 'NONE' || mode === 'ALL' || mode === 'ONE') {
      setRepeat(mode);
    }

    const likeAttr = likeEl?.getAttribute('like-status');
    if (likeAttr !== null && likeAttr !== undefined) {
      setLiked(likeAttr === 'LIKE');
    } else {
      const videoId = track()?.videoId;
      const storeLike = videoId ? state?.likeStatus?.videos?.[videoId] : null;
      if (storeLike) {
        setLiked(storeLike === LikeType.Like);
      }
    }
  };

  const bindDomObservers = () => {
    const video = document.querySelector<HTMLVideoElement>('video');
    if (video && video !== observedVideo) {
      unbindVideo();
      observedVideo = video;
      video.addEventListener('timeupdate', syncPlaybackClock);
      video.addEventListener('play', onVideoStateEvent);
      video.addEventListener('pause', onVideoStateEvent);
      video.addEventListener('ended', onVideoStateEvent);
      video.addEventListener('seeking', syncPlaybackClock);
      video.addEventListener('seeked', syncPlaybackClock);
      video.addEventListener('durationchange', onVideoMetaEvent);
      video.addEventListener('loadedmetadata', onVideoMetaEvent);
      video.addEventListener('volumechange', syncControls);
    }

    const bar = document.querySelector<PlayerBarElement>('ytmusic-player-bar');
    if (bar && bar !== observedBar) {
      barObserver?.disconnect();
      observedBar = bar;
      barObserver = new MutationObserver(() => {
        syncControls();
      });
      barObserver.observe(bar, {
        attributes: true,
        attributeFilter: ['shuffle-on', 'player-ui-state'],
      });
    }

    const likeEl = document.querySelector<HTMLElement>('#like-button-renderer');
    if (likeEl && likeEl !== observedLike) {
      likeObserver?.disconnect();
      observedLike = likeEl;
      likeObserver = new MutationObserver(() => {
        syncControls();
      });
      likeObserver.observe(likeEl, {
        attributes: true,
        attributeFilter: ['like-status'],
      });
    }

    const queueEl = document.querySelector<QueueElement>('#queue');
    if (
      queueEl &&
      queueEl !== observedQueueEl &&
      queueEl.queue?.store?.store?.subscribe
    ) {
      queueUnsubscribe?.();
      observedQueueEl = queueEl;
      // Coalesce rapid YouTube Redux bursts onto a single animation frame and
      // skip work when neither the queue nor the active track changed.
      // oxlint-disable-next-line solid/reactivity -- Redux subscription is an external event source.
      const unsub = queueEl.queue.store.store.subscribe(() => {
        if (reduxSyncFrame !== null) return;
        reduxSyncFrame = requestAnimationFrame(() => {
          reduxSyncFrame = null;
          if (!attached) return;
          const rawItems = getQueueEl()?.queue?.getItems?.();
          const queueChanged = rawItems !== lastRawQueueItems;
          let videoChanged = false;
          if (!queueChanged && api) {
            try {
              const incomingId = api.getVideoData?.()?.video_id;
              videoChanged = Boolean(
                incomingId && incomingId !== track()?.videoId,
              );
            } catch {
              videoChanged = false;
            }
          }
          if (!queueChanged && !videoChanged) return;
          const entries = queueChanged ? syncQueue() : queue();
          syncTrack(entries);
          syncControls();
        });
      });
      queueUnsubscribe =
        typeof unsub === 'function' ? (unsub as () => void) : null;
    }
  };

  const unbindVideo = () => {
    if (!observedVideo) return;
    observedVideo.removeEventListener('timeupdate', syncPlaybackClock);
    observedVideo.removeEventListener('play', onVideoStateEvent);
    observedVideo.removeEventListener('pause', onVideoStateEvent);
    observedVideo.removeEventListener('ended', onVideoStateEvent);
    observedVideo.removeEventListener('seeking', syncPlaybackClock);
    observedVideo.removeEventListener('seeked', syncPlaybackClock);
    observedVideo.removeEventListener('durationchange', onVideoMetaEvent);
    observedVideo.removeEventListener('loadedmetadata', onVideoMetaEvent);
    observedVideo.removeEventListener('volumechange', syncControls);
    observedVideo = null;
  };

  const onVideoStateEvent = () => {
    syncPlaybackClock();
    updateTimers();
  };

  const onVideoMetaEvent = () => {
    pendingTrackSwitchId = null;
    syncTrack();
    syncPlaybackClock();
  };

  const refresh = () => {
    bindDomObservers();
    const entries = syncQueue();
    syncTrack(entries);
    syncPlaybackClock();
    syncControls();
  };

  const updateTimers = () => {
    const needFast = attached && highFreqConsumers.size > 0 && isPlaying();
    if (needFast && !fastTimer) {
      fastTimer = setInterval(syncPlaybackClock, 100);
    } else if (!needFast && fastTimer) {
      clearInterval(fastTimer);
      fastTimer = null;
    }
  };

  const onVideoDataChange = () => {
    refresh();
  };

  const onUpdateSongInfo = (_event: unknown, info: SongInfo) => {
    latestSongInfo = info;
    syncTrack();
    syncControls();
  };

  const attach = () => {
    if (attached) return;
    attached = true;
    document.addEventListener('videodatachange', onVideoDataChange);
    // oxlint-disable-next-line solid/reactivity -- IPC listener is an external event source.
    window.ipcRenderer.on('peard:update-song-info', onUpdateSongInfo);
    refresh();
    slowTimer = setInterval(() => {
      if (!document.hidden) refresh();
    }, 2500);
    updateTimers();
  };

  const detach = () => {
    if (!attached) return;
    attached = false;
    document.removeEventListener('videodatachange', onVideoDataChange);
    window.ipcRenderer.off('peard:update-song-info', onUpdateSongInfo);
    unbindVideo();
    barObserver?.disconnect();
    barObserver = null;
    observedBar = null;
    likeObserver?.disconnect();
    likeObserver = null;
    observedLike = null;
    queueUnsubscribe?.();
    queueUnsubscribe = null;
    observedQueueEl = null;
    if (reduxSyncFrame !== null) {
      cancelAnimationFrame(reduxSyncFrame);
      reduxSyncFrame = null;
    }
    if (fastTimer) {
      clearInterval(fastTimer);
      fastTimer = null;
    }
    if (slowTimer) {
      clearInterval(slowTimer);
      slowTimer = null;
    }
  };

  const scheduleRefresh = (delayMs = 140) => {
    setTimeout(refresh, delayMs);
  };

  const clickPlayerButton = (selector: string) => {
    const button = document.querySelector<HTMLElement>(selector);
    button?.click();
    scheduleRefresh(220);
  };

  const model: PlayerViewModel = {
    track,
    isPlaying,
    currentTime,
    duration,
    volume,
    muted,
    shuffle,
    repeat,
    liked,
    queue,
    previousQueue,
    currentQueueEntry,
    upNext,
    accentRgb,

    setApi(nextApi: MusicPlayer) {
      api = nextApi;
      refresh();
    },

    refresh,

    setHighFrequency(consumerId: string, active: boolean) {
      if (active) highFreqConsumers.add(consumerId);
      else highFreqConsumers.delete(consumerId);
      if (active) refresh();
      updateTimers();
    },

    togglePlay() {
      if (!api) return;
      if (isPlaying()) api.pauseVideo?.();
      else api.playVideo?.();
      scheduleRefresh(90);
    },

    previous() {
      clickPlayerButton('.previous-button.ytmusic-player-bar');
    },

    next() {
      clickPlayerButton('.next-button.ytmusic-player-bar');
    },

    seekTo(seconds: number) {
      if (!api) return;
      pendingTrackSwitchId = null;
      const maxDuration = duration() || api.getDuration?.() || 0;
      const clamped = Math.max(0, Math.min(seconds, maxDuration || seconds));
      api.seekTo(clamped);
      setCurrentTime(clamped);
      scheduleRefresh(120);
    },

    setVolume(value: number) {
      if (!api) return;
      const next = Math.max(0, Math.min(100, value));
      api.setVolume(next);
      if (api.isMuted?.()) api.unMute?.();
      setMuted(false);
      setVolume(next);
    },

    toggleMute() {
      if (!api) return;
      if (api.isMuted?.()) api.unMute?.();
      else api.mute?.();
      scheduleRefresh(80);
    },

    toggleShuffle() {
      const bar =
        document.querySelector<PlayerBarElement>('ytmusic-player-bar');
      bar?.queue?.shuffle?.();
      scheduleRefresh(160);
    },

    cycleRepeat() {
      const bar =
        document.querySelector<PlayerBarElement>('ytmusic-player-bar');
      bar?.onRepeatButtonClick?.();
      scheduleRefresh(160);
    },

    toggleLike() {
      const likeButton = document.querySelector<HTMLButtonElement>(
        '#like-button-renderer #button-shape-like button',
      );
      likeButton?.click();
      scheduleRefresh(220);
    },

    playQueueIndex(index: number) {
      const queueElement = document.querySelector<QueueElement>('#queue');
      if (!queueElement) return;
      queueElement.dispatch({ type: 'SET_INDEX', payload: index });
      scheduleRefresh(180);
    },

    moveQueueItem(fromIndex: number, toIndex: number): boolean {
      if (fromIndex === toIndex || fromIndex < 0 || toIndex < 0) return false;
      const queueElement = document.querySelector<QueueElement>('#queue');
      if (!queueElement) return false;
      queueElement.dispatch({
        type: 'MOVE_ITEM',
        payload: { fromIndex, toIndex },
      });
      refresh();
      scheduleRefresh(120);
      return true;
    },

    removeQueueItem(index: number): PlayerQueueEntry | null {
      const current = queue();
      const target = current.find((entry) => entry.index === index) ?? null;
      const queueElement = document.querySelector<QueueElement>('#queue');
      if (!queueElement || !target) return null;
      queueElement.dispatch({
        type: 'REMOVE_ITEM',
        payload: index,
      });
      refresh();
      scheduleRefresh(120);
      return target;
    },

    clearUpNext(): PlayerQueueEntry[] {
      const queueElement = document.querySelector<QueueElement>('#queue');
      if (!queueElement) return [];
      const upcoming = upNext();
      if (upcoming.length === 0) return [];

      // Remove from highest original index downwards so indices stay stable and
      // the currently playing item is never interrupted.
      const descending = [...upcoming].sort((a, b) => b.index - a.index);
      for (const entry of descending) {
        queueElement.dispatch({
          type: 'REMOVE_ITEM',
          payload: entry.index,
        });
      }
      refresh();
      scheduleRefresh(150);
      return upcoming;
    },

    async restoreQueueItems(
      videoIds: string[],
      insertAtIndex?: number,
    ): Promise<boolean> {
      if (videoIds.length === 0) return false;
      const app = document.querySelector<MusicPlayerAppElement>('ytmusic-app');
      const queueElement = document.querySelector<QueueElement>('#queue');
      const store = queueElement?.queue?.store?.store;
      if (!app || !queueElement || !store) return false;

      try {
        const state = store.getState();
        const result = await app.networkManager.fetch('/music/get_queue', {
          queueContextParams: state.queue.queueContextParams,
          queueInsertPosition: 'INSERT_AFTER_CURRENT_VIDEO',
          videoIds,
        });

        if (
          !result ||
          typeof result !== 'object' ||
          !('queueDatas' in result) ||
          !Array.isArray(result.queueDatas)
        ) {
          return false;
        }

        const freshState = store.getState();
        const queueItems = freshState.queue.items ?? [];
        const currentSelectedIndex = queueItems.findIndex(
          (it) =>
            (
              it.playlistPanelVideoRenderer ||
              it.playlistPanelVideoWrapperRenderer?.primaryRenderer
                .playlistPanelVideoRenderer
            )?.selected,
        );

        const fallbackIndex =
          currentSelectedIndex >= 0
            ? currentSelectedIndex + 1
            : queueItems.length;
        const clampedIndex =
          typeof insertAtIndex === 'number'
            ? Math.max(0, Math.min(insertAtIndex, queueItems.length))
            : fallbackIndex;

        const items = result.queueDatas
          .map((it: unknown) =>
            typeof it === 'object' && it && 'content' in it ? it.content : null,
          )
          .filter(Boolean);

        if (items.length === 0) return false;

        queueElement.dispatch({
          type: 'ADD_ITEMS',
          payload: {
            nextQueueItemId: freshState.queue.nextQueueItemId,
            index: clampedIndex,
            items,
            shuffleEnabled: false,
            shouldAssignIds: true,
          },
        });
        refresh();
        scheduleRefresh(160);
        return true;
      } catch {
        return false;
      }
    },

    getTrackEndpoints(videoId, queueIndex) {
      const empty: TrackActionEndpoints = {
        startMix: null,
        album: null,
        artist: null,
        saveToPlaylist: null,
      };
      const items = getQueueEl()?.queue?.getItems?.();
      if (!Array.isArray(items) || items.length === 0) return empty;

      const unwrapAll = (raw: unknown): Record<string, unknown>[] => {
        if (!raw || typeof raw !== 'object') return [];
        const record = raw as Record<string, unknown>;
        const outList: Record<string, unknown>[] = [];
        if (
          record.playlistPanelVideoRenderer &&
          typeof record.playlistPanelVideoRenderer === 'object'
        ) {
          outList.push(
            record.playlistPanelVideoRenderer as Record<string, unknown>,
          );
        }
        const wrapper = record.playlistPanelVideoWrapperRenderer as
          | {
              primaryRenderer?: {
                playlistPanelVideoRenderer?: Record<string, unknown>;
              };
              counterpart?: Array<{
                counterpartRenderer?: {
                  playlistPanelVideoRenderer?: Record<string, unknown>;
                };
              }>;
            }
          | undefined;
        if (wrapper?.primaryRenderer?.playlistPanelVideoRenderer) {
          outList.push(wrapper.primaryRenderer.playlistPanelVideoRenderer);
        }
        if (Array.isArray(wrapper?.counterpart)) {
          for (const cp of wrapper.counterpart) {
            if (cp?.counterpartRenderer?.playlistPanelVideoRenderer) {
              outList.push(cp.counterpartRenderer.playlistPanelVideoRenderer);
            }
          }
        }
        return outList;
      };

      let renderer: Record<string, unknown> | null = null;
      if (
        typeof queueIndex === 'number' &&
        queueIndex >= 0 &&
        queueIndex < items.length
      ) {
        const candidates = unwrapAll(items[queueIndex]);
        const matched = candidates.find(
          (c) => !videoId || c.videoId === videoId,
        );
        if (matched) renderer = matched;
      }
      if (!renderer && videoId) {
        for (const item of items) {
          const matched = unwrapAll(item).find((c) => c.videoId === videoId);
          if (matched) {
            renderer = matched;
            break;
          }
        }
      }

      const menuFromRenderer = (
        renderer?.menu as { menuRenderer?: { items?: unknown[] } } | undefined
      )?.menuRenderer?.items;
      const barMenuEl = document.querySelector<
        HTMLElement & { data?: { items?: unknown[] } }
      >('ytmusic-player-bar ytmusic-menu-renderer');
      const menuItems =
        Array.isArray(menuFromRenderer) && menuFromRenderer.length > 0
          ? menuFromRenderer
          : Array.isArray(barMenuEl?.data?.items)
            ? barMenuEl.data.items
            : null;
      if (!menuItems) return empty;

      const out: TrackActionEndpoints = { ...empty };
      for (const entry of menuItems) {
        if (!entry || typeof entry !== 'object') continue;
        const nav = (entry as Record<string, unknown>)
          .menuNavigationItemRenderer as
          | {
              icon?: { iconType?: string };
              navigationEndpoint?: Record<string, unknown>;
            }
          | undefined;
        if (!nav?.navigationEndpoint) continue;
        const iconType = nav.icon?.iconType ?? '';
        const endpoint = nav.navigationEndpoint;
        const browse = endpoint.browseEndpoint as
          | { browseId?: string }
          | undefined;

        if (
          !out.startMix &&
          (iconType === 'MIX' || Boolean(endpoint.watchEndpoint))
        ) {
          out.startMix = endpoint;
        } else if (
          !out.saveToPlaylist &&
          (iconType === 'ADD_TO_PLAYLIST' ||
            Boolean(endpoint.addToPlaylistEndpoint))
        ) {
          out.saveToPlaylist = endpoint;
        } else if (
          !out.album &&
          (iconType === 'ALBUM' || browse?.browseId?.startsWith('MPREb_'))
        ) {
          out.album = endpoint;
        } else if (
          !out.artist &&
          (iconType === 'ARTIST' || browse?.browseId?.startsWith('UC'))
        ) {
          out.artist = endpoint;
        }
      }
      return out;
    },

    navigateEndpoint(endpoint) {
      if (!endpoint || typeof endpoint !== 'object') return false;
      const app = document.querySelector<
        HTMLElement & { navigate?: (ep: unknown) => void }
      >('ytmusic-app');
      if (typeof app?.navigate !== 'function') return false;
      app.navigate(endpoint);
      return true;
    },

    retain() {
      refCount += 1;
      if (refCount === 1) attach();
      let released = false;
      return () => {
        if (released) return;
        released = true;
        refCount = Math.max(0, refCount - 1);
        if (refCount === 0) detach();
      };
    },
  };

  return model;
}

export function getPlayerViewModel(): PlayerViewModel {
  if (!singletonInstance) {
    singletonInstance = createPlayerViewModel();
  }
  return singletonInstance;
}
