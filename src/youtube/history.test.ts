import { expect, test } from '@playwright/test';

import { createHistory } from './history';

import type { Transport } from './transport';

const account = (name: string, sent: string[]) =>
  ({
    request: async () => ({
      playbackTracking: {
        videostatsPlaybackUrl: { baseUrl: `https://a.test/start?who=${name}` },
        videostatsWatchtimeUrl: { baseUrl: `https://a.test/watch?who=${name}` },
      },
    }),
    ping: async (url: string) => {
      sent.push(`${name} ${new URL(url).searchParams.get('who')}`);
    },
  }) as unknown as Transport;

const at = (position: number) => ({
  id: 'a',
  position,
  duration: 200,
  playing: true,
});

test('a listen never moves to another account', async () => {
  const sent: string[] = [];
  let now = account('first', sent);
  const history = createHistory(() => now);
  history.report(at(1));
  history.report(at(4));
  now = account('second', sent);
  history.end();
  await expect.poll(() => sent).toEqual(['first first', 'first first']);
});

test('a dropped listen says nothing more', async () => {
  const sent: string[] = [];
  const history = createHistory(() => account('first', sent));
  history.report(at(1));
  history.report(at(4));
  history.drop();
  history.end();
  await new Promise((done) => setTimeout(done, 20));
  expect(sent).toEqual([]);
});
