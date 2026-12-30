import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { expect, test } from '@playwright/test';

import { setUp } from '@/engine/test-kit';
import { createGate } from '@/youtube/gate';

import { createAccountController } from './account-controller';
import {
  accountPrefix,
  DEFAULT_ACCOUNT,
  partitionFor,
  scopeStore,
} from './accounts';
import { openStore } from './store';

import type { AccountsState, Store } from '@/engine/types';

let folder: string;
let file: string;

test.beforeEach(() => {
  folder = fs.mkdtempSync(path.join(os.tmpdir(), 'cadence-ctrl-'));
  file = path.join(folder, 'cadence.db');
});

test.afterEach(() => fs.rmSync(folder, { recursive: true, force: true }));

const makeHarness = (
  seed: AccountsState,
  options: {
    clearPartition?: (partition: string) => Promise<void>;
    retryDelayMs?: number;
  } = {},
) => {
  const rootStore = openStore(file);
  rootStore.writeAccount('accounts', seed);

  const log: string[] = [];
  const notices: string[] = [];
  let attachedStore: Store | null = null;
  let lastSignInNew: {
    partition: string;
    onDone: () => void;
    onCancel: () => void;
  } | null = null;

  const controller = createAccountController({
    rootStore,
    retryDelayMs: options.retryDelayMs ?? 10,
    engine: () => ({
      pause: () => void log.push('engine.pause'),
      remember: () => void log.push('engine.remember'),
      forget: () => void log.push('engine.forget'),
      setSession: (session) => void log.push(`engine.session:${session}`),
      switchStore: (store, session) => {
        attachedStore = store;
        log.push(`engine.switchStore:${session}`);
      },
    }),
    youtube: () => ({
      open: () => void log.push('yt.open'),
      stop: () => void log.push('yt.stop'),
      drop: () => void log.push('yt.drop'),
      switchPartition: (part) => void log.push(`yt.switch:${part}`),
      clearPartition: async (part) => {
        log.push(`yt.clear:${part}`);
        if (options.clearPartition) await options.clearPartition(part);
      },
      signIn: () => void log.push('yt.signIn'),
      signInNew: (partition, onDone, onCancel) => {
        log.push(`yt.signInNew:${partition}`);
        lastSignInNew = { partition, onDone, onCancel };
      },
    }),
    onSwitched: () => void log.push('emit.switched'),
    onAccounts: () => void log.push('emit.accounts'),
    onNotice: (text) => void notices.push(text),
  });
  attachedStore = controller.store();

  return {
    rootStore,
    controller,
    log,
    notices,
    attachedStore: () => attachedStore,
    lastSignInNew: () => lastSignInNew,
  };
};

test('Finding 3: re-signing into existing account A as already-added B keeps A and its data', async () => {
  const harness = makeHarness({
    active: DEFAULT_ACCOUNT,
    list: [
      { id: DEFAULT_ACCOUNT, name: 'Account A', hash: 'hash-a' },
      { id: 'b', name: 'Account B', hash: 'hash-b' },
    ],
  });
  scopeStore(harness.rootStore, DEFAULT_ACCOUNT).write('heard', ['song-a']);
  scopeStore(harness.rootStore, 'b').write('heard', ['song-b']);

  // Account A's session suddenly reports Account B's hash.
  await harness.controller.onSignedIn('hash-b');

  // Account A must NOT be deleted and its data must still exist.
  expect(harness.controller.state().list.map((a) => a.id)).toEqual([
    DEFAULT_ACCOUNT,
    'b',
  ]);
  expect(harness.controller.state().active).toBe('b');
  expect(
    scopeStore(harness.rootStore, DEFAULT_ACCOUNT).read('heard')?.value,
  ).toEqual(['song-a']);
  expect(scopeStore(harness.rootStore, 'b').read('heard')?.value).toEqual([
    'song-b',
  ]);
  expect(harness.notices[0]).toContain('Account B');
  expect(harness.notices[0]).toContain('Account A was kept');
  harness.controller.close();
  harness.rootStore.close();
});

