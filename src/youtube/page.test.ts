import { runInNewContext } from 'node:vm';

import { expect, test } from '@playwright/test';

import { install, type PageApi } from './page';

/** Runs what the adapter puts in YouTube Music's page, on a pretend player. */
const setUp = () => {
  const player = {
    isConnected: true,
    length: 187,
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
