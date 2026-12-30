import { expect, test } from '@playwright/test';

import { createStreams, readAddress } from './stream';

const format = (itag: number, size: number) => ({
  itag,
  url: `https://media.test/${itag}?expire=9999999999`,
  mimeType: 'audio/webm; codecs="opus"',
  contentLength: String(size),
});
const playable = (size: number) => ({
  playabilityStatus: { status: 'OK' },
  streamingData: { adaptiveFormats: [format(140, size), format(251, size)] },
});

test('takes Opus before AAC, and nothing from a refusal', () => {
  expect(readAddress(playable(5), 0)?.url).toContain('/251');
  expect(
    readAddress({ playabilityStatus: { status: 'LOGIN_REQUIRED' } }, 0),
  ).toBeNull();
});

test('fetches the sound in pieces and answers the range asked for', async () => {
  const MB = 1 << 20;
  const size = 2 * MB + 10;
  const ranges: string[] = [];
  const streams = createStreams({
    fetch: async (url, init) => {
      if (url.endsWith('sw.js_data')) {
        const row = [];
        row[13] = 'visitor';
        return new Response(`)]}'\n${JSON.stringify([[0, 0, [[row]]]])}`);
      }
      if (url.includes('/player')) return Response.json(playable(size));
      const range = new Headers(init?.headers).get('range')!;
      ranges.push(range);
      const [from = 0, to = 0] = range.slice(6).split('-').map(Number);
      return new Response(new Uint8Array(to - from + 1), { status: 206 });
    },
  });
  const reply = await streams.serve('a', 'bytes=10-');
  expect(reply.status).toBe(206);
  expect(reply.headers.get('content-range')).toBe(
    `bytes 10-${size - 1}/${size}`,
  );
  expect((await reply.arrayBuffer()).byteLength).toBe(size - 10);
  expect(ranges).toEqual([
    `bytes=10-${MB + 9}`,
    `bytes=${MB + 10}-${2 * MB + 9}`,
  ]);
});

test('turns to the fallback for what is refused', async () => {
  const other = {
    url: 'https://media.test/other',
    type: 'audio/mp4',
    size: 1,
    loudness: 0,
    expires: Date.now() + 3_600_000,
  };
  const streams = createStreams({
    fetch: async (url) => {
      if (!url.endsWith('sw.js_data')) return Response.json({});
      const row = [];
      row[13] = 'visitor';
      return new Response(`)]}'\n${JSON.stringify([[0, 0, [[row]]]])}`);
    },
    fallback: async () => other,
  });
  expect(await streams.address('a')).toEqual(other);
});