test('Finding 4: null hash (missing DATASYNC_ID) never forgets a known account and retries', async () => {
  const harness = makeHarness(
    {
      active: DEFAULT_ACCOUNT,
      list: [{ id: DEFAULT_ACCOUNT, name: 'Account A', hash: 'hash-a' }],
    },
    { retryDelayMs: 5 },
  );
  scopeStore(harness.rootStore, DEFAULT_ACCOUNT).write('heard', ['song-a']);

  await harness.controller.onSignedIn(null);
  expect(harness.log).not.toContain('engine.forget');
  expect(
    scopeStore(harness.rootStore, DEFAULT_ACCOUNT).read('heard')?.value,
  ).toEqual(['song-a']);

  await new Promise((done) => setTimeout(done, 25));
  expect(harness.log).toContain('yt.open');
  harness.controller.close();
  harness.rootStore.close();
});

test('Finding 5: removal is serialised with concurrent switches, detaches engine first and tolerates cleanup failure', async () => {
  const clearGate = Promise.withResolvers<void>();
  const harness = makeHarness(
    {
      active: DEFAULT_ACCOUNT,
      list: [
        { id: DEFAULT_ACCOUNT, name: 'A', hash: 'h-a' },
        { id: 'b', name: 'B', hash: 'h-b' },
        { id: 'c', name: 'C', hash: 'h-c' },
      ],
    },
    {
      clearPartition: async (part) => {
        if (part === partitionFor('b')) {
          await clearGate.promise;
          throw new Error('disk busy');
        }
      },
    },
  );
  scopeStore(harness.rootStore, 'b').write('heard', ['b1']);

  // Start removing B, then immediately request switching to C before B's cleanup finishes.
  const removing = harness.controller.removeAccount('b');
  const switching = harness.controller.switchAccount('c');
  clearGate.resolve();
  await Promise.all([removing, switching]);

  // Final state must consistently reflect C active and B removed despite cleanup error.
  expect(harness.controller.state().active).toBe('c');
  expect(harness.controller.state().list.map((a) => a.id)).toEqual([
    DEFAULT_ACCOUNT,
    'c',
  ]);
  expect(
    harness.rootStore.readAccount(`${accountPrefix('b')}heard`),
  ).toBeNull();

  // Removing the active account (C) must detach the engine BEFORE clearing C's partition.
  harness.log.length = 0;
  await harness.controller.removeAccount('c');
  const switchIdx = harness.log.findIndex((entry) =>
    entry.startsWith('engine.switchStore'),
  );
  const clearIdx = harness.log.indexOf(`yt.clear:${partitionFor('c')}`);
  expect(switchIdx).toBeGreaterThanOrEqual(0);
  expect(clearIdx).toBeGreaterThan(switchIdx);

  harness.controller.close();
  harness.rootStore.close();
});

test('Finding 9: provisional addition rolls back on failure and adopts new partition for expired duplicate', async () => {
  const harness = makeHarness({
    active: DEFAULT_ACCOUNT,
    list: [
      { id: DEFAULT_ACCOUNT, name: 'A', hash: 'h-a' },
      { id: 'b', name: 'B', hash: 'h-b' },
    ],
  });
  scopeStore(harness.rootStore, 'b').write('heard', ['b-song']);

  // 1. Provisional addition that fails (signedOut before confirmation) must not commit and must restore A.
  harness.controller.addAccount();
  const attempt1 = harness.lastSignInNew()!;
  attempt1.onDone();
  await harness.controller.onSignedOut();
  expect(harness.controller.state().list.map((a) => a.id)).toEqual([
    DEFAULT_ACCOUNT,
    'b',
  ]);
  expect(harness.controller.state().active).toBe(DEFAULT_ACCOUNT);
  expect(harness.log).toContain(`yt.clear:${attempt1.partition}`);
  expect(harness.log.at(-1)).toBe(`yt.switch:${partitionFor(DEFAULT_ACCOUNT)}`);

  // 2. Mark B as expired, then add an account that signs in as B: B adopts the new partition and keeps its data.
  await harness.controller.switchAccount('b');
  await harness.controller.onSignedOut();
  await harness.controller.switchAccount(DEFAULT_ACCOUNT);

  harness.controller.addAccount();
  const attempt2 = harness.lastSignInNew()!;
  attempt2.onDone();
  await harness.controller.onSignedIn('h-b');

  const updatedB = harness.controller.state().list.find((a) => a.id === 'b')!;
  expect(harness.controller.state().active).toBe('b');
  expect(updatedB.partition).toBe(attempt2.partition);
  expect(harness.log).toContain(`yt.clear:${partitionFor('b')}`);
  expect(scopeStore(harness.rootStore, 'b').read('heard')?.value).toEqual([
    'b-song',
  ]);
  expect(harness.notices.at(-1)).toContain('Signed back in to B');

  harness.controller.close();
  harness.rootStore.close();
});

