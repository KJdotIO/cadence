import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { mock } from 'node:test';

import { expect, test } from '@playwright/test';

import {
  applyProfile,
  DEFAULT_ACCOUNT,
  isSafeAccountId,
  newAccountId,
  partitionFor,
  partitionOf,
  recordSignIn,
  removeAccountState,
  scopeStore,
  upgradeStore,
} from './accounts';
import { openStore } from './store';

let folder: string;
let file: string;

test.beforeEach(() => {
  folder = fs.mkdtempSync(path.join(os.tmpdir(), 'cadence-accounts-'));
  file = path.join(folder, 'cadence.db');
});

test.afterEach(() => fs.rmSync(folder, { recursive: true, force: true }));

test('upgrades an existing single-account database without losing queue, history or settings', () => {
  // Simulate today's single-account cadence.db before the update.
  const before = openStore(file);
  before.write('settings', { look: 'dark', lighter: true });
  before.write('volume', 64);
  before.write('window', { x: 10, y: 20, width: 1200, height: 800 });
  before.write('zoom', 1.25);
  before.write('dismissed-update', '1.0.9');
  before.write('account', 'sha256-existing-hash');
  before.write('playing', {
    position: 42,
    queue: { entries: [{ uid: 1, song: { id: 's1' } }], index: 0 },
  });
  before.write('place-in-song', { uid: 1, position: 88 });
  before.write('heard', ['s1', 's2']);
  before.write('played', [{ kind: 'playlist', id: 'p1', title: 'Evening' }]);
  before.write('searches', [{ words: 'maren vale' }]);
  before.write('library:playlists', [{ kind: 'playlist', id: 'p1' }]);
  before.write('playlist:p1', { id: 'p1', title: 'Evening', rows: [] });
  before.write('place', 'p1');
  before.close();

  const root = openStore(file);
  const accounts = upgradeStore(root);
  expect(accounts).toEqual({
    active: DEFAULT_ACCOUNT,
    list: [
      { id: DEFAULT_ACCOUNT, name: 'Account 1', hash: 'sha256-existing-hash' },
    ],
  });

  // Shared keys stay unprefixed at the root.
  expect(root.read('settings')?.value).toEqual({ look: 'dark', lighter: true });
  expect(root.read('volume')?.value).toBe(64);
  expect(root.read('zoom')?.value).toBe(1.25);
  expect(root.read('dismissed-update')?.value).toBe('1.0.9');

  // Account data is readable through the default account's scoped store.
  const scoped = scopeStore(root, DEFAULT_ACCOUNT);
  expect(scoped.read('playing')?.value).toEqual({
    position: 42,
    queue: { entries: [{ uid: 1, song: { id: 's1' } }], index: 0 },
  });
  expect(scoped.read('place-in-song')?.value).toEqual({
    uid: 1,
    position: 88,
  });
  expect(scoped.read('heard')?.value).toEqual(['s1', 's2']);
  expect(scoped.read('searches')?.value).toEqual([{ words: 'maren vale' }]);
  expect(scoped.read('playlist:p1')?.value).toEqual({
    id: 'p1',
    title: 'Evening',
    rows: [],
  });
  expect(scoped.read('place')?.value).toBe('p1');
  expect(scoped.read('settings')?.value).toEqual({
    look: 'dark',
    lighter: true,
  });

  // Running upgradeStore again is a no-op.
  expect(upgradeStore(root)).toEqual(accounts);

  // Original legacy rows in `saved` are untouched for downgrade safety.
  expect(root.read('account')?.value).toBe('sha256-existing-hash');
  expect(root.read('playing')?.value).toEqual({
    position: 42,
    queue: { entries: [{ uid: 1, song: { id: 's1' } }], index: 0 },
  });

  // Even if an older version runs `DELETE FROM saved`, multi-account data survives.
  root.clear();
  expect(root.readAccount('accounts')?.value).toEqual(accounts);
  expect(scoped.read('playing')?.value).toEqual({
    position: 42,
    queue: { entries: [{ uid: 1, song: { id: 's1' } }], index: 0 },
  });
  expect(scoped.read('heard')?.value).toEqual(['s1', 's2']);
  root.close();
});

test('a failed migration propagates its error and retries once the lock clears', () => {
  const before = openStore(file);
  before.write('account', 'sha256-hash');
  before.write('heard', ['s1']);
  before.close();

  const root = openStore(file);
  const blocker = new DatabaseSync(file);
  blocker.exec('BEGIN EXCLUSIVE');
  expect(() => upgradeStore(root)).toThrow();
  blocker.exec('ROLLBACK');
  blocker.close();

  // Because nothing was committed on failure, retrying imports everything.
  expect(root.readAccount('accounts')).toBeNull();
  const accounts = upgradeStore(root);
  expect(accounts).toEqual({
    active: DEFAULT_ACCOUNT,
    list: [{ id: DEFAULT_ACCOUNT, name: 'Account 1', hash: 'sha256-hash' }],
  });
  expect(scopeStore(root, DEFAULT_ACCOUNT).read('heard')?.value).toEqual([
    's1',
  ]);
  root.close();
});

