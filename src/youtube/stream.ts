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
  /** The picture tracks that came in the same reply. */
  videos?: Video[];
};

/** A video-only picture track. Its sound is the song's own track. */
export type Video = {
  itag: number;
  url: string;
  type: string;
  codecs: string;
  size: number;
  expires: number;
  width: number;
  height: number;
  fps: number;
  bitrate: number;
  initStart: number;
  initEnd: number;
  indexStart: number;
  indexEnd: number;
  duration: number;
};

type Format = {
  itag: number;
  url?: string;
  mimeType: string;
  contentLength?: string;
  loudnessDb?: number;
  width?: number;
  height?: number;
  fps?: number;
  bitrate?: number;
  approxDurationMs?: string;
  initRange?: { start?: string; end?: string };
  indexRange?: { start?: string; end?: string };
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
/** A picture as large as the Room shows it, not four times the pixels. */
const PICTURE_MAX = 1080;
/** YouTube slows a long download to a crawl, and not one of this size. */
const PIECE = 1 << 20;
/** About one visitor in six is refused, so four in a row is very unlikely. */
const TRIES = 4;

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

const picture = (format: Format, expires: number): Video | null => {
  if (
    !format.url ||
    !format.width ||
    !format.height ||
    format.height > PICTURE_MAX ||
    !format.initRange ||
    !format.indexRange
  ) {
    return null;
  }
  const type = format.mimeType.split(';')[0]?.trim() ?? '';
  const codecs = /codecs="([^"]+)"/.exec(format.mimeType)?.[1] ?? '';
  // H.264 plays in hardware on every Mac. Other codecs stay out until needed.
  if (type !== 'video/mp4' || !codecs.startsWith('avc1.')) return null;
  const initStart = Number(format.initRange.start);
  const initEnd = Number(format.initRange.end);
  const indexStart = Number(format.indexRange.start);
  const indexEnd = Number(format.indexRange.end);
  const size = Number(format.contentLength);
  const bitrate = format.bitrate ?? 0;
  if (
    ![initStart, initEnd, indexStart, indexEnd, size, bitrate].every(
      Number.isFinite,
    ) ||
    size <= 0 ||
    bitrate <= 0 ||
    initStart < 0 ||
    initEnd < initStart ||
    indexStart < 0 ||
    indexEnd < indexStart
  ) {
    return null;
  }
  return {
    itag: format.itag,
    url: format.url,
    type,
    codecs,
    size,
    expires,
    width: format.width,
    height: format.height,
    fps: format.fps && format.fps > 0 ? format.fps : 30,
    bitrate,
    initStart,
    initEnd,
    indexStart,
    indexEnd,
    duration: Number(format.approxDurationMs) || 0,
  };
};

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
    videos: formats
      .map((one) => picture(one, expires ? expires * 1000 : now + 3_600_000))
      .filter((one): one is Video => one !== null)
      .sort((a, b) => a.height - b.height || a.bitrate - b.bitrate),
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
      signal: AbortSignal.timeout(10_000),
    });
    if (!reply.ok) throw new Error(`YouTube answered ${reply.status}`);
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
    const before = known.get(id);
    if (before) {
      const held = await before;
      // Somebody else asked again, or everything was forgotten, meanwhile.
      if (known.get(id) !== before) return address(id);
      if (held.expires - Date.now() > 60_000) return held;
    }
    const asked = ask(id);
    known.delete(id);
    known.set(id, asked);
    // A few are kept: the last ones and the next.
    if (known.size > 12) {
      const oldest = known.keys().next().value!;
      void known.get(oldest)!.then(forget, () => undefined);
      known.delete(oldest);
    }
    asked.catch(() => known.get(id) === asked && known.delete(id));
    return asked;
  };

  /** For another account: what was fetched as this one must not be played. */
  const clear = () => {
    for (const one of known.values()) {
      void one.then(forget, () => undefined);
    }
    known.clear();
  };

  /** The audio, or a picture track, from one reply. */
  const chosen = (held: Address, itag: number | null) => {
    if (itag === null) return held;
    const found = held.videos?.find((one) => one.itag === itag);
    if (!found) throw new Error('No such picture');
    return found;
  };

  const piece = async (
    id: string,
    itag: number | null,
    from: number,
    to: number,
    /** What the answer has already said it is sending. */
    told: Pick<Address, 'type' | 'size'>,
    /** Stops when the player no longer wants the sound. */
    gone: AbortSignal,
    tries = 1,
  ): Promise<Uint8Array> => {
    const one = chosen(await address(id), itag);
    const { url, type, size } = one;
    const file = 'file' in one ? one.file : undefined;
    // A new address can be for something else. The player then starts again.
    if (file || type !== told.type || size !== told.size) {
      throw new Error('The stream changed partway');
    }
    gone.throwIfAborted();
    const reply = await fetch(url, {
      credentials: 'omit',
      headers: { range: `bytes=${from}-${to}`, 'user-agent': AGENT },
      signal: AbortSignal.any([gone, AbortSignal.timeout(30_000)]),
    });
    if (reply.ok) return new Uint8Array(await reply.arrayBuffer());
    // An address can stop working before its time. And YouTube is trying out a
    // refusal of all but the first minute, on some visitors and not others: who
    // is in it stays in it, so ask again as somebody new.
    known.delete(id);
    if (reply.status === 403) visitor = undefined;
    note?.(`YouTube answered ${reply.status} at byte ${from}`);
    if (tries < TRIES) return piece(id, itag, from, to, told, gone, tries + 1);
    throw new Error(`YouTube answered ${reply.status}`);
  };

  /** A track, or the part of it that was asked for, so seeking works. */
  const stream = async (
    id: string,
    itag: number | null,
    range: string | null,
  ): Promise<Response> => {
    const { size, type } = chosen(await address(id), itag);
    const asked = /^bytes=(\d+)-(\d*)$/.exec(range ?? '');
    const start = asked ? Number(asked[1]) : 0;
    const end = asked?.[2] ? Math.min(size - 1, Number(asked[2])) : size - 1;
    if (start > end) return new Response(null, { status: 416 });
    let at = start;
    const gone = new AbortController();
    const body = new ReadableStream<Uint8Array>({
      pull: async (out) => {
        const to = Math.min(end, at + PIECE - 1);
        const got = await piece(id, itag, at, to, { size, type }, gone.signal);
        out.enqueue(got);
        at += got.length;
        if (at > end || got.length === 0) out.close();
      },
      cancel: () => gone.abort(),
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

  /** The sound, or the part of it that was asked for, so that seeking works. */
  const serve = (id: string, range: string | null): Promise<Response> =>
    stream(id, null, range);

  /** A video-only track, served in the byte ranges Shaka asks for. */
  const serveVideo = (
    id: string,
    itag: number,
    range: string | null,
  ): Promise<Response> => stream(id, itag, range);

  /** A DASH description of this video's picture tracks. */
  const manifest = async (id: string): Promise<string> => {
    const { videos = [] } = await address(id);
    if (videos.length === 0) throw new Error('No video for this song');
    const seconds = Math.max(...videos.map((one) => one.duration)) / 1000;
    const duration =
      seconds > 0 ? ` mediaPresentationDuration="PT${seconds}S"` : '';
    const representations = videos
      .map(
        (one) =>
          `<Representation id="${one.itag}" bandwidth="${one.bitrate}" width="${one.width}" height="${one.height}" frameRate="${one.fps}" codecs="${one.codecs}">` +
          `<BaseURL>cadence-media://local/video/${id}/${one.itag}</BaseURL>` +
          `<SegmentBase indexRange="${one.indexStart}-${one.indexEnd}" timescale="1000">` +
          `<Initialization range="${one.initStart}-${one.initEnd}"/>` +
          `</SegmentBase></Representation>`,
      )
      .join('');
    return (
      `<MPD xmlns="urn:mpeg:dash:schema:mpd:2011" type="static"${duration} minBufferTime="PT2S" profiles="urn:mpeg:dash:profile:isoff-on-demand:2011">` +
      `<Period><AdaptationSet contentType="video" mimeType="video/mp4" startWithSAP="1" subsegmentAlignment="true" subsegmentStartsWithSAP="1">` +
      representations +
      `</AdaptationSet></Period></MPD>`
    );
  };

  return { address, serve, serveVideo, manifest, clear };
};

export type Streams = ReturnType<typeof createStreams>;
