import {
  For,
  Show,
  createEffect,
  createMemo,
  createSignal,
  onCleanup,
  onMount,
  type JSX,
} from 'solid-js';
import { render } from 'solid-js/web';

import {
  AlbumIcon,
  ArrowDownCenterIcon,
  ArtistIcon,
  CheckIcon,
  ChevronDownIcon,
  CloseIcon,
  GripIcon,
  HeartFilledIcon,
  HeartIcon,
  LyricsIcon,
  MoreHorizontalIcon,
  MusicIcon,
  NextIcon,
  PauseIcon,
  PlayIcon,
  PlaylistAddIcon,
  PlayNextIcon,
  PreviousIcon,
  QueueIcon,
  RadioIcon,
  RefreshIcon,
  RepeatIcon,
  RepeatOneIcon,
  ShareIcon,
  ShuffleIcon,
  TrashIcon,
  VideoIcon,
  VolumeIcon,
  VolumeMuteIcon,
} from './icons';
import {
  buildCleanShareUrl,
  computeQueueMove,
  findActiveLyricIndex,
  formatCount,
  formatDate,
  formatSongCount,
  formatTime,
  mediaTypeLabel,
  providerDisplayName,
  type StudioQueueEntry,
  type StudioTab,
  type StudioTrack,
} from './model';

import type { StudioView } from './types';

const TAB_ORDER: readonly StudioTab[] = ['queue', 'lyrics', 'details'];

interface QueueUndoState {
  label: string;
  videoIds: string[];
  insertIndex: number;
}

interface TrackContextTarget {
  videoId: string;
  title: string;
  artist: string;
  queueIndex?: number;
  isCurrent: boolean;
  canRemove: boolean;
  x: number;
  y: number;
}

function releaseLine(track: StudioTrack): string {
  return [track.album, track.year].filter(Boolean).join(' · ');
}

function releaseLabel(track: StudioTrack): string {
  return formatDate(track.uploadDate) ?? '';
}

function SeekScrubber(props: {
  isOpen: () => boolean;
  currentTime: () => number;
  duration: () => number;
  onSeek: (seconds: number) => void;
  videoId: () => string;
}): JSX.Element {
  const [scrubTime, setScrubTime] = createSignal<number | null>(null);
  let trackWrapRef: HTMLDivElement | undefined;
  let tooltipRef: HTMLSpanElement | undefined;
  let ghostRef: HTMLSpanElement | undefined;
  let lastVideoId = '';

  createEffect(() => {
    const id = props.videoId();
    if (id !== lastVideoId) {
      lastVideoId = id;
      setScrubTime(null);
    }
  });

  const displayTime = createMemo(() => {
    if (!props.isOpen()) return 0;
    const value = scrubTime() ?? props.currentTime();
    return Math.max(0, Math.min(value, Math.max(props.duration(), 0)));
  });

  // Quantise to whole seconds so timecode DOM text updates at most once/sec.
  const elapsedSec = createMemo(() => Math.floor(displayTime()));
  const remainingSec = createMemo(() =>
    Math.max(Math.floor(props.duration()) - elapsedSec(), 0),
  );

  const progressFraction = createMemo(() => {
    const dur = props.duration();
    if (dur <= 0) return 0;
    return Math.max(0, Math.min(1, displayTime() / dur));
  });

  const updateHoverPreview = (clientX: number) => {
    if (!trackWrapRef || !tooltipRef || !ghostRef) return;
    const rect = trackWrapRef.getBoundingClientRect();
    if (rect.width <= 0) return;
    const raw = (clientX - rect.left) / rect.width;
    const fraction = Math.max(0, Math.min(1, raw));
    const clampedX = Math.max(
      20,
      Math.min(rect.width - 20, fraction * rect.width),
    );
    const seconds = fraction * Math.max(props.duration(), 0);

    // Direct DOM writes bypass Solid reactivity for 120fps hover tracking.
    tooltipRef.textContent = formatTime(seconds);
    tooltipRef.style.transform = `translate3d(${clampedX}px, 0, 0) translateX(-50%)`;
    tooltipRef.dataset.visible = 'true';
    ghostRef.style.transform = `scaleX(${fraction})`;
    ghostRef.dataset.visible = 'true';
  };

  const hideHoverPreview = () => {
    if (tooltipRef) tooltipRef.dataset.visible = 'false';
    if (ghostRef) ghostRef.dataset.visible = 'false';
  };

  const commitSeek = (value: string | number) => {
    const seconds = Number(value);
    if (!Number.isFinite(seconds)) return;
    setScrubTime(null);
    props.onSeek(seconds);
  };

  return (
    <div class="studio-scrubber">
      <div
        class="studio-scrubber__track"
        onPointerLeave={hideHoverPreview}
        onPointerMove={(event) => updateHoverPreview(event.clientX)}
        ref={(el) => {
          trackWrapRef = el;
        }}
      >
        <span
          aria-hidden="true"
          class="studio-scrubber__tooltip"
          data-visible="false"
          ref={(el) => {
            tooltipRef = el;
          }}
        >
          0:00
        </span>
        <span aria-hidden="true" class="studio-scrubber__rail">
          <span
            class="studio-scrubber__ghost"
            data-visible="false"
            ref={(el) => {
              ghostRef = el;
            }}
          />
          <span
            class="studio-scrubber__fill"
            style={{ transform: `scaleX(${progressFraction()})` }}
          />
        </span>
        <input
          aria-label="Seek"
          aria-valuetext={`${formatTime(elapsedSec())} of ${formatTime(props.duration())}`}
          class="studio-scrubber__input"
          max={Math.max(props.duration(), 0.1)}
          min="0"
          onChange={(event) => commitSeek(event.currentTarget.value)}
          onInput={(event) => {
            setScrubTime(Number(event.currentTarget.value));
          }}
          step="0.1"
          type="range"
          value={displayTime()}
        />
      </div>

      <div class="studio-scrubber__times">
        <span class="studio-time">{formatTime(elapsedSec())}</span>
        <span class="studio-time">−{formatTime(remainingSec())}</span>
      </div>
    </div>
  );
}