test('a signed-out old database with only cached pages does not create Account 1', () => {
  const before = openStore(file);
  before.write('settings', { look: 'dark' });
  before.write('detail:home', { kind: 'home', shelves: [] });
  before.write('playlist:p1', { id: 'p1', title: 'Cached', rows: [] });
  before.write('lyrics3:s1', { songId: 's1', status: 'plain', lines: [] });
  before.close();

  const root = openStore(file);
  const accounts = upgradeStore(root);
  expect(accounts).toEqual({ active: DEFAULT_ACCOUNT, list: [] });
  root.close();
});

test('a fresh empty database starts with no accounts', () => {
  const root = openStore(file);
  const accounts = upgradeStore(root);
  expect(accounts).toEqual({ active: DEFAULT_ACCOUNT, list: [] });
  root.close();
});

test('keeps two accounts isolated and shares settings between them', () => {
  const root = openStore(file);
  const first = scopeStore(root, DEFAULT_ACCOUNT);
  const second = scopeStore(root, 'second');

  first.write('settings', { look: 'light' });
  first.write('heard', ['a']);
  first.write('searches', [{ words: 'one' }]);

  second.write('heard', ['b', 'c']);
  second.write('searches', [{ words: 'two' }]);

  expect(second.read('settings')?.value).toEqual({ look: 'light' });
  expect(first.read('heard')?.value).toEqual(['a']);
  expect(second.read('heard')?.value).toEqual(['b', 'c']);

  // Clearing the first account leaves the second account and shared settings untouched.
  first.clear();
  expect(first.read('heard')).toBeNull();
  expect(first.read('searches')).toBeNull();
  expect(first.read('settings')?.value).toEqual({ look: 'light' });
  expect(second.read('heard')?.value).toEqual(['b', 'c']);
  expect(second.read('searches')?.value).toEqual([{ words: 'two' }]);
  root.close();
});

test('evicts oldest cached pages across prefixed accounts while keeping account lists and queues', () => {
  mock.timers.enable({ apis: ['Date'] });
  const root = openStore(file);
  const first = scopeStore(root, DEFAULT_ACCOUNT);
  const second = scopeStore(root, 'second');
  first.write('settings', 'x'.repeat(1000));
  first.write('playing', 'x'.repeat(1000));
  first.write('playlist:old', 'x'.repeat(1000));
  mock.timers.tick(1000);
  second.write('detail:newer', 'x'.repeat(1000));
  mock.timers.tick(1000);
  second.write('lyrics3:newest', 'x'.repeat(1000));
  root.close();
  mock.timers.reset();

  const reopened = openStore(file, 2500);
  const firstAfter = scopeStore(reopened, DEFAULT_ACCOUNT);
  const secondAfter = scopeStore(reopened, 'second');
  expect(firstAfter.read('settings')).not.toBeNull();
  expect(firstAfter.read('playing')).not.toBeNull();
  expect(firstAfter.read('playlist:old')).toBeNull();
  expect(secondAfter.read('detail:newer')).not.toBeNull();
  expect(secondAfter.read('lyrics3:newest')).not.toBeNull();
  reopened.close();
});

test('maps default account to persist:youtube and others to their own partitions', () => {
  expect(partitionFor(DEFAULT_ACCOUNT)).toBe('persist:youtube');
  expect(partitionFor('abc123')).toBe('persist:youtube-abc123');
  expect(partitionOf({ id: DEFAULT_ACCOUNT })).toBe('persist:youtube');
  expect(
    partitionOf({ id: DEFAULT_ACCOUNT, partition: 'persist:youtube-new' }),
  ).toBe('persist:youtube-new');
  expect(isSafeAccountId('default')).toBe(true);
  expect(isSafeAccountId('a1b2c3d4')).toBe(true);
  expect(isSafeAccountId('../bad')).toBe(false);
  expect(isSafeAccountId('')).toBe(false);
  const id = newAccountId([{ id: DEFAULT_ACCOUNT, name: 'Account 1' }]);
  expect(isSafeAccountId(id)).toBe(true);
  expect(id).not.toBe(DEFAULT_ACCOUNT);
});