test('Defect 1: removing the only account (default) does not leave its queue or library in the engine', async () => {
  const rootStore = openStore(file);
  rootStore.writeAccount('accounts', {
    active: DEFAULT_ACCOUNT,
    list: [{ id: DEFAULT_ACCOUNT, name: 'Maren', hash: 'h-1' }],
  });
  scopeStore(rootStore, DEFAULT_ACCOUNT).write('playing', {
    position: 42,
    queue: { entries: [{ uid: 1, song: { id: 's1' } }], index: 0 },
  });
  scopeStore(rootStore, DEFAULT_ACCOUNT).write('library:playlists', [
    { kind: 'playlist', id: 'p1', title: 'Private' },
  ]);

  let restoredPlaying: unknown = 'not-called';
  let restoredLibrary: unknown = 'not-called';
  const controller = createAccountController({
    rootStore,
    engine: () => ({
      pause: () => undefined,
      remember: () => undefined,
      forget: () => undefined,
      setSession: () => undefined,
      switchStore: (store) => {
        // Real Engine.switchStore reads playing and library from the new store immediately.
        restoredPlaying = store.read('playing')?.value ?? null;
        restoredLibrary = store.read('library:playlists')?.value ?? null;
      },
    }),
    youtube: () => ({
      open: () => undefined,
      stop: () => undefined,
      drop: () => undefined,
      switchPartition: () => undefined,
      clearPartition: async () => undefined,
      signIn: () => undefined,
      signInNew: () => undefined,
    }),
    onSwitched: () => undefined,
    onAccounts: () => undefined,
    onNotice: () => undefined,
  });

  await controller.removeAccount(DEFAULT_ACCOUNT);

  expect(restoredPlaying).toBeNull();
  expect(restoredLibrary).toBeNull();
  expect(controller.state().active).not.toBe(DEFAULT_ACCOUNT);
  controller.close();
  rootStore.close();
});

test('Defect 2: failed upgrade never persists fallback list and retries before first write', async () => {
  // Seed a legacy single-account database.
  const seed = openStore(file);
  seed.write('account', 'hash-legacy');
  seed.write('heard', ['legacy-song-1', 'legacy-song-2']);
  seed.close();

  const rootStore = openStore(file);
  const blocker = new DatabaseSync(file);
  blocker.exec('BEGIN EXCLUSIVE');

  // Startup fails to upgrade while the database is locked.
  const controller = createAccountController({
    rootStore,
    engine: () => ({
      pause: () => undefined,
      remember: () => undefined,
      forget: () => undefined,
      setSession: () => undefined,
      switchStore: () => undefined,
    }),
    youtube: () => ({
      open: () => undefined,
      stop: () => undefined,
      drop: () => undefined,
      switchPartition: () => undefined,
      clearPartition: async () => undefined,
      signIn: () => undefined,
      signInNew: () => undefined,
    }),
    onSwitched: () => undefined,
    onAccounts: () => undefined,
    onNotice: () => undefined,
  });

  // Even if onSignedIn fires while still locked, fallback list must NOT be persisted.
  await controller.onSignedIn('hash-legacy');
  blocker.exec('ROLLBACK');
  blocker.close();
  expect(rootStore.readAccount('accounts')).toBeNull();

  // Next sign-in after the lock clears retries the upgrade and imports legacy data.
  await controller.onSignedIn('hash-legacy');
  expect(scopeStore(rootStore, DEFAULT_ACCOUNT).read('heard')?.value).toEqual([
    'legacy-song-1',
    'legacy-song-2',
  ]);
  controller.close();
  rootStore.close();
});

