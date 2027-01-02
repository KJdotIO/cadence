/**
 * Songs from YouTube Music that are kept as files. One is fetched at a time,
 * tagged with what Cadence knows of it, and put in the download folder, which
 * is one of the library's folders.
 */
import { existsSync, statSync } from 'node:fs';
import { constants, copyFile, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { basename, join } from 'node:path';

import { idOf } from './library';
import { readNote, writeDetails } from './tags';

import type { Downloaded, Downloads, Song, Store } from '@/engine/types';

/** Between two songs, so that YouTube is not asked for many at once. */
const PAUSE = 3000;
/** So many failures in a row say that the rest would fail too. */
const GIVE_UP = 3;

/** Written into each file, to know it again before it is taken away. */
const noteOf = (id: string) => `Downloaded with Cadence (${id})`;

/** "Artist - Title", with nothing that a file's name can't hold. */
export const fileName = (song: Pick<Song, 'title' | 'artists'>): string =>
  [song.artists[0], song.title]
    .filter(Boolean)
    .join(' - ')
    .replaceAll(/[\p{Cc}/\\:]+/gu, '-')
    .replace(/^[.\s]+/, '')
    .slice(0, 120)
    .trim() || 'Song';

/** Copies under a name that no other file has. Answers with the path. */
const place = async (file: string, folder: string, name: string) => {
  for (let copy = 1; ; copy++) {
    const path = join(folder, `${name}${copy > 1 ? ` (${copy})` : ''}.m4a`);
    try {
      await copyFile(file, path, constants.COPYFILE_EXCL);
      return path;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    }
  }
};

/** A short single-line reason from a download error, if one exists. */
const reasonOf = (error: unknown): string | undefined => {
  const raw = error instanceof Error ? error.message : '';
  const line = raw
    .split(/\r?\n/)
    .map((one) => one.trim())
    .find(Boolean);
  if (!line) return undefined;
  return (
    line.replace(/^ERROR:\s*(?:\[[^\]]+\]\s*[^:]+:\s*)?/i, '').trim() ||
    undefined
  );
};

/** A like belongs to an account, and downloads belong to the Mac. */
const unhearted = ({ liked: _, ...song }: Song): Song => song;