function QueuePanel(props: {
  model: StudioView;
  isActiveTab: () => boolean;
  shufflePulse: () => number;
  onUndoableChange: (undo: QueueUndoState) => void;
  onOpenContextMenu: (target: TrackContextTarget) => void;
}): JSX.Element {
  // oxlint-disable-next-line solid/reactivity -- StudioView is a stable facade over signals.
  const m = props.model;
  const [draggingIndex, setDraggingIndex] = createSignal<number | null>(null);
  const [shuffling, setShuffling] = createSignal(false);

  let scrollRef: HTMLDivElement | undefined;
  let nowRowRef: HTMLLIElement | undefined;
  let listRef: HTMLOListElement | undefined;
  const rowRefs = new Map<number, HTMLLIElement>();
  let lastPositionedId = '';
  let shuffleTimer: ReturnType<typeof setTimeout> | null = null;

  createEffect(() => {
    const pulse = props.shufflePulse();
    if (pulse <= 0) return;
    setShuffling(true);
    if (shuffleTimer) clearTimeout(shuffleTimer);
    shuffleTimer = setTimeout(() => {
      setShuffling(false);
      shuffleTimer = null;
    }, 280);
  });

  onCleanup(() => {
    if (shuffleTimer) clearTimeout(shuffleTimer);
  });

  // Position the continuous timeline so Now Playing sits cleanly near the top.
  // Instant on first open; smooth scroll on subsequent track jumps so switching
  // songs glides instead of snapping.
  createEffect(() => {
    const open = m.isOpen();
    const active = props.isActiveTab();
    const currentId =
      m.currentQueueEntry()?.videoId ?? m.track()?.videoId ?? '';
    if (!open || !active || !currentId || currentId === lastPositionedId)
      return;

    const isInitialPosition = lastPositionedId === '';
    lastPositionedId = currentId;

    requestAnimationFrame(() => {
      if (!scrollRef || !nowRowRef) return;
      const prefersReduced =
        typeof window !== 'undefined' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const targetTop = Math.max(0, nowRowRef.offsetTop - 8);
      scrollRef.scrollTo({
        top: targetTop,
        behavior: isInitialPosition || prefersReduced ? 'auto' : 'smooth',
      });
    });
  });

  const focusQueueRow = (videoId: string) => {
    requestAnimationFrame(() => {
      const button = listRef?.querySelector<HTMLButtonElement>(
        `[data-queue-video="${CSS.escape(videoId)}"]`,
      );
      button?.focus({ preventScroll: false });
    });
  };

  const handleRemove = (entry: StudioQueueEntry, positionInUpNext: number) => {
    const upcoming = m.upNext();
    const removed = m.removeQueueItem(entry.index);
    if (!removed) return;

    props.onUndoableChange({
      label: `Removed “${removed.title}”`,
      videoIds: [removed.videoId],
      insertIndex: removed.index,
    });

    const nextFocusEntry =
      upcoming[positionInUpNext + 1] ?? upcoming[positionInUpNext - 1];
    if (nextFocusEntry) {
      focusQueueRow(nextFocusEntry.videoId);
    }
  };

  const handleKeyboardReorder = (
    event: KeyboardEvent,
    entry: StudioQueueEntry,
    positionInUpNext: number,
  ) => {
    if (
      event.altKey &&
      (event.key === 'ArrowUp' || event.key === 'ArrowDown')
    ) {
      event.preventDefault();
      event.stopPropagation();
      const direction = event.key === 'ArrowUp' ? 'up' : 'down';
      const move = computeQueueMove(m.upNext(), entry.index, direction);
      if (!move) return;
      if (m.moveQueueItem(move.fromIndex, move.toIndex)) {
        focusQueueRow(entry.videoId);
      }
      return;
    }

    if (
      !event.altKey &&
      !event.metaKey &&
      !event.ctrlKey &&
      (event.key === 'Backspace' || event.key === 'Delete')
    ) {
      event.preventDefault();
      event.stopPropagation();
      handleRemove(entry, positionInUpNext);
    }
  };

  const startRowDrag = (
    event: PointerEvent,
    entry: StudioQueueEntry,
    positionInUpNext: number,
  ) => {
    if (event.button !== 0 && event.pointerType === 'mouse') return;
    const handle = event.currentTarget as HTMLElement;
    const rowEl = rowRefs.get(entry.index);
    if (!rowEl || !listRef) return;

    const pointerId = event.pointerId;
    const startY = event.clientY;
    const upcoming = m.upNext();
    const rowMetrics = upcoming.map((item) => {
      const el = rowRefs.get(item.index);
      const rect = el?.getBoundingClientRect();
      const halfHeight = rect ? rect.height / 2 : 0;
      return {
        index: item.index,
        el,
        height: rect?.height ?? 56,
        mid: rect ? rect.top + halfHeight : 0,
      };
    });

    const draggedHeight = rowMetrics[positionInUpNext]?.height ?? 56;
    let activeDrag = false;
    let currentTargetPos = positionInUpNext;

    const updateSiblingDisplacements = (targetPos: number) => {
      for (let i = 0; i < rowMetrics.length; i += 1) {
        if (i === positionInUpNext) continue;
        const siblingEl = rowMetrics[i].el;
        if (!siblingEl) continue;

        let shift = 0;
        if (targetPos > positionInUpNext) {
          if (i > positionInUpNext && i <= targetPos) shift = -draggedHeight;
        } else if (targetPos < positionInUpNext) {
          if (i >= targetPos && i < positionInUpNext) shift = draggedHeight;
        }

        siblingEl.style.transform =
          shift !== 0 ? `translate3d(0, ${shift}px, 0)` : '';
      }
    };

    const clearAllTransforms = () => {
      for (const metric of rowMetrics) {
        if (metric.el) metric.el.style.transform = '';
      }
    };

    handle.setPointerCapture(pointerId);

    const onMove = (moveEvent: PointerEvent) => {
      if (moveEvent.pointerId !== pointerId) return;
      const deltaY = moveEvent.clientY - startY;

      if (!activeDrag) {
        if (Math.abs(deltaY) < 6) return;
        activeDrag = true;
        setDraggingIndex(entry.index);
      }

      rowEl.style.transform = `translate3d(0, ${deltaY}px, 0) scale(1.015)`;

      let nextPos = rowMetrics.length - 1;
      for (let i = 0; i < rowMetrics.length; i += 1) {
        if (moveEvent.clientY < rowMetrics[i].mid) {
          nextPos = i;
          break;
        }
      }

      if (nextPos !== currentTargetPos) {
        currentTargetPos = nextPos;
        updateSiblingDisplacements(nextPos);
      }
    };

    const finishDrag = (endEvent: PointerEvent, commit: boolean) => {
      if (endEvent.pointerId !== pointerId) return;
      handle.removeEventListener('pointermove', onMove);
      handle.removeEventListener('pointerup', onUp);
      handle.removeEventListener('pointercancel', onCancel);
      if (handle.hasPointerCapture(pointerId)) {
        handle.releasePointerCapture(pointerId);
      }

      clearAllTransforms();
      setDraggingIndex(null);

      if (commit && activeDrag && currentTargetPos !== positionInUpNext) {
        const targetEntry = rowMetrics[currentTargetPos];
        if (targetEntry) {
          m.moveQueueItem(entry.index, targetEntry.index);
        }
      }
    };

    const onUp = (upEvent: PointerEvent) => finishDrag(upEvent, true);
    const onCancel = (cancelEvent: PointerEvent) =>
      finishDrag(cancelEvent, false);

    handle.addEventListener('pointermove', onMove);
    handle.addEventListener('pointerup', onUp);
    handle.addEventListener('pointercancel', onCancel);
  };

  return (
    <div
      class="studio-queue-scroll"
      classList={{ 'studio-queue-root--dragging': draggingIndex() !== null }}
      ref={(el) => {
        scrollRef = el;
      }}
    >
      <Show
        fallback={
          <div class="studio-panel__empty">
            <QueueIcon size={24} />
            <p>Queue is empty</p>
          </div>
        }
        when={
          m.previousQueue().length > 0 ||
          Boolean(m.currentQueueEntry()) ||
          m.upNext().length > 0
        }
      >
        <Show when={m.previousQueue().length > 0}>
          <ol aria-label="Previous songs" class="studio-queue-list">
            <For each={m.previousQueue()}>
              {(entry) => (
                <li
                  class="studio-queue-static-item"
                  onContextMenu={(event) => {
                    event.preventDefault();
                    props.onOpenContextMenu({
                      videoId: entry.videoId,
                      title: entry.title,
                      artist: entry.artist,
                      queueIndex: entry.index,
                      isCurrent: false,
                      canRemove: false,
                      x: event.clientX,
                      y: event.clientY,
                    });
                  }}
                >
                  <button
                    aria-label={`Play previous song ${entry.title} by ${entry.artist}`}
                    class="studio-queue-row studio-queue-row--history"
                    onClick={() => m.playQueueIndex(entry.index)}
                    type="button"
                  >
                    <Show
                      fallback={
                        <span class="studio-queue-row__thumb studio-queue-row__thumb--empty">
                          <MusicIcon size={15} />
                        </span>
                      }
                      when={entry.thumbnail}
                    >
                      <img
                        alt=""
                        class="studio-queue-row__thumb"
                        decoding="async"
                        draggable={false}
                        loading="lazy"
                        src={entry.thumbnail ?? ''}
                      />
                    </Show>
                    <span class="studio-queue-row__text">
                      <span class="studio-queue-row__title">{entry.title}</span>
                      <span class="studio-queue-row__artist">
                        {entry.artist}
                      </span>
                    </span>
                    <span class="studio-queue-row__duration">
                      {entry.duration}
                    </span>
                  </button>
                </li>
              )}
            </For>
          </ol>
        </Show>

        <Show when={m.currentQueueEntry()}>
          {(current) => (
            <ol aria-label="Now playing" class="studio-queue-list">
              <li
                class="studio-queue-now"
                onContextMenu={(event) => {
                  event.preventDefault();
                  const cur = current();
                  props.onOpenContextMenu({
                    videoId: cur.videoId,
                    title: cur.title,
                    artist: cur.artist,
                    queueIndex: cur.index,
                    isCurrent: true,
                    canRemove: false,
                    x: event.clientX,
                    y: event.clientY,
                  });
                }}
                ref={(el) => {
                  nowRowRef = el;
                }}
              >
                <div class="studio-queue-now__row">
                  <Show
                    fallback={
                      <span class="studio-queue-row__thumb studio-queue-row__thumb--empty">
                        <MusicIcon size={15} />
                      </span>
                    }
                    when={current().thumbnail}
                  >
                    <img
                      alt=""
                      class="studio-queue-row__thumb"
                      decoding="async"
                      draggable={false}
                      src={current().thumbnail ?? ''}
                    />
                  </Show>
                  <span class="studio-queue-row__text">
                    <span class="studio-queue-row__title studio-queue-row__title--now">
                      {current().title}
                    </span>
                    <span class="studio-queue-row__artist">
                      {current().artist}
                    </span>
                  </span>
                  <span class="studio-queue-row__duration">
                    {current().duration}
                  </span>
                </div>
              </li>
            </ol>
          )}
        </Show>

        <Show when={m.upNext().length > 0}>
          <ol
            aria-label="Up next"
            class="studio-queue-list"
            classList={{ 'studio-queue-list--shuffling': shuffling() }}
            ref={(el) => {
              listRef = el;
            }}
          >
            <For each={m.upNext()}>
              {(entry, pos) => {
                const isDragging = () => draggingIndex() === entry.index;

                return (
                  <li
                    class="studio-queue-item"
                    classList={{ 'studio-queue-item--dragging': isDragging() }}
                    onContextMenu={(event) => {
                      event.preventDefault();
                      props.onOpenContextMenu({
                        videoId: entry.videoId,
                        title: entry.title,
                        artist: entry.artist,
                        queueIndex: entry.index,
                        isCurrent: false,
                        canRemove: true,
                        x: event.clientX,
                        y: event.clientY,
                      });
                    }}
                    ref={(el) => {
                      rowRefs.set(entry.index, el);
                      onCleanup(() => {
                        if (rowRefs.get(entry.index) === el) {
                          rowRefs.delete(entry.index);
                        }
                      });
                    }}
                  >
                    <button
                      aria-label={`Reorder ${entry.title}. Drag or use Option+Up and Option+Down`}
                      class="studio-queue-handle"
                      onKeyDown={(event) =>
                        handleKeyboardReorder(event, entry, pos())
                      }
                      onPointerDown={(event) =>
                        startRowDrag(event, entry, pos())
                      }
                      title="Drag to reorder (Option+↑/↓)"
                      type="button"
                    >
                      <GripIcon size={14} />
                    </button>

                    <button
                      aria-label={`Play ${entry.title} by ${entry.artist}`}
                      class="studio-queue-row"
                      data-queue-video={entry.videoId}
                      onClick={() => m.playQueueIndex(entry.index)}
                      onKeyDown={(event) =>
                        handleKeyboardReorder(event, entry, pos())
                      }
                      type="button"
                    >
                      <Show
                        fallback={
                          <span class="studio-queue-row__thumb studio-queue-row__thumb--empty">
                            <MusicIcon size={15} />
                          </span>
                        }
                        when={entry.thumbnail}
                      >
                        <img
                          alt=""
                          class="studio-queue-row__thumb"
                          decoding="async"
                          draggable={false}
                          loading="lazy"
                          src={entry.thumbnail ?? ''}
                        />
                      </Show>
                      <span class="studio-queue-row__text">
                        <span class="studio-queue-row__title">
                          {entry.title}
                        </span>
                        <span class="studio-queue-row__artist">
                          {entry.artist}
                        </span>
                      </span>
                      <span class="studio-queue-row__duration">
                        {entry.duration}
                      </span>
                    </button>

                    <button
                      aria-label={`Remove ${entry.title} from Up next`}
                      class="studio-queue-remove"
                      onClick={() => handleRemove(entry, pos())}
                      title="Remove from queue"
                      type="button"
                    >
                      <CloseIcon size={13} />
                    </button>
                  </li>
                );
              }}
            </For>
          </ol>
        </Show>
      </Show>
    </div>
  );
}

