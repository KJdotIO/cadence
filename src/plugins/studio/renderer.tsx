import { createEffect, createMemo, createRoot, createSignal } from 'solid-js';

import { getPlayerViewModel } from '@/providers/player-view-model';

import { mountStudioLauncher } from './launcher';
import launcherCss from './launcher.css?inline';
import {
  resolveLyricsView,
  trackToSearchSongInfo,
  type StudioTab,
} from './model';
import { mountSettingsModal, type SettingsModalView } from './settings-modal';
import settingsModalCss from './settings-modal.css?inline';
import shellCss from './shell.css?inline';
import { mountStudio } from './studio';
import studioCss from './studio.css?inline';
import { mountTransportBar } from './transport-bar';
import transportBarCss from './transport-bar.css?inline';

import { providerNames, type ProviderName } from '../synced-lyrics/providers';
import {
  fetchLyrics,
  lyricsStore,
  retrySearch,
} from '../synced-lyrics/renderer/store';

import type { StudioConfig, StudioView } from './types';
import type { MusicPlayer } from '@/types/music-player';
import type { QueueElement } from '@/types/queue';

type StudioModule = {
  view: StudioView;
  open(animated?: boolean, tab?: StudioTab): void;
  setApi(api: MusicPlayer): void;
  updateConfig(config: Partial<StudioConfig>): void;
  dispose(): void;
};

const PAGE_TRANSPORT_STYLE_ID = 'cadence-transport-page-style';
const PAGE_SHELL_STYLE_ID = 'cadence-shell-page-style';
const PAGE_TRANSPORT_CLASS = 'cadence-transport-active';
const PAGE_STUDIO_OPEN_CLASS = 'cadence-studio-open';
const PAGE_SHELL_CLASS = 'cadence-shell-active';
const PAGE_NAVIGATING_CLASS = 'cadence-navigating';
const SETTINGS_BTN_ID = 'cadence-settings-btn';
const NAV_PROGRESS_ID = 'cadence-nav-progress';
const PAGE_TRANSPORT_CSS = `
html.${PAGE_TRANSPORT_CLASS} {
  --ytmusic-player-bar-height: 80px !important;
}
html.${PAGE_TRANSPORT_CLASS} ytmusic-player-bar,
html.${PAGE_TRANSPORT_CLASS} #player-bar-background {
  opacity: 0 !important;
  visibility: hidden !important;
  pointer-events: none !important;
}
html.${PAGE_STUDIO_OPEN_CLASS} ytmusic-nav-bar,
html.${PAGE_STUDIO_OPEN_CLASS} ytmusic-nav-bar::before {
  -webkit-app-region: no-drag !important;
  app-region: no-drag !important;
}
`;

function isMacPlatform(): boolean {
  const nav = typeof navigator !== 'undefined' ? navigator : null;
  if (nav && (/Mac/i.test(nav.platform) || /Macintosh/i.test(nav.userAgent))) {
    return true;
  }
  const bodyOs = document.body?.dataset?.os ?? '';
  const rootOs = document.documentElement?.dataset?.os ?? '';
  return /Mac/i.test(bodyOs) || /Mac|darwin/i.test(rootOs);
}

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

function ensurePageStyle(id: string, css: string): HTMLStyleElement {
  let style = document.getElementById(id) as HTMLStyleElement | null;
  if (!style) {
    style = document.createElement('style');
    style.id = id;
    style.textContent = css;
    document.head.append(style);
  }
  return style;
}

let dismissPlayerPageQueued = false;

