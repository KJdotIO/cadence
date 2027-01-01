/** The music in the folders that somebody chose, and the playlists kept on
 *  this computer. Both belong to the computer, not to an account. */
import { createHash, randomUUID } from 'node:crypto';
import {
  type FSWatcher,
  existsSync,
  mkdirSync,
  rmSync,
  watch,
  writeFileSync,
} from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import { dirname, extname, join, sep } from 'node:path';

import { LOCAL } from '@/engine/local';

import { readDetails, readFacts, readLyrics, writeDetails } from './tags';

import type {
  Details,
  LocalView,
  MacPlaylist,
  Song,
  Store,
} from '@/engine/types';

const AUDIO = new Set([
  '.aac',
  '.aif',
  '.aiff',
  '.flac',
  '.m4a',
  '.mp3',
  '.ogg',
  '.opus',
  '.wav',
]);

export const ART_URL = 'cadence-media://local/art/';
const COVER_URL = 'cadence-media://local/cover/';

type Entry = {
  path: string;
  title: string;
  artists: string[];
  album: string;
  duration: number;
  hasArt: boolean;
  /** To tell whether the file changed since it was read. */
  changed: number;
  size: number;
};

/** Whether a file is one that can be played. */
export const isAudio = (path: string): boolean =>
  AUDIO.has(extname(path).toLowerCase());

export const idOf = (path: string): string =>
  LOCAL + createHash('sha1').update(path).digest('hex').slice(0, 20);

const toSong = (id: string, entry: Entry): Song => ({
  id,
  title: entry.title,
  artists: entry.artists,
  ...(entry.album && { album: entry.album }),
  duration: entry.duration,
  ...(entry.hasArt && {
    art: `${ART_URL}${id.slice(LOCAL.length)}?v=${Math.round(entry.changed)}`,
  }),
});

const inside = (folder: string, path: string) =>
  path.startsWith(folder.endsWith(sep) ? folder : folder + sep);

/** Every audio file under `folder`. Links are not followed. `null` when the
 *  folder itself can't be read, as with a disk that isn't there. */
const walk = async (folder: string): Promise<string[] | null> => {
  const found: string[] = [];
  const waiting = [folder];
  while (waiting.length > 0) {
    const current = waiting.pop()!;
    const entries = await readdir(current, { withFileTypes: true }).catch(
      () => null,
    );
    if (!entries) {
      if (current === folder) return null;
      continue;
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      const path = join(current, entry.name);
      if (entry.isDirectory()) waiting.push(path);
      else if (entry.isFile() && AUDIO.has(extname(path).toLowerCase())) {
        found.push(path);
      }
    }
  }
  return found;
};

