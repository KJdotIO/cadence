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
  ArrowDownCenterIcon,
  ChevronDownIcon,
  CloseIcon,
  DetailsIcon,
  GripIcon,
  HeartFilledIcon,
  HeartIcon,
  LyricsIcon,
  MusicIcon,
  NextIcon,
  PauseIcon,
  PlayIcon,
  PreviousIcon,
  QueueIcon,
  RefreshIcon,
  RepeatIcon,
  RepeatOneIcon,
  ShuffleIcon,
  VolumeIcon,
  VolumeMuteIcon,
} from './icons';
import {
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

function releaseLine(track: StudioTrack): string {
  return [track.album, track.year].filter(Boolean).join(' · ');
}

function releaseLabel(track: StudioTrack): string {
  return formatDate(track.uploadDate) ?? '';
}

function QueuePanel(props: {
  model: StudioView;
  onUndoableChange: (undo: QueueUndoState) => void;
}): JSX.Element {
  // oxlint-disable-next-line solid/reactivity -- StudioView is a stable facade over signals.
  const m = props.model;
  const [showHistory, setShowHistory] = createSignal(false);
  const [draggingIndex, setDraggingIndex] = createSignal<number | null>(null);

  let listRef: HTMLOListElement | undefined;
  const rowRefs = new Map<number, HTMLLIElement>();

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

  const handleClearUpNext = () => {
    const upcoming = m.upNext();
    if (upcoming.length === 0) return;
    const firstIndex = upcoming[0].index;
    const removed = m.clearUpNext();
    if (removed.length === 0) return;

    props.onUndoableChange({
      label: `Cleared ${formatSongCount(removed.length)}`,
      videoIds: removed.map((item) => item.videoId),
      insertIndex: firstIndex,
    });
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
        height: rect?.height ?? 54,
        mid: rect ? rect.top + halfHeight : 0,
      };
    });

    const draggedHeight = rowMetrics[positionInUpNext]?.height ?? 54;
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

      // Track phase: direct GPU transform on the dragged row for 1:1 tracking.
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
      class="studio-queue-root"
      classList={{ 'studio-queue-root--dragging': draggingIndex() !== null }}
    >
      <Show when={m.previousQueue().length > 0}>
        <div class="studio-queue-section">
          <button
            aria-expanded={showHistory()}
            class="studio-history-toggle"
            onClick={() => setShowHistory((prev) => !prev)}
            type="button"
          >
            <span
              aria-hidden="true"
              class="studio-history-toggle__chevron"
              classList={{
                'studio-history-toggle__chevron--open': showHistory(),
              }}
            >
              <ChevronDownIcon size={13} />
            </span>
            <span>Previous</span>
            <span class="studio-history-toggle__count">
              {m.previousQueue().length}
            </span>
          </button>

          <Show when={showHistory()}>
            <ol class="studio-queue-list studio-queue-list--history">
              <For each={m.previousQueue()}>
                {(entry) => (
                  <li class="studio-queue-static-item">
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
                  </li>
                )}
              </For>
            </ol>
          </Show>
        </div>
      </Show>

      <Show when={m.currentQueueEntry()}>
        {(current) => (
          <div class="studio-queue-now">
            <span class="studio-queue-section__label">Now playing</span>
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
                  draggable={false}
                  src={current().thumbnail ?? ''}
                />
              </Show>
              <span class="studio-queue-row__text">
                <span class="studio-queue-row__title studio-queue-row__title--now">
                  {current().title}
                </span>
                <span class="studio-queue-row__artist">{current().artist}</span>
              </span>
              <span class="studio-queue-row__duration">
                {current().duration}
              </span>
            </div>
          </div>
        )}
      </Show>

      <Show
        fallback={
          <div class="studio-panel__empty">
            <QueueIcon size={24} />
            <p>End of queue</p>
            <span>Autoplay will continue from here.</span>
          </div>
        }
        when={m.upNext().length > 0}
      >
        <div class="studio-queue-bar">
          <span class="studio-queue-bar__count">
            Up next · {formatSongCount(m.upNext().length)}
          </span>
          <button
            aria-label="Clear upcoming songs"
            class="studio-text-action"
            onClick={handleClearUpNext}
            type="button"
          >
            Clear
          </button>
        </div>

        <ol
          class="studio-queue-list"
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
                    onPointerDown={(event) => startRowDrag(event, entry, pos())}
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

  let scrollRef: HTMLDivElement | undefined;
  const lineRefs = new Map<number, HTMLButtonElement>();
  let lastTrackId = '';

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

  // Reset scroll pause whenever the playing track changes.
  createEffect(() => {
    const currentId = m.track()?.videoId ?? '';
    if (currentId !== lastTrackId) {
      lastTrackId = currentId;
      setUserReadingAhead(false);
      scrollRef?.scrollTo({ top: 0, behavior: 'auto' });
    }
  });

  // Follow active line when auto-scroll is active and the Lyrics tab is visible.
  createEffect(() => {
    const visible = props.isActiveTab();
    const index = activeLineIndex();
    const paused = userReadingAhead();
    if (!visible || paused || index < 0) return;

    requestAnimationFrame(() => scrollToLine(index, false));
  });

  const pauseAutoScroll = () => {
    if (lyricsState().kind !== 'synced') return;
    setUserReadingAhead(true);
  };

  const resumeAutoScroll = () => {
    setUserReadingAhead(false);
    const index = activeLineIndex();
    if (index >= 0) {
      scrollToLine(index, false);
    }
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

function NowPlayingHero(props: {
  track: StudioTrack;
  model: StudioView;
}): JSX.Element {
  const release = () => releaseLine(props.track);

  return (
    <section aria-label="Current track" class="studio-hero">
      <div class="studio-hero__stage">
        <div
          class="studio-cover-wrap"
          classList={{ 'studio-cover-wrap--paused': !props.model.isPlaying() }}
        >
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
              draggable={false}
              src={props.track.artwork ?? ''}
            />
          </Show>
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
              <p
                aria-hidden={!release()}
                class="studio-release"
                classList={{ 'studio-release--empty': !release() }}
                title={release()}
              >
                {release() || '\u00a0'}
              </p>
            </div>

            <button
              aria-label={props.model.liked() ? 'Unlike song' : 'Like song'}
              aria-pressed={props.model.liked()}
              class="studio-like-icon"
              classList={{ 'studio-like-icon--active': props.model.liked() }}
              onClick={() => props.model.toggleLike()}
              title={props.model.liked() ? 'Liked' : 'Like'}
              type="button"
            >
              <Show
                fallback={<HeartIcon size={18} />}
                when={props.model.liked()}
              >
                <HeartFilledIcon size={18} />
              </Show>
            </button>
          </div>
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

function StudioDialog(props: { model: StudioView }): JSX.Element {
  // oxlint-disable-next-line solid/reactivity -- StudioView is a stable facade over signals.
  const m = props.model;
  const [scrubTime, setScrubTime] = createSignal<number | null>(null);
  const [undoState, setUndoState] = createSignal<QueueUndoState | null>(null);
  const [undoBusy, setUndoBusy] = createSignal(false);

  let root: HTMLDivElement | undefined;
  let tabsRef: HTMLDivElement | undefined;
  let undoTimer: ReturnType<typeof setTimeout> | null = null;
  let lastVideoId = '';

  const tab = () => m.activeTab();
  const upNext = () => m.upNext();

  createEffect(() => {
    const id = m.track()?.videoId ?? '';
    if (id !== lastVideoId) {
      lastVideoId = id;
      setScrubTime(null);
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

  const displayTime = createMemo(() => {
    const value = scrubTime() ?? m.currentTime();
    return Math.max(0, Math.min(value, Math.max(m.duration(), 0)));
  });
  const remaining = createMemo(() => Math.max(m.duration() - displayTime(), 0));
  const progressPercent = createMemo(() => {
    if (m.duration() <= 0) return 0;
    return Math.max(0, Math.min(100, (displayTime() / m.duration()) * 100));
  });
  const volumePercent = createMemo(() =>
    m.muted() ? 0 : Math.max(0, Math.min(100, m.volume())),
  );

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
    // Keep focus and media keys inside Cadence while it is open.
    event.stopPropagation();

    if (event.key === 'Escape') {
      event.preventDefault();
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
    requestAnimationFrame(() => root?.focus({ preventScroll: true }));
  });

  // Re-renders inside the dialog can drop focus to the document. Keep Escape,
  // playback keys, and Tab recovery working even when nothing is focused.
  onMount(() => {
    const handleDocumentKeyDown = (event: KeyboardEvent) => {
      if (!m.isOpen() || (root && event.composedPath().includes(root))) return;

      event.stopPropagation();
      const target = event.target as HTMLElement | null;
      const isTextInput =
        target instanceof HTMLInputElement && target.type !== 'range';

      if (event.key === 'Escape') {
        event.preventDefault();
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

  const seekValue = (value: string | number) => {
    const seconds = Number(value);
    if (!Number.isFinite(seconds)) return;
    setScrubTime(null);
    m.seekTo(seconds);
  };

  const handleVolumeWheel = (event: WheelEvent) => {
    event.preventDefault();
    const step = event.shiftKey ? 2 : 5;
    const delta = event.deltaY < 0 ? step : -step;
    const base = m.muted() ? 0 : m.volume();
    m.setVolume(Math.max(0, Math.min(100, Math.round(base + delta))));
  };

  return (
    <div
      aria-label="Now Playing"
      aria-modal="true"
      class="studio"
      classList={{ 'studio--enter': m.isEntering() }}
      data-tab={tab()}
      onKeyDown={handleKeyDown}
      ref={(element) => {
        root = element;
      }}
      role="dialog"
      tabIndex={-1}
    >
      <header class="studio-header">
        <div class="studio-header__group">
          <button
            aria-label="Close Now Playing"
            class="studio-icon-button"
            onClick={() => m.close()}
            title="Close Now Playing (Esc)"
            type="button"
          >
            <ChevronDownIcon size={20} />
          </button>
          <span class="studio-header__label">Now Playing</span>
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
                      <NowPlayingHero model={m} track={track()} />
                    </div>
                  )}
                </For>
              </div>

              <aside aria-label="Track context" class="studio-panel">
                <div class="studio-panel__head">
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
                      <QueueIcon size={14} />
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
                      <LyricsIcon size={14} />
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
                      <DetailsIcon size={14} />
                      Details
                    </button>
                  </div>
                </div>

                <div
                  aria-labelledby="studio-tab-queue"
                  class="studio-panel__body"
                  hidden={tab() !== 'queue'}
                  id="studio-panel-queue"
                  role="tabpanel"
                >
                  <QueuePanel model={m} onUndoableChange={showUndoToast} />
                </div>

                <div
                  aria-labelledby="studio-tab-lyrics"
                  class="studio-panel__body studio-panel__body--lyrics"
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
                  class="studio-panel__body"
                  hidden={tab() !== 'details'}
                  id="studio-panel-details"
                  role="tabpanel"
                >
                  <DetailsPanel track={track()} />
                </div>
              </aside>
            </main>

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

            <footer aria-label="Playback controls" class="studio-deck">
              <div class="studio-deck__side studio-deck__side--left">
                <button
                  aria-label="Shuffle"
                  aria-pressed={m.shuffle()}
                  class="studio-icon-button studio-toggle"
                  classList={{ 'studio-toggle--on': m.shuffle() }}
                  onClick={() => m.toggleShuffle()}
                  title={m.shuffle() ? 'Shuffle on' : 'Shuffle off'}
                  type="button"
                >
                  <ShuffleIcon size={18} />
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
                    fallback={<RepeatIcon size={18} />}
                    when={m.repeat() === 'ONE'}
                  >
                    <RepeatOneIcon size={18} />
                  </Show>
                </button>
              </div>

              <div class="studio-deck__center">
                <div class="studio-deck__controls">
                  <button
                    aria-label="Previous song"
                    class="studio-icon-button studio-transport"
                    onClick={() => m.previous()}
                    title="Previous song"
                    type="button"
                  >
                    <PreviousIcon size={20} />
                  </button>
                  <button
                    aria-label={m.isPlaying() ? 'Pause' : 'Play'}
                    class="studio-play"
                    onClick={() => m.togglePlay()}
                    title={m.isPlaying() ? 'Pause' : 'Play'}
                    type="button"
                  >
                    <Show
                      fallback={<PlayIcon size={22} />}
                      when={m.isPlaying()}
                    >
                      <PauseIcon size={22} />
                    </Show>
                  </button>
                  <button
                    aria-label="Next song"
                    class="studio-icon-button studio-transport"
                    onClick={() => m.next()}
                    title="Next song"
                    type="button"
                  >
                    <NextIcon size={20} />
                  </button>
                </div>

                <div class="studio-progress">
                  <span class="studio-time studio-time--elapsed">
                    {formatTime(displayTime())}
                  </span>
                  <input
                    aria-label="Seek"
                    aria-valuetext={`${formatTime(displayTime())} of ${formatTime(m.duration())}`}
                    class="studio-range studio-range--seek"
                    max={Math.max(m.duration(), 0.1)}
                    min="0"
                    onChange={(event) => seekValue(event.currentTarget.value)}
                    onInput={(event) => {
                      setScrubTime(Number(event.currentTarget.value));
                    }}
                    step="0.1"
                    style={{
                      '--studio-progress': `${progressPercent()}%`,
                    }}
                    type="range"
                    value={displayTime()}
                  />
                  <span class="studio-time studio-time--remaining">
                    −{formatTime(remaining())}
                  </span>
                </div>
              </div>

              <div
                class="studio-deck__side studio-deck__side--right"
                onWheel={handleVolumeWheel}
              >
                <button
                  aria-label={m.muted() ? 'Unmute' : 'Mute'}
                  aria-pressed={m.muted()}
                  class="studio-icon-button studio-toggle"
                  onClick={() => m.toggleMute()}
                  title={m.muted() ? 'Unmute' : 'Mute'}
                  type="button"
                >
                  <Show fallback={<VolumeIcon size={18} />} when={m.muted()}>
                    <VolumeMuteIcon size={18} />
                  </Show>
                </button>
                <input
                  aria-label="Volume"
                  aria-valuetext={`${Math.round(m.volume())} percent`}
                  class="studio-range studio-range--volume"
                  max="100"
                  min="0"
                  onInput={(event) =>
                    m.setVolume(Number(event.currentTarget.value))
                  }
                  step="1"
                  style={{
                    '--studio-volume': `${volumePercent()}%`,
                  }}
                  type="range"
                  value={m.muted() ? 0 : m.volume()}
                />
              </div>
            </footer>
          </>
        )}
      </Show>
    </div>
  );
}

function StudioApp(props: { model: StudioView }): JSX.Element {
  return (
    <Show when={props.model.isOpen()}>
      <StudioDialog model={props.model} />
    </Show>
  );
}

export function mountStudio(mount: HTMLElement, model: StudioView): () => void {
  return render(() => <StudioApp model={model} />, mount);
}
