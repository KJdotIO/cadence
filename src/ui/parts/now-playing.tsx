import {
  createEffect,
  createMemo,
  createSignal,
  type JSX,
  on,
  onCleanup,
  onMount,
  Show,
} from 'solid-js';

import { artAddress, bestArt } from './art';
import { Chapters } from './chapters';
import { Controls, LikeButton, Volume } from './controls';
import { Icon } from './icons';
import { Lyrics } from './lyrics';
import { songMenu } from './menus';
import { Link, Names } from './names';
import { Queue } from './queue';
import { SeekBar } from './seek-bar';
import { Slide } from './slide';
import { Video } from './video';

import { attended, type Panel, player, queue, say, settings } from '../client';
import { NEUTRAL, type Palette, readPalette } from '../colour';
import { calm, createFlight, spring } from '../motion';

/** Holds a value until its picture is ready, so nothing flashes. */
export const createCover = () => {
  const [cover, setCover] = createSignal<{
    art?: string;
    palette: Palette;
  }>({ palette: NEUTRAL });
  let turn = 0;
  const address = createMemo(() => player().song?.art);
  createEffect(
    on(address, async (now) => {
      const mine = ++turn;
      const [palette, art] = await Promise.all([
        readPalette(artAddress(now, 60)),
        bestArt(player().song, 600),
      ]);
      if (mine === turn) setCover({ art, palette });
    }),
  );
  return cover;
};

/** Fades from one picture or colour to the next. */
function Fade<T>(props: {
  value: T;
  key: string;
  time: number;
  children: (value: T) => JSX.Element;
}): JSX.Element {
  let box!: HTMLDivElement;
  let last = 0;
  const key = createMemo(() => props.key);
  createEffect(
    on(key, () => {
      const layer = document.createElement('div');
      layer.className = 'fade-layer';
      layer.append(props.children(props.value) as Node);
      const now = performance.now();
      // Skipping quickly shows each cover at once instead of a blur of fades.
      const quick = now - last < 400;
      last = now;
      if (!box.firstChild || quick || calm()) {
        box.replaceChildren(layer);
        return;
      }
      box.append(layer);
      void layer
        .animate([{ opacity: 0 }, { opacity: 1 }], {
          duration: props.time,
          easing: 'ease',
        })
        .finished.then(() => {
          while (layer.previousSibling) layer.previousSibling.remove();
        });
    }),
  );
  return <div class="fade" ref={box} />;
}

type RoomProps = {
  open: boolean;
  panel: Panel;
  setPanel: (panel: Panel) => void;
  onClose: () => void;
  /** Called when it has gone, so that it can be taken away. */
  onGone: () => void;
  /** Where the artwork comes from. */
  origin: () => HTMLElement | undefined;
  /** Shortcuts open it at once: movement is for the pointer. */
  still: boolean;
};

/**
 * Brings the artwork from the bar into the room and takes it back. The room
 * says how it looks open and closed with `data-state`.
 */
const createArrival = (
  props: RoomProps,
  parts: { room: () => HTMLElement; art: () => HTMLElement; radius: number },
) => {
  const flight = createFlight({ here: parts.radius, there: 6 });
  const [settled, setSettled] = createSignal(false);

  const showArt = (away: boolean) => {
    const from = props.origin();
    if (from) from.style.visibility = away ? 'hidden' : '';
  };

  const enter = async () => {
    const origin = props.origin();
    parts.room().dataset.state = 'open';
    showArt(true);
    if (calm() || props.still || !origin) {
      // It may have been on its way out.
      flight.stop();
      setSettled(true);
      return;
    }
    const box = origin.getBoundingClientRect();
    if (await flight.fly(parts.art(), box, 'here', spring.room)) {
      setSettled(true);
    }
  };

  const leave = async () => {
    const origin = props.origin();
    setSettled(false);
    parts.room().dataset.state = 'closed';
    if (calm() || props.still || !origin) {
      showArt(false);
      if (!props.still) await new Promise((done) => setTimeout(done, 160));
      if (!props.open) props.onGone();
      return;
    }
    const box = origin.getBoundingClientRect();
    if (await flight.fly(parts.art(), 'here', box, spring.snap)) {
      showArt(false);
      props.onGone();
    }
  };

  onMount(() => {
    // One frame closed, so that the change to open can be seen.
    parts.room().getBoundingClientRect();
    createEffect(
      on(
        () => props.open,
        (open) => void (open ? enter() : leave()),
      ),
    );
    parts.room().focus({ preventScroll: true });
  });
  onCleanup(() => showArt(false));
  return settled;
};

/**
 * Now Playing. The artwork is one object that lives in the bar and moves here,
 * and everything else arrives around it.
 */
