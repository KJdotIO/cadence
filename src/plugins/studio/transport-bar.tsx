import {
  Show,
  createEffect,
  createMemo,
  createSignal,
  type JSX,
} from 'solid-js';
import { render } from 'solid-js/web';

import {
  ExpandIcon,
  HeartFilledIcon,
  HeartIcon,
  LyricsIcon,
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
import { formatTime } from './model';

import type { StudioView } from './types';

function TransportBarContent(props: { model: StudioView }): JSX.Element {
  // oxlint-disable-next-line solid/reactivity -- StudioView is a stable facade over signals.
  const m = props.model;
  const [scrubTime, setScrubTime] = createSignal<number | null>(null);
  let seekWrapRef: HTMLDivElement | undefined;
  let seekTooltipRef: HTMLSpanElement | undefined;
  let seekGhostRef: HTMLSpanElement | undefined;
  let lastVideoId = '';

  createEffect(() => {
    const id = m.track()?.videoId ?? '';
    if (id !== lastVideoId) {
      lastVideoId = id;
      setScrubTime(null);
    }
  });

  const displayTime = createMemo(() => {
    const value = scrubTime() ?? m.currentTime();
    return Math.max(0, Math.min(value, Math.max(m.duration(), 0)));
  });

  const elapsedSec = createMemo(() => Math.floor(displayTime()));
  const remainingSec = createMemo(() =>
    Math.max(Math.floor(m.duration()) - elapsedSec(), 0),
  );

  const progressFraction = createMemo(() => {
    const dur = m.duration();
    if (dur <= 0) return 0;
    return Math.max(0, Math.min(1, displayTime() / dur));
  });

  const volumePercent = createMemo(() =>
    m.muted() ? 0 : Math.max(0, Math.min(100, m.volume())),
  );

  const updateSeekHover = (clientX: number) => {
    if (!seekWrapRef || !seekTooltipRef || !seekGhostRef) return;
    const rect = seekWrapRef.getBoundingClientRect();
    if (rect.width <= 0) return;
    const fraction = Math.max(
      0,
      Math.min(1, (clientX - rect.left) / rect.width),
    );
    const clampedX = Math.max(
      24,
      Math.min(rect.width - 24, fraction * rect.width),
    );
    const seconds = fraction * Math.max(m.duration(), 0);

    seekTooltipRef.textContent = formatTime(seconds);
    seekTooltipRef.style.transform = `translate3d(${clampedX}px, 0, 0) translateX(-50%)`;
    seekTooltipRef.dataset.visible = 'true';
    seekGhostRef.style.transform = `scaleX(${fraction})`;
    seekGhostRef.dataset.visible = 'true';
  };

  const hideSeekHover = () => {
    if (seekTooltipRef) seekTooltipRef.dataset.visible = 'false';
    if (seekGhostRef) seekGhostRef.dataset.visible = 'false';
  };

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
    <Show when={!m.isOpen() ? m.track() : null}>
      {(track) => (
        <section aria-label="Cadence playback bar" class="cadence-bar">
          <div
            class="cadence-bar__seek-wrap"
            onPointerLeave={hideSeekHover}
            onPointerMove={(event) => updateSeekHover(event.clientX)}
            ref={(el) => {
              seekWrapRef = el;
            }}
          >
            <span
              aria-hidden="true"
              class="cadence-bar__seek-tooltip"
              data-visible="false"
              ref={(el) => {
                seekTooltipRef = el;
              }}
            >
              0:00
            </span>
            <span aria-hidden="true" class="cadence-bar__seek-rail">
              <span
                class="cadence-bar__seek-ghost"
                data-visible="false"
                ref={(el) => {
                  seekGhostRef = el;
                }}
              />
              <span
                class="cadence-bar__seek-fill"
                style={{ transform: `scaleX(${progressFraction()})` }}
              />
            </span>
            <input
              aria-label="Seek"
              aria-valuetext={`${formatTime(elapsedSec())} of ${formatTime(m.duration())}`}
              class="cadence-bar__seek"
              max={Math.max(m.duration(), 0.1)}
              min="0"
              onChange={(event) => seekValue(event.currentTarget.value)}
              onInput={(event) => {
                setScrubTime(Number(event.currentTarget.value));
              }}
              step="0.1"
              type="range"
              value={displayTime()}
            />
          </div>

          <div class="cadence-bar__left">
            <button
              aria-label={`Open Now Playing: ${track().title} by ${track().artist}`}
              class="cadence-bar__track"
              onClick={() => m.open(true)}
              title="Open Now Playing (⌘⇧F)"
              type="button"
            >
              <Show
                fallback={
                  <span class="cadence-bar__art cadence-bar__art--empty">
                    <MusicIcon size={18} />
                  </span>
                }
                when={track().artwork}
              >
                <img
                  alt=""
                  class="cadence-bar__art"
                  draggable={false}
                  src={track().artwork ?? ''}
                />
              </Show>
              <span class="cadence-bar__meta">
                <span class="cadence-bar__title">{track().title}</span>
                <span class="cadence-bar__artist">{track().artist}</span>
              </span>
            </button>

            <button
              aria-label={m.liked() ? 'Unlike song' : 'Like song'}
              aria-pressed={m.liked()}
              class="cadence-bar__btn cadence-bar__like"
              classList={{ 'cadence-bar__like--active': m.liked() }}
              onClick={() => m.toggleLike()}
              title={m.liked() ? 'Unlike' : 'Like'}
              type="button"
            >
              <Show fallback={<HeartIcon size={16} />} when={m.liked()}>
                <HeartFilledIcon size={16} />
              </Show>
            </button>
          </div>

          <div class="cadence-bar__center">
            <div class="cadence-bar__controls">
              <button
                aria-label="Shuffle"
                aria-pressed={m.shuffle()}
                class="cadence-bar__btn cadence-bar__btn--secondary"
                classList={{ 'cadence-bar__btn--on': m.shuffle() }}
                onClick={() => m.toggleShuffle()}
                title={m.shuffle() ? 'Shuffle on' : 'Shuffle off'}
                type="button"
              >
                <ShuffleIcon size={16} />
              </button>

              <button
                aria-label="Previous song"
                class="cadence-bar__btn cadence-bar__btn--transport"
                onClick={() => m.previous()}
                title="Previous song"
                type="button"
              >
                <PreviousIcon size={18} />
              </button>

              <button
                aria-label={m.isPlaying() ? 'Pause' : 'Play'}
                class="cadence-bar__play"
                onClick={() => m.togglePlay()}
                title={m.isPlaying() ? 'Pause' : 'Play'}
                type="button"
              >
                <Show fallback={<PlayIcon size={19} />} when={m.isPlaying()}>
                  <PauseIcon size={19} />
                </Show>
              </button>

              <button
                aria-label="Next song"
                class="cadence-bar__btn cadence-bar__btn--transport"
                onClick={() => m.next()}
                title="Next song"
                type="button"
              >
                <NextIcon size={18} />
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
                class="cadence-bar__btn cadence-bar__btn--secondary"
                classList={{ 'cadence-bar__btn--on': m.repeat() !== 'NONE' }}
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
                  fallback={<RepeatIcon size={16} />}
                  when={m.repeat() === 'ONE'}
                >
                  <RepeatOneIcon size={16} />
                </Show>
              </button>
            </div>

            <div class="cadence-bar__times">
              <span class="cadence-bar__time">{formatTime(elapsedSec())}</span>
              <span aria-hidden="true" class="cadence-bar__time-sep">
                /
              </span>
              <span class="cadence-bar__time">
                −{formatTime(remainingSec())}
              </span>
            </div>
          </div>

          <div class="cadence-bar__right">
            <div class="cadence-bar__volume" onWheel={handleVolumeWheel}>
              <button
                aria-label={m.muted() ? 'Unmute' : 'Mute'}
                aria-pressed={m.muted()}
                class="cadence-bar__btn"
                onClick={() => m.toggleMute()}
                title={m.muted() ? 'Unmute' : 'Mute'}
                type="button"
              >
                <Show fallback={<VolumeIcon size={16} />} when={m.muted()}>
                  <VolumeMuteIcon size={16} />
                </Show>
              </button>
              <input
                aria-label="Volume"
                aria-valuetext={`${Math.round(m.volume())} percent`}
                class="cadence-bar__vol-range"
                max="100"
                min="0"
                onInput={(event) =>
                  m.setVolume(Number(event.currentTarget.value))
                }
                step="1"
                style={{ '--cadence-volume': `${volumePercent()}%` }}
                type="range"
                value={m.muted() ? 0 : m.volume()}
              />
            </div>

            <span aria-hidden="true" class="cadence-bar__divider" />

            <button
              aria-label="Open Lyrics"
              class="cadence-bar__btn cadence-bar__btn--rail"
              onClick={() => m.open(true, 'lyrics')}
              title="Lyrics"
              type="button"
            >
              <LyricsIcon size={16} />
            </button>

            <button
              aria-label="Open Up next queue"
              class="cadence-bar__btn cadence-bar__btn--rail"
              onClick={() => m.open(true, 'queue')}
              title="Up next"
              type="button"
            >
              <QueueIcon size={16} />
            </button>

            <button
              aria-label="Open Now Playing"
              class="cadence-bar__btn"
              onClick={() => m.open(true)}
              title="Now Playing (⌘⇧F)"
              type="button"
            >
              <ExpandIcon size={17} />
            </button>
          </div>
        </section>
      )}
    </Show>
  );
}

export function mountTransportBar(
  mount: HTMLElement,
  model: StudioView,
): () => void {
  return render(() => <TransportBarContent model={model} />, mount);
}