function dismissNativePlayerPage(): void {
  if (dismissPlayerPageQueued) return;
  const layout = document.querySelector<HTMLElement>('ytmusic-app-layout');
  if (layout?.getAttribute('player-ui-state') !== 'PLAYER_PAGE_OPEN') return;

  dismissPlayerPageQueued = true;
  queueMicrotask(() => {
    dismissPlayerPageQueued = false;
    const currentLayout =
      document.querySelector<HTMLElement>('ytmusic-app-layout');
    if (currentLayout?.getAttribute('player-ui-state') !== 'PLAYER_PAGE_OPEN') {
      return;
    }

    // Prefer the Polymer toggle button inside ytmusic-player-bar so YouTube
    // Music updates both ytmusic-player-page and layout[player-ui-state].
    const toggleBtn = document.querySelector<HTMLElement>(
      'ytmusic-player-bar .toggle-player-page-button',
    );
    const innerBtn = toggleBtn?.querySelector<HTMLButtonElement>('button');
    if (innerBtn) {
      innerBtn.click();
    } else if (toggleBtn) {
      toggleBtn.click();
    }

    if (currentLayout.getAttribute('player-ui-state') === 'PLAYER_PAGE_OPEN') {
      const queueEl = document.querySelector<QueueElement>('#queue');
      queueEl?.queue?.store?.store?.dispatch?.({
        type: 'SET_PLAYER_PAGE_INFO',
        payload: { open: false },
      });
    }
  });
}

function focusSearchBox(): void {
  const searchBox = document.querySelector<HTMLElement>('ytmusic-search-box');
  if (!searchBox) return;
  const input = searchBox.querySelector<HTMLInputElement>('input');
  if (input) {
    input.focus();
    input.select();
    return;
  }
  searchBox.click();
}

