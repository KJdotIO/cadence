/** Where the sound of a video is, and the bytes of it. The request is the one
 *  that YouTube's Vision Pro app makes, as yt-dlp sets it out. */

export type Address = {
  url: string;
  type: string;
  size: number;
  /** How much louder than YouTube's level it is, in decibels. */
  loudness: number;
  expires: number;
  /** The whole song, when it was fetched as a file instead. */
  file?: string;
};

type Format = {
  itag: number;
  url?: string;
  mimeType: string;
  contentLength?: string;
  loudnessDb?: number;
};

type Reply = {
  playabilityStatus?: { status?: string };
  playerConfig?: { audioConfig?: { loudnessDb?: number } };
  streamingData?: { adaptiveFormats?: Format[] };
};

const AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 15_7_3) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15';
const CLIENT = {
  clientName: 'VISIONOS',
  clientVersion: '1.02',
  deviceMake: 'Apple',
  deviceModel: 'RealityDevice17,1',
  osName: 'visionOS',
  osVersion: '26.5.23O471',
  hl: 'en',
};
/** Opus first, then AAC: the best of each. */
const WANTED = [251, 140, 250, 139];
/** YouTube slows a long download to a crawl, and not one of this size. */
const PIECE = 1 << 20;
/** About one visitor in six is refused, so four in a row is very unlikely. */
const TRIES = 4;

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

export const readAddress = (reply: Reply, now: number): Address | null => {
  if (reply.playabilityStatus?.status !== 'OK') return null;
  const formats = reply.streamingData?.adaptiveFormats ?? [];
  const format = WANTED.map((itag) =>
    formats.find((one) => one.itag === itag && one.url && one.contentLength),
  ).find(Boolean);
  if (!format?.url) return null;
  const expires = Number(new URL(format.url).searchParams.get('expire'));
  return {
    url: format.url,
    type: format.mimeType.split(';')[0],
    size: Number(format.contentLength),
    loudness:
      reply.playerConfig?.audioConfig?.loudnessDb ?? format.loudnessDb ?? 0,
    expires: expires ? expires * 1000 : now + 3_600_000,
  };
};

export const createStreams = (options: {
  fetch: Fetch;
  /** For what the first way refuses, such as a song with an age limit. */
  fallback?: (id: string) => Promise<Address>;
  note?: (words: string) => void;
  /** An address is no longer kept, so its file can go. */
  forget?: (address: Address) => void;
}) => {
  const { fetch, fallback, note, forget } = options;
  const known = new Map<string, Promise<Address>>();
  let visitor: Promise<string> | undefined;

  /** A number YouTube gives a new visitor. It refuses a request without. */
  const visit = async () => {
    const reply = await fetch('https://www.youtube.com/sw.js_data', {
      credentials: 'omit',
    });
    const data = JSON.parse((await reply.text()).slice(5)) as [
      [unknown, unknown, [[unknown[]]]],
    ];
    return String(data[0][2][0][0][13]);
  };

  const ask = async (id: string): Promise<Address> => {
    const began = Date.now();
    visitor ??= visit();
    const visitorData = await visitor.catch((error: unknown) => {
      visitor = undefined;
      throw error;
    });
    const reply = await fetch(
      'https://www.youtube.com/youtubei/v1/player?prettyPrint=false',
      {
        method: 'POST',
        credentials: 'omit',
        signal: AbortSignal.timeout(10_000),
        headers: {
          'content-type': 'application/json',
          'user-agent': AGENT,
          'x-goog-visitor-id': visitorData,
        },
        body: JSON.stringify({
          videoId: id,
          context: { client: { ...CLIENT, visitorData } },
          contentCheckOk: true,
          racyCheckOk: true,
        }),
      },
    );
    const found = reply.ok
      ? readAddress((await reply.json()) as Reply, Date.now())
      : null;
    if (found) {
      note?.(`address found in ${Date.now() - began}ms`);
      return found;
    }
    visitor = undefined;
    if (!fallback) throw new Error('YouTube will not play this song');
    const other = await fallback(id);
    note?.(`song fetched by yt-dlp in ${Date.now() - began}ms`);
    return other;
  };

  const address = async (id: string): Promise<Address> => {
    const held = await known.get(id)?.catch(() => null);
    if (held && held.expires - Date.now() > 60_000) return held;
    const asked = ask(id);
    known.delete(id);
    known.set(id, asked);
    // A few are kept: the last ones and the next.
    if (known.size > 12) {
      const oldest = known.keys().next().value!;
      void known.get(oldest)!.then(forget, () => undefined);
      known.delete(oldest);
    }
    asked.catch(() => known.delete(id));
    return asked;
  };

  const piece = async (
    id: string,
    from: number,
    to: number,
    /** What the answer has already said it is sending. */
    told: Pick<Address, 'type' | 'size'>,
    tries = 1,
  ): Promise<Uint8Array> => {
    const { url, file, type, size } = await address(id);
    // A new address can be for something else. The player then starts again.
    if (file || type !== told.type || size !== told.size) {
      throw new Error('The sound changed partway');
    }
    const reply = await fetch(url, {
      credentials: 'omit',
      headers: { range: `bytes=${from}-${to}`, 'user-agent': AGENT },
      signal: AbortSignal.timeout(30_000),
    });
    if (reply.ok) return new Uint8Array(await reply.arrayBuffer());
    // An address can stop working before its time. And YouTube is trying out a
    // refusal of all but the first minute, on some visitors and not others: who
    // is in it stays in it, so ask again as somebody new.
    known.delete(id);
    if (reply.status === 403) visitor = undefined;
    note?.(`YouTube answered ${reply.status} at byte ${from}`);
    if (tries < TRIES) return piece(id, from, to, told, tries + 1);
    throw new Error(`YouTube answered ${reply.status}`);
  };

  /** The sound, or the part of it that was asked for, so that seeking works. */
  const serve = async (id: string, range: string | null): Promise<Response> => {
    const { size, type } = await address(id);
    const asked = /^bytes=(\d+)-(\d*)$/.exec(range ?? '');
    const start = asked ? Number(asked[1]) : 0;
    const end = asked?.[2] ? Math.min(size - 1, Number(asked[2])) : size - 1;
    if (start > end) return new Response(null, { status: 416 });
    let at = start;
    const body = new ReadableStream<Uint8Array>({
      pull: async (out) => {
        const to = Math.min(end, at + PIECE - 1);
        const got = await piece(id, at, to, { size, type });
        out.enqueue(got);
        at += got.length;
        if (at > end || got.length === 0) out.close();
      },
    });
    return new Response(body, {
      status: asked ? 206 : 200,
      headers: {
        'content-type': type,
        'content-length': String(end - start + 1),
        'accept-ranges': 'bytes',
        'cache-control': 'no-store',
        ...(asked && { 'content-range': `bytes ${start}-${end}/${size}` }),
      },
    });
  };

  return { address, serve };
};

export type Streams = ReturnType<typeof createStreams>;
