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