test('Defect 3: signing in as a new unseen identity on an expired account keeps A intact and adds the new account', async () => {
  const harness = makeHarness({
    active: DEFAULT_ACCOUNT,
    list: [{ id: DEFAULT_ACCOUNT, name: 'Account A', hash: 'hash-a' }],
  });
  scopeStore(harness.rootStore, DEFAULT_ACCOUNT).write('heard', ['song-a']);

  // Account A expires, then someone signs in with a brand-new Google identity.
  await harness.controller.onSignedOut();
  await harness.controller.onSignedIn('hash-new');

  // Account A and its data must be untouched, and the new identity added as a second account.
  expect(harness.log).not.toContain('engine.forget');
  expect(harness.controller.state().list).toHaveLength(2);
  expect(harness.controller.state().list[0].id).toBe(DEFAULT_ACCOUNT);
  expect(harness.controller.state().list[0].hash).toBe('hash-a');
  expect(
    scopeStore(harness.rootStore, DEFAULT_ACCOUNT).read('heard')?.value,
  ).toEqual(['song-a']);

  const added = harness.controller.state().list[1];
  expect(added.hash).toBe('hash-new');
  expect(harness.controller.state().active).toBe(added.id);
  // The new account keeps the already-signed-in partition, while A gets a fresh partition.
  expect(added.partition).toBe(partitionFor(DEFAULT_ACCOUNT));
  expect(harness.controller.state().list[0].partition).not.toBe(
    added.partition,
  );

  harness.controller.close();
  harness.rootStore.close();
});

test('Defect 4: stale sign-in result from account A after switching to B is dropped and never clears B', async () => {
  const harness = makeHarness({
    active: DEFAULT_ACCOUNT,
    list: [
      { id: DEFAULT_ACCOUNT, name: 'Account A', hash: 'hash-a' },
      { id: 'b', name: 'Account B', hash: 'hash-b' },
    ],
  });

  // Switch to B, then a stale sign-in event from A's partition arrives.
  await harness.controller.switchAccount('b');
  harness.log.length = 0;
  await harness.controller.onSignedIn('hash-a', partitionFor(DEFAULT_ACCOUNT));

  // Must be completely ignored: B stays active and B's partition is never cleared.
  expect(harness.controller.state().active).toBe('b');
  expect(harness.log).not.toContain(`yt.clear:${partitionFor('b')}`);
  expect(harness.log).toEqual([]);

  harness.controller.close();
  harness.rootStore.close();
});

