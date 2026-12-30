import { existsSync, renameSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

import type { AccountsState, Store } from '@/engine/types';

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
    CREATE TABLE IF NOT EXISTS account_saved (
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
      ) WHERE size > ${most}
    );
    DELETE FROM account_saved WHERE key IN (
      SELECT key FROM (
        SELECT key, sum(octet_length(value)) OVER (ORDER BY at DESC) AS size
        FROM account_saved
        WHERE key GLOB 'acct:*:playlist:*' OR key GLOB 'acct:*:detail:*' OR key GLOB 'acct:*:lyrics*:*'
      ) WHERE size > ${most}
    );
  `);
  return db;
};

const hasLegacyAccountEvidence = (
  rows: { key: string; value: string }[],
): { hasEvidence: boolean; hash: string | null } => {
  let hash: string | null = null;
  let hasEvidence = false;
  for (const { key, value } of rows) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(value);
    } catch {
      continue;
    }
    if (key === 'account' && typeof parsed === 'string' && parsed.length > 0) {
      hash = parsed;
      hasEvidence = true;
    } else if (
      key === 'playing' &&
      parsed !== null &&
      typeof parsed === 'object'
    ) {
      hasEvidence = true;
    } else if (
      (key === 'heard' ||
        key === 'played' ||
        key === 'searches' ||
        key === 'library:playlists' ||
        key === 'library:albums' ||
        key === 'library:artists') &&
      Array.isArray(parsed) &&
      parsed.length > 0
    ) {
      hasEvidence = true;
    }
  }
  return { hasEvidence, hash };
};

export type RootStore = Store & {
  readAccount: <T>(key: string) => { value: T; at: number } | null;
  writeAccount: (key: string, value: unknown) => void;
  removeAccountPrefix: (prefix: string) => void;
  /** Deletes what an older version saved for its one account: everything in
   *  `saved` but the shared keys, or only `key`. */
  removeLegacy: (sharedKeys: readonly string[], key?: string) => void;
  /** Atomically imports legacy single-account data from `saved` into
   *  `account_saved` without modifying `saved`. Propagates SQLite errors so a
   *  failed import can be retried. */
  importLegacyAccount: (
    accountId: string,
    sharedKeys: readonly string[],
  ) => AccountsState;
  close: () => void;
};

/**
 * Saved data: shared values in `saved`, and per-account values in
 * `account_saved` so downgrading to an older version never wipes multi-account
 * data.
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
  const selectAccount = db.prepare(
    'SELECT value, at FROM account_saved WHERE key = ?',
  );
  const upsertAccount = db.prepare(
    'INSERT INTO account_saved (key, value, at) VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value, at = excluded.at',
  );
  const delAccountPrefix = db.prepare(
    'DELETE FROM account_saved WHERE key GLOB ?',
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
    readAccount: <T>(key: string) =>
      attempt(() => {
        const found = selectAccount.get(key) as
          | { value: string; at: number }
          | undefined;
        return found
          ? { value: JSON.parse(found.value) as T, at: found.at }
          : null;
      }),
    writeAccount: (key, value) => {
      attempt(() => upsertAccount.run(key, JSON.stringify(value), Date.now()));
    },
    removeAccountPrefix: (prefix) => {
      const escaped = prefix.replace(/[?*[\]]/g, '[$&]');
      attempt(() => delAccountPrefix.run(`${escaped}*`));
    },
    removeLegacy: (sharedKeys, key) => {
      attempt(() => {
        const kept = sharedKeys.map(() => '?').join(', ');
        const only = key === undefined ? '' : ' AND key = ?';
        db.prepare(`DELETE FROM saved WHERE key NOT IN (${kept})${only}`).run(
          ...sharedKeys,
          ...(key === undefined ? [] : [key]),
        );
      });
    },
    importLegacyAccount: (accountId, sharedKeys) => {
      db.exec('BEGIN IMMEDIATE');
      try {
        const existing = selectAccount.get('accounts') as
          | { value: string; at: number }
          | undefined;
        if (existing) {
          const parsed = JSON.parse(existing.value) as AccountsState;
          db.exec('COMMIT');
          return parsed;
        }

        const placeholders = sharedKeys.map(() => '?').join(', ');
        const where =
          sharedKeys.length > 0
            ? `WHERE key NOT GLOB 'acct:*' AND key NOT IN (${placeholders})`
            : `WHERE key NOT GLOB 'acct:*'`;

        const legacyRows = db
          .prepare(`SELECT key, value FROM saved ${where}`)
          .all(...sharedKeys) as { key: string; value: string }[];

        const { hasEvidence, hash } = hasLegacyAccountEvidence(legacyRows);

        if (hasEvidence) {
          const prefix = `acct:${accountId}:`;
          db.prepare(
            `INSERT OR REPLACE INTO account_saved (key, value, at)
             SELECT ? || key, value, at FROM saved ${where}`,
          ).run(prefix, ...sharedKeys);
        }

        const state: AccountsState = hasEvidence
          ? {
              active: accountId,
              list: [{ id: accountId, name: 'Account 1', hash }],
            }
          : { active: accountId, list: [] };

        upsertAccount.run('accounts', JSON.stringify(state), Date.now());
        db.exec('COMMIT');
        return state;
      } catch (error) {
        try {
          db.exec('ROLLBACK');
        } catch {
          // Already rolled back.
        }
        throw error;
      }
    },
    close: () => db.close(),
  };
};
