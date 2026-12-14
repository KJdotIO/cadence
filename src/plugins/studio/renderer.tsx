import Color from 'color';
import { FastAverageColor } from 'fast-average-color';
import { createSignal } from 'solid-js';

import { mountStudioLauncher } from './launcher';
import launcherCss from './launcher.css?inline';
import {
  parseQueueItems,
  trackFromPlayerApi,
  trackFromSongInfo,
  type StudioQueueEntry,
  type StudioRepeatMode,
  type StudioTrack,
} from './model';
import { mountStudio } from './studio';
import studioCss from './studio.css?inline';

import type { StudioConfig, StudioView } from './types';
import type { SongInfo } from '@/providers/song-info';
import type { MusicPlayer } from '@/types/music-player';
import type { QueueElement } from '@/types/queue';

type PlayerBarElement = HTMLElement & {
  queue?: { shuffle?: () => void };
  onRepeatButtonClick?: () => void;
  getState?: () => { queue?: { repeatMode?: StudioRepeatMode } };
};

type StudioController = {
  view: StudioView;
  open(animated?: boolean): void;
  setApi(api: MusicPlayer): void;
  setShowLauncher(show: boolean): void;
  dispose(): void;
};

type StudioModule = {
  view: StudioView;
  open(animated?: boolean): void;
  setApi(api: MusicPlayer): void;
  setShowLauncher(show: boolean): void;
  dispose(): void;
};

const DEFAULT_ACCENT = '255 59 92';

let moduleState: StudioModule | null = null;

function setImportantStyle(
  element: HTMLElement,
  name: string,
  value: string,
  priority: string,
) {
  if (value) element.style.setProperty(name, value, priority);
  else element.style.removeProperty(name);
}

function getDeepActiveElement(): HTMLElement | null {
  let active: Element | null = document.activeElement;
  while (active?.shadowRoot?.activeElement) {
    active = active.shadowRoot.activeElement;
  }
  return active instanceof HTMLElement ? active : null;
}