function createStudioModule(config: StudioConfig): StudioModule {
  const player = getPlayerViewModel();
  const releasePlayer = player.retain();

  const mac = isMacPlatform();
  const studioHost = document.createElement('div');
  studioHost.id = 'pear-studio-root';
  studioHost.dataset.platform = mac ? 'mac' : 'other';
  document.documentElement.dataset.cadencePlatform = mac ? 'mac' : 'other';
  studioHost.style.cssText =
    'position:fixed;inset:0;z-index:2147483000;display:block;pointer-events:none;';

  const studioShadow = studioHost.attachShadow({ mode: 'open' });
  const studioStyle = document.createElement('style');
  studioStyle.textContent = studioCss;
  studioShadow.append(studioStyle);
  const studioMount = document.createElement('div');
  studioShadow.append(studioMount);
  document.body.append(studioHost);

  const transportHost = document.createElement('div');
  transportHost.id = 'cadence-transport-root';
  transportHost.style.cssText =
    'position:fixed;inset:0;z-index:2147482500;display:block;pointer-events:none;';

  const transportShadow = transportHost.attachShadow({ mode: 'open' });
  const transportStyle = document.createElement('style');
  transportStyle.textContent = transportBarCss;
  transportShadow.append(transportStyle);
  const transportMount = document.createElement('div');
  transportShadow.append(transportMount);
  document.body.append(transportHost);

  const settingsHost = document.createElement('div');
  settingsHost.id = 'cadence-settings-root';
  settingsHost.style.cssText =
    'position:fixed;inset:0;z-index:2147483200;display:block;pointer-events:none;';

  const settingsShadow = settingsHost.attachShadow({ mode: 'open' });
  const settingsStyle = document.createElement('style');
  settingsStyle.textContent = settingsModalCss;
  settingsShadow.append(settingsStyle);
  const settingsMount = document.createElement('div');
  settingsShadow.append(settingsMount);
  document.body.append(settingsHost);

  ensurePageStyle(PAGE_TRANSPORT_STYLE_ID, PAGE_TRANSPORT_CSS);
  ensurePageStyle(PAGE_SHELL_STYLE_ID, shellCss);

  const [isOpen, setIsOpen] = createSignal(false);
  const [settingsOpen, setSettingsOpen] = createSignal(false);
  const [isEntering, setIsEntering] = createSignal(false);
  const [activeTab, setActiveTab] = createSignal<StudioTab>('queue');
  const [showLauncher, setShowLauncher] = createSignal(config.showLauncher);
  const [persistentTransport, setPersistentTransport] = createSignal(
    config.persistentTransport ?? true,
  );
  const [cadenceShell, setCadenceShell] = createSignal(
    config.cadenceShell ?? true,
  );
  const [selectedLyricsProvider, setSelectedLyricsProvider] =
    createSignal<ProviderName | null>(null);

  let previousFocus: HTMLElement | null = null;
  let previousOverflow = '';
  let previousOverflowPriority = '';
  let enterTimer: ReturnType<typeof setTimeout> | null = null;
  let lastLyricsTrackId = '';
  let lastResetTrackId = '';
  let launcherHost: HTMLElement | null = null;
  let disposeLauncher: (() => void) | null = null;
  let launcherRetry: ReturnType<typeof setInterval> | null = null;
  let playerPageObserver: MutationObserver | null = null;

  const isTransportVisible = () =>
    persistentTransport() && Boolean(player.track()) && !isOpen();

  const requestLyricsForCurrentTrack = (force = false) => {
    const current = player.track();
    if (!current?.videoId) return;
    if (!force && lastLyricsTrackId === current.videoId) return;
    lastLyricsTrackId = current.videoId;
    fetchLyrics(trackToSearchSongInfo(current));
  };

  const retryLyrics = () => {
    const current = player.track();
    if (!current?.videoId) return;
    const info = trackToSearchSongInfo(current);
    const chosen = selectedLyricsProvider();
    if (chosen) {
      retrySearch(chosen, info);
      return;
    }
    for (const provider of providerNames) {
      retrySearch(provider, info);
    }
  };

  const close = () => {
    if (!isOpen()) return;
    setIsEntering(true);
    setIsOpen(false);
    player.setHighFrequency('studio-lyrics', false);

    if (enterTimer) {
      clearTimeout(enterTimer);
    }
    enterTimer = setTimeout(() => {
      setIsEntering(false);
      enterTimer = null;
    }, 220);

    setImportantStyle(
      document.body,
      'overflow',
      previousOverflow,
      previousOverflowPriority,
    );
    previousOverflow = '';
    previousOverflowPriority = '';

    queueMicrotask(() => {
      if (previousFocus?.isConnected) {
        previousFocus.focus({ preventScroll: true });
      }
    });
  };

  const open = (animated = true, tab?: StudioTab) => {
    if (tab) setActiveTab(tab);

    if (isOpen()) {
      if (activeTab() === 'lyrics') requestLyricsForCurrentTrack();
      return;
    }

    previousFocus = getDeepActiveElement();
    previousOverflow = document.body.style.getPropertyValue('overflow');
    previousOverflowPriority =
      document.body.style.getPropertyPriority('overflow');
    document.body.style.setProperty('overflow', 'hidden', 'important');

    setIsEntering(animated);
    setIsOpen(true);
    player.setHighFrequency('studio-lyrics', activeTab() === 'lyrics');

    if (activeTab() === 'lyrics') {
      requestLyricsForCurrentTrack();
    }

    if (animated) {
      if (enterTimer) clearTimeout(enterTimer);
      enterTimer = setTimeout(() => {
        setIsEntering(false);
        enterTimer = null;
      }, 220);
    }
  };

  const removeLauncher = () => {
    disposeLauncher?.();
    disposeLauncher = null;
    launcherHost?.remove();
    launcherHost = null;
  };

  // Keeps the nav-bar launcher mounted when persistent transport is disabled or
  // no track is loaded yet; hides it once the persistent transport bar is shown
  // so there are no duplicate Now Playing affordances.
  const attachLauncher = () => {
    const shouldShow = showLauncher() && !isOpen() && !isTransportVisible();

    if (!shouldShow) {
      removeLauncher();
      return;
    }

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
      disposeLauncher = mountStudioLauncher(mount, () => {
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

  let disposeEffects: (() => void) | null = null;
  let lyricsAccessor: StudioView['lyrics'] = () => ({
    kind: 'loading',
    provider: null,
    availableProviders: [],
  });

  createRoot((dispose) => {
    disposeEffects = dispose;

    const lyricsMemo = createMemo(() =>
      resolveLyricsView(
        lyricsStore.lyrics,
        providerNames,
        selectedLyricsProvider(),
      ),
    );
    lyricsAccessor = lyricsMemo;

    // Sync accent CSS variable across all shadow hosts and root shell.
    createEffect(() => {
      const rgb = player.accentRgb();
      studioHost.style.setProperty('--studio-accent-rgb', rgb);
      transportHost.style.setProperty('--studio-accent-rgb', rgb);
      settingsHost.style.setProperty('--studio-accent-rgb', rgb);
      document.documentElement.style.setProperty('--studio-accent-rgb', rgb);
    });

    // Disable macOS nav-bar drag region while either modal overlay is open.
    createEffect(() => {
      document.documentElement.classList.toggle(
        PAGE_STUDIO_OPEN_CLASS,
        isOpen() || settingsOpen(),
      );
    });

    // Toggle Cadence main shell theme + native player-page auto-bypass.
    createEffect(() => {
      const enabled = cadenceShell();
      document.documentElement.classList.toggle(PAGE_SHELL_CLASS, enabled);

      playerPageObserver?.disconnect();
      playerPageObserver = null;

      if (enabled) {
        dismissNativePlayerPage();
        const layout =
          document.querySelector<HTMLElement>('ytmusic-app-layout');
        if (layout) {
          playerPageObserver = new MutationObserver(() => {
            dismissNativePlayerPage();
          });
          playerPageObserver.observe(layout, {
            attributes: true,
            attributeFilter: ['player-ui-state'],
          });
        }
      }
    });

    // Reset manual lyrics provider choice on track change and fetch when on Lyrics tab.
    createEffect(() => {
      const current = player.track();
      const videoId = current?.videoId ?? '';
      if (videoId !== lastResetTrackId) {
        lastResetTrackId = videoId;
        setSelectedLyricsProvider(null);
      }

      if (isOpen() && activeTab() === 'lyrics' && videoId) {
        requestLyricsForCurrentTrack();
      }
    });

    // Keep native YouTube Music player bar hidden while Cadence's persistent bar is active.
    createEffect(() => {
      const active = persistentTransport() && Boolean(player.track());
      document.documentElement.classList.toggle(PAGE_TRANSPORT_CLASS, active);
      transportHost.style.display = active ? 'block' : 'none';
      const needsLauncherRetry = showLauncher() && !active;
      if (needsLauncherRetry && !launcherRetry) {
        launcherRetry = setInterval(attachLauncher, 1200);
      } else if (!needsLauncherRetry && launcherRetry) {
        clearInterval(launcherRetry);
        launcherRetry = null;
      }
      attachLauncher();
    });

    // High-frequency 100ms clock is only needed while synced lyrics are visible.
    createEffect(() => {
      player.setHighFrequency(
        'studio-lyrics',
        isOpen() && activeTab() === 'lyrics',
      );
    });
  });

  const view: StudioView = {
    isOpen,
    isEntering,
    activeTab,
    setActiveTab: (next) => {
      setActiveTab(next);
      if (next === 'lyrics' && isOpen()) {
        requestLyricsForCurrentTrack();
      }
    },
    track: player.track,
    isPlaying: player.isPlaying,
    currentTime: player.currentTime,
    duration: player.duration,
    volume: player.volume,
    muted: player.muted,
    shuffle: player.shuffle,
    repeat: player.repeat,
    liked: player.liked,
    queue: player.queue,
    previousQueue: player.previousQueue,
    currentQueueEntry: player.currentQueueEntry,
    upNext: player.upNext,
    accentRgb: player.accentRgb,

    lyrics: () => lyricsAccessor(),
    selectedLyricsProvider,
    setLyricsProvider: (provider) => setSelectedLyricsProvider(provider),
    retryLyrics,

    open,
    close,
    togglePlay: () => player.togglePlay(),
    previous: () => player.previous(),
    next: () => player.next(),
    seekTo: (seconds) => player.seekTo(seconds),
    setVolume: (value) => player.setVolume(value),
    toggleMute: () => player.toggleMute(),
    toggleShuffle: () => player.toggleShuffle(),
    cycleRepeat: () => player.cycleRepeat(),
    toggleLike: () => player.toggleLike(),

    playQueueIndex: (index) => player.playQueueIndex(index),
    moveQueueItem: (fromIndex, toIndex) =>
      player.moveQueueItem(fromIndex, toIndex),
    removeQueueItem: (index) => player.removeQueueItem(index),
    clearUpNext: () => player.clearUpNext(),
    restoreQueueItems: (videoIds, insertAtIndex) =>
      player.restoreQueueItems(videoIds, insertAtIndex),
    getTrackEndpoints: (videoId, queueIndex) =>
      player.getTrackEndpoints(videoId, queueIndex),
    navigateEndpoint: (endpoint) => player.navigateEndpoint(endpoint),
  };

  const openSettings = () => {
    setSettingsOpen(true);
  };

  const closeSettings = () => {
    setSettingsOpen(false);
  };

  const settingsView: SettingsModalView = {
    isOpen: settingsOpen,
    close: closeSettings,
    cadenceShell,
    persistentTransport,
    showLauncher,
    setCadenceOption: (key, value) => {
      if (key === 'cadenceShell') setCadenceShell(value);
      else if (key === 'persistentTransport') setPersistentTransport(value);
      else if (key === 'showLauncher') setShowLauncher(value);
      window.ipcRenderer
        .invoke('cadence:settings:set-plugin-option', 'studio', key, value)
        .catch(() => undefined);
    },
  };

  const disposeStudio = mountStudio(studioMount, view);
  const disposeTransport = mountTransportBar(transportMount, view);
  const disposeSettings = mountSettingsModal(settingsMount, settingsView);

  // Top-edge 2px navigation shimmer bar for immediate feedback on route changes.
  let navProgressEl = document.getElementById(NAV_PROGRESS_ID);
  if (!navProgressEl) {
    navProgressEl = document.createElement('div');
    navProgressEl.id = NAV_PROGRESS_ID;
    navProgressEl.setAttribute('aria-hidden', 'true');
    document.body.append(navProgressEl);
  }

  let navFinishTimer: ReturnType<typeof setTimeout> | null = null;
  const startNavFeedback = () => {
    document.documentElement.classList.add(PAGE_NAVIGATING_CLASS);
    if (navFinishTimer) clearTimeout(navFinishTimer);
    navFinishTimer = setTimeout(() => {
      document.documentElement.classList.remove(PAGE_NAVIGATING_CLASS);
      navFinishTimer = null;
    }, 3500);
  };
  const endNavFeedback = () => {
    if (navFinishTimer) {
      clearTimeout(navFinishTimer);
      navFinishTimer = null;
    }
    document.documentElement.classList.remove(PAGE_NAVIGATING_CLASS);
  };

  // Mount a quiet Settings gear icon in the top-right toolbar so Settings
  // stays one click away alongside Cmd+,.
  const ensureToolbarSettingsButton = () => {
    const rightContent = document.querySelector<HTMLElement>(
      'ytmusic-nav-bar #right-content',
    );
    if (!rightContent) return;
    let button = document.getElementById(
      SETTINGS_BTN_ID,
    ) as HTMLButtonElement | null;
    if (!button) {
      button = document.createElement('button');
      button.id = SETTINGS_BTN_ID;
      button.type = 'button';
      button.title = 'Cadence Settings (⌘,)';
      button.setAttribute('aria-label', 'Cadence Settings');
      button.innerHTML =
        '<svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.08a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.08a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"/></svg>';
      button.addEventListener('click', () => {
        if (settingsOpen()) closeSettings();
        else openSettings();
      });
    }
    if (button.parentElement !== rightContent) {
      const profile = rightContent.querySelector(
        'ytmusic-settings-button, #avatar-btn',
      );
      if (profile) rightContent.insertBefore(button, profile);
      else rightContent.append(button);
    }
  };
  ensureToolbarSettingsButton();
  const settingsBtnTimer = setInterval(ensureToolbarSettingsButton, 2500);

  // Clamp open Polymer dropdowns above the 80px transport bar and support
  // clicking an active dropdown trigger a second time to close it cleanly.
  type IronDropdownEl = HTMLElement & { opened?: boolean; close?: () => void };
  let lastDropdownTrigger: HTMLElement | null = null;
  let suppressNextTriggerClick: HTMLElement | null = null;

  const findOpenDropdown = (): IronDropdownEl | null => {
    const candidates = document.querySelectorAll<IronDropdownEl>(
      'tp-yt-iron-dropdown',
    );
    for (const dd of candidates) {
      if (dd.opened || getComputedStyle(dd).display !== 'none') {
        const rect = dd.getBoundingClientRect();
        if (rect.width > 10 && rect.height > 10) return dd;
      }
    }
    return null;
  };

  const clampOpenDropdowns = () => {
    const maxBottom = window.innerHeight - 92;
    const candidates = document.querySelectorAll<IronDropdownEl>(
      'tp-yt-iron-dropdown',
    );
    for (const dd of candidates) {
      if (getComputedStyle(dd).display === 'none') continue;
      const rect = dd.getBoundingClientRect();
      if (rect.height <= 0 || rect.bottom <= maxBottom) continue;
      const overflow = rect.bottom - maxBottom;
      const nextTop = Math.max(60, Math.round(rect.top - overflow));
      dd.style.top = `${nextTop}px`;
    }
  };

  const popupObserver = new MutationObserver(() => {
    requestAnimationFrame(clampOpenDropdowns);
  });
  const popupContainer =
    document.querySelector('ytmusic-popup-container') ?? document.body;
  popupObserver.observe(popupContainer, {
    subtree: true,
    attributes: true,
    attributeFilter: ['style', 'aria-hidden'],
    childList: true,
  });

  const handleDocumentPointerDown = (event: PointerEvent) => {
    const target = event.target instanceof HTMLElement ? event.target : null;
    if (!target) return;

    // Immediate navigation visual feedback on sidebar / browse links.
    if (
      target.closest(
        'ytmusic-guide-entry-renderer, ytmusic-logo, ytmusic-navigation-button-renderer',
      )
    ) {
      startNavFeedback();
    }

    const trigger = target.closest<HTMLElement>(
      'ytmusic-menu-renderer, ytmusic-dropdown-renderer .dropdown-trigger-button, ytmusic-settings-button',
    );
    if (!trigger) {
      lastDropdownTrigger = null;
      return;
    }

    const openDropdown = findOpenDropdown();
    if (openDropdown && lastDropdownTrigger === trigger) {
      openDropdown.close?.();
      openDropdown.style.display = 'none';
      suppressNextTriggerClick = trigger;
      lastDropdownTrigger = null;
      event.preventDefault();
      event.stopPropagation();
      return;
    }

    lastDropdownTrigger = trigger;
    requestAnimationFrame(clampOpenDropdowns);
  };

  const handleDocumentClickCapture = (event: MouseEvent) => {
    if (!suppressNextTriggerClick) return;
    const target = event.target instanceof HTMLElement ? event.target : null;
    if (target && suppressNextTriggerClick.contains(target)) {
      event.preventDefault();
      event.stopPropagation();
    }
    suppressNextTriggerClick = null;
  };

  window.addEventListener('yt-navigate-start', startNavFeedback);
  window.addEventListener('yt-navigate-finish', endNavFeedback);
  document.addEventListener('pointerdown', handleDocumentPointerDown, true);
  document.addEventListener('click', handleDocumentClickCapture, true);

  const handleGlobalShortcuts = (event: KeyboardEvent) => {
    const key = event.key.toLowerCase();
    if ((event.metaKey || event.ctrlKey) && event.shiftKey && key === 'f') {
      if (isOpen()) return;
      event.preventDefault();
      event.stopPropagation();
      closeSettings();
      open(true);
      return;
    }

    if ((event.metaKey || event.ctrlKey) && !event.shiftKey && key === ',') {
      event.preventDefault();
      event.stopPropagation();
      if (settingsOpen()) closeSettings();
      else openSettings();
      return;
    }

    if ((event.metaKey || event.ctrlKey) && !event.shiftKey && key === 'k') {
      event.preventDefault();
      event.stopPropagation();
      if (settingsOpen()) closeSettings();
      if (isOpen()) close();
      requestAnimationFrame(() => focusSearchBox());
    }
  };

  const onMenuOpen = (_event: unknown, source?: string) => {
    closeSettings();
    open(source !== 'menu');
  };

  const onMenuSettingsOpen = () => {
    openSettings();
  };

  window.addEventListener('keydown', handleGlobalShortcuts, true);
  // oxlint-disable-next-line solid/reactivity -- IPC listeners are external event sources.
  window.ipcRenderer.on('peard:studio-open', onMenuOpen);
  // oxlint-disable-next-line solid/reactivity -- IPC listeners are external event sources.
  window.ipcRenderer.on('peard:studio-settings-open', onMenuSettingsOpen);

  return {
    view,
    open,
    setApi: (api) => {
      player.setApi(api);
      if (cadenceShell()) dismissNativePlayerPage();
    },
    updateConfig: (next) => {
      if (typeof next.showLauncher === 'boolean') {
        setShowLauncher(next.showLauncher);
      }
      if (typeof next.persistentTransport === 'boolean') {
        setPersistentTransport(next.persistentTransport);
      }
      if (typeof next.cadenceShell === 'boolean') {
        setCadenceShell(next.cadenceShell);
      }
      attachLauncher();
    },
    dispose() {
      window.removeEventListener('keydown', handleGlobalShortcuts, true);
      window.removeEventListener('yt-navigate-start', startNavFeedback);
      window.removeEventListener('yt-navigate-finish', endNavFeedback);
      document.removeEventListener(
        'pointerdown',
        handleDocumentPointerDown,
        true,
      );
      document.removeEventListener('click', handleDocumentClickCapture, true);
      window.ipcRenderer.off('peard:studio-open', onMenuOpen);
      window.ipcRenderer.off('peard:studio-settings-open', onMenuSettingsOpen);
      clearInterval(settingsBtnTimer);
      if (navFinishTimer) {
        clearTimeout(navFinishTimer);
        navFinishTimer = null;
      }
      if (launcherRetry) {
        clearInterval(launcherRetry);
        launcherRetry = null;
      }
      popupObserver.disconnect();
      playerPageObserver?.disconnect();
      playerPageObserver = null;
      closeSettings();
      close();
      removeLauncher();
      document.getElementById(SETTINGS_BTN_ID)?.remove();
      document.getElementById(NAV_PROGRESS_ID)?.remove();
      document.documentElement.classList.remove(PAGE_NAVIGATING_CLASS);
      document.documentElement.classList.remove(PAGE_TRANSPORT_CLASS);
      document.documentElement.classList.remove(PAGE_STUDIO_OPEN_CLASS);
      document.documentElement.classList.remove(PAGE_SHELL_CLASS);
      document.documentElement.style.removeProperty('--studio-accent-rgb');
      delete document.documentElement.dataset.cadencePlatform;
      document.getElementById(PAGE_TRANSPORT_STYLE_ID)?.remove();
      document.getElementById(PAGE_SHELL_STYLE_ID)?.remove();
      disposeEffects?.();
      disposeSettings();
      disposeTransport();
      disposeStudio();
      settingsHost.remove();
      transportHost.remove();
      studioHost.remove();
      releasePlayer();
    },
  };
}

// Renderer-only lifecycle bridge. The plugin entry loads this module lazily so
// preload/main never pull in Solid, browser APIs, or the visual locale bundle.
export function startStudio(config: StudioConfig): void {
  moduleState?.dispose();
  moduleState = createStudioModule(config);
}

export function setStudioPlayerApi(api: MusicPlayer): void {
  moduleState?.setApi(api);
}

export function updateStudioConfig(config: Partial<StudioConfig>): void {
  moduleState?.updateConfig(config);
}

export function stopStudio(): void {
  moduleState?.dispose();
  moduleState = null;
}