test('Defect 5: commands queued under A while verifying added account B are dropped and never run under B', async () => {
  const rootStore = openStore(file);
  rootStore.writeAccount('accounts', {
    active: DEFAULT_ACCOUNT,
    list: [{ id: DEFAULT_ACCOUNT, name: 'Account A', hash: 'hash-a' }],
  });

  const gate = createGate();
  let lastSignInNew: {
    partition: string;
    onDone: () => void;
    onCancel: () => void;
  } | null = null;
  let activePartition = partitionFor(DEFAULT_ACCOUNT);
  const executedOn: string[] = [];

  const controller = createAccountController({
    rootStore,
    engine: () => ({
      pause: () => undefined,
      remember: () => undefined,
      setSession: () => undefined,
      switchStore: () => undefined,
    }),
    youtube: () => ({
      open: () => gate.close(),
      stop: () => gate.drop(),
      drop: () => gate.drop(),
      ready: () => gate.open(),
      switchPartition: (part) => {
        gate.drop();
        activePartition = part;
      },
      clearPartition: async () => undefined,
      signIn: () => undefined,
      signInNew: (partition, onDone, onCancel) => {
        lastSignInNew = { partition, onDone, onCancel };
      },
    }),
    onSwitched: () => undefined,
    onAccounts: () => undefined,
    onNotice: () => undefined,
  });

  // Start adding account B: sign-in window finishes, provisional verification begins.
  controller.addAccount();
  lastSignInNew!.onDone();
  await new Promise((done) => setImmediate(done));

  // While B is being verified, A's UI queues a Like command waiting on the gate.
  const likeFromA = gate
    .ready()
    .then(() => {
      executedOn.push(activePartition);
      return 'ran';
    })
    .catch(() => 'dropped');

  // B's hidden page finishes verifying and commits.
  await controller.onSignedIn('hash-b', lastSignInNew!.partition);

  // If the gate opened without dropping A's queued command, it would run on B's partition.
  expect(await likeFromA).toBe('dropped');
  expect(executedOn).toEqual([]);

  controller.close();
  rootStore.close();
});

test('Defect 7: failed partition cleanup is recorded, notifies the user, is never reloaded, and retries on next launch', async () => {
  const failClear = async () => {
    throw new Error('partition busy');
  };
  const first = makeHarness(
    {
      active: DEFAULT_ACCOUNT,
      list: [{ id: DEFAULT_ACCOUNT, name: 'Maren', hash: 'h-1' }],
    },
    { clearPartition: failClear },
  );

  await first.controller.removeAccount(DEFAULT_ACCOUNT);

  // User is told cleanup did not finish, the stale partition is recorded, and activePartition is NOT the failed one.
  expect(first.notices.at(-1)).toContain('Couldn’t finish clearing');
  expect(
    first.rootStore.readAccount<string[]>('stale-partitions')?.value,
  ).toEqual([partitionFor(DEFAULT_ACCOUNT)]);
  expect(first.controller.activePartition()).not.toBe(
    partitionFor(DEFAULT_ACCOUNT),
  );
  first.controller.close();
  first.rootStore.close();

  // Next launch retries clearing the stale partition and removes it from the list on success.
  const cleared: string[] = [];
  const rootStore = openStore(file);
  const second = createAccountController({
    rootStore,
    engine: () => ({
      pause: () => undefined,
      remember: () => undefined,
      setSession: () => undefined,
      switchStore: () => undefined,
    }),
    youtube: () => ({
      open: () => undefined,
      stop: () => undefined,
      drop: () => undefined,
      switchPartition: () => undefined,
      clearPartition: async (part) => {
        cleared.push(part);
      },
      signIn: () => undefined,
      signInNew: () => undefined,
    }),
    onSwitched: () => undefined,
    onAccounts: () => undefined,
    onNotice: () => undefined,
  });

  await second.retryStalePartitions();
  expect(cleared).toEqual([partitionFor(DEFAULT_ACCOUNT)]);
  expect(
    rootStore.readAccount<string[]>('stale-partitions')?.value ?? [],
  ).toEqual([]);
  second.close();
  rootStore.close();
});

