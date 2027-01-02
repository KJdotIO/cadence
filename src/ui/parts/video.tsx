import { createEffect, onCleanup, onMount, type JSX } from 'solid-js';

import { exact, player, send } from '../client';

import type shaka from 'shaka-player';

/** How far the picture may drift before it is nudged, and before it is moved. */
const NUDGE = 0.045;
const MOVE = 0.5;
/** The picture is checked this often while it plays. */
const CHECK = 500;
let scheme = false;

/**
 * The muted picture for a video. Sound stays in the hidden audio page; this
 * follows that clock, so leaving it cannot interrupt the music.
 */
export function Video(props: {
  id: string;
  onReady: () => void;
  onFail: () => void;
}): JSX.Element {
  let screen!: HTMLVideoElement;
  let engine: shaka.Player | null = null;
  let alive = true;
  let loaded = false;
  let timer: number | undefined;

  const follow = () => {
    if (!alive || !loaded || screen.seeking) return;
    if (document.hidden) {
      if (!screen.paused) screen.pause();
      return;
    }
    const state = player();
    const want = exact();
    const speed = state.speed ?? 1;
    if (state.status !== 'playing') {
      if (!screen.paused) screen.pause();
      if (Math.abs(want - screen.currentTime) > NUDGE)
        screen.currentTime = want;
      screen.playbackRate = speed;
      return;
    }
    if (screen.paused) {
      screen.currentTime = want;
      screen.playbackRate = speed;
      void screen.play().catch(() => undefined);
      return;
    }
    const drift = want - screen.currentTime;
    if (Math.abs(drift) > MOVE) {
      screen.currentTime = want;
      screen.playbackRate = speed;
    } else if (Math.abs(drift) > NUDGE) {
      screen.playbackRate = speed * (drift > 0 ? 1.03 : 0.97);
    } else if (screen.playbackRate !== speed) {
      screen.playbackRate = speed;
    }
  };

  const ready = () => {
    if (!alive || loaded) return;
    loaded = true;
    screen.currentTime = exact();
    screen.playbackRate = player().speed ?? 1;
    props.onReady();
    follow();
  };

  const visible = () => {
    if (document.hidden) {
      if (!screen.paused) screen.pause();
      return;
    }
    follow();
  };

  onMount(() => {
    screen.muted = true;
    screen.playsInline = true;
    screen.disablePictureInPicture = true;
    screen.addEventListener('loadeddata', ready);
    screen.addEventListener('seeked', follow);
    screen.addEventListener('error', props.onFail);
    document.addEventListener('visibilitychange', visible);
    timer = window.setInterval(follow, CHECK);
    createEffect(() => {
      // Every player report and every seek and pause changes this.
      player();
      follow();
    });

    void (async () => {
      try {
        const shaka = (await import('shaka-player')).default;
        if (!alive) return;
        shaka.polyfill.installAll();
        if (!scheme) {
          const fetch = shaka.net.HttpFetchPlugin.parse.bind(
            shaka.net.HttpFetchPlugin,
          ) as unknown as shaka.extern.SchemePlugin;
          shaka.net.NetworkingEngine.registerScheme('cadence-media', fetch);
          scheme = true;
        }
        if (!shaka.Player.isBrowserSupported()) throw new Error('No MSE');
        engine = new shaka.Player();
        await engine.attach(screen);
        engine.addEventListener('error', (event) => {
          const detail = (event as { detail?: { severity?: number } }).detail;
          if (detail?.severity !== shaka.util.Error.Severity.CRITICAL) return;
          if (alive) props.onFail();
        });
        engine.configure({
          streaming: {
            bufferBehind: 30,
            bufferingGoal: 30,
            rebufferingGoal: 2,
          },
        });
        await engine.load(
          `cadence-media://local/video/${encodeURIComponent(props.id)}`,
          exact(),
          'application/dash+xml',
        );
      } catch {
        if (alive) props.onFail();
      }
    })();

    onCleanup(() => {
      alive = false;
      clearInterval(timer);
      screen.removeEventListener('loadeddata', ready);
      screen.removeEventListener('seeked', follow);
      screen.removeEventListener('error', props.onFail);
      document.removeEventListener('visibilitychange', visible);
      const old = engine;
      engine = null;
      loaded = false;
      if (old) void old.destroy().catch(() => undefined);
    });
  });

  return (
    <video
      aria-label={
        player().song?.title ? `Video for ${player().song!.title}` : 'Video'
      }
      class="room-video"
      muted
      onClick={() => void send('toggle')}
      playsinline
      ref={screen}
      tabindex="-1"
    />
  );
}
