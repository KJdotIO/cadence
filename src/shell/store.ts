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
  // accounts, library and queue stay.
  db.exec(`
    DELETE FROM saved WHERE key IN (
      SELECT key FROM (
        SELECT key, sum(octet_length(value)) OVER (ORDER BY at DESC) AS size
        FROM saved
        WHERE key GLOB 'playlist:*' OR key GLOB 'detail:*' OR key GLOB 'lyrics*:*'
          OR key GLOB 'acct:*:playlist:*' OR key GLOB 'acct:*:detail:*' OR key GLOB 'acct:*:lyrics*:*'
      ) WHERE size > ${most}
    )
  `);
  return db;
};

export type RootStore = Store & {
  remove: (key: string) => void;
  removePrefix: (prefix: string) => void;
  keys: () => string[];
  migrateToAccount: (
    accountId: string,
    sharedKeys: readonly string[],
  ) => number;
  close: () => void;
};

/**
 * Saved data: one table of named values in a local SQLite file. Music matters
 * more than saving, so a value that cannot be read is missing, and one that
 * cannot be written is lost.
 */
export const openStore = (file: string, most = MOST_BYTES): RootStore => {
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
  const del = db.prepare('DELETE FROM saved WHERE key = ?');
  const delPrefix = db.prepare('DELETE FROM saved WHERE key GLOB ?');
  const allKeys = db.prepare('SELECT key FROM saved');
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
    remove: (key) => {
      attempt(() => del.run(key));
    },
    removePrefix: (prefix) => {
      // Escape GLOB special characters in the prefix.
      const escaped = prefix.replace(/[?*[\]]/g, '[$&]');
      attempt(() => delPrefix.run(`${escaped}*`));
    },
    keys: () =>
      attempt(() =>
        (allKeys.all() as { key: string }[]).map((row) => row.key),
      ) ?? [],
    migrateToAccount: (accountId, sharedKeys) =>
      attempt(() => {
        const placeholders = sharedKeys.map(() => '?').join(', ');
        const prefix = `acct:${accountId}:`;
        const sql =
          sharedKeys.length > 0
            ? `UPDATE OR IGNORE saved SET key = ? || key WHERE key NOT GLOB 'acct:*' AND key NOT IN (${placeholders})`
            : `UPDATE OR IGNORE saved SET key = ? || key WHERE key NOT GLOB 'acct:*'`;
        db.exec('BEGIN IMMEDIATE');
        try {
          const result = db.prepare(sql).run(prefix, ...sharedKeys);
          db.exec('COMMIT');
          return Number(result.changes);
        } catch (error) {
          db.exec('ROLLBACK');
          throw error;
        }
      }) ?? 0,
    close: () => db.close(),
  };
};