test('Review 3 #1: sign-in without DATASYNC_ID opens gate and becomes ready after retries exhaust', async () => {
  const rootStore = openStore(file);
  rootStore.writeAccount('accounts', {
    active: DEFAULT_ACCOUNT,
    list: [{ id: DEFAULT_ACCOUNT, name: 'Account A', hash: 'hash-a' }],
  });
  scopeStore(rootStore, DEFAULT_ACCOUNT).write('heard', ['song-a']);

  const gate = createGate();
  const sessions: string[] = [];
  const part = partitionFor(DEFAULT_ACCOUNT);
  let opens = 0;

  const controller = createAccountController({
    rootStore,
    retryDelayMs: 5,
    engine: () => ({
      pause: () => undefined,
      remember: () => undefined,
      setSession: (s) => void sessions.push(s),
      switchStore: () => undefined,
    }),
    youtube: () => ({
      open: () => {
        opens++;
        gate.close();
        // Real app: hidden page reloads and fires signedIn(null, part) again.
        queueMicrotask(() => void controller.onSignedIn(null, part));
      },
      stop: () => gate.drop(),
      drop: () => gate.drop(),
      ready: () => gate.open(),
      switchPartition: () => gate.drop(),
      clearPartition: async () => undefined,
      signIn: () => undefined,
      signInNew: () => undefined,
    }),
    onSwitched: () => undefined,
    onAccounts: () => undefined,
    onNotice: () => undefined,
  });

  await controller.onSignedIn(null, part);
  await expect.poll(() => gate.isOpen(), { timeout: 2000 }).toBe(true);
  expect(opens).toBe(3);
  expect(sessions.at(-1)).toBe('ready');
  expect(scopeStore(rootStore, DEFAULT_ACCOUNT).read('heard')?.value).toEqual([
    'song-a',
  ]);
  controller.close();
  rootStore.close();
});

test('Review 3 #2: locked database retries upgrade automatically after a single sign-in and never leaves the gate shut', async () => {
  const seed = openStore(file);
  seed.write('account', 'hash-legacy');
  seed.write('heard', ['legacy-song']);
  seed.close();

  const rootStore = openStore(file);
  const blocker = new DatabaseSync(file);
  blocker.exec('BEGIN EXCLUSIVE');

  const gate = createGate();
  const notices: string[] = [];
  const part = partitionFor(DEFAULT_ACCOUNT);

  const controller = createAccountController({
    rootStore,
    retryDelayMs: 15,
    engine: () => ({
      pause: () => undefined,
      remember: () => undefined,
      setSession: () => undefined,
      switchStore: () => undefined,
    }),
    youtube: () => ({
      open: () => gate.close(),
      stop: () => gate.drop(),
      drop: () => gate.drop(),
      ready: () => gate.open(),
      switchPartition: () => gate.drop(),
      clearPartition: async () => undefined,
      signIn: () => undefined,
      signInNew: () => undefined,
    }),
    onSwitched: () => undefined,
    onAccounts: () => undefined,
    onNotice: (text) => void notices.push(text),
  });

  // Fire sign-in ONCE while locked, then release the lock without firing a second sign-in.
  await controller.onSignedIn('hash-legacy', part);
  expect(rootStore.readAccount('accounts')).toBeNull();
  blocker.exec('ROLLBACK');
  blocker.close();

  // The scheduled retry must complete the import and open the gate on its own.
  await expect.poll(() => gate.isOpen(), { timeout: 2000 }).toBe(true);
  expect(scopeStore(rootStore, DEFAULT_ACCOUNT).read('heard')?.value).toEqual([
    'legacy-song',
  ]);
  controller.close();
  rootStore.close();
});

test('Review 3 #4: switching or removing closes any open sign-in window and ignores its callback', async () => {
  const rootStore = openStore(file);
  rootStore.writeAccount('accounts', {
    active: DEFAULT_ACCOUNT,
    list: [
      { id: DEFAULT_ACCOUNT, name: 'Account A', hash: 'hash-a' },
      { id: 'b', name: 'Account B', hash: 'hash-b' },
    ],
  });

  const log: string[] = [];
  let pendingDone: (() => void) | null = null;
  let pendingPartition = '';

  const controller = createAccountController({
    rootStore,
    engine: () => ({
      pause: () => undefined,
      remember: () => undefined,
      setSession: () => undefined,
      switchStore: () => undefined,
    }),
    youtube: () => ({
      open: () => undefined,
      stop: () => void log.push('yt.stop'),
      drop: () => undefined,
      closeSignIn: () => void log.push('yt.closeSignIn'),
      switchPartition: (part) => void log.push(`yt.switch:${part}`),
      clearPartition: async (part) => void log.push(`yt.clear:${part}`),
      signIn: () => undefined,
      signInNew: (partition, onDone) => {
        pendingPartition = partition;
        pendingDone = onDone;
      },
    }),
    onSwitched: () => undefined,
    onAccounts: () => undefined,
    onNotice: () => undefined,
  });

  // Open a sign-in window, then switch to B before it finishes.
  controller.addAccount();
  await controller.switchAccount('b');
  expect(log).toContain('yt.closeSignIn');

  // Even if a late onDone callback fires from that window, it must be ignored.
  log.length = 0;
  pendingDone!();
  await new Promise((done) => setImmediate(done));
  expect(controller.isPending()).toBe(false);
  expect(log).not.toContain(`yt.switch:${pendingPartition}`);

  controller.close();
  rootStore.close();
});

