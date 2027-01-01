/** Plays files and streams. A hidden page with an `audio` element makes the
 *  sound, so that it goes on with the window closed. */
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { extname } from 'node:path';
import { Readable } from 'node:stream';

import { BrowserWindow, protocol } from 'electron';

import { Superseded } from '@/engine/engine';
import { isLocal, LOCAL } from '@/engine/local';
import { readArt } from '@/local/tags';

import type { Player, Report, Song } from '@/engine/types';
import type { Library } from '@/local/library';
import type { Streams } from '@/youtube/stream';

const SCHEME = 'cadence-media';
const PAGE = `${SCHEME}://local/player`;
/** How often the engine hears where the song is. */
const TICK = 500;

const TYPES: Record<string, string> = {
  '.aac': 'audio/aac',
  '.aif': 'audio/aiff',
  '.aiff': 'audio/aiff',
  '.flac': 'audio/flac',
  '.m4a': 'audio/mp4',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.wav': 'audio/wav',
};

/** Runs in the hidden page. It talks back through its console. */
const HTML = `<!doctype html><meta charset="utf-8"><body><script>
let audio = new Audio();
/** The next song, loading behind this one so the change has no gap. */
let ahead = new Audio();
let id = null;
let level = 1;
let gain = 1;
let looping = false;
let hasVideo = false;
/** What is lined up. It is only fetched once this song has a listener. */
let next = '';
/** When the position last moved, to tell a frozen song from a paused one. */
let at = 0;
let since = 0;
const say = (what) => console.log('cadence:' + what);
for (const one of [audio, ahead]) {
  one.preload = 'auto';
  document.body.append(one);
  one.addEventListener('ended', () => one === audio && say('ended'));
  one.addEventListener('timeupdate', () => one === audio && attach());
}
// Somebody skipping from song to song would otherwise fetch every one of them.
const attach = () => {
  if (next && ahead.src !== next && (audio.currentTime > 10 || audio.duration - audio.currentTime < 30)) ahead.src = next;
};
// Without load(), the element goes on fetching what it no longer has.
const drop = (one) => {
  if (!one.getAttribute('src')) return;
  one.removeAttribute('src');
  one.load();
};
const loud = () => { audio.volume = level * gain; };
const media = navigator.mediaSession;
for (const action of ['play', 'pause', 'nexttrack', 'previoustrack']) {
  media.setActionHandler(action, () => say('media:' + action));
}
media.setActionHandler('seekto', (e) => say('media:seekto:' + e.seekTime));
window.player = {
  load: async (song, src, from, about, quieter, video) => {
    id = song;
    gain = quieter;
    hasVideo = video === true;
    next = '';
    at = from;
    since = performance.now();
    audio.pause();
    if (ahead.src === src && !ahead.error) [audio, ahead] = [ahead, audio];
    else audio.src = src;
    drop(ahead);
    audio.loop = looping;
    loud();
    media.metadata = new MediaMetadata(about);
    audio.playbackRate = 1;
    audio.currentTime = from;
    await audio.play();
  },
  prepare: (src) => {
    next = src || '';
    if (ahead.src !== next) drop(ahead);
    attach();
  },
  resume: () => {
    // A failed element stays failed. Loading it again is the only way on.
    if (audio.error) {
      const from = at;
      audio.load();
      audio.currentTime = from;
    }
    since = performance.now();
    void audio.play().catch(() => {});
  },
  pause: () => audio.pause(),
  speed: (rate) => { audio.playbackRate = rate; },
  seek: (seconds) => { audio.currentTime = seconds; },
  volume: (percent) => { level = percent / 100; loud(); },
  loop: (on) => { looping = on; audio.loop = on; },
  read: () => {
    if (!id || audio.ended) return null;
    const now = performance.now();
    if (!audio.error && (audio.paused || audio.currentTime !== at)) {
      at = audio.currentTime;
      since = now;
    }
    return {
      id,
      playing: !audio.paused && !audio.error,
      position: audio.error ? at : audio.currentTime,
      speed: audio.playbackRate,
      duration: Number.isFinite(audio.duration) ? audio.duration : 0,
      stalled: !!audio.error || now - since > 12000,
      video: hasVideo,
    };
  },
};
</script>`;