export function NowPlaying(props: RoomProps): JSX.Element {
  let room!: HTMLElement;
  let art!: HTMLDivElement;
  let stage!: HTMLDivElement;

  // The lyrics line up with this column, and its height changes with the song.
  onMount(() => {
    const sizes = new ResizeObserver(() =>
      room.style.setProperty('--stage', `${stage.offsetHeight}px`),
    );
    sizes.observe(stage);
    onCleanup(() => sizes.disconnect());
  });
  const cover = createCover();
  const settled = createArrival(props, {
    room: () => room,
    art: () => art,
    radius: 12,
  });

  const toggle = (panel: Panel) =>
    props.setPanel(props.panel === panel ? null : panel);
  const waiting = () => queue().entries.length - queue().index - 1;
  // An episode's picture is often a wide frame, which a square would cut.
  const [wide, setWide] = createSignal(false);
  const measure = (event: Event) => {
    const { naturalWidth, naturalHeight } = event.target as HTMLImageElement;
    setWide(
      player().song?.kind === 'episode' && naturalWidth > naturalHeight * 1.3,
    );
  };
  const [preferVideo, setPreferVideo] = createSignal(false);
  const [failedVideoId, setFailedVideoId] = createSignal<string | null>(null);
  const [videoWanted, setVideoWanted] = createSignal(false);
  const [videoMounted, setVideoMounted] = createSignal(false);
  const [videoReady, setVideoReady] = createSignal(false);
  const [idle, setIdle] = createSignal(false);
  let leaving: number | undefined;
  let idleTimer: number | undefined;

  const stopLeaving = () => {
    clearTimeout(leaving);
    leaving = undefined;
  };
  const stopIdle = () => {
    clearTimeout(idleTimer);
    idleTimer = undefined;
  };
  const forgetVideo = () => {
    stopLeaving();
    setVideoWanted(false);
    setVideoMounted(false);
    setVideoReady(false);
  };
  const leaveVideo = () => {
    setVideoWanted(false);
    if (!videoMounted() || leaving !== undefined) return;
    leaving = window.setTimeout(() => {
      setVideoMounted(false);
      setVideoReady(false);
      leaving = undefined;
    }, 240);
  };
  const startVideo = () => {
    if (!player().hasVideo || player().status === 'error') return;
    stopLeaving();
    setVideoMounted(true);
    setVideoWanted(true);
  };
  const chooseVideo = (on: boolean) => {
    setPreferVideo(on);
    if (on) {
      setFailedVideoId(null);
      startVideo();
    } else {
      leaveVideo();
    }
  };
  const videoFailed = () => {
    setFailedVideoId(player().song?.id ?? null);
    forgetVideo();
    say('This video couldn’t be shown. The audio is still playing.', {
      tone: 'error',
    });
  };
  const canIdle = () =>
    videoWanted() &&
    videoReady() &&
    !props.panel &&
    player().status === 'playing';
  const wake = () => {
    setIdle(false);
    stopIdle();
    if (!canIdle()) return;
    idleTimer = window.setTimeout(() => {
      if (canIdle()) setIdle(true);
    }, 2600);
  };

  let sounding: string | null | undefined;
  createEffect(() => {
    const id = player().song?.id ?? null;
    if (sounding === undefined) {
      sounding = id;
      return;
    }
    if (id === sounding) return;
    sounding = id;
    setFailedVideoId(null);
    if (videoMounted() || videoWanted()) forgetVideo();
  });
  createEffect(() => {
    const current = player();
    const id = current.song?.id ?? null;
    if (
      preferVideo() &&
      current.hasVideo &&
      current.status !== 'error' &&
      id !== failedVideoId()
    ) {
      if (!videoWanted()) startVideo();
    } else if (videoWanted() && !current.hasVideo) {
      leaveVideo();
    }
  });
  createEffect(() => {
    if (!canIdle()) {
      stopIdle();
      setIdle(false);
    } else if (idleTimer === undefined && !idle()) {
      idleTimer = window.setTimeout(() => {
        if (canIdle()) setIdle(true);
      }, 2600);
    }
  });
  onCleanup(() => {
    clearTimeout(leaving);
    clearTimeout(idleTimer);
  });

  const menu = (event: MouseEvent): void => {
    const { song, uid } = player();
    if (song)
      songMenu(event, song, { uid: uid ?? undefined, onGo: props.onClose });
  };

  return (
    <section
      aria-label="Now Playing"
      class="room"
      data-idle={idle() ? '' : undefined}
      data-moving={player().status === 'playing' && attended() ? '' : undefined}
      data-panel={props.panel ?? undefined}
      data-state="closed"
      data-still={props.still ? '' : undefined}
      data-video={videoMounted() ? '' : undefined}
      data-video-mode={videoWanted() ? '' : undefined}
      data-video-ready={videoWanted() && videoReady() ? '' : undefined}
      data-wide={wide() ? '' : undefined}
      onKeyDown={wake}
      onPointerDown={wake}
      onPointerMove={wake}
      ref={room}
      style={{ '--fill': cover().palette.fill ?? 'rgb(255 255 255 / 0.92)' }}
      tabindex="-1"
    >
      <div class="room-wash">
        <Fade
          key={cover().palette.wash.join()}
          time={600}
          value={cover().palette.wash}
        >
          {(wash) => (
            <div
              class="wash"
              style={{ '--a': wash[0], '--b': wash[1], '--c': wash[2] }}
            >
              {/* Small layers, scaled up, so that they cost little. */}
              <Show when={settings().ambience && !settings().lighter}>
                <i class="pool" />
                <i class="pool" />
                <i class="pool" />
              </Show>
            </div>
          )}
        </Fade>
      </div>

      <header class="room-top drag">
        <button
          aria-label="Close Now Playing"
          class="icon-button"
          onClick={() => props.onClose()}
          title="Close"
          type="button"
        >
          <Icon name="down" size={18} />
        </button>
        <Show when={player().hasVideo && player().status !== 'error'}>
          <div
            aria-label="Picture"
            class="room-picture-choice"
            data-loading={videoWanted() && !videoReady() ? '' : undefined}
            data-video={videoWanted() ? '' : undefined}
            role="group"
          >
            <span aria-hidden="true" class="picture-pill" />
            <button
              aria-pressed={!videoWanted()}
              class="picture-option"
              onClick={() => chooseVideo(false)}
              type="button"
            >
              Artwork
            </button>
            <button
              aria-busy={videoWanted() && !videoReady()}
              aria-pressed={videoWanted()}
              class="picture-option"
              onClick={() => chooseVideo(true)}
              type="button"
            >
              Video
            </button>
          </div>
        </Show>
        <div class="room-tools">
          <button
            aria-label={
              player().song?.kind === 'episode' ? 'Transcript' : 'Lyrics'
            }
            aria-pressed={props.panel === 'lyrics'}
            class="icon-button"
            onClick={() => toggle('lyrics')}
            title={player().song?.kind === 'episode' ? 'Transcript' : 'Lyrics'}
            type="button"
          >
            <Icon name="lyrics" size={18} />
          </button>
          <button
            aria-label={`Queue, ${waiting()} waiting`}
            aria-pressed={props.panel === 'queue'}
            class="icon-button"
            onClick={() => toggle('queue')}
            title="Queue"
            type="button"
          >
            <Icon name="queue" size={18} />
          </button>
          <Volume />
        </div>
      </header>

      <div class="room-stage" ref={stage}>
        <div
          class="room-art"
          data-paused={
            player().status === 'paused' && settled() ? '' : undefined
          }
          onContextMenu={menu}
          ref={art}
        >
          <div class="room-cover">
            <Fade key={cover().art ?? 'none'} time={240} value={cover().art}>
              {(address) =>
                address ? (
                  <img
                    alt=""
                    crossorigin="anonymous"
                    onLoad={measure}
                    src={address}
                  />
                ) : (
                  <div class="room-nothing">
                    <Icon name="note" size={96} />
                  </div>
                )
              }
            </Fade>
            <Show when={videoMounted() ? player().song : null}>
              {(song) => (
                <Video
                  id={song().id}
                  onFail={videoFailed}
                  onReady={() => setVideoReady(true)}
                />
              )}
            </Show>
          </div>
        </div>
        <div class="room-below">
          <Chapters />
          <div class="room-names" onContextMenu={menu}>
            <div>
              <h1>
                <Slide words={player().song?.title ?? ''} />
              </h1>
              <Show
                fallback={
                  <p class="bar-error clip" role="alert" title={player().error}>
                    {player().error}
                  </p>
                }
                when={player().status !== 'error'}
              >
                <p class="clip">
                  <Show when={player().song}>
                    {(song) => <Names of={song()} onGo={props.onClose} />}
                  </Show>
                  <Show when={player().song?.album}>
                    {(album) => (
                      <span>
                        {' · '}
                        <Show fallback={album()} when={player().song?.albumId}>
                          {(id) => (
                            <Link onGo={props.onClose} to={id()}>
                              {album()}
                            </Link>
                          )}
                        </Show>
                      </span>
                    )}
                  </Show>
                </p>
              </Show>
            </div>
            <LikeButton size={22} />
            <Show when={player().song}>
              {(song) => (
                <button
                  aria-haspopup="menu"
                  aria-label={`More for ${song().title}`}
                  class="icon-button"
                  onClick={menu}
                  title="More"
                  type="button"
                >
                  <Icon name="more" size={20} />
                </button>
              )}
            </Show>
          </div>
          <SeekBar class="seek-room" />
          <Controls size="room" />
        </div>
      </div>

      <aside
        aria-label={props.panel === 'queue' ? 'Queue' : 'Lyrics'}
        class="room-panel"
        inert={!props.panel}
      >
        <Show when={props.panel === 'lyrics'}>
          <Lyrics />
        </Show>
        <Show when={props.panel === 'queue'}>
          <Queue onGo={props.onClose} />
        </Show>
      </aside>
    </section>
  );
}
