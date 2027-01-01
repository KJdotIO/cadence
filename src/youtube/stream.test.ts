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

// Some visitors are in an experiment that refuses everything past the first
// minute. It stays with the visitor, so only a new one gets further.
test('asks as a new visitor when the sound is refused partway', async () => {
  const MB = 1 << 20;
  let visitors = 0;
  const streams = createStreams({
    fetch: async (url, init) => {
      if (url.endsWith('sw.js_data')) {
        const row = [];
        row[13] = `visitor${++visitors}`;
        return new Response(`)]}'\n${JSON.stringify([[0, 0, [[row]]]])}`);
      }
      if (url.includes('/player')) {
        const reply = playable(2 * MB);
        const who = new Headers(init?.headers).get('x-goog-visitor-id');
        for (const one of reply.streamingData.adaptiveFormats) {
          one.url += `&who=${who}`;
        }
        return Response.json(reply);
      }
      const range = new Headers(init?.headers).get('range')!;
      const [from = 0, to = 0] = range.slice(6).split('-').map(Number);
      if (url.includes('visitor1') && from >= MB) {
        return new Response(null, { status: 403 });
      }
      return new Response(new Uint8Array(to - from + 1), { status: 206 });
    },
  });
  const reply = await streams.serve('a', 'bytes=0-');
  expect((await reply.arrayBuffer()).byteLength).toBe(2 * MB);
  expect(visitors).toBe(2);
});

// The answer has already said what it is sending, so it cannot switch.
test('stops a stream whose new address is for something else', async () => {
  const MB = 1 << 20;
  let asked = 0;
  const streams = createStreams({
    fetch: async (url, init) => {
      if (url.endsWith('sw.js_data')) {
        const row = [];
        row[13] = 'visitor';
        return new Response(`)]}'\n${JSON.stringify([[0, 0, [[row]]]])}`);
      }
      if (url.includes('/player')) {
        return Response.json(++asked === 1 ? playable(2 * MB) : {});
      }
      const range = new Headers(init?.headers).get('range')!;
      const [from = 0, to = 0] = range.slice(6).split('-').map(Number);
      return from >= MB
        ? new Response(null, { status: 403 })
        : new Response(new Uint8Array(to - from + 1), { status: 206 });
    },
    fallback: async () => ({
      url: '',
      file: '/tmp/whole.m4a',
      type: 'audio/mp4',
      size: 5,
      loudness: 0,
      expires: Infinity,
    }),
  });
  const reply = await streams.serve('a', 'bytes=0-');
  await expect(reply.arrayBuffer()).rejects.toThrow('changed partway');
  expect((await streams.address('a')).file).toBe('/tmp/whole.m4a');
});

test('asks once for two who want a song at once, and again after clearing', async () => {
  let asked = 0;
  const gone: string[] = [];
  const streams = createStreams({
    fetch: async (url) => {
      if (url.endsWith('sw.js_data')) {
        const row = [];
        row[13] = 'visitor';
        return new Response(`)]}'\n${JSON.stringify([[0, 0, [[row]]]])}`);
      }
      asked++;
      return new Response('{}');
    },
    fallback: async (id) => ({
      url: '',
      file: `/tmp/${asked}/${id}`,
      type: 'audio/mp4',
      size: 1,
      loudness: 0,
      expires: Infinity,
    }),
    forget: ({ file }) => gone.push(file!),
  });
  const [one, two] = await Promise.all([
    streams.address('aaaaaaaaaaa'),
    streams.address('aaaaaaaaaaa'),
  ]);
  expect(one).toBe(two);
  expect(asked).toBe(1);
  streams.clear();
  await streams.address('aaaaaaaaaaa');
  expect(gone).toEqual(['/tmp/1/aaaaaaaaaaa']);
  expect(asked).toBe(2);
});

test('stops fetching when the player drops the stream', async () => {
  let signal: AbortSignal | undefined;
  const streams = createStreams({
    fetch: async (url, init) => {
      if (url.endsWith('sw.js_data')) {
        const row = [];
        row[13] = 'visitor';
        return new Response(`)]}'\n${JSON.stringify([[0, 0, [[row]]]])}`);
      }
      if (url.includes('/player')) return Response.json(playable(10));
      signal = init!.signal!;
      return new Promise<Response>(() => undefined);
    },
  });
  const reply = await streams.serve('a', null);
  await expect.poll(() => signal?.aborted).toBe(false);
  await reply.body!.cancel();
  expect(signal?.aborted).toBe(true);
});

const video = (
  itag: number,
  height: number,
  size: number,
  mimeType = 'video/mp4; codecs="avc1.640028"',
) => ({
  itag,
  url: `https://media.test/${itag}?expire=9999999999`,
  mimeType,
  contentLength: String(size),
  width: Math.round((height * 16) / 9),
  height,
  fps: 30,
  bitrate: 1_000_000,
  approxDurationMs: '10000',
  initRange: { start: '0', end: '99' },
  indexRange: { start: '100', end: '199' },
});

const withVideo = (size = 1000) => {
  const reply = playable(size);
  return {
    ...reply,
    streamingData: {
      adaptiveFormats: [
        ...reply.streamingData.adaptiveFormats,
        video(401, 2160, 4000),
        video(137, 1080, 3000),
        video(136, 720, 2000),
        video(247, 720, 2000, 'video/webm; codecs="vp9"'),
        video(399, 1080, 3000, 'video/mp4; codecs="av01.0.08M.08"'),
      ],
    },
  };
};

test('keeps only H.264 picture tracks up to 1080p, in size order', () => {
  const address = readAddress(withVideo(), 0);
  expect(address?.videos?.map((one) => one.itag)).toEqual([136, 137]);
  expect(address?.videos?.[1]).toMatchObject({
    width: 1920,
    height: 1080,
    initStart: 0,
    initEnd: 99,
    indexStart: 100,
    indexEnd: 199,
    duration: 10_000,
  });
});

test('describes the picture tracks for Shaka and serves one of them', async () => {
  const ranges: string[] = [];
  const links: string[] = [];
  const streams = createStreams({
    fetch: async (url, init) => {
      if (url.endsWith('sw.js_data')) {
        const row = [];
        row[13] = 'visitor';
        return new Response(`)]}'\n${JSON.stringify([[0, 0, [[row]]]])}`);
      }
      if (url.includes('/player')) return Response.json(withVideo());
      links.push(url);
      const range = new Headers(init?.headers).get('range')!;
      ranges.push(range);
      const [from = 0, to = 0] = range.slice(6).split('-').map(Number);
      return new Response(new Uint8Array(to - from + 1), { status: 206 });
    },
  });
  const manifest = await streams.manifest('abcdefghijk');
  expect(manifest).toContain('mediaPresentationDuration="PT10S"');
  expect(manifest).toContain(
    '<BaseURL>cadence-media://local/video/abcdefghijk/137</BaseURL>',
  );
  expect(manifest).toContain(
    '<SegmentBase indexRange="100-199" timescale="1000">',
  );
  expect(manifest).not.toContain('id="401"');
  expect(manifest).not.toContain('id="247"');
  const reply = await streams.serveVideo('abcdefghijk', 137, 'bytes=100-199');
  expect(reply.status).toBe(206);
  expect(reply.headers.get('content-range')).toBe('bytes 100-199/3000');
  expect(await reply.arrayBuffer()).toHaveProperty('byteLength', 100);
  expect(links).toEqual(['https://media.test/137?expire=9999999999']);
  expect(ranges).toEqual(['bytes=100-199']);
});