function LyricsPanel(props: {
  model: StudioView;
  isActiveTab: () => boolean;
}): JSX.Element {
  // oxlint-disable-next-line solid/reactivity -- StudioView is a stable facade over signals.
  const m = props.model;
  const [userReadingAhead, setUserReadingAhead] = createSignal(false);
  const [showScrollbar, setShowScrollbar] = createSignal(false);

  let scrollRef: HTMLDivElement | undefined;
  const lineRefs = new Map<number, HTMLButtonElement>();
  let lastTrackId = '';
  let scrollbarTimer: ReturnType<typeof setTimeout> | null = null;

  const revealScrollbarTemporarily = () => {
    setShowScrollbar(true);
    if (scrollbarTimer) clearTimeout(scrollbarTimer);
    scrollbarTimer = setTimeout(() => {
      setShowScrollbar(false);
      scrollbarTimer = null;
    }, 1200);
  };

  onCleanup(() => {
    if (scrollbarTimer) clearTimeout(scrollbarTimer);
  });

  const lyricsState = createMemo(() => m.lyrics());
  const syncedLyrics = createMemo(() => {
    const state = lyricsState();
    return state.kind === 'synced' ? state : null;
  });
  const plainLyrics = createMemo(() => {
    const state = lyricsState();
    return state.kind === 'plain' ? state : null;
  });
  const errorLyrics = createMemo(() => {
    const state = lyricsState();
    return state.kind === 'error' ? state : null;
  });

  const activeLineIndex = createMemo(() => {
    const state = syncedLyrics();
    if (!state) return -1;
    return findActiveLyricIndex(state.lines, m.currentTime() * 1000);
  });

  const scrollToLine = (index: number, instant = false) => {
    if (!scrollRef || index < 0) return;
    const el = lineRefs.get(index);
    if (!el) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const anchorOffset = scrollRef.clientHeight * 0.4;
    const halfLineHeight = el.offsetHeight / 2;
    const targetTop = Math.max(0, el.offsetTop - anchorOffset + halfLineHeight);

    scrollRef.scrollTo({
      top: targetTop,
      behavior: instant || prefersReduced ? 'auto' : 'smooth',
    });
  };

  createEffect(() => {
    const currentId = m.track()?.videoId ?? '';
    if (currentId !== lastTrackId) {
      lastTrackId = currentId;
      setUserReadingAhead(false);
      scrollRef?.scrollTo({ top: 0, behavior: 'auto' });
    }
  });

  createEffect(() => {
    const visible = m.isOpen() && props.isActiveTab();
    const index = activeLineIndex();
    const paused = userReadingAhead();
    if (!visible || paused || index < 0) return;

    requestAnimationFrame(() => scrollToLine(index, false));
  });

  const pauseAutoScroll = () => {
    revealScrollbarTemporarily();
    if (lyricsState().kind !== 'synced') return;
    setUserReadingAhead(true);
  };

  const resumeAutoScroll = () => {
    setUserReadingAhead(false);
    const index = activeLineIndex();
    if (index >= 0) scrollToLine(index, false);
  };

  const handleLineClick = (timeInMs: number) => {
    setUserReadingAhead(false);
    m.seekTo(timeInMs / 1000);
  };

  const handleContainerKeyDown = (event: KeyboardEvent) => {
    if (
      event.key === 'PageDown' ||
      event.key === 'PageUp' ||
      event.key === 'Home' ||
      event.key === 'End'
    ) {
      pauseAutoScroll();
    }
  };

  const skeletonWidths = ['72%', '56%', '84%', '62%', '76%', '48%', '68%'];

  return (
    <div class="studio-lyrics-wrap">
      <Show
        when={
          lyricsState().kind === 'plain' ||
          lyricsState().availableProviders.length > 1
        }
      >
        <div class="studio-lyrics-bar">
          <Show when={lyricsState().kind === 'plain'}>
            <span class="studio-lyrics-badge">Not synced</span>
          </Show>
          <Show when={lyricsState().availableProviders.length > 1}>
            <div
              aria-label="Lyrics source"
              class="studio-lyrics-sources"
              role="group"
            >
              <For each={lyricsState().availableProviders}>
                {(provider) => (
                  <button
                    aria-pressed={lyricsState().provider === provider}
                    class="studio-lyrics-source"
                    classList={{
                      'studio-lyrics-source--active':
                        lyricsState().provider === provider,
                    }}
                    onClick={() => m.setLyricsProvider(provider)}
                    type="button"
                  >
                    {providerDisplayName(provider)}
                  </button>
                )}
              </For>
            </div>
          </Show>
        </div>
      </Show>

      <div
        class="studio-lyrics-scroll"
        classList={{ 'studio-lyrics-scroll--scrolling': showScrollbar() }}
        onKeyDown={handleContainerKeyDown}
        onTouchMove={pauseAutoScroll}
        onWheel={pauseAutoScroll}
        ref={(el) => {
          scrollRef = el;
        }}
      >
        <Show when={lyricsState().kind === 'loading'}>
          <div
            aria-busy="true"
            aria-label="Loading lyrics"
            class="studio-lyrics-skeleton"
          >
            <For each={skeletonWidths}>
              {(width) => (
                <span class="studio-lyrics-skeleton__line" style={{ width }} />
              )}
            </For>
          </div>
        </Show>

        <Show when={syncedLyrics()}>
          {(state) => (
            <div class="studio-lyrics-lines" role="list">
              <For each={state().lines}>
                {(line, idx) => {
                  const isActive = () => activeLineIndex() === idx();
                  const isPast = () =>
                    activeLineIndex() >= 0 && idx() < activeLineIndex();
                  const isNear = () =>
                    activeLineIndex() >= 0 &&
                    Math.abs(idx() - activeLineIndex()) <= 2;

                  return (
                    <button
                      aria-current={isActive() ? 'true' : undefined}
                      class="studio-lyric-line"
                      classList={{
                        'studio-lyric-line--active': isActive(),
                        'studio-lyric-line--past': isPast(),
                        'studio-lyric-line--near': isNear() && !isActive(),
                      }}
                      onClick={() => handleLineClick(line.timeInMs)}
                      ref={(el) => {
                        lineRefs.set(idx(), el);
                        onCleanup(() => {
                          if (lineRefs.get(idx()) === el) {
                            lineRefs.delete(idx());
                          }
                        });
                      }}
                      role="listitem"
                      type="button"
                    >
                      {line.text}
                    </button>
                  );
                }}
              </For>
            </div>
          )}
        </Show>

        <Show when={plainLyrics()}>
          {(state) => (
            <div class="studio-lyrics-plain">
              <For each={state().lines}>
                {(line) => <p class="studio-lyrics-plain__line">{line}</p>}
              </For>
            </div>
          )}
        </Show>

        <Show when={lyricsState().kind === 'empty'}>
          <div class="studio-panel__empty">
            <LyricsIcon size={24} />
            <p>No lyrics found</p>
            <button
              class="studio-button studio-button--compact"
              onClick={() => m.retryLyrics()}
              type="button"
            >
              <RefreshIcon size={13} />
              Try again
            </button>
          </div>
        </Show>

        <Show when={errorLyrics()}>
          {(state) => (
            <div class="studio-panel__empty">
              <LyricsIcon size={24} />
              <p>Could not load lyrics</p>
              <span>{state().message}</span>
              <button
                class="studio-button studio-button--compact"
                onClick={() => m.retryLyrics()}
                type="button"
              >
                <RefreshIcon size={13} />
                Retry
              </button>
            </div>
          )}
        </Show>
      </div>

      <button
        aria-hidden={!userReadingAhead() || lyricsState().kind !== 'synced'}
        class="studio-lyrics-resume"
        classList={{
          'studio-lyrics-resume--visible':
            userReadingAhead() &&
            lyricsState().kind === 'synced' &&
            activeLineIndex() >= 0,
        }}
        onClick={resumeAutoScroll}
        tabIndex={
          userReadingAhead() &&
          lyricsState().kind === 'synced' &&
          activeLineIndex() >= 0
            ? 0
            : -1
        }
        type="button"
      >
        <ArrowDownCenterIcon size={13} />
        Back to current
      </button>
    </div>
  );
}