test('Review 3 #5: after a failed add recreates A’s hidden page, Resume loads the song instead of calling resume on an empty player', async () => {
  const rootStore = openStore(file);
  rootStore.writeAccount('accounts', {
    active: DEFAULT_ACCOUNT,
    list: [{ id: DEFAULT_ACCOUNT, name: 'Account A', hash: 'hash-a' }],
  });

  const { engine, calls } = setUp({
    store: scopeStore(rootStore, DEFAULT_ACCOUNT),
  });
  engine.setSession('ready');
  await engine.pages.refreshPlaylist('p');
  await engine.playList('p', 'key-a', false);
  engine.report({ id: 'a', position: 42, playing: true, duration: 100 });

  let pendingDone: (() => void) | null = null;
  let pendingPartition = '';

  const controller = createAccountController({
    rootStore,
    engine: () => engine,
    youtube: () => ({
      open: () => undefined,
      stop: () => undefined,
      drop: () => undefined,
      switchPartition: () => undefined,
      clearPartition: async () => undefined,
      signIn: () => undefined,
      signInNew: (partition, onDone) => {
        pendingPartition = partition;
        pendingDone = onDone;
      },
    }),
    onSwitched: () => undefined,
    onAccounts: () => undefined,
    onNotice: () => undefined,
  });

  // Start adding an account, then fail verification so A's hidden page is recreated.
  controller.addAccount();
  pendingDone!();
  await controller.onSignedOut(pendingPartition);

  // Resuming must call play(id, at) to reload the song on the fresh hidden page, not bare resume().
  calls.length = 0;
  await engine.resume();
  expect(calls.some((call) => call.startsWith('play a 42'))).toBe(true);
  expect(calls).not.toContain('resume');

  controller.close();
  rootStore.close();
});

test('Review 3 #7: an added account saves its hash in its scoped store so removing it clears matching legacy rows', async () => {
  const harness = makeHarness({
    active: DEFAULT_ACCOUNT,
    list: [{ id: DEFAULT_ACCOUNT, name: 'Account A', hash: 'hash-a' }],
  });

  // Add account B through the normal provisional flow.
  harness.controller.addAccount();
  const attempt = harness.lastSignInNew()!;
  attempt.onDone();
  await harness.controller.onSignedIn('hash-b', attempt.partition);
  const addedId = harness.controller.state().active;

  // Simulate a downgrade where B signed into the old version, leaving B's rows in `saved`.
  harness.rootStore.write('account', 'hash-b');
  harness.rootStore.write('heard', ['song-b']);

  await harness.controller.removeAccount(addedId);
  expect(harness.rootStore.read('account')).toBeNull();
  expect(harness.rootStore.read('heard')).toBeNull();

  harness.controller.close();
  harness.rootStore.close();
});

const gated = (rootStore: ReturnType<typeof openStore>) => {
  const gate = createGate();
  const sessions: string[] = [];
  const notices: string[] = [];
  const log: string[] = [];
  const controller = createAccountController({
    rootStore,
    retryDelayMs: 2,
    engine: () => ({
      pause: () => undefined,
      remember: () => undefined,
      setSession: (session) => void sessions.push(session),
      switchStore: () => undefined,
    }),
    youtube: () => ({
      open: () => {
        gate.close();
        queueMicrotask(() => void controller.onSignedIn(null));
      },
      stop: () => gate.drop(),
      drop: () => gate.drop(),
      ready: () => gate.open(),
      closeSignIn: () => void log.push('closeSignIn'),
      switchPartition: () => gate.drop(),
      clearPartition: async (part) => void log.push(`clear:${part}`),
      signIn: () => undefined,
      signInNew: () => void log.push('signInNew'),
    }),
    onSwitched: () => undefined,
    onAccounts: () => undefined,
    onNotice: (text) => void notices.push(text),
  });
  return { controller, gate, sessions, notices, log };
};