test('records sign-in, detects changed and duplicate accounts, and updates profiles', () => {
  let state = {
    active: DEFAULT_ACCOUNT,
    list: [] as {
      id: string;
      name: string;
      hash?: string | null;
      handle?: string;
      avatar?: string;
    }[],
  };

  // First sign-in adds default account.
  const first = recordSignIn(state, DEFAULT_ACCOUNT, 'hash-1');
  expect(first.kind).toBe('same');
  if (first.kind === 'same') {
    expect(first.updated).toBe(true);
    state = first.state;
  }
  expect(state.list).toEqual([
    { id: DEFAULT_ACCOUNT, name: 'Account 1', hash: 'hash-1' },
  ]);

  // Profile updates name and handle.
  const profiled = applyProfile(state, DEFAULT_ACCOUNT, 'hash-1', {
    name: 'Maren Vale',
    handle: '@marenvale',
  });
  expect(profiled.updated).toBe(true);
  state = profiled.state;

  // Same hash is a no-op.
  const again = recordSignIn(state, DEFAULT_ACCOUNT, 'hash-1');
  expect(again).toEqual({ kind: 'same', state, updated: false });

  // Adding a second account with the same hash reports a duplicate.
  const dup = recordSignIn(state, 'second', 'hash-1');
  expect(dup).toEqual({ kind: 'duplicate', existing: state.list[0] });

  // Adding a second account with a new hash succeeds.
  const added = recordSignIn(state, 'second', 'hash-2');
  expect(added.kind).toBe('same');
  if (added.kind === 'same') state = added.state;
  expect(state.list).toHaveLength(2);

  // Missing DATASYNC_ID (null hash) is treated as unverified and never erases data.
  expect(recordSignIn(state, DEFAULT_ACCOUNT, null)).toEqual({
    kind: 'unverified',
  });

  // If the first session signs into a different Google account, it reports different.
  const different = recordSignIn(state, DEFAULT_ACCOUNT, 'hash-3');
  expect(different).toEqual({ kind: 'different', current: state.list[0] });
});

test('removes inactive, active and final accounts cleanly', () => {
  const two = {
    active: 'first',
    list: [
      { id: 'first', name: 'One', hash: 'h1' },
      { id: 'second', name: 'Two', hash: 'h2' },
    ],
  };

  const dropInactive = removeAccountState(two, 'second');
  expect(dropInactive).toEqual({
    state: { active: 'first', list: [two.list[0]] },
    switched: false,
    empty: false,
  });

  const dropActive = removeAccountState(two, 'first');
  expect(dropActive).toEqual({
    state: { active: 'second', list: [two.list[1]] },
    switched: true,
    empty: false,
  });

  const dropLast = removeAccountState(dropActive.state, 'second');
  expect(dropLast.switched).toBe(true);
  expect(dropLast.empty).toBe(true);
  expect(dropLast.state.list).toEqual([]);
  expect(isSafeAccountId(dropLast.state.active)).toBe(true);
  expect(dropLast.state.active).not.toBe('second');
  expect(dropLast.state.active).not.toBe(DEFAULT_ACCOUNT);
});

test('deleting from the first account also deletes its pre-upgrade copy', () => {
  const before = openStore(file);
  before.write('settings', { look: 'dark' });
  before.write('account', 'sha256-hash');
  before.write('heard', ['s1']);
  before.write('searches', [{ words: 'one' }]);
  before.close();

  const root = openStore(file);
  upgradeStore(root);
  const first = scopeStore(root, DEFAULT_ACCOUNT);

  // Another account's deletions do not reach the first one's copy.
  scopeStore(root, 'second').write('searches', []);
  scopeStore(root, 'second').clear();
  expect(root.read('searches')).not.toBeNull();

  first.write('searches', []);
  expect(root.read('searches')).toBeNull();
  expect(root.read('heard')?.value).toEqual(['s1']);

  first.clear();
  expect(root.read('heard')).toBeNull();
  expect(root.read('account')).toBeNull();
  expect(root.read('settings')?.value).toEqual({ look: 'dark' });
  root.close();
});

test('Defect 6: legacy cleanup leaves saved rows alone when they belong to a different account hash', () => {
  const before = openStore(file);
  before.write('account', 'hash-a');
  before.write('heard', ['song-a']);
  before.close();

  const root = openStore(file);
  upgradeStore(root);

  // Simulate a downgrade where someone else (hash-other) signed into the old version,
  // replacing `saved`'s legacy rows with their own data.
  root.write('account', 'hash-other');
  root.write('heard', ['song-other']);
  root.write('searches', [{ words: 'other-search' }]);

  const first = scopeStore(root, DEFAULT_ACCOUNT);
  first.write('searches', []);
  expect(root.read('searches')?.value).toEqual([{ words: 'other-search' }]);

  first.clear();
  expect(root.read('account')?.value).toBe('hash-other');
  expect(root.read('heard')?.value).toEqual(['song-other']);
  expect(root.read('searches')?.value).toEqual([{ words: 'other-search' }]);
  root.close();
});