function DetailsPanel(props: { track: StudioTrack }): JSX.Element {
  const type = () => mediaTypeLabel(props.track.mediaType);
  const released = () => releaseLabel(props.track);
  const plays = () => formatCount(props.track.views);
  const visibleTags = () => props.track.tags.slice(0, 6);

  return (
    <div class="studio-details">
      <dl class="studio-details__list">
        <div class="studio-details__row">
          <dt>Album</dt>
          <dd>{props.track.album || 'Single'}</dd>
        </div>
        <Show when={released()}>
          <div class="studio-details__row">
            <dt>Released</dt>
            <dd>{released()}</dd>
          </div>
        </Show>
        <Show when={plays()}>
          <div class="studio-details__row">
            <dt>Plays</dt>
            <dd>{plays()}</dd>
          </div>
        </Show>
        <Show when={type()}>
          <div class="studio-details__row">
            <dt>Format</dt>
            <dd>{type()}</dd>
          </div>
        </Show>
        <div class="studio-details__row">
          <dt>Duration</dt>
          <dd class="studio-details__tabular">
            {formatTime(props.track.durationSeconds)}
          </dd>
        </div>
        <div class="studio-details__row">
          <dt>Source</dt>
          <dd>YouTube Music</dd>
        </div>
      </dl>

      <Show when={visibleTags().length > 0}>
        <div aria-label="Tags" class="studio-details__tags">
          <For each={visibleTags()}>
            {(tag) => <span class="studio-tag">{tag}</span>}
          </For>
        </div>
      </Show>
    </div>
  );
}