function createStudioController(
  host: HTMLElement,
  config: StudioConfig,
  mountLauncher: (mount: HTMLElement, onOpen: () => void) => () => void,
): StudioController {
  const [isOpen, setIsOpen] = createSignal(false);
  const [isEntering, setIsEntering] = createSignal(false);
  const [track, setTrack] = createSignal<StudioTrack | null>(null);
  const [isPlaying, setIsPlaying] = createSignal(false);
  const [currentTime, setCurrentTime] = createSignal(0);
  const [volume, setVolume] = createSignal(100);
  const [muted, setMuted] = createSignal(false);
  const [shuffle, setShuffle] = createSignal(false);
  const [repeat, setRepeat] = createSignal<StudioRepeatMode>('NONE');
  const [liked, setLiked] = createSignal(false);
  const [queue, setQueue] = createSignal<StudioQueueEntry[]>([]);

  let api: MusicPlayer | null = null;
  let pollTimer: ReturnType<typeof setInterval> | null = null;
  let tick = 0;
  let queueSignature = '';
  let previousFocus: HTMLElement | null = null;
  let previousOverflow = '';
  let previousOverflowPriority = '';
  let accentRequest = 0;
  let enterTimer: ReturnType<typeof setTimeout> | null = null;
  let destroyed = false;
  let showLauncher = config.showLauncher;
  let launcherHost: HTMLElement | null = null;
  let disposeLauncher: (() => void) | null = null;
  let launcherRetry: ReturnType<typeof setInterval> | null = null;

  const fastAverageColor = new FastAverageColor();

  const view: StudioView = {
    isOpen,
    isEntering,
    track,
    isPlaying,
    currentTime,
    duration: () => track()?.durationSeconds ?? 0,
    volume,
    muted,
    shuffle,
    repeat,
    liked,
    queue,
    close: () => close(),
    togglePlay: () => togglePlay(),
    previous: () => clickPlayerButton('.previous-button.ytmusic-player-bar'),
    next: () => clickPlayerButton('.next-button.ytmusic-player-bar'),
    seekTo: (seconds) => seekTo(seconds),
    setVolume: (value) => setPlayerVolume(value),
    toggleMute: () => toggleMute(),
    toggleShuffle: () => toggleShuffle(),
    cycleRepeat: () => cycleRepeat(),
    toggleLike: () => toggleLike(),
    playQueueIndex: (index) => playQueueIndex(index),
  };

  const updateAccent = async (artwork: string | null) => {
    const request = ++accentRequest;
    if (!artwork) {
      host.style.setProperty('--studio-accent-rgb', DEFAULT_ACCENT);
      return;
    }

    try {
      const average = await fastAverageColor.getColorAsync(artwork);
      if (destroyed || request !== accentRequest) return;

      let accent = Color(average.hex);
      if (accent.luminosity() < 0.26) accent = accent.lighten(0.24);
      if (accent.saturationl() < 18) accent = accent.saturate(0.3);

      host.style.setProperty(
        '--studio-accent-rgb',
        `${Math.round(accent.red())} ${Math.round(accent.green())} ${Math.round(accent.blue())}`,
      );
    } catch {
      if (!destroyed && request === accentRequest) {
        host.style.setProperty('--studio-accent-rgb', DEFAULT_ACCENT);
      }
    }
  };

  const updateTrack = (next: StudioTrack | null) => {
    if (!next) return;

    const previous = track();
    if (previous?.videoId === next.videoId) {
      setTrack({
        ...previous,
        ...next,
        title: next.title || previous.title,
        artist: next.artist || previous.artist,
        artwork: next.artwork || previous.artwork,
        album: next.album || previous.album,
        durationSeconds: next.durationSeconds || previous.durationSeconds,
      });
      return;
    }

    setTrack(next);
    updateAccent(next.artwork).catch(() => undefined);
    setCurrentTime(0);
  };

  const readTrack = () => {
    if (!api) return;
    const next = trackFromPlayerApi(api);
    if (next && next.videoId !== track()?.videoId) {
      updateTrack(next);
    } else if (next && !track()) {
      updateTrack(next);
    }
  };

  const refreshQueue = () => {
    const queueElement = document.querySelector<QueueElement>('#queue');
    const items = queueElement?.queue?.getItems?.();
    const next = parseQueueItems(items);
    const signature = JSON.stringify(next);

    if (signature !== queueSignature) {
      queueSignature = signature;
      setQueue(next);
    }
  };

  const refreshState = () => {
    if (!api) return;

    const video = document.querySelector<HTMLVideoElement>('video');
    const bar = document.querySelector<PlayerBarElement>('ytmusic-player-bar');
    const like = document.querySelector<HTMLElement>('#like-button-renderer');

    const time = api.getCurrentTime?.() ?? video?.currentTime ?? 0;
    setCurrentTime(Number.isFinite(time) ? Math.max(0, time) : 0);
    setIsPlaying(video ? !video.paused : api.getPlayerState?.() === 1);

    const nextVolume = api.getVolume?.();
    if (typeof nextVolume === 'number' && Number.isFinite(nextVolume)) {
      setVolume(Math.max(0, Math.min(100, nextVolume)));
    }
    setMuted(Boolean(api.isMuted?.()));
    setShuffle(bar?.hasAttribute('shuffle-on') ?? false);

    const mode = bar?.getState?.().queue?.repeatMode;
    if (mode === 'NONE' || mode === 'ALL' || mode === 'ONE') setRepeat(mode);

    setLiked(like?.getAttribute('like-status') === 'LIKE');

    tick += 1;
    if (tick % 4 === 0) {
      readTrack();
      refreshQueue();
    }
  };

  const stopPolling = () => {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  };

  const startPolling = () => {
    stopPolling();
    tick = 0;
    refreshState();
    refreshQueue();
    pollTimer = setInterval(refreshState, 250);
  };

  const togglePlay = () => {
    if (!api) return;
    if (isPlaying()) api.pauseVideo?.();
    else api.playVideo?.();
    setTimeout(refreshState, 100);
  };

  const clickPlayerButton = (selector: string) => {
    const button = document.querySelector<HTMLElement>(selector);
    button?.click();
    setTimeout(refreshState, 220);
  };

  const seekTo = (seconds: number) => {
    if (!api) return;
    const duration = view.duration() || api.getDuration?.() || 0;
    const clamped = Math.max(0, Math.min(seconds, duration || seconds));
    api.seekTo(clamped);
    setCurrentTime(clamped);
    setTimeout(refreshState, 140);
  };

  const setPlayerVolume = (value: number) => {
    if (!api) return;
    const next = Math.max(0, Math.min(100, value));
    api.setVolume(next);
    if (api.isMuted?.()) api.unMute?.();
    setMuted(false);
    setVolume(next);
  };

  const toggleMute = () => {
    if (!api) return;
    if (api.isMuted?.()) api.unMute?.();
    else api.mute?.();
    setTimeout(refreshState, 80);
  };

  const toggleShuffle = () => {
    const bar = document.querySelector<PlayerBarElement>('ytmusic-player-bar');
    bar?.queue?.shuffle?.();
    setTimeout(refreshState, 160);
  };

  const cycleRepeat = () => {
    const bar = document.querySelector<PlayerBarElement>('ytmusic-player-bar');
    bar?.onRepeatButtonClick?.();
    setTimeout(refreshState, 160);
  };

  const toggleLike = () => {
    const likeButton = document.querySelector<HTMLButtonElement>(
      '#like-button-renderer #button-shape-like button',
    );
    likeButton?.click();
    setTimeout(refreshState, 280);
  };

  const playQueueIndex = (index: number) => {
    const queueElement = document.querySelector<QueueElement>('#queue');
    queueElement?.dispatch({ type: 'SET_INDEX', payload: index });
    setTimeout(() => {
      refreshState();
      refreshQueue();
    }, 220);
  };

  const close = () => {
    if (!isOpen()) return;
    setIsOpen(false);
    setIsEntering(false);
    stopPolling();

    if (enterTimer) {
      clearTimeout(enterTimer);
      enterTimer = null;
    }

    setImportantStyle(
      document.body,
      'overflow',
      previousOverflow,
      previousOverflowPriority,
    );
    previousOverflow = '';
    previousOverflowPriority = '';

    queueMicrotask(() => {
      if (previousFocus?.isConnected)
        previousFocus.focus({ preventScroll: true });
    });
  };

  const open = (animated = false) => {
    if (isOpen()) return;

    previousFocus = getDeepActiveElement();
    previousOverflow = document.body.style.getPropertyValue('overflow');
    previousOverflowPriority =
      document.body.style.getPropertyPriority('overflow');
    document.body.style.setProperty('overflow', 'hidden', 'important');

    setIsEntering(animated);
    setIsOpen(true);
    startPolling();

    if (animated) {
      if (enterTimer) clearTimeout(enterTimer);
      enterTimer = setTimeout(() => setIsEntering(false), 320);
    }
  };

  const setApi = (nextApi: MusicPlayer) => {
    api = nextApi;
    const fromApi = trackFromPlayerApi(api);
    if (fromApi) updateTrack(fromApi);
    refreshState();
    refreshQueue();
  };

  const mediaDataChanged = () => {
    readTrack();
    refreshState();
    refreshQueue();
  };

  const updateSongInfo = (_event: unknown, info: SongInfo) => {
    updateTrack(trackFromSongInfo(info));
  };

  const handleStudioShortcut = (event: KeyboardEvent) => {
    if (isOpen()) return;
    if (
      (event.metaKey || event.ctrlKey) &&
      event.shiftKey &&
      event.key.toLowerCase() === 'f'
    ) {
      event.preventDefault();
      event.stopPropagation();
      open(false);
    }
  };

  const dispose = () => {
    destroyed = true;
    close();
    stopPolling();
    accentRequest += 1;
    document.removeEventListener('videodatachange', mediaDataChanged);
    window.ipcRenderer.off('peard:update-song-info', updateSongInfo);
    window.removeEventListener('keydown', handleStudioShortcut, true);
  };

  document.addEventListener('videodatachange', mediaDataChanged);
  // oxlint-disable-next-line solid/reactivity -- IPC listener is an external event source.
  window.ipcRenderer.on('peard:update-song-info', updateSongInfo);
  window.addEventListener('keydown', handleStudioShortcut, true);

  const removeLauncher = () => {
    disposeLauncher?.();
    disposeLauncher = null;
    launcherHost?.remove();
    launcherHost = null;
  };

  // Keeps the launcher mounted if YouTube Music re-renders its navigation.
  const attachLauncher = () => {
    if (!showLauncher) {
      removeLauncher();
      return;
    }

    if (isOpen()) return;

    const rightContent = document.querySelector<HTMLElement>(
      'ytmusic-nav-bar .right-content',
    );

    let navTarget: HTMLElement | null = null;
    if (rightContent) {
      const rect = rightContent.getBoundingClientRect();
      if (rect.width > 20 && rect.height > 16) {
        const halfHeight = rect.height / 2;
        const halfWidth = rect.width / 2;
        const probes: Array<[number, number]> = [
          [rect.right - 8, rect.top + halfHeight],
          [rect.left + 8, rect.top + halfHeight],
          [rect.left + halfWidth, rect.top + halfHeight],
        ];
        const isVisible = probes.some(([x, y]) => {
          const hit = document.elementFromPoint(x, y);
          return !!hit && (hit === rightContent || rightContent.contains(hit));
        });
        if (isVisible) navTarget = rightContent;
      }
    }

    if (!launcherHost) {
      launcherHost = document.createElement('span');
      launcherHost.id = 'pear-studio-launcher-host';
      const shadow = launcherHost.attachShadow({ mode: 'open' });
      const style = document.createElement('style');
      style.textContent = launcherCss;
      shadow.append(style);
      const mount = document.createElement('span');
      shadow.append(mount);

      // oxlint-disable-next-line solid/reactivity -- callback is invoked by the launcher.
      disposeLauncher = mountLauncher(mount, () => {
        open(true);
      });
    }

    const target = navTarget ?? document.body;
    const styleText =
      target === document.body
        ? 'display:inline-flex;align-items:center;position:fixed;top:12px;right:74px;z-index:2147482000;'
        : 'display:inline-flex;align-items:center;margin-right:6px;';

    if (launcherHost.style.cssText !== styleText) {
      launcherHost.style.cssText = styleText;
    }

    if (launcherHost.parentElement !== target) {
      if (target === document.body) target.append(launcherHost);
      else target.prepend(launcherHost);
    }
  };

  // oxlint-disable-next-line solid/reactivity -- timer is an external event source.
  launcherRetry = setInterval(attachLauncher, 1200);
  // oxlint-disable-next-line solid/reactivity -- DOM placement is an external side effect.
  attachLauncher();

  const setShowLauncher = (show: boolean) => {
    showLauncher = show;
    if (show) attachLauncher();
    else removeLauncher();
  };

  return {
    view,
    open,
    setApi,
    setShowLauncher,
    dispose() {
      dispose();
      if (launcherRetry) clearInterval(launcherRetry);
      removeLauncher();
    },
  };
}

