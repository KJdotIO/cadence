import { runInNewContext } from 'node:vm';

import { expect, test } from '@playwright/test';

import { install, type PageApi } from './page';

/** Runs what the adapter puts in YouTube Music's page, on a pretend player. */
const setUp = () => {
  const player = {
    isConnected: true,
    length: 187,
    speed: 1,
    getPlaybackRate: (): number => player.speed,
    setPlaybackRate: (rate: number) => {
      player.speed = rate;
    },
    about: { videoId: 'a', lengthSeconds: '187' },
    getVideoData: () => ({ video_id: 'a' }),
    getPlayerState: () => 1,
    getCurrentTime: () => 60,
    getDuration: () => player.length,
    getPlayerResponse: () => ({ videoDetails: player.about }),
  };
  const page: Record<string, unknown> = {
    postMessage: () => undefined,
    location: { origin: '' },
    setTimeout: () => 0,
  };
  const outside = {
    window: page,
    document: {
      querySelector: (what: string) =>
        what === '#movie_player' ? player : null,
    },
    navigator: { mediaSession: { setActionHandler: () => undefined } },
    setInterval: () => 0,
  };
  // It stands alone, so its source text can run with another outside.
  runInNewContext(`(${install.toString()})()`, { ...outside, performance });
  return { player, api: page.cadence as PageApi };
};

test('the YouTube page reports the speed the player actually accepted', () => {
  const { api, player } = setUp();
  api.speed(1.5);
  expect(player.speed).toBe(1.5);
  player.speed = 1.25;
  expect(api.read().speed).toBe(1.25);
});

test('a song is as long as it is, not as long as the stream', () => {
  const { player, api } = setUp();
  expect(api.read().duration).toBe(187);
  // The start of the next song has arrived.
  player.length = 207;
  expect(api.read().duration).toBe(187);
  // Also when the player tells about the next song already.
  player.about = { videoId: 'b', lengthSeconds: '153' };
  expect(api.read().duration).toBe(187);
});

test('a song without a known length has the length of the player', () => {
  const { player, api } = setUp();
  player.about = { videoId: 'a', lengthSeconds: '0' };
  expect(api.read().duration).toBe(187);
});

test('silences an ad and runs it to its end, with ad blocking on', () => {
  const ad = (blocking: boolean) => {
    const video = { muted: false, duration: 30, currentTime: 0 };
    const posted: unknown[] = [];
    const player = {
      isConnected: true,
      classList: { contains: () => true },
      querySelector: () => video,
      getVideoData: () => ({ video_id: 'a' }),
      getPlayerState: () => 1,
      getCurrentTime: () => 1,
      getDuration: () => 30,
    };
    runInNewContext(`(${install.toString()})()`, {
      window: {
        cadenceBlockAds: blocking,
        postMessage: (message: unknown) => posted.push(message),
        location: { origin: '' },
        setTimeout: () => 0,
      },
      document: {
        querySelector: (what: string) => {
          return what === '#movie_player' ? player : null;
        },
      },
      navigator: { mediaSession: { setActionHandler: () => undefined } },
      setInterval: () => 0,
      performance,
    });
    return { video, posted: posted.length };
  };
  expect(ad(true)).toEqual({
    video: { muted: true, duration: 30, currentTime: 30 },
    posted: 0,
  });
  expect(ad(false).video).toEqual({
    muted: false,
    duration: 30,
    currentTime: 0,
  });
});

test('stops a song that the page starts by itself', () => {
  let paused = 0;
  const player = {
    isConnected: true,
    getVideoData: () => ({ video_id: 'restored' }),
    getPlayerState: () => 1,
    getCurrentTime: () => 3,
    getDuration: () => 200,
    pauseVideo: () => void paused++,
  };
  runInNewContext(`(${install.toString()})()`, {
    window: {
      postMessage: () => undefined,
      location: { origin: '' },
      setTimeout: () => 0,
    },
    document: {
      querySelector: (what: string) =>
        what === '#movie_player' ? player : null,
    },
    navigator: { mediaSession: { setActionHandler: () => undefined } },
    setInterval: () => 0,
    performance,
  });
  expect(paused).toBe(1);
});

test('only a sustained clock stop during playback or buffering signals a stall', () => {
  let position = 12;
  let time = 0;
  let state = 1;
  let ad = false;
  let seeking = false;
  let stalls = 0;
  let tick = () => {};
  const player = {
    isConnected: true,
    getPlayerState: () => state,
    getVideoData: () => ({ video_id: 'a' }),
    getCurrentTime: () => position,
    getDuration: () => 100,
    classList: { contains: () => ad },
    querySelector: () => ({ seeking }),
    playVideo: () => {},
    pauseVideo: () => {},
  };
  const page: Record<string, unknown> = {
    postMessage: ({
      cadence,
    }: {
      cadence: { reading?: { stalled?: boolean } };
    }) => {
      if (cadence.reading?.stalled) stalls++;
    },
    location: { origin: '' },
    setTimeout: (next: () => void) => {
      tick = next;
      return 1;
    },
  };
  runInNewContext(`(${install.toString()})()`, {
    window: page,
    document: { querySelector: () => player },
    navigator: { mediaSession: { setActionHandler: () => {} } },
    setInterval: () => 0,
    clearTimeout: () => {},
    performance: { now: () => time },
  });
  const api = page.cadence as PageApi;
  const wait = (seconds: number) => {
    for (let i = 0; i < seconds; i++) {
      time += 1000;
      tick();
    }
  };
  api.resume();
  position++;
  wait(5);
  time += 90_000;
  wait(6);
  ad = true;
  wait(12);
  ad = false;
  seeking = true;
  wait(12);
  seeking = false;
  state = 3;
  wait(4);
  state = 1;
  position++;
  wait(4);
  api.pause();
  wait(12);
  api.resume();
  position = 99;
  wait(12);
  expect(stalls).toBe(0);
  position = 23;
  wait(12);
  expect(stalls).toBe(1);
  position++;
  state = 3;
  wait(12);
  expect(stalls).toBe(2);
});
