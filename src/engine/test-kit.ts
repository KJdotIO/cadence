import { mock } from 'node:test';

import { test } from '@playwright/test';

import { Engine } from './engine';

import type {
  Card,
  Catalogue,
  EngineEvent,
  Page,
  Player,
  Row,
  Song,
  Store,
  TimedLyrics,
} from './types';

/** An engine without YouTube, for tests. Time stands still until a test lets
 *  it pass. */

export const useClock = (): void => {
  test.beforeEach(() =>
    mock.timers.enable({ apis: ['Date'], now: 1_000_000_000 }),
  );
  test.afterEach(() => {
    pending.clear();
    mock.timers.reset();
  });
};
// Leave Playwright's deadline on the real clock.
const pending = new Set<{ at: number; run: () => void }>();
export const schedule = (run: () => void, ms: number) => {
  const job = { at: Date.now() + ms, run };
  pending.add(job);
  return () => {
    pending.delete(job);
  };
};
export const pass = (seconds: number) => {
  mock.timers.tick(seconds * 1000);
  for (const job of pending) {
    if (job.at > Date.now()) continue;
    pending.delete(job);
    job.run();
  }
};
/** Lets everything happen that waits for nothing but its turn. */
export const settle = () => new Promise((done) => setImmediate(done));

export const song = (id: string): Song => ({
  id,
  title: id,
  artists: [],
  duration: 100,
});
export const row = (id: string): Row => ({
  ...song(id),
  key: `key-${id}`,
  playable: true,
});
export const albumCard = (id: string): Card => ({
  kind: 'album',
  id,
  title: id,
  playlistId: `OLAK-${id}`,
});
/** A playlist with one song for each letter. */
export const list = (id: string, songs: string): Page => ({
  playlist: {
    id,
    title: 'A list',
    partial: false,
    rows: [...songs].map(row),
  },
});
/** A long playlist, of which the last song comes when `rest` says so. */
export const longList = (rest: () => Promise<unknown>): Partial<Catalogue> => ({
  playlist: async (id) => {
    const { playlist } = list(id, 'ab');
    return { playlist: { ...playlist, partial: true }, more: 'more' };
  },
  more: async () => {
    await rest();
    return { rows: [row('c')] };
  },
});

const memory = (): Store => {
  const saved = new Map<string, { value: unknown; at: number }>();
  return {
    read: <T>(key: string) =>
      (saved.get(key) as { value: T; at: number } | undefined) ?? null,
    write: (key, value) => void saved.set(key, { value, at: Date.now() }),
    clear: () => saved.clear(),
  };
};

type Options = {
  /** Songs that will not play. */
  refuse?: string[];
  player?: Partial<Player>;
  store?: Store;
  catalogue?: Partial<Catalogue>;
  timedLyrics?: TimedLyrics;
  origin?: (id: string) => Song | null;
  fileLyrics?: (songId: string) => string | null;
};

export const setUp = (options: Options = {}) => {
  /** What the player was told. */
  const calls: string[] = [];
  const events: EngineEvent[] = [];
  const start = (name: string) => async (id: string, at?: number) => {
    calls.push(at ? `${name} ${id} ${at}` : `${name} ${id}`);
    if (options.refuse?.includes(id)) throw new Error('refused');
  };
  const store = options.store ?? memory();
  const engine = new Engine({
    schedule,
    player: {
      play: start('play'),
      skip: start('skip'),
      prepare: async () => undefined,
      resume: () => void calls.push('resume'),
      pause: () => void calls.push('pause'),
      seek: (at) => void calls.push(`seek ${at}`),
      volume: () => undefined,
      loop: () => undefined,
      speed: () => undefined,
      ...options.player,
    },
    catalogue: {
      library: async (part) =>
        part === 'playlists'
          ? [{ kind: 'playlist', id: 'p', title: 'A list' }]
          : [],
      save: async () => undefined,
      newPlaylist: async () => 'new',
      editPlaylist: async () => ({}),
      setCover: async () => ({}),
      deletePlaylist: async () => undefined,
      addTo: async (_, songId) => `new-${songId}`,
      removeFrom: async () => undefined,
      // One of its songs is greyed out.
      playlist: async (id) => {
        const { playlist } = list(id, 'abcd');
        playlist.rows[2].playable = false;
        return { playlist };
      },
      more: async () => ({ rows: [] }),
      like: async () => undefined,
      lyrics: async () => null,
      artist: async () => ({
        kind: 'artist',
        title: 'Oda Finch',
        followed: false,
        songs: [],
        shelves: [],
      }),
      grid: async () => ({ kind: 'grid', cards: [] }),
      home: async () => ({ shelves: [] }),
      podcasts: async () => ({
        kind: 'podcasts',
        shows: [],
        discover: [],
        songs: [],
      }),
      explore: async () => ({
        kind: 'explore',
        first: [],
        charts: [],
        moods: [],
      }),
      mood: async () => ({ kind: 'home', shelves: [] }),
      search: async (_, only) => ({
        kind: 'results',
        only,
        top: null,
        songs: [],
        cards: {
          artists: [],
          albums: [],
          playlists: [],
          videos: [],
          episodes: [],
          podcasts: [],
        },
      }),
      suggest: async () => ({ texts: [], cards: [] }),
      radio: async () => [song('r1'), song('r2')],
      playlistRadio: async () => [song('r1'), song('r2')],
      ...options.catalogue,
    },
    timedLyrics: options.timedLyrics ?? { find: async () => null },
    fileLyrics: options.fileLyrics,
    origin: options.origin,
    store,
    emit: (event) => void events.push(event),
  });
  /** What the player says about itself. */
  const report = (id: string, position: number, playing = true) =>
    engine.report({ id, position, playing, duration: 100 });
  return { engine, calls, events, store, report };
};

/** The same, with the first song of a playlist playing. */
export const playing = async (options?: Options) => {
  const kit = setUp(options);
  kit.engine.setSession('ready');
  await kit.engine.pages.refreshPlaylist('p');
  await kit.engine.playList('p', 'key-a', false);
  return kit;
};

/** The songs in the queue, one after the other. */
export const queued = (engine: Engine) =>
  engine
    .snapshot()
    .queue.entries.map((entry) => entry.song.id)
    .join('');
