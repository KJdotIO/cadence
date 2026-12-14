import {
  For,
  Show,
  createMemo,
  createSignal,
  onMount,
  onCleanup,
  type JSX,
} from 'solid-js';
import { render } from 'solid-js/web';

import {
  ChevronDownIcon,
  DetailsIcon,
  HeartFilledIcon,
  HeartIcon,
  MusicIcon,
  NextIcon,
  PauseIcon,
  PlayIcon,
  PreviousIcon,
  QueueIcon,
  RepeatIcon,
  RepeatOneIcon,
  ShuffleIcon,
  VolumeIcon,
  VolumeMuteIcon,
} from './icons';
import {
  formatCount,
  formatDate,
  formatTime,
  mediaTypeLabel,
  type StudioQueueEntry,
  type StudioTrack,
} from './model';

import type { StudioView } from './types';

type Tab = 'queue' | 'details';

function releaseLine(track: StudioTrack): string {
  return [track.album, track.year].filter(Boolean).join(' · ');
}

function releaseLabel(track: StudioTrack): string {
  const date = formatDate(track.uploadDate);
  if (!date) return '';
  return date;
}

function QueueRow(props: {
  entry: StudioQueueEntry;
  model: StudioView;
}): JSX.Element {
  return (
    <button
      aria-label={`Play ${props.entry.title} by ${props.entry.artist}`}
      class="studio-queue-row"
      onClick={() => props.model.playQueueIndex(props.entry.index)}
      type="button"
    >
      <Show
        fallback={
          <span class="studio-queue-row__thumb studio-queue-row__thumb--empty">
            <MusicIcon size={16} />
          </span>
        }
        when={props.entry.thumbnail}
      >
        <img
          alt=""
          class="studio-queue-row__thumb"
          draggable={false}
          loading="lazy"
          src={props.entry.thumbnail ?? ''}
        />
      </Show>
      <span class="studio-queue-row__text">
        <span class="studio-queue-row__title">{props.entry.title}</span>
        <span class="studio-queue-row__artist">{props.entry.artist}</span>
      </span>
      <span class="studio-queue-row__duration">{props.entry.duration}</span>
    </button>
  );
}

function DetailsPanel(props: { track: StudioTrack }): JSX.Element {
  const type = () => mediaTypeLabel(props.track.mediaType);
  const released = () => releaseLabel(props.track);
  const plays = () => formatCount(props.track.views);
  const visibleTags = () => props.track.tags.slice(0, 5);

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
            <dt>Views</dt>
            <dd>{plays()}</dd>
          </div>
        </Show>
        <Show when={type()}>
          <div class="studio-details__row">
            <dt>Type</dt>
            <dd>{type()}</dd>
          </div>
        </Show>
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

      <p class="studio-details__note">
        A quiet place to listen. Press <kbd>Esc</kbd> to return to your library.
      </p>
    </div>
  );
}

function NowPlayingHero(props: {
  track: StudioTrack;
  model: StudioView;
}): JSX.Element {
  return (
    <section aria-label="Current track" class="studio-hero">
      <div class="studio-cover-wrap">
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
        <h1 class="studio-title" title={props.track.title}>
          {props.track.title}
        </h1>
        <p class="studio-artist" title={props.track.artist}>
          {props.track.artist}
        </p>
        <Show when={releaseLine(props.track)}>
          <p class="studio-release">{releaseLine(props.track)}</p>
        </Show>

        <div class="studio-meta__actions">
          <button
            aria-label={props.model.liked() ? 'Unlike song' : 'Like song'}
            aria-pressed={props.model.liked()}
            class="studio-like"
            classList={{ 'studio-like--active': props.model.liked() }}
            onClick={() => props.model.toggleLike()}
            type="button"
          >
            <Show fallback={<HeartIcon size={15} />} when={props.model.liked()}>
              <HeartFilledIcon size={15} />
            </Show>
            <span>{props.model.liked() ? 'Liked' : 'Like'}</span>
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
      <h1>Nothing playing yet</h1>
      <p>Start a song in YouTube Music and it will appear here.</p>
      <button
        class="studio-button"
        onClick={() => props.model.close()}
        type="button"
      >
        Back to YouTube Music
      </button>
    </section>
  );
}

function StudioDialog(props: { model: StudioView }): JSX.Element {
  // oxlint-disable-next-line solid/reactivity -- StudioView is a stable facade over signals.
  const m = props.model;
  const [tab, setTab] = createSignal<Tab>('queue');
  const [scrubTime, setScrubTime] = createSignal<number | null>(null);

  let root: HTMLDivElement | undefined;
  let tabsRef: HTMLDivElement | undefined;

  const queue = createMemo(() => m.queue());
  const currentIndex = createMemo(() =>
    queue().findIndex((item) => item.selected),
  );
  const upNext = createMemo(() => {
    const index = currentIndex();
    return queue().slice(index >= 0 ? index + 1 : 0);
  });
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
    // Keep focus and media keys inside the player while it is open.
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
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const next: Tab = tab() === 'queue' ? 'details' : 'queue';
    setTab(next);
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
        <span class="studio-brand">
          <span aria-hidden="true" class="studio-brand__dot" />
          Pear Studio
        </span>
      </header>

      <Show fallback={<EmptyState model={m} />} when={m.track()}>
        {(track) => (
          <>
            <main class="studio-main">
              <div class="studio-main__hero">
                <For each={[track()]}>
                  {(current) => (
                    <div class="studio-track">
                      <NowPlayingHero model={m} track={current} />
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
                      onClick={() => setTab('queue')}
                      role="tab"
                      tabIndex={tab() === 'queue' ? 0 : -1}
                      type="button"
                    >
                      <QueueIcon size={14} />
                      Up next
                      <Show when={upNext().length > 0}>
                        <span class="studio-tab__count">{upNext().length}</span>
                      </Show>
                    </button>
                    <button
                      aria-controls="studio-panel-details"
                      aria-selected={tab() === 'details'}
                      class="studio-tab"
                      data-tab="details"
                      id="studio-tab-details"
                      onClick={() => setTab('details')}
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
                  <Show
                    fallback={
                      <div class="studio-panel__empty">
                        <QueueIcon size={24} />
                        <p>You're at the end of the queue.</p>
                        <span>
                          Autoplay will keep the music going from here.
                        </span>
                      </div>
                    }
                    when={upNext().length > 0}
                  >
                    <ol class="studio-queue-list">
                      <For each={upNext()}>
                        {(entry) => (
                          <li>
                            <QueueRow entry={entry} model={m} />
                          </li>
                        )}
                      </For>
                    </ol>
                  </Show>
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

              <div class="studio-deck__side studio-deck__side--right">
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
