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
  'window',
  'zoom',
  'dismissed-update',
  'accounts',
] as const;

const SHARED_SET: ReadonlySet<string> = new Set(SHARED_KEYS);

const ACCOUNT_ID = /^[a-z0-9_-]{1,32}$/;

export const isSafeAccountId = (value: unknown): value is string =>
  typeof value === 'string' && ACCOUNT_ID.test(value);

/** Electron session partition for an account. The first account keeps
 *  `persist:youtube` so existing cookies remain valid. */
export const partitionFor = (id: string): string =>
  id === DEFAULT_ACCOUNT ? 'persist:youtube' : `persist:youtube-${id}`;

/** Prefix used for one account's rows in `cadence.db`. */
export const accountPrefix = (id: string): string => `acct:${id}:`;

/** A view of `cadence.db` scoped to one account. Shared keys pass through
 *  unchanged; account keys are prefixed and cleared together. */
export const scopeStore = (root: RootStore, accountId: string): Store => {
  const prefix = accountPrefix(accountId);
  const full = (key: string) => (SHARED_SET.has(key) ? key : `${prefix}${key}`);
  return {
    read: <T>(key: string) => root.read<T>(full(key)),
    write: (key, value) => root.write(full(key), value),
    clear: () => root.removePrefix(prefix),
  };
};

/** Upgrades a single-account database in place on first launch, moving its
 *  per-account keys under `acct:default:` while leaving shared keys alone. */
export const upgradeStore = (root: RootStore): AccountsState => {
  const existing = root.read<AccountsState>('accounts')?.value;
  if (
    existing &&
    isSafeAccountId(existing.active) &&
    Array.isArray(existing.list)
  ) {
    return existing;
  }

  const migrated = root.migrateToAccount(DEFAULT_ACCOUNT, SHARED_KEYS);
  const hash =
    root.read<string | null>(`${accountPrefix(DEFAULT_ACCOUNT)}account`)
      ?.value ?? null;

  const state: AccountsState =
    migrated > 0 || hash
      ? {
          active: DEFAULT_ACCOUNT,
          list: [{ id: DEFAULT_ACCOUNT, name: 'Account 1', hash }],
        }
      : { active: DEFAULT_ACCOUNT, list: [] };

  root.write('accounts', state);
  return state;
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
  | { kind: 'duplicate'; existing: Account }
  | { kind: 'changed'; state: AccountsState }
  | { kind: 'same'; state: AccountsState; updated: boolean };

/** Updates the account list when YouTube reports a signed-in session for `id`. */
export const recordSignIn = (
  state: AccountsState,
  id: string,
  hash: string | null,
): SignInOutcome => {
  if (hash) {
    const duplicate = state.list.find(
      (account) => account.id !== id && account.hash === hash,
    );
    if (duplicate) return { kind: 'duplicate', existing: duplicate };
  }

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

  // Without a hash it could be anybody; or if the session's Google account
  // changed from one known hash to another, its local data must be cleared.
  if (!hash || (current.hash && current.hash !== hash)) {
    const next: Account = {
      id: current.id,
      name: current.name,
      hash,
    };
    return {
      kind: 'changed',
      state: { ...state, list: state.list.with(index, next) },
    };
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
  if (hash && current.hash && current.hash !== hash) {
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

/** Removes an account from the list and chooses the next active account. */
export const removeAccountState = (
  state: AccountsState,
  id: string,
): { state: AccountsState; switched: boolean; empty: boolean } => {
  const list = state.list.filter((account) => account.id !== id);
  const switched = state.active === id;
  const active = switched ? (list[0]?.id ?? DEFAULT_ACCOUNT) : state.active;
  return {
    state: { active, list },
    switched,
    empty: list.length === 0,
  };
};