function createStudioModule(
  config: StudioConfig,
  mountStudio: (mount: HTMLElement, view: StudioView) => () => void,
  mountLauncher: (mount: HTMLElement, onOpen: () => void) => () => void,
): StudioModule {
  const host = document.createElement('div');
  host.id = 'pear-studio-root';
  host.dataset.platform =
    document.documentElement.dataset.os === 'Macintosh' ? 'mac' : 'other';
  host.style.cssText =
    'position:fixed;inset:0;z-index:2147483000;display:block;pointer-events:none;';

  const shadow = host.attachShadow({ mode: 'open' });
  const style = document.createElement('style');
  style.textContent = studioCss;
  shadow.append(style);
  const mount = document.createElement('div');
  shadow.append(mount);
  document.body.append(host);

  const controller = createStudioController(host, config, mountLauncher);
  const disposeStudio = mountStudio(mount, controller.view);

  const onMenuOpen = (_event: unknown, source?: string) => {
    controller.open(source !== 'menu');
  };
  window.ipcRenderer.on('peard:studio-open', onMenuOpen);

  return {
    view: controller.view,
    open: (animated) => controller.open(animated),
    setApi: (api) => controller.setApi(api),
    setShowLauncher: (show) => controller.setShowLauncher(show),
    dispose() {
      window.ipcRenderer.off('peard:studio-open', onMenuOpen);
      controller.dispose();
      disposeStudio();
      host.remove();
    },
  };
}

// Renderer-only lifecycle bridge. The plugin entry loads this module lazily so
// preload/main never pull in Solid, browser APIs, or the visual locale bundle.
export function startStudio(config: StudioConfig): void {
  moduleState?.dispose();
  moduleState = createStudioModule(config, mountStudio, mountStudioLauncher);
}

export function setStudioPlayerApi(api: MusicPlayer): void {
  moduleState?.setApi(api);
}

export function setStudioLauncherVisible(show: boolean): void {
  moduleState?.setShowLauncher(show);
}

export function stopStudio(): void {
  moduleState?.dispose();
  moduleState = null;
}