function PlayerColumn(props: {
  track: StudioTrack;
  model: StudioView;
  onShuffle: () => void;
  onNotify: (message: string) => void;
  onOpenContextMenu: (target: TrackContextTarget) => void;
}): JSX.Element {
  // oxlint-disable-next-line solid/reactivity -- StudioView is a stable facade over signals.
  const m = props.model;
  const [shuffleBurst, setShuffleBurst] = createSignal(false);
  const [copiedLink, setCopiedLink] = createSignal(false);
  const [videoMode, setVideoMode] = createSignal(false);
  let burstTimer: ReturnType<typeof setTimeout> | null = null;
  let copiedTimer: ReturnType<typeof setTimeout> | null = null;
  let mirrorVideoRef: HTMLVideoElement | undefined;
  const release = () => releaseLine(props.track);

  const canWatchVideo = () => {
    const source = document.querySelector<HTMLVideoElement>('video');
    const av = document.querySelector<HTMLElement>('ytmusic-av-toggle');
    const hasCounterpart = av?.hasAttribute('selected-item-has-video');
    return Boolean(hasCounterpart || (source && source.videoWidth > 0));
  };

  // Mirror the active <video> visual track into Now Playing without moving
  // YouTube's player element or interrupting audio playback.
  createEffect(() => {
    const active = videoMode() && m.isOpen();
    const mirror = mirrorVideoRef;
    if (!mirror) return;
    if (!active) {
      mirror.srcObject = null;
      return;
    }

    const attachStream = () => {
      const source = document.querySelector<
        HTMLVideoElement & { captureStream?: () => MediaStream }
      >('video');
      if (!source || typeof source.captureStream !== 'function') return;
      try {
        const stream = source.captureStream();
        const videoTracks = stream.getVideoTracks();
        if (videoTracks.length > 0) {
          mirror.srcObject = new MediaStream(videoTracks);
          mirror.play().catch(() => undefined);
        }
      } catch {
        // Ignore unready or cross-origin captureStream errors.
      }
    };

    attachStream();
    const retry = setTimeout(attachStream, 350);
    onCleanup(() => {
      clearTimeout(retry);
      mirror.srcObject = null;
    });
  });

  const handleToggleVideo = () => {
    const next = !videoMode();
    setVideoMode(next);
    const av = document.querySelector<HTMLElement>('ytmusic-av-toggle');
    if (av) {
      const targetSelector = next ? '.video-button' : '.song-button';
      const attr = next
        ? 'is-video-playback-mode-selected'
        : 'is-audio-playback-mode-selected';
      if (av.getAttribute(attr) !== 'true') {
        av.querySelector<HTMLElement>(targetSelector)?.click();
      }
    }
  };

  const handleShare = () => {
    const cleanUrl = buildCleanShareUrl(props.track.videoId);
    if (!cleanUrl) return;
    navigator.clipboard
      ?.writeText(cleanUrl)
      .then(() => {
        setCopiedLink(true);
        props.onNotify('Copied clean link');
        if (copiedTimer) clearTimeout(copiedTimer);
        copiedTimer = setTimeout(() => {
          setCopiedLink(false);
          copiedTimer = null;
        }, 1600);
      })
      .catch(() => undefined);
  };

  const handleShuffleClick = () => {
    setShuffleBurst(true);
    if (burstTimer) clearTimeout(burstTimer);
    burstTimer = setTimeout(() => {
      setShuffleBurst(false);
      burstTimer = null;
    }, 280);
    props.onShuffle();
    m.toggleShuffle();
  };

  onCleanup(() => {
    if (burstTimer) clearTimeout(burstTimer);
    if (copiedTimer) clearTimeout(copiedTimer);
  });

  return (
    <section
      aria-label="Current track"
      class="studio-player"
      onContextMenu={(event) => {
        event.preventDefault();
        props.onOpenContextMenu({
          videoId: props.track.videoId,
          title: props.track.title,
          artist: props.track.artist,
          queueIndex: m.currentQueueEntry()?.index,
          isCurrent: true,
          canRemove: false,
          x: event.clientX,
          y: event.clientY,
        });
      }}
    >
      <div class="studio-player__stage">
        <div
          class="studio-cover-wrap"
          classList={{
            'studio-cover-wrap--paused': !m.isPlaying() && !videoMode(),
          }}
        >
          <div class="studio-cover-frame">
            <Show
              fallback={
                <div class="studio-cover studio-cover--empty">
                  <MusicIcon size={52} />
                </div>
              }
              when={props.track.artwork}
            >
              <img
                alt=""
                class="studio-cover"
                decoding="async"
                draggable={false}
                src={props.track.artwork ?? ''}
              />
            </Show>
            <Show when={videoMode()}>
              <video
                autoplay
                class="studio-video-mirror"
                muted
                playsinline
                ref={(el) => {
                  mirrorVideoRef = el;
                }}
              />
            </Show>
          </div>
        </div>

        <div class="studio-meta">
          <div class="studio-meta__row">
            <div class="studio-meta__text">
              <h1 class="studio-title" title={props.track.title}>
                {props.track.title}
              </h1>
              <p class="studio-artist" title={props.track.artist}>
                {props.track.artist}
              </p>
            </div>

            <div class="studio-meta__actions">
              <Show when={canWatchVideo()}>
                <button
                  aria-label={videoMode() ? 'Show artwork' : 'Watch video'}
                  aria-pressed={videoMode()}
                  class="studio-action-icon"
                  classList={{ 'studio-action-icon--active': videoMode() }}
                  onClick={handleToggleVideo}
                  title={videoMode() ? 'Back to audio artwork' : 'Watch video'}
                  type="button"
                >
                  <VideoIcon size={16} />
                </button>
              </Show>

              <button
                aria-label="Copy clean share link"
                class="studio-action-icon"
                classList={{ 'studio-action-icon--copied': copiedLink() }}
                onClick={handleShare}
                title={copiedLink() ? 'Copied clean link' : 'Copy clean link'}
                type="button"
              >
                <Show fallback={<ShareIcon size={15} />} when={copiedLink()}>
                  <CheckIcon size={16} />
                </Show>
              </button>

              <button
                aria-label={m.liked() ? 'Unlike song' : 'Like song'}
                aria-pressed={m.liked()}
                class="studio-like-icon"
                classList={{ 'studio-like-icon--active': m.liked() }}
                onClick={() => m.toggleLike()}
                title={m.liked() ? 'Liked' : 'Like'}
                type="button"
              >
                <Show fallback={<HeartIcon size={17} />} when={m.liked()}>
                  <HeartFilledIcon size={17} />
                </Show>
              </button>

              <button
                aria-label="More track options"
                class="studio-action-icon"
                onClick={(event) => {
                  const rect = event.currentTarget.getBoundingClientRect();
                  props.onOpenContextMenu({
                    videoId: props.track.videoId,
                    title: props.track.title,
                    artist: props.track.artist,
                    queueIndex: m.currentQueueEntry()?.index,
                    isCurrent: true,
                    canRemove: false,
                    x: rect.right,
                    y: rect.bottom + 6,
                  });
                }}
                title="More options"
                type="button"
              >
                <MoreHorizontalIcon size={16} />
              </button>
            </div>
          </div>
          <p
            aria-hidden={!release()}
            class="studio-release"
            classList={{ 'studio-release--empty': !release() }}
            title={release()}
          >
            {release() || '\u00a0'}
          </p>
        </div>

        <SeekScrubber
          currentTime={m.currentTime}
          duration={m.duration}
          isOpen={m.isOpen}
          onSeek={(seconds) => m.seekTo(seconds)}
          videoId={() => props.track.videoId}
        />

        <div aria-label="Playback controls" class="studio-controls">
          <button
            aria-label="Shuffle"
            aria-pressed={m.shuffle()}
            class="studio-icon-button studio-toggle"
            classList={{
              'studio-toggle--on': m.shuffle(),
              'studio-shuffle--burst': shuffleBurst(),
            }}
            onClick={handleShuffleClick}
            title={m.shuffle() ? 'Shuffle on' : 'Shuffle off'}
            type="button"
          >
            <ShuffleIcon size={17} />
          </button>

          <button
            aria-label="Previous song"
            class="studio-icon-button studio-transport"
            onClick={() => m.previous()}
            title="Previous song"
            type="button"
          >
            <PreviousIcon size={22} />
          </button>

          <button
            aria-label={m.isPlaying() ? 'Pause' : 'Play'}
            class="studio-play"
            onClick={() => m.togglePlay()}
            title={m.isPlaying() ? 'Pause' : 'Play'}
            type="button"
          >
            <Show fallback={<PlayIcon size={23} />} when={m.isPlaying()}>
              <PauseIcon size={23} />
            </Show>
          </button>

          <button
            aria-label="Next song"
            class="studio-icon-button studio-transport"
            onClick={() => m.next()}
            title="Next song"
            type="button"
          >
            <NextIcon size={22} />
          </button>

          <button
            aria-label={
              m.repeat() === 'ONE'
                ? 'Repeat one'
                : m.repeat() === 'ALL'
                  ? 'Repeat all'
                  : 'Repeat off'
            }
            aria-pressed={m.repeat() !== 'NONE'}
            class="studio-icon-button studio-toggle"
            classList={{ 'studio-toggle--on': m.repeat() !== 'NONE' }}
            onClick={() => m.cycleRepeat()}
            title={
              m.repeat() === 'ONE'
                ? 'Repeat one'
                : m.repeat() === 'ALL'
                  ? 'Repeat all'
                  : 'Repeat off'
            }
            type="button"
          >
            <Show
              fallback={<RepeatIcon size={17} />}
              when={m.repeat() === 'ONE'}
            >
              <RepeatOneIcon size={17} />
            </Show>
          </button>
        </div>
      </div>
    </section>
  );
}

