import { existsSync, renameSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

import type { Store } from '@/engine/types';

/** The pages, playlists and lyrics that are kept. */
const MOST_BYTES = 100_000_000;

/** SQLite's codes for a damaged file, and for one that is something else. */
const DAMAGED = [11, 26];

/** Opens the file. One that is damaged is put aside for a new one, and where
 *  nothing can be saved at all, this session is kept in memory. */
const openFile = (file: string, most: number): DatabaseSync => {
  try {
    return prepare(file, most);
  } catch (error) {
    if (file === ':memory:') throw error;
    if (!DAMAGED.includes((error as { errcode?: number }).errcode ?? 0)) {
      return prepare(':memory:', most);
    }
    for (const part of ['', '-wal', '-shm']) {
      if (existsSync(file + part)) {
        renameSync(file + part, `${file}.damaged${part}`);
      }
    }
    return prepare(file, most);
  }
};

const prepare = (file: string, most: number): DatabaseSync => {
  const db = new DatabaseSync(file, { timeout: 250 });
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    CREATE TABLE IF NOT EXISTS saved (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      at INTEGER NOT NULL
    ) STRICT;
  `);
  // What YouTube can send again makes room, the oldest first. Your settings,
  // account, library and queue stay.
  db.exec(`
    DELETE FROM saved WHERE key IN (
      SELECT key FROM (
        SELECT key, sum(octet_length(value)) OVER (ORDER BY at DESC) AS size
        FROM saved
        WHERE key GLOB 'playlist:*' OR key GLOB 'detail:*' OR key GLOB 'lyrics*:*'
      ) WHERE size > ${most}
    )
  `);
  return db;
};

/**
 * Saved data: one table of named values in a local SQLite file. Music matters
 * more than saving, so a value that cannot be read is missing, and one that
 * cannot be written is lost.
 */
export const openStore = (
  file: string,
  most = MOST_BYTES,
): Store & { close: () => void } => {
  const db = openFile(file, most);
  const attempt = <T>(work: () => T): T | null => {
    try {
      return work();
    } catch (error) {
      console.error('Saved data:', (error as Error).message);
      return null;
    }
  };
  const select = db.prepare('SELECT value, at FROM saved WHERE key = ?');
  const upsert = db.prepare(
    'INSERT INTO saved (key, value, at) VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value, at = excluded.at',
  );
  return {
    read: <T>(key: string) =>
      attempt(() => {
        const found = select.get(key) as
          | { value: string; at: number }
          | undefined;
        return found
          ? { value: JSON.parse(found.value) as T, at: found.at }
          : null;
      }),
    write: (key, value) => {
      attempt(() => upsert.run(key, JSON.stringify(value), Date.now()));
    },
    clear: () => {
      attempt(() => db.exec('DELETE FROM saved'));
    },
    close: () => db.close(),
  };
};