/** Must be called before the app is ready. */
export const registerMediaScheme = () =>
  protocol.registerSchemesAsPrivileged([
    {
      scheme: SCHEME,
      privileges: {
        standard: true,
        secure: true,
        stream: true,
        corsEnabled: true,
        supportFetchAPI: true,
      },
    },
  ]);

/** A file, or the part of it that was asked for, so that seeking works. */
const serveFile = async (path: string, range: string | null) => {
  const { size } = await stat(path);
  const type = TYPES[extname(path).toLowerCase()] ?? 'application/octet-stream';
  const asked = /^bytes=(\d*)-(\d*)$/.exec(range ?? '');
  let start = 0;
  let end = size - 1;
  if (asked?.[1]) {
    start = Number(asked[1]);
    if (asked[2]) end = Math.min(end, Number(asked[2]));
  } else if (asked?.[2]) {
    start = Math.max(0, size - Number(asked[2]));
  }
  if (start > end) return new Response(null, { status: 416 });
  const body = Readable.toWeb(createReadStream(path, { start, end }));
  return new Response(body as ReadableStream, {
    status: asked ? 206 : 200,
    headers: {
      'content-type': type,
      'content-length': String(end - start + 1),
      'accept-ranges': 'bytes',
      ...(asked && { 'content-range': `bytes ${start}-${end}/${size}` }),
    },
  });
};

/** Only songs that the library has can be read, by their ids. */
export const serveMedia = (library: Library, streams: Streams) =>
  protocol.handle(SCHEME, async (request) => {
    // "/player", "/stream/<id>", "/video/<id>[/<itag>]", "/file/<id>" or "/art/<id>".
    const [, kind, name, extra] = new URL(request.url).pathname.split('/');
    if (kind === 'player') {
      return new Response(HTML, { headers: { 'content-type': 'text/html' } });
    }
    if (kind === 'stream') {
      if (!/^[\w-]{11}$/.test(name ?? '')) {
        return new Response(null, { status: 404 });
      }
      const range = request.headers.get('range');
      return streams
        .address(name ?? '')
        .then(({ file }) =>
          file ? serveFile(file, range) : streams.serve(name ?? '', range),
        )
        .catch(() => new Response(null, { status: 502 }));
    }
    if (kind === 'video') {
      if (!/^[\w-]{11}$/.test(name ?? '')) {
        return new Response(null, { status: 404 });
      }
      const allow = (answer: Response) => {
        answer.headers.set('access-control-allow-origin', '*');
        return answer;
      };
      if (!extra) {
        return streams
          .manifest(name ?? '')
          .then(
            (text) =>
              new Response(text, {
                headers: {
                  'content-type': 'application/dash+xml',
                  'cache-control': 'no-store',
                },
              }),
          )
          .then(allow)
          .catch(() => new Response(null, { status: 404 }));
      }
      if (!/^\d+$/.test(extra)) {
        return new Response(null, { status: 404 });
      }
      return streams
        .serveVideo(name ?? '', Number(extra), request.headers.get('range'))
        .then(allow)
        .catch(() => new Response(null, { status: 502 }));
    }
    if (kind === 'cover') {
      const file = library.cover(name ?? '');
      if (!file) return new Response(null, { status: 404 });
      return serveFile(file, null).then(
        (answer) => {
          // The window reads colours from covers, as it does from YouTube's.
          answer.headers.set('access-control-allow-origin', '*');
          answer.headers.set('content-type', 'image/jpeg');
          return answer;
        },
        () => new Response(null, { status: 404 }),
      );
    }
    const path = library.path(`${LOCAL}${name}`);
    if (!path) return new Response(null, { status: 404 });
    if (kind === 'art') {
      const art = readArt(path);
      return art
        ? new Response(art.data.slice().buffer, {
            headers: {
              'content-type': art.type,
              // The window reads colours from covers, as it does from YouTube's.
              'access-control-allow-origin': '*',
            },
          })
        : new Response(null, { status: 404 });
    }
    return serveFile(path, request.headers.get('range')).catch(
      () => new Response(null, { status: 404 }),
    );
  });

type Events = {
  report: (report: Report) => void;
  ended: () => void;
  paused: () => void;
  media: (action: string, time?: number) => void;
  /** The hidden page went away. */
  lost: () => void;
};

