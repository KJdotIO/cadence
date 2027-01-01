import { randomBytes } from 'node:crypto';

import type { RootStore } from './store';
import type { Account, AccountsState, Store } from '@/engine/types';

/** The first account keeps the original Electron partition so existing users
 *  stay signed in after updating. */
export const DEFAULT_ACCOUNT = 'default';

/** Keys that belong to the computer rather than to one account. */
export const SHARED_KEYS = [
  'settings',
  'volume',
  'local-folders',
  'local-songs',
  'local-files',
  'mac-playlists',
  'downloads',
  'download-folder',
  'download-songs',
  'window',
  'zoom',
  'dismissed-update',
] as const;

const SHARED_SET: ReadonlySet<string> = new Set(SHARED_KEYS);

/** Lists that are only ever emptied when somebody asks for them to be. */
const CLEARABLE: ReadonlySet<string> = new Set(['heard', 'played', 'searches']);

const ACCOUNT_ID = /^[a-z0-9_-]{1,32}$/;

export const isSafeAccountId = (value: unknown): value is string =>
  typeof value === 'string' && ACCOUNT_ID.test(value);

/** Default Electron session partition for an account id. The first account
 *  keeps `persist:youtube` so existing cookies remain valid. */
export const partitionFor = (id: string): string =>
  id === DEFAULT_ACCOUNT ? 'persist:youtube' : `persist:youtube-${id}`;

/** Effective Electron session partition for an account entry. */
export const partitionOf = (
  account: Pick<Account, 'id' | 'partition'>,
): string => account.partition ?? partitionFor(account.id);

/** Prefix used for one account's rows in `account_saved`. */
export const accountPrefix = (id: string): string => `acct:${id}:`;

/** A view of `cadence.db` scoped to one account. Shared keys live in `saved`;
 *  account keys live in `account_saved` so downgrades cannot wipe them. */
export const scopeStore = (root: RootStore, accountId: string): Store => {
  const prefix = accountPrefix(accountId);
  // Only delete pre-upgrade rows in `saved` when they belong to the same
  // account identity; after a downgrade they may belong to someone else.
  const matchesLegacy = (): boolean => {
    const legacyHash = root.read<string | null>('account')?.value ?? null;
    const ownHash =
      root.readAccount<string | null>(`${prefix}account`)?.value ??
      root
        .readAccount<AccountsState>('accounts')
        ?.value.list.find((one) => one.id === accountId)?.hash ??
      null;
    if (legacyHash !== null && ownHash !== null) return legacyHash === ownHash;
    return (
      legacyHash === null && ownHash === null && accountId === DEFAULT_ACCOUNT
    );
  };
  return {
    read: <T>(key: string) =>
      SHARED_SET.has(key)
        ? root.read<T>(key)
        : root.readAccount<T>(`${prefix}${key}`),
    write: (key, value) => {
      if (SHARED_SET.has(key)) root.write(key, value);
      else root.writeAccount(`${prefix}${key}`, value);
      const emptied = Array.isArray(value) && value.length === 0;
      if (emptied && CLEARABLE.has(key) && matchesLegacy()) {
        root.removeLegacy(SHARED_KEYS, key);
      }
    },
    clear: () => {
      const clearLegacy = matchesLegacy();
      root.removeAccountPrefix(prefix);
      if (clearLegacy) root.removeLegacy(SHARED_KEYS);
    },
  };
};

/** Imports legacy single-account data from `saved` into `account_saved` in one
 *  atomic transaction without modifying `saved`. Propagates SQLite errors so a
 *  failed import stays eligible to retry. */
export const upgradeStore = (root: RootStore): AccountsState => {
  const existing = root.readAccount<AccountsState>('accounts')?.value;
  if (
    existing &&
    isSafeAccountId(existing.active) &&
    Array.isArray(existing.list)
  ) {
    return existing;
  }
  return root.importLegacyAccount(DEFAULT_ACCOUNT, SHARED_KEYS);
};

/** Picks a short, unused identifier for a new account. */
export const newAccountId = (existing: readonly Account[]): string => {
  const taken = new Set(existing.map((account) => account.id));
  taken.add(DEFAULT_ACCOUNT);
  for (;;) {
    const id = randomBytes(4).toString('hex');
    if (!taken.has(id)) return id;
  }
};

/** Plain fallback name before YouTube reports the account's own name. */
export const nextAccountName = (existing: readonly Account[]): string =>
  `Account ${existing.length + 1}`;

export type AccountProfile = {
  name?: string;
  handle?: string;
  avatar?: string;
};

export type SignInOutcome =
  | { kind: 'unverified' }
  | { kind: 'duplicate'; existing: Account }
  | { kind: 'different'; current: Account }
  | { kind: 'same'; state: AccountsState; updated: boolean };

/** Updates the account list when YouTube reports a signed-in session for `id`. */
export const recordSignIn = (
  state: AccountsState,
  id: string,
  hash: string | null,
): SignInOutcome => {
  // Never erase or overwrite a known account because DATASYNC_ID was missing.
  if (!hash) return { kind: 'unverified' };

  const duplicate = state.list.find(
    (account) => account.id !== id && account.hash === hash,
  );
  if (duplicate) return { kind: 'duplicate', existing: duplicate };

  const index = state.list.findIndex((account) => account.id === id);
  const current = index >= 0 ? state.list[index] : undefined;

  if (!current) {
    const added: Account = {
      id,
      name: nextAccountName(state.list),
      hash,
    };
    return {
      kind: 'same',
      state: { active: id, list: [...state.list, added] },
      updated: true,
    };
  }

  // A different Google identity signed into this session: never erase the
  // existing account; the controller will keep it and add the new identity.
  if (current.hash && current.hash !== hash) {
    return { kind: 'different', current };
  }

  if (current.hash !== hash) {
    const next: Account = { ...current, hash };
    return {
      kind: 'same',
      state: { ...state, list: state.list.with(index, next) },
      updated: true,
    };
  }

  return { kind: 'same', state, updated: false };
};

/** Applies the name, handle and picture fetched from YouTube Music. */
export const applyProfile = (
  state: AccountsState,
  id: string,
  hash: string | null,
  profile: AccountProfile,
): { state: AccountsState; updated: boolean } => {
  const index = state.list.findIndex((account) => account.id === id);
  if (index < 0) return { state, updated: false };
  const current = state.list[index];
  // A known account only takes a profile that is proven to be its own.
  if (current.hash && current.hash !== hash) {
    return { state, updated: false };
  }
  const next: Account = {
    ...current,
    ...(profile.name && { name: profile.name }),
    ...(profile.handle !== undefined && { handle: profile.handle }),
    ...(profile.avatar !== undefined && { avatar: profile.avatar }),
  };
  if (
    next.name === current.name &&
    next.handle === current.handle &&
    next.avatar === current.avatar
  ) {
    return { state, updated: false };
  }
  return {
    state: { ...state, list: state.list.with(index, next) },
    updated: true,
  };
};

/** Removes an account from the list and chooses the next active account. When
 *  no accounts remain, picks a fresh id so the removed account's scope and
 *  partition are never reused. */
export const removeAccountState = (
  state: AccountsState,
  id: string,
): { state: AccountsState; switched: boolean; empty: boolean } => {
  const list = state.list.filter((account) => account.id !== id);
  const switched = state.active === id;
  const active = switched
    ? (list[0]?.id ?? newAccountId(state.list))
    : state.active;
  return {
    state: { active, list },
    switched,
    empty: list.length === 0,
  };
};