export const createLibrary = (
  store: Store,
  onChange: (view: LocalView) => void,
  /** Where the covers of Mac playlists are kept. */
  covers = '',
  watchDelay = 800,
) => {
  const read = <T>(key: string, otherwise: T): T =>
    store.read<T>(key)?.value ?? otherwise;
  let folders = read<string[]>('local-folders', []);
  let playlists = read<MacPlaylist[]>('mac-playlists', []);
  const entries = new Map(
    read<Entry[]>('local-songs', []).map((one) => [idOf(one.path), one]),
  );
  let scanning = false;
  let again = false;

  /** Files that were added one by one. */
  let files = read<string[]>('local-files', []);
  const view = (): LocalView => ({
    loose: files.map(idOf),
    folders,
    scanning,
    playlists,
    songs: [...entries]
      .map(([id, entry]) => toSong(id, entry))
      .toSorted(
        (a, b) =>
          a.artists.join().localeCompare(b.artists.join()) ||
          (a.album ?? '').localeCompare(b.album ?? '') ||
          a.title.localeCompare(b.title),
      ),
  });
  const tell = () => onChange(view());
  const save = () => {
    store.write('local-folders', folders);
    store.write('local-files', files);
    store.write('local-songs', [...entries.values()]);
  };
  const savePlaylists = () => {
    store.write('mac-playlists', playlists);
    tell();
  };

  /** The chosen folder that a file is in. */
  const rootOf = (path: string) =>
    folders.find((folder) => inside(folder, path));

  const note = async (path: string) => {
    const facts = await stat(path).catch(() => null);
    if (!facts) return;
    const id = idOf(path);
    const known = entries.get(id);
    if (known?.changed === facts.mtimeMs && known.size === facts.size) return;
    entries.set(id, {
      path,
      ...readFacts(path, rootOf(path)),
      changed: facts.mtimeMs,
      size: facts.size,
    });
    // Reading tags is not asynchronous, so the app gets a turn between files.
    await new Promise((done) => setImmediate(done));
  };

  const scanOnce = async () => {
    for (const folder of folders) {
      const found = await walk(folder);
      // Songs of a disk that is away stay listed until it is back.
      if (!found) continue;
      const present = new Set(found.map(idOf));
      for (const [id, entry] of entries) {
        if (inside(folder, entry.path) && !present.has(id)) entries.delete(id);
      }
      for (const path of found) await note(path);
    }
    for (const path of files) {
      // One that was deleted leaves. One on a disk that is away stays.
      const gone = !existsSync(path) && existsSync(dirname(path));
      if (gone) entries.delete(idOf(path));
      else await note(path);
    }
    const single = new Set(files);
    for (const [id, entry] of entries) {
      if (single.has(entry.path)) continue;
      if (!folders.some((folder) => inside(folder, entry.path))) {
        entries.delete(id);
      }
    }
  };

  const scan = async (): Promise<void> => {
    if (scanning) {
      again = true;
      return;
    }
    scanning = true;
    look();
    tell();
    try {
      do {
        again = false;
        await scanOnce();
      } while (again);
      save();
    } finally {
      scanning = false;
      tell();
    }
  };

  /** One for each folder that is there, while somebody watches. */
  const watchers = new Map<string, FSWatcher>();
  let watching = false;
  let soon: ReturnType<typeof setTimeout> | undefined;
  const look = () => {
    if (!watching) return;
    for (const [folder, watcher] of watchers) {
      if (folders.includes(folder)) continue;
      watcher.close();
      watchers.delete(folder);
    }
    for (const folder of folders) {
      if (watchers.has(folder)) continue;
      try {
        const watcher = watch(folder, { recursive: true }, (_, name) => {
          // Cadence's own work on a file is hidden, as is macOS's.
          if (name?.split(sep).some((part) => part.startsWith('.'))) return;
          // A copy arrives in many steps. One look after the last is enough.
          clearTimeout(soon);
          soon = setTimeout(() => void scan(), watchDelay);
        });
        watcher.on('error', () => {
          watcher.close();
          watchers.delete(folder);
        });
        watchers.set(folder, watcher);
      } catch {
        // A disk that isn't there now.
      }
    }
  };

  /** Writes a chosen cover to a file of its own, and gives its address. */
  const keepCover = (jpeg: string): string => {
    mkdirSync(covers, { recursive: true });
    const name = `${randomUUID()}.jpg`;
    writeFileSync(join(covers, name), Buffer.from(jpeg, 'base64'));
    return COVER_URL + name;
  };
  const dropCover = (art: string | undefined) => {
    if (art?.startsWith(COVER_URL)) {
      rmSync(join(covers, art.slice(COVER_URL.length)), { force: true });
    }
  };

  const change = (id: string, work: (list: MacPlaylist) => MacPlaylist) => {
    playlists = playlists.map((list) => (list.id === id ? work(list) : list));
    savePlaylists();
  };

  const known = (id: string): Entry => {
    const entry = entries.get(id);
    if (!entry) throw new Error('That file is no longer in your folders.');
    return entry;
  };

  return {
    view,
    scan,
    /** Notices files that arrive, change or go from now on. */
    watch: () => {
      watching = true;
      look();
    },
    close: () => {
      watching = false;
      clearTimeout(soon);
      for (const watcher of watchers.values()) watcher.close();
      watchers.clear();
    },
    addFolder: async (folder: string) => {
      if (!folders.includes(folder)) {
        folders = [...folders, folder];
        store.write('local-folders', folders);
      }
      await scan();
    },
    addFiles: async (paths: string[]) => {
      files = [...new Set([...files, ...paths.filter(isAudio)])];
      store.write('local-files', files);
      await scan();
    },
    /** Takes a file that was added by itself off the list. It stays on disk. */
    removeFile: async (id: string) => {
      files = files.filter((path) => idOf(path) !== id);
      store.write('local-files', files);
      await scan();
    },
    removeFolder: async (folder: string) => {
      folders = folders.filter((one) => one !== folder);
      store.write('local-folders', folders);
      await scan();
    },
    /** The file of a song, only if it is one that the library has. */
    path: (id: string): string | null => entries.get(id)?.path ?? null,
    details: (id: string): Details => {
      const { path } = known(id);
      return readDetails(path, rootOf(path));
    },
    lyrics: (id: string): string | null => {
      const entry = entries.get(id);
      return entry ? readLyrics(entry.path) : null;
    },
    edit: async (id: string, details: Details, cover: string | null = null) => {
      const entry = known(id);
      writeDetails(entry.path, details, cover);
      await note(entry.path);
      save();
      // A playlist keeps its own copy of what a song is called.
      const fresh = toSong(id, entries.get(id)!);
      playlists = playlists.map((list) => ({
        ...list,
        songs: list.songs.map((song) => (song.id === id ? fresh : song)),
      }));
      savePlaylists();
      return fresh;
    },

    createPlaylist: (
      title: string,
      songs: Song[],
      description = '',
      cover: string | null = null,
    ) => {
      const id = `mac:${randomUUID()}`;
      const art = cover ? keepCover(cover) : undefined;
      playlists = [...playlists, { id, title, description, art, songs }];
      savePlaylists();
      return id;
    },
    /** `cover` is a JPEG in base64, `''` to remove it, `null` to leave it. */
    editPlaylist: (
      id: string,
      title: string,
      description: string,
      cover: string | null,
    ) => {
      const old = playlists.find((list) => list.id === id)?.art;
      // The new cover is written first: a full disk must not lose the old one.
      const art = cover ? keepCover(cover) : undefined;
      change(id, (list) =>
        cover === null
          ? { ...list, title, description }
          : { ...list, title, description, art },
      );
      if (cover !== null) dropCover(old);
    },
    /** The file of a cover, by the last part of its address. */
    cover: (name: string): string | null =>
      /^[\w-]+\.jpg$/.test(name) ? join(covers, name) : null,
    deletePlaylist: (id: string) => {
      dropCover(playlists.find((list) => list.id === id)?.art);
      playlists = playlists.filter((list) => list.id !== id);
      savePlaylists();
    },
    /** Returns how many of the songs it did not have yet. */
    addToPlaylist: (id: string, songs: Song[]): number => {
      let added = 0;
      change(id, (list) => {
        const had = new Set(list.songs.map((song) => song.id));
        const fresh = songs
          .filter((song) => !had.has(song.id))
          .map(({ liked: _, ...song }) => song);
        added = fresh.length;
        return { ...list, songs: [...list.songs, ...fresh] };
      });
      return added;
    },
    removeFromPlaylist: (id: string, songId: string) =>
      change(id, (list) => ({
        ...list,
        songs: list.songs.filter((song) => song.id !== songId),
      })),
  };
};

export type Library = ReturnType<typeof createLibrary>;