export const createLocalPlayer = (
  events: Events,
  about: (id: string) => Song | undefined,
  /** For songs from YouTube: how much to turn each one down. */
  streams: Streams,
) => {
  const source = (id: string) =>
    isLocal(id)
      ? `${SCHEME}://local/file/${id.slice(LOCAL.length)}`
      : `${SCHEME}://local/stream/${encodeURIComponent(id)}`;
  let turn = 0;
  /** Counts what was lined up, so that a slow one cannot replace a newer. */
  let lining = 0;
  let window: BrowserWindow | null = null;
  let ready: Promise<void> = Promise.resolve();
  let timer: ReturnType<typeof setInterval> | undefined;
  let volume = 100;
  let loop = false;

  const run = (code: string): Promise<unknown> => {
    const target = window;
    if (!target || target.isDestroyed()) return Promise.resolve(null);
    return ready.then(() => target.webContents.executeJavaScript(code, true));
  };
  const tell = (code: string) => void run(code).catch(() => undefined);

  const open = () => {
    if (window && !window.isDestroyed()) return;
    // It draws nothing, so it gets nothing to draw on.
    window = new BrowserWindow({
      show: false,
      width: 1,
      height: 1,
      paintWhenInitiallyHidden: false,
      webPreferences: { backgroundThrottling: false },
    });
    window.webContents.on('render-process-gone', () => {
      clearInterval(timer);
      window?.destroy();
      window = null;
      events.lost();
    });
    window.webContents.on('console-message', ({ message }) => {
      const [mark, what, action, time] = message.split(':');
      if (mark !== 'cadence') return;
      if (what === 'ended') events.ended();
      else if (what === 'media') {
        events.media(action, time === undefined ? undefined : Number(time));
      }
    });
    ready = window.loadURL(PAGE).then(() => {
      void window?.webContents.executeJavaScript(
        `player.volume(${volume}); player.loop(${loop})`,
      );
    });
  };

  const watch = () => {
    clearInterval(timer);
    timer = setInterval(() => {
      void run('player.read()').then(
        (now) => {
          if (now) events.report(now as Report);
        },
        () => undefined,
      );
    }, TICK);
  };

  const player: Player = {
    play: async (id, at = 0) => {
      const mine = ++turn;
      lining++;
      // Nothing more is said about the song before.
      clearInterval(timer);
      const check = () => {
        if (mine !== turn) throw new Superseded();
      };
      open();
      const song = about(id);
      const metadata = {
        title: song?.title ?? '',
        artist: song?.artists.join(', ') ?? '',
        album: song?.album ?? '',
        artwork: song?.art
          ? [{ src: song.art.replaceAll('{size}', '512') }]
          : [],
      };
      // YouTube turns loud songs down, and never quiet ones up.
      let loudness = 0;
      let video = false;
      if (!isLocal(id)) {
        const stream = await streams.address(id);
        loudness = stream.loudness;
        // A normal song can have a still-image video stream. That is not a video.
        video = Boolean(song?.kind) && Boolean(stream.videos?.length);
      }
      check();
      const quieter = Math.min(1, 10 ** (-loudness / 20));
      const args = [id, source(id), at, metadata, quieter, video].map((one) =>
        JSON.stringify(one),
      );
      const began = run(`player.load(${args.join(', ')})`);
      await began.catch((error: unknown) => {
        check();
        // A page that died says nothing about the song. `lost` follows.
        if (window?.webContents.isCrashed()) throw new Superseded();
        throw error;
      });
      check();
      watch();
    },
    skip: (id) => player.play(id),
    prepare: async (id) => {
      const mine = ++lining;
      // A file starts at once. A song from YouTube is better asked for early.
      if (id && !isLocal(id)) await streams.address(id);
      if (mine !== lining) throw new Superseded();
      await run(`player.prepare(${JSON.stringify(id ? source(id) : null)})`);
    },
    resume: () => {
      tell('player.resume()');
      watch();
    },
    pause: () => {
      turn++;
      clearInterval(timer);
      tell('player.pause()');
      events.paused();
    },
    speed: (rate) => tell(`player.speed(${Number(rate)})`),
    seek: (seconds) => tell(`player.seek(${Number(seconds)})`),
    volume: (percent) => {
      volume = Number(percent);
      tell(`player.volume(${volume})`);
    },
    loop: (on) => {
      loop = on === true;
      tell(`player.loop(${loop})`);
    },
  };

  return {
    player,
    close: () => {
      clearInterval(timer);
      if (window && !window.isDestroyed()) window.destroy();
      window = null;
    },
  };
};