function EmptyState(props: { model: StudioView }): JSX.Element {
  return (
    <section aria-label="Nothing playing" class="studio-empty">
      <div aria-hidden="true" class="studio-empty__art">
        <MusicIcon size={42} />
      </div>
      <h1>Nothing playing</h1>
      <p>Start a track in YouTube Music to bring it into Cadence.</p>
      <button
        class="studio-button"
        onClick={() => props.model.close()}
        type="button"
      >
        Back to library
      </button>
    </section>
  );
}

function TrackContextMenu(props: {
  target: TrackContextTarget;
  model: StudioView;
  onClose: () => void;
  onNotify: (undo: QueueUndoState) => void;
}): JSX.Element {
  // oxlint-disable-next-line solid/reactivity -- StudioView is a stable facade over signals.
  const m = props.model;
  const endpoints = createMemo(() =>
    m.getTrackEndpoints(props.target.videoId, props.target.queueIndex),
  );

  const clampedPos = createMemo(() => {
    const menuWidth = 236;
    const menuHeight = 320;
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1200;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
    const x = Math.max(10, Math.min(props.target.x, vw - menuWidth - 10));
    const y = Math.max(10, Math.min(props.target.y, vh - menuHeight - 10));
    return { x, y };
  });

  const handlePlayNow = () => {
    if (typeof props.target.queueIndex === 'number') {
      m.playQueueIndex(props.target.queueIndex);
    }
    props.onClose();
  };

  const handlePlayNext = () => {
    const from = props.target.queueIndex;
    const currentIdx = m.currentQueueEntry()?.index;
    if (typeof from === 'number' && typeof currentIdx === 'number') {
      const targetIndex = from > currentIdx ? currentIdx + 1 : currentIdx;
      if (from !== targetIndex && m.moveQueueItem(from, targetIndex)) {
        props.onNotify({
          label: `Playing “${props.target.title}” next`,
          videoIds: [],
          insertIndex: 0,
        });
      }
    }
    props.onClose();
  };

  const handleCopyCleanLink = () => {
    const cleanUrl = buildCleanShareUrl(props.target.videoId);
    if (cleanUrl) {
      navigator.clipboard
        ?.writeText(cleanUrl)
        .then(() => {
          props.onNotify({
            label: 'Copied clean link',
            videoIds: [],
            insertIndex: 0,
          });
        })
        .catch(() => undefined);
    }
    props.onClose();
  };

  const handleRemove = () => {
    if (typeof props.target.queueIndex === 'number') {
      const removed = m.removeQueueItem(props.target.queueIndex);
      if (removed) {
        props.onNotify({
          label: `Removed “${removed.title}”`,
          videoIds: [removed.videoId],
          insertIndex: removed.index,
        });
      }
    }
    props.onClose();
  };

  const runNav = (endpoint: unknown, closeStudioAfter: boolean) => {
    if (!endpoint) return;
    props.onClose();
    if (closeStudioAfter) m.close();
    requestAnimationFrame(() => {
      m.navigateEndpoint(endpoint);
    });
  };

  return (
    <div
      class="studio-ctx-backdrop"
      onClick={() => props.onClose()}
      onContextMenu={(event) => {
        event.preventDefault();
        props.onClose();
      }}
    >
      <div
        aria-label={`Options for ${props.target.title}`}
        class="studio-ctx-menu"
        onClick={(event) => event.stopPropagation()}
        role="menu"
        style={{
          left: `${clampedPos().x}px`,
          top: `${clampedPos().y}px`,
        }}
      >
        <div class="studio-ctx-head">
          <div class="studio-ctx-head__title">{props.target.title}</div>
          <div class="studio-ctx-head__artist">{props.target.artist}</div>
        </div>

        <Show
          when={
            !props.target.isCurrent &&
            typeof props.target.queueIndex === 'number'
          }
        >
          <button
            class="studio-ctx-item"
            onClick={handlePlayNow}
            role="menuitem"
            type="button"
          >
            <PlayIcon size={15} />
            <span>Play now</span>
          </button>
          <button
            class="studio-ctx-item"
            onClick={handlePlayNext}
            role="menuitem"
            type="button"
          >
            <PlayNextIcon size={15} />
            <span>Play next</span>
          </button>
        </Show>

        <Show when={endpoints().startMix}>
          <button
            class="studio-ctx-item"
            onClick={() => runNav(endpoints().startMix, false)}
            role="menuitem"
            type="button"
          >
            <RadioIcon size={15} />
            <span>Start mix</span>
          </button>
        </Show>

        <Show when={endpoints().saveToPlaylist}>
          <button
            class="studio-ctx-item"
            onClick={() => runNav(endpoints().saveToPlaylist, true)}
            role="menuitem"
            type="button"
          >
            <PlaylistAddIcon size={15} />
            <span>Save to playlist</span>
          </button>
        </Show>

        <Show when={endpoints().album || endpoints().artist}>
          <div class="studio-ctx-sep" role="separator" />
        </Show>

        <Show when={endpoints().album}>
          <button
            class="studio-ctx-item"
            onClick={() => runNav(endpoints().album, true)}
            role="menuitem"
            type="button"
          >
            <AlbumIcon size={15} />
            <span>Go to album</span>
          </button>
        </Show>

        <Show when={endpoints().artist}>
          <button
            class="studio-ctx-item"
            onClick={() => runNav(endpoints().artist, true)}
            role="menuitem"
            type="button"
          >
            <ArtistIcon size={15} />
            <span>Go to artist</span>
          </button>
        </Show>

        <div class="studio-ctx-sep" role="separator" />

        <button
          class="studio-ctx-item"
          onClick={handleCopyCleanLink}
          role="menuitem"
          type="button"
        >
          <ShareIcon size={15} />
          <span>Copy clean link</span>
        </button>

        <Show when={props.target.canRemove}>
          <button
            class="studio-ctx-item studio-ctx-item--danger"
            onClick={handleRemove}
            role="menuitem"
            type="button"
          >
            <TrashIcon size={15} />
            <span>Remove from queue</span>
          </button>
        </Show>
      </div>
    </div>
  );
}