export const createDownloads = (ports: {
  store: Store;
  /** Where files go now. */
  folder: () => string;
  /** Where a song is put together, out of sight. */
  temp: string;
  /** Leaves an M4A file of one song in `into`. */
  fetch: (
    id: string,
    into: string,
    options: {
      signal: AbortSignal;
      progress: (percent: number) => void;
      /** What `add` was told about the song. */
      owner: string;
    },
  ) => Promise<string>;
  /** The cover as a JPEG in base64, or `null`. */
  cover: (song: Song) => Promise<string | null>;
  /** A file is in the folder now. */
  arrived: (folder: string) => Promise<unknown>;
  wait: (ms: number) => Promise<unknown>;
  changed: () => void;
  failed: (song: Song, error: Error, rest: number) => void;
}) => {
  /** Which file each YouTube song went to. */
  const files = new Map(
    Object.entries(
      ports.store.read<Record<string, string>>('downloads')?.value ?? {},
    ),
  );
  let waiting: Song[] = [];
  /** Which account asked for each song that waits. */
  const owners = new Map<string, string>();
  const failed = new Map<string, { song: Song; reason?: string }>();
  let now: { song: Song; progress: number; stop: AbortController } | null =
    null;
  let running = false;

  /** Each song as YouTube Music had it, with its cover and links. */
  const songs = new Map(
    Object.entries(
      ports.store.read<Record<string, Song>>('download-songs')?.value ?? {},
    ).map(([id, song]) => [id, unhearted(song)] as const),
  );
  /** The sizes of the files, looked up once and not at every percent. */
  let shelf: Pick<Downloads, 'saved' | 'bytes'> | null = null;
  const save = () => {
    shelf = null;
    ports.store.write('downloads', Object.fromEntries(files));
    ports.store.write('download-songs', Object.fromEntries(songs));
  };

  /** A disk can leave at any moment, so each file is looked at on its own. */
  const sizeOf = (path: string): number | null => {
    try {
      return statSync(path).size;
    } catch {
      return null;
    }
  };

  const look = () => {
    const kept = [...files]
      .map(([id, path]) => ({ id, path, size: sizeOf(path) }))
      .filter((one) => one.size !== null);
    return {
      saved: Object.fromEntries(kept.map((one) => [one.id, idOf(one.path)])),
      bytes: kept.reduce((sum, one) => sum + one.size!, 0),
    };
  };

  const view = (): Downloads => ({
    folder: ports.folder(),
    ...(shelf ??= look()),
    pending: [
      ...(now
        ? [{ id: now.song.id, title: now.song.title, progress: now.progress }]
        : []),
      ...waiting.map(({ id, title }) => ({ id, title, progress: null })),
    ],
    failed: [...failed.values()].map(({ song: { id, title }, reason }) => ({
      id,
      title,
      ...(reason && { reason }),
    })),
  });

  const one = async (song: Song, signal: AbortSignal) => {
    const into = await mkdtemp(join(ports.temp, 'cadence-download-'));
    try {
      const file = await ports.fetch(song.id, into, {
        signal,
        owner: owners.get(song.id) ?? '',
        progress: (percent) => {
          if (!now || now.progress === Math.floor(percent)) return;
          now.progress = Math.floor(percent);
          ports.changed();
        },
      });
      writeDetails(
        file,
        {
          title: song.title,
          artists: song.artists,
          album: song.album ?? '',
          albumArtist: '',
          genre: '',
          year: 0,
          track: 0,
        },
        await ports.cover(song).catch(() => null),
        noteOf(song.id),
      );
      signal.throwIfAborted();
      const folder = ports.folder();
      await mkdir(folder, { recursive: true });
      files.set(song.id, await place(file, folder, fileName(song)));
      songs.set(song.id, unhearted(song));
      save();
      await ports.arrived(folder);
    } finally {
      await rm(into, { recursive: true, force: true });
    }
  };

  const work = async () => {
    if (running) return;
    running = true;
    try {
      let failures = 0;
      while (waiting.length > 0) {
        const song = waiting.shift()!;
        const stop = new AbortController();
        now = { song, progress: 0, stop };
        ports.changed();
        try {
          await one(song, stop.signal);
          failures = 0;
        } catch (error) {
          if (!stop.signal.aborted) {
            failures++;
            failed.set(song.id, { song, reason: reasonOf(error) });
            const rest = failures >= GIVE_UP ? waiting.length : 0;
            if (rest) {
              for (const other of waiting)
                failed.set(other.id, {
                  song: other,
                  reason: 'Stopped after several failures',
                });
              waiting = [];
            }
            ports.failed(song, error as Error, rest);
          }
        }
        now = null;
        ports.changed();
        if (waiting.length > 0) await ports.wait(PAUSE);
      }
    } finally {
      now = null;
      running = false;
    }
  };

  return {
    view,
    /** A file may have come or gone. */
    changed: () => void (shelf = null),
    /** Stops these, whether one is on its way or still waits. */
    cancel: (ids: string[]) => {
      const gone = new Set(ids);
      waiting = waiting.filter((song) => !gone.has(song.id));
      if (now && gone.has(now.song.id)) now.stop.abort();
      ports.changed();
    },
    retry: (): Promise<void> => {
      waiting.push(...[...failed.values()].map((one) => one.song));
      failed.clear();
      ports.changed();
      return work();
    },
    forgetFailed: () => {
      failed.clear();
      ports.changed();
    },
    /** Every downloaded song that is still here, the latest first. */
    list: (): Downloaded[] =>
      [...files].toReversed().flatMap(([id, path]) => {
        const bytes = sizeOf(path);
        if (bytes === null) return [];
        const song = songs.get(id) ?? {
          id,
          title: basename(path, '.m4a'),
          artists: [],
          duration: 0,
        };
        return [{ ...song, key: id, playable: true, bytes }];
      }),
    /** Leaves out what is here or on its way. */
    add: (songs: Song[], owner: string): Promise<void> => {
      const here = view();
      const listed = new Set(here.pending.map((one) => one.id));
      for (const song of songs) {
        if (here.saved[song.id] || listed.has(song.id)) continue;
        listed.add(song.id);
        failed.delete(song.id);
        owners.set(song.id, owner);
        waiting.push(song);
      }
      ports.changed();
      return work();
    },
    stop: () => {
      waiting = [];
      now?.stop.abort();
      ports.changed();
    },
    /** Takes a song's file away, in the manner that `discard` has, and says
     *  what became of it. */
    remove: async (
      id: string,
      discard: (path: string) => Promise<unknown>,
    ): Promise<'discarded' | 'kept' | 'gone'> => {
      const path = files.get(id);
      if (!path) return 'gone';
      // Something else may stand at that path by now. It stays.
      const ours = readNote(path) === noteOf(id);
      if (ours) await discard(path);
      files.delete(id);
      songs.delete(id);
      save();
      ports.changed();
      return ours ? 'discarded' : existsSync(path) ? 'kept' : 'gone';
    },
    /** The song on YouTube Music that a file of the library came from. */
    origin: (localId: string): Song | null => {
      for (const [id, path] of files) {
        if (idOf(path) === localId) return songs.get(id) ?? null;
      }
      return null;
    },
    path: (id: string): string | null => {
      const path = files.get(id);
      return path && existsSync(path) ? path : null;
    },
  };
};

export type DownloadQueue = ReturnType<typeof createDownloads>;