const oneAccount: AccountsState = {
  active: DEFAULT_ACCOUNT,
  list: [{ id: DEFAULT_ACCOUNT, name: 'Account A', hash: 'hash-a' }],
};

test('an unverified sign-in after an account expired does not open that account', async () => {
  const rootStore = openStore(file);
  rootStore.writeAccount('accounts', oneAccount);
  const { controller, gate, sessions, notices, log } = gated(rootStore);

  await controller.onSignedOut();
  await controller.onSignedIn(null);
  await expect.poll(() => notices.length).toBe(1);

  expect(gate.isOpen()).toBe(false);
  expect(sessions.at(-1)).toBe('signed-out');
  expect(sessions).not.toContain('ready');
  // The refused sign-in must not be there to accept after a restart.
  expect(log).toContain(`clear:${partitionFor(DEFAULT_ACCOUNT)}`);
  // Nor may it rename the account, even with nothing to identify it by.
  await controller.onProfile(null, { name: 'Somebody else' });
  await controller.onProfile('hash-a', { name: 'Somebody else' });
  expect(controller.state().list[0]?.name).toBe('Account A');
  controller.close();
  rootStore.close();
});

test('a database locked past the first retries stays shut, then imports everything', async () => {
  const seed = openStore(file);
  seed.write('account', 'hash-legacy');
  seed.write('heard', ['legacy-song']);
  seed.close();

  const rootStore = openStore(file);
  const blocker = new DatabaseSync(file);
  blocker.exec('BEGIN EXCLUSIVE');
  const { controller, gate, notices } = gated(rootStore);

  await controller.onSignedIn('hash-legacy');
  await expect.poll(() => notices.length, { timeout: 5000 }).toBe(1);
  expect(gate.isOpen()).toBe(false);

  blocker.exec('ROLLBACK');
  blocker.close();
  // Anything written for this account before the import must not beat it.
  rootStore.writeAccount(`${accountPrefix(DEFAULT_ACCOUNT)}heard`, []);

  await expect.poll(() => gate.isOpen(), { timeout: 5000 }).toBe(true);
  expect(scopeStore(rootStore, DEFAULT_ACCOUNT).read('heard')?.value).toEqual([
    'legacy-song',
  ]);
  expect(notices).toHaveLength(1);
  controller.close();
  rootStore.close();
});

test('adding an account again closes the first sign-in window', () => {
  const rootStore = openStore(file);
  rootStore.writeAccount('accounts', oneAccount);
  const { controller, log } = gated(rootStore);

  controller.addAccount();
  controller.addAccount();

  expect(log).toEqual(['closeSignIn', 'signInNew', 'closeSignIn', 'signInNew']);
  controller.close();
  rootStore.close();
});

test('an account that signed out is still refused after a restart', async () => {
  const rootStore = openStore(file);
  rootStore.writeAccount('accounts', oneAccount);
  const before = gated(rootStore);
  await before.controller.onSignedOut();
  before.controller.close();

  const { controller, gate, sessions, notices } = gated(rootStore);
  await controller.onSignedIn(null);
  await expect.poll(() => notices.length).toBe(1);
  expect(gate.isOpen()).toBe(false);
  expect(sessions).not.toContain('ready');

  // Proof that it is the same person lifts the refusal for good.
  await controller.onSignedIn('hash-a');
  expect(gate.isOpen()).toBe(true);
  expect(rootStore.readAccount('expired')?.value).toEqual([]);
  controller.close();
  rootStore.close();
});