function StudioApp(props: { model: StudioView }): JSX.Element {
  // oxlint-disable-next-line solid/reactivity -- StudioView is a stable facade over signals.
  const m = props.model;
  const [undoState, setUndoState] = createSignal<QueueUndoState | null>(null);
  const [undoBusy, setUndoBusy] = createSignal(false);
  const [shufflePulse, setShufflePulse] = createSignal(0);
  const [contextTarget, setContextTarget] =
    createSignal<TrackContextTarget | null>(null);

  let root: HTMLDivElement | undefined;
  let tabsRef: HTMLDivElement | undefined;
  let undoTimer: ReturnType<typeof setTimeout> | null = null;

  const tab = () => m.activeTab();
  const upNext = () => m.upNext();

  const volumePercent = createMemo(() =>
    m.muted() ? 0 : Math.max(0, Math.min(100, m.volume())),
  );

  // Sync `inert` and move focus cleanly whenever the pre-mounted overlay opens.
  createEffect(() => {
    const open = m.isOpen();
    if (!open) setContextTarget(null);
    if (!root) return;
    root.inert = !open;
    if (open) {
      requestAnimationFrame(() => root?.focus({ preventScroll: true }));
    }
  });

  const clearUndoTimer = () => {
    if (undoTimer) {
      clearTimeout(undoTimer);
      undoTimer = null;
    }
  };

  const scheduleUndoDismiss = () => {
    clearUndoTimer();
    undoTimer = setTimeout(() => {
      setUndoState(null);
      undoTimer = null;
    }, 6000);
  };

  const showUndoToast = (next: QueueUndoState) => {
    setUndoBusy(false);
    setUndoState(next);
    scheduleUndoDismiss();
  };

  const handleClearUpNext = () => {
    const upcoming = m.upNext();
    if (upcoming.length === 0) return;
    const firstIndex = upcoming[0].index;
    const removed = m.clearUpNext();
    if (removed.length === 0) return;

    showUndoToast({
      label: `Cleared ${formatSongCount(removed.length)}`,
      videoIds: removed.map((item) => item.videoId),
      insertIndex: firstIndex,
    });
  };

  const triggerUndo = async () => {
    const current = undoState();
    if (!current || undoBusy()) return;
    clearUndoTimer();
    setUndoBusy(true);
    await m.restoreQueueItems(current.videoIds, current.insertIndex);
    setUndoBusy(false);
    setUndoState(null);
  };

  onCleanup(() => clearUndoTimer());

  const focusableElements = (): HTMLElement[] =>
    root
      ? Array.from(
          root.querySelectorAll<HTMLElement>(
            'button, input, a[href], [tabindex]',
          ),
        ).filter(
          (element) =>
            element.tabIndex >= 0 && element.getClientRects().length > 0,
        )
      : [];

  const handleKeyDown = (event: KeyboardEvent) => {
    if (!m.isOpen()) return;
    event.stopPropagation();

    if (event.key === 'Escape') {
      event.preventDefault();
      if (contextTarget()) {
        setContextTarget(null);
        return;
      }
      m.close();
      return;
    }

    if (event.key === 'Tab') {
      const elements = focusableElements();
      if (!elements.length) return;

      event.preventDefault();
      const current = elements.indexOf(event.target as HTMLElement);
      const nextIndex = event.shiftKey
        ? current <= 0
          ? elements.length - 1
          : current - 1
        : current + 1 >= elements.length
          ? 0
          : current + 1;
      elements[nextIndex]?.focus();
      return;
    }

    const target = event.target as HTMLElement;
    const isInteractive = ['BUTTON', 'INPUT', 'A', 'TEXTAREA'].includes(
      target.tagName,
    );

    if (event.key === ' ' && !isInteractive) {
      event.preventDefault();
      m.togglePlay();
      return;
    }

    if (
      (event.key === 'ArrowLeft' || event.key === 'ArrowRight') &&
      !isInteractive
    ) {
      event.preventDefault();
      m.seekTo(m.currentTime() + (event.key === 'ArrowRight' ? 5 : -5));
    }
  };

  const handleTabsKeyDown = (event: KeyboardEvent) => {
    const currentIndex = TAB_ORDER.indexOf(tab());
    let nextIndex: number;

    if (event.key === 'ArrowRight') {
      nextIndex = (currentIndex + 1) % TAB_ORDER.length;
    } else if (event.key === 'ArrowLeft') {
      nextIndex = (currentIndex - 1 + TAB_ORDER.length) % TAB_ORDER.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = TAB_ORDER.length - 1;
    } else {
      return;
    }

    event.preventDefault();
    const next = TAB_ORDER[nextIndex];
    m.setActiveTab(next);
    requestAnimationFrame(() => {
      tabsRef
        ?.querySelector<HTMLButtonElement>(`[data-tab="${next}"]`)
        ?.focus();
    });
  };

  onMount(() => {
    const handleDocumentKeyDown = (event: KeyboardEvent) => {
      if (!m.isOpen() || (root && event.composedPath().includes(root))) return;

      event.stopPropagation();
      const target = event.target as HTMLElement | null;
      const isTextInput =
        target instanceof HTMLInputElement && target.type !== 'range';

      if (event.key === 'Escape') {
        event.preventDefault();
        if (contextTarget()) {
          setContextTarget(null);
          return;
        }
        m.close();
        return;
      }

      if (event.key === 'Tab') {
        event.preventDefault();
        const elements = focusableElements();
        (event.shiftKey ? elements.at(-1) : elements[0])?.focus();
        return;
      }

      if (event.key === ' ' && !isTextInput) {
        event.preventDefault();
        m.togglePlay();
        return;
      }

      if (
        (event.key === 'ArrowLeft' || event.key === 'ArrowRight') &&
        !isTextInput
      ) {
        event.preventDefault();
        m.seekTo(m.currentTime() + (event.key === 'ArrowRight' ? 5 : -5));
        return;
      }

      event.preventDefault();
    };

    document.addEventListener('keydown', handleDocumentKeyDown, true);
    onCleanup(() =>
      document.removeEventListener('keydown', handleDocumentKeyDown, true),
    );
  });

  const handleVolumeWheel = (event: WheelEvent) => {
    event.preventDefault();
    const step = event.shiftKey ? 2 : 5;
    const delta = event.deltaY < 0 ? step : -step;
    const base = m.muted() ? 0 : m.volume();
    m.setVolume(Math.max(0, Math.min(100, Math.round(base + delta))));
  };

  return (
    <div
      aria-hidden={!m.isOpen()}
      aria-label="Now Playing"
      aria-modal="true"
      class="studio"
      classList={{
        'studio--open': m.isOpen(),
        'studio--animated': m.isEntering(),
      }}
      data-open={m.isOpen() ? 'true' : 'false'}
      data-tab={tab()}
      onKeyDown={handleKeyDown}
      ref={(element) => {
        root = element;
      }}
      role="dialog"
      tabIndex={-1}
    >
      <header class="studio-titlebar">
        <button
          aria-label="Close Now Playing"
          class="studio-close"
          onClick={() => m.close()}
          title="Close Now Playing (Esc)"
          type="button"
        >
          <ChevronDownIcon size={16} />
        </button>

        <div aria-hidden="true" class="studio-titlebar__drag" />

        <div class="studio-volume-pill" onWheel={handleVolumeWheel}>
          <input
            aria-label="Volume"
            aria-valuetext={`${Math.round(m.volume())} percent`}
            class="studio-range studio-range--volume"
            max="100"
            min="0"
            onInput={(event) => m.setVolume(Number(event.currentTarget.value))}
            step="1"
            style={{
              '--studio-volume': `${volumePercent()}%`,
            }}
            type="range"
            value={m.muted() ? 0 : m.volume()}
          />
          <button
            aria-label={m.muted() ? 'Unmute' : 'Mute'}
            aria-pressed={m.muted()}
            class="studio-vol-btn"
            onClick={() => m.toggleMute()}
            title={m.muted() ? 'Unmute' : 'Mute'}
            type="button"
          >
            <Show fallback={<VolumeIcon size={15} />} when={m.muted()}>
              <VolumeMuteIcon size={15} />
            </Show>
          </button>
        </div>
      </header>

      <Show fallback={<EmptyState model={m} />} when={m.track()}>
        {(track) => (
          <>
            <main class="studio-main">
              <div class="studio-main__hero">
                <For each={[track().videoId]}>
                  {() => (
                    <div class="studio-track">
                      <PlayerColumn
                        model={m}
                        onNotify={(label) =>
                          showUndoToast({
                            label,
                            videoIds: [],
                            insertIndex: 0,
                          })
                        }
                        onOpenContextMenu={(target) => setContextTarget(target)}
                        onShuffle={() => setShufflePulse((n) => n + 1)}
                        track={track()}
                      />
                    </div>
                  )}
                </For>
              </div>

              <aside aria-label="Track context" class="studio-rail">
                <div class="studio-rail__head">
                  <div
                    aria-label="Now Playing sections"
                    class="studio-tabs"
                    onKeyDown={handleTabsKeyDown}
                    ref={(element) => {
                      tabsRef = element;
                    }}
                    role="tablist"
                  >
                    <button
                      aria-controls="studio-panel-queue"
                      aria-selected={tab() === 'queue'}
                      class="studio-tab"
                      data-tab="queue"
                      id="studio-tab-queue"
                      onClick={() => m.setActiveTab('queue')}
                      role="tab"
                      tabIndex={tab() === 'queue' ? 0 : -1}
                      type="button"
                    >
                      Queue
                      <Show when={upNext().length > 0}>
                        <span class="studio-tab__count">{upNext().length}</span>
                      </Show>
                    </button>

                    <button
                      aria-controls="studio-panel-lyrics"
                      aria-selected={tab() === 'lyrics'}
                      class="studio-tab"
                      data-tab="lyrics"
                      id="studio-tab-lyrics"
                      onClick={() => m.setActiveTab('lyrics')}
                      role="tab"
                      tabIndex={tab() === 'lyrics' ? 0 : -1}
                      type="button"
                    >
                      Lyrics
                    </button>

                    <button
                      aria-controls="studio-panel-details"
                      aria-selected={tab() === 'details'}
                      class="studio-tab"
                      data-tab="details"
                      id="studio-tab-details"
                      onClick={() => m.setActiveTab('details')}
                      role="tab"
                      tabIndex={tab() === 'details' ? 0 : -1}
                      type="button"
                    >
                      Details
                    </button>
                  </div>

                  <Show when={tab() === 'queue' && upNext().length > 0}>
                    <button
                      aria-label="Clear upcoming songs"
                      class="studio-text-action"
                      onClick={handleClearUpNext}
                      type="button"
                    >
                      Clear
                    </button>
                  </Show>
                </div>

                <div
                  aria-labelledby="studio-tab-queue"
                  class="studio-rail__body"
                  hidden={tab() !== 'queue'}
                  id="studio-panel-queue"
                  role="tabpanel"
                >
                  <QueuePanel
                    isActiveTab={() => tab() === 'queue'}
                    model={m}
                    onOpenContextMenu={(target) => setContextTarget(target)}
                    onUndoableChange={showUndoToast}
                    shufflePulse={shufflePulse}
                  />
                </div>

                <div
                  aria-labelledby="studio-tab-lyrics"
                  class="studio-rail__body studio-rail__body--lyrics"
                  hidden={tab() !== 'lyrics'}
                  id="studio-panel-lyrics"
                  role="tabpanel"
                >
                  <LyricsPanel
                    isActiveTab={() => tab() === 'lyrics'}
                    model={m}
                  />
                </div>

                <div
                  aria-labelledby="studio-tab-details"
                  class="studio-rail__body"
                  hidden={tab() !== 'details'}
                  id="studio-panel-details"
                  role="tabpanel"
                >
                  <DetailsPanel track={track()} />
                </div>
              </aside>
            </main>

            <Show when={contextTarget()}>
              {(target) => (
                <TrackContextMenu
                  model={m}
                  onClose={() => setContextTarget(null)}
                  onNotify={showUndoToast}
                  target={target()}
                />
              )}
            </Show>

            <div
              aria-live="polite"
              class="studio-toast"
              classList={{ 'studio-toast--visible': Boolean(undoState()) }}
              onMouseEnter={clearUndoTimer}
              onMouseLeave={() => {
                if (undoState()) scheduleUndoDismiss();
              }}
              role="status"
            >
              <Show when={undoState()}>
                {(toast) => (
                  <>
                    <span class="studio-toast__label">{toast().label}</span>
                    <Show when={toast().videoIds.length > 0}>
                      <button
                        class="studio-toast__undo"
                        disabled={undoBusy()}
                        onClick={() => {
                          triggerUndo().catch(() => undefined);
                        }}
                        type="button"
                      >
                        {undoBusy() ? 'Restoring…' : 'Undo'}
                      </button>
                    </Show>
                    <button
                      aria-label="Dismiss notification"
                      class="studio-toast__close"
                      onClick={() => {
                        clearUndoTimer();
                        setUndoState(null);
                      }}
                      type="button"
                    >
                      <CloseIcon size={13} />
                    </button>
                  </>
                )}
              </Show>
            </div>
          </>
        )}
      </Show>
    </div>
  );
}

export function mountStudio(mount: HTMLElement, model: StudioView): () => void {
  return render(() => <StudioApp model={model} />, mount);
}
