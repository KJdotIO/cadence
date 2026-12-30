import {
  type AccountProfile,
  applyProfile,
  DEFAULT_ACCOUNT,
  newAccountId,
  nextAccountName,
  partitionFor,
  partitionOf,
  recordSignIn,
  removeAccountState,
  scopeStore,
  upgradeStore,
} from './accounts';

import type { RootStore } from './store';
import type { AccountsState, Session, Store } from '@/engine/types';

type PendingAddition = {
  id: string;
  partition: string;
  previousId: string;
};

type EnginePort = {
  pause: () => void;
  remember: () => void;
  playerLost?: () => void;
  setSession: (session: Session) => void;
  switchStore: (store: Store, session?: Session, save?: boolean) => void;
};

type YouTubePort = {
  open: () => void;
  stop: () => void;
  drop: () => void;
  ready?: () => void;
  closeSignIn?: () => void;
  switchPartition: (partition: string) => void;
  clearPartition: (partition: string) => Promise<void>;
  signIn: () => void;
  signInNew: (
    partition: string,
    onDone: () => void,
    onCancel: () => void,
  ) => void;
};

type Ports = {
  rootStore: RootStore;
  engine: () => EnginePort;
  youtube: () => YouTubePort;
  onSwitched: () => void;
  onAccounts: (accounts: AccountsState) => void;
  onNotice: (text: string) => void;
  onBeforeSwitch?: () => void;
  retryDelayMs?: number;
};

const MAX_IDENTITY_RETRIES = 3;
const STALE_PARTITIONS_KEY = 'stale-partitions';
const EXPIRED_KEY = 'expired';

/**
 * Serialises all account lifecycle transitions (switch, provisional addition,
 * removal, duplicate handling and identity verification) so concurrent calls
 * never interleave or leave the engine attached to a deleted account.
 */
export const createAccountController = (ports: Ports) => {
  let upgraded = false;
  let accounts: AccountsState;
  try {
    accounts = upgradeStore(ports.rootStore);
    upgraded = true;
  } catch (error) {
    // Migration failed (e.g. database locked). Leave `accounts` unwritten so
    // it retries before the first write.
    console.error('Account upgrade failed:', (error as Error).message);
    accounts = { active: DEFAULT_ACCOUNT, list: [] };
  }

  let currentStore: Store = scopeStore(ports.rootStore, accounts.active);
  let pending: PendingAddition | null = null;
  // Accounts that signed out and have not proven who came back. Saved, so that
  // a restart does not forget.
  const expired = new Set<string>(
    ports.rootStore.readAccount<string[]>(EXPIRED_KEY)?.value ?? [],
  );
  const markExpired = (id: string, is: boolean) => {
    if (expired.has(id) === is) return;
    if (is) expired.add(id);
    else expired.delete(id);
    ports.rootStore.writeAccount(EXPIRED_KEY, [...expired]);
  };
  let identityRetries = 0;
  let upgradeRetries = 0;
  let signInToken = 0;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;

  // Promise chain serialising every account mutation.
  let chain: Promise<void> = Promise.resolve();
  const serialize = (work: () => Promise<void> | void): Promise<void> => {
    const next = chain.then(work, work);
    chain = next.catch((error) => {
      console.error('Account transition failed:', (error as Error).message);
    });
    return next;
  };

  const clearRetry = () => {
    clearTimeout(retryTimer);
    retryTimer = undefined;
  };

  const ensureUpgraded = (): boolean => {
    if (upgraded) return true;
    try {
      accounts = upgradeStore(ports.rootStore);
      upgraded = true;
      currentStore = scopeStore(ports.rootStore, accounts.active);
      ports.engine().switchStore(currentStore, 'starting', false);
      ports.onSwitched();
      return true;
    } catch (error) {
      console.error('Account upgrade retry failed:', (error as Error).message);
      return false;
    }
  };

  const persistAccounts = () => {
    if (!ensureUpgraded()) return;
    ports.rootStore.writeAccount('accounts', accounts);
  };

  const partitionForActive = (): string => {
    const active = accounts.list.find((one) => one.id === accounts.active);
    return active ? partitionOf(active) : partitionFor(accounts.active);
  };

  const expectedPartition = (): string =>
    pending ? pending.partition : partitionForActive();

  const readStalePartitions = (): string[] =>
    ports.rootStore.readAccount<string[]>(STALE_PARTITIONS_KEY)?.value ?? [];

  const writeStalePartitions = (list: string[]) => {
    ports.rootStore.writeAccount(STALE_PARTITIONS_KEY, list);
  };

  const recordStalePartition = (partition: string) => {
    const current = readStalePartitions();
    if (!current.includes(partition)) {
      writeStalePartitions([...current, partition]);
    }
  };

  const clearStaleRecord = (partition: string) => {
    const current = readStalePartitions();
    if (current.includes(partition)) {
      writeStalePartitions(current.filter((one) => one !== partition));
    }
  };

  const safeClearPartition = async (
    partition: string,
    notifyOnFail = false,
  ): Promise<boolean> => {
    try {
      await ports.youtube().clearPartition(partition);
      clearStaleRecord(partition);
      return true;
    } catch (error) {
      console.error('Partition cleanup failed:', (error as Error).message);
      recordStalePartition(partition);
      if (notifyOnFail) {
        ports.onNotice(
          'Couldn’t finish clearing sign-in data. Cadence will retry next time it opens.',
        );
      }
      return false;
    }
  };

  const restorePreviousFromPending = async (notice?: string) => {
    const failed = pending;
    if (!failed) return;
    pending = null;
    ports.youtube().stop();
    await safeClearPartition(failed.partition);
    const prev = accounts.list.find((one) => one.id === failed.previousId);
    const targetPartition = prev
      ? partitionOf(prev)
      : partitionFor(failed.previousId);
    ports.youtube().switchPartition(targetPartition);
    ports.engine().playerLost?.();
    if (notice) ports.onNotice(notice);
  };

  const activateInternal = (
    id: string,
    {
      save = true,
      session = 'starting',
      startPage = true,
    }: { save?: boolean; session?: Session; startPage?: boolean } = {},
  ) => {
    clearRetry();
    identityRetries = 0;
    ports.onBeforeSwitch?.();
    if (save) {
      ports.engine().pause();
      ports.engine().remember();
    }
    if (startPage) ports.youtube().stop();
    accounts = { ...accounts, active: id };
    persistAccounts();
    currentStore = scopeStore(ports.rootStore, id);
    ports.engine().switchStore(currentStore, session, false);
    ports.onSwitched();
    if (startPage) ports.youtube().switchPartition(partitionForActive());
  };

  const controller = {
    state: (): AccountsState => accounts,
    store: (): Store => currentStore,
    activePartition: partitionForActive,
    isPending: (): boolean => pending !== null,

    switchAccount: (id: string) =>
      serialize(async () => {
        signInToken++;
        ports.youtube().closeSignIn?.();
        if (pending) await restorePreviousFromPending();
        if (id === accounts.active) return;
        if (!accounts.list.some((one) => one.id === id)) return;
        activateInternal(id);
      }),

    addAccount: () => {
      if (accounts.list.length === 0) {
        ports.youtube().signIn();
        return;
      }
      const id = newAccountId(accounts.list);
      const partition = partitionFor(id);
      const token = ++signInToken;
      // A window left open would take the focus and report to nobody.
      ports.youtube().closeSignIn?.();
      ports.youtube().signInNew(
        partition,
        () => {
          void serialize(async () => {
            if (token !== signInToken) {
              await safeClearPartition(partition);
              return;
            }
            if (pending) await restorePreviousFromPending();
            clearRetry();
            identityRetries = 0;
            ports.onBeforeSwitch?.();
            ports.engine().pause();
            ports.engine().remember();
            // Provisional: do not commit to `accounts.list` until the hidden
            // page confirms sign-in and identity.
            pending = { id, partition, previousId: accounts.active };
            ports.youtube().stop();
            ports.youtube().switchPartition(partition);
          });
        },
        () => {
          void safeClearPartition(partition);
        },
      );
    },

    removeAccount: (id: string) =>
      serialize(async () => {
        signInToken++;
        ports.youtube().closeSignIn?.();
        if (pending) await restorePreviousFromPending();
        const target = accounts.list.find((one) => one.id === id);
        if (!target) return;
        const partition = partitionOf(target);
        const { state, switched, empty } = removeAccountState(accounts, id);
        markExpired(id, false);

        if (switched) {
          clearRetry();
          identityRetries = 0;
          ports.onBeforeSwitch?.();
          ports.engine().pause();
          ports.youtube().stop();
          // Detach the engine to the next (or fresh) account scope BEFORE
          // removing the deleted account's rows and partition.
          accounts = state;
          persistAccounts();
          currentStore = scopeStore(ports.rootStore, accounts.active);
          ports
            .engine()
            .switchStore(
              currentStore,
              empty ? 'signed-out' : 'starting',
              false,
            );
          ports.onSwitched();
          scopeStore(ports.rootStore, id).clear();
          await safeClearPartition(partition, true);
          ports.youtube().switchPartition(partitionForActive());
          return;
        }

        accounts = state;
        persistAccounts();
        ports.onAccounts(accounts);
        scopeStore(ports.rootStore, id).clear();
        await safeClearPartition(partition, true);
      }),

    onSignedIn: (hash: string | null, fromPartition?: string) =>
      serialize(async () => {
        if (
          fromPartition !== undefined &&
          fromPartition !== expectedPartition()
        ) {
          return;
        }
        clearRetry();
        // Nothing may play or be saved until the old data has been imported,
        // so keep trying: quickly at first, then slowly.
        if (!ensureUpgraded()) {
          upgradeRetries++;
          if (upgradeRetries === MAX_IDENTITY_RETRIES + 1) {
            ports.onNotice(
              'Couldn’t read your saved data. Try restarting Cadence.',
            );
          }
          const delay = ports.retryDelayMs ?? 1500;
          retryTimer = setTimeout(
            () => void controller.onSignedIn(hash, fromPartition),
            upgradeRetries > MAX_IDENTITY_RETRIES ? delay * 5 : delay,
          );
          return;
        }
        upgradeRetries = 0;

        // Provisional addition confirmation.
        if (pending) {
          const added = pending;
          if (!hash) {
            await restorePreviousFromPending(
              'Couldn’t verify the new account. Try again.',
            );
            return;
          }
          const existing = accounts.list.find((one) => one.hash === hash);
          if (existing) {
            pending = null;
            if (expired.has(existing.id)) {
              // The existing account's session had expired: adopt the new
              // signed-in partition and keep all of its local data intact.
              const oldPartition = partitionOf(existing);
              markExpired(existing.id, false);
              ports.youtube().drop();
              accounts = {
                active: existing.id,
                list: accounts.list.map((one) =>
                  one.id === existing.id
                    ? { ...one, partition: added.partition }
                    : one,
                ),
              };
              persistAccounts();
              currentStore = scopeStore(ports.rootStore, existing.id);
              ports.engine().switchStore(currentStore, 'starting', false);
              ports.onSwitched();
              ports.youtube().ready?.();
              ports.engine().setSession('ready');
              ports.onNotice(`Signed back in to ${existing.name}`);
              if (oldPartition !== added.partition) {
                await safeClearPartition(oldPartition);
              }
              return;
            }
            // Duplicate of an active/non-expired account: discard only the
            // provisional partition and switch to the existing account.
            ports.youtube().stop();
            await safeClearPartition(added.partition);
            activateInternal(existing.id, { save: false });
            ports.onNotice(`Already signed in as ${existing.name}`);
            return;
          }

          // Brand-new account confirmed: drop any commands queued under the
          // previous account before committing and opening the gate.
          pending = null;
          ports.youtube().drop();
          accounts = {
            active: added.id,
            list: [
              ...accounts.list,
              {
                id: added.id,
                name: nextAccountName(accounts.list),
                hash,
                partition: added.partition,
              },
            ],
          };
          persistAccounts();
          currentStore = scopeStore(ports.rootStore, added.id);
          currentStore.write('account', hash);
          ports.engine().switchStore(currentStore, 'starting', false);
          ports.onSwitched();
          ports.youtube().ready?.();
          ports.engine().setSession('ready');
          return;
        }

        // Normal sign-in on the active account.
        const outcome = recordSignIn(accounts, accounts.active, hash);
        if (outcome.kind === 'unverified') {
          // Never erase a known account because DATASYNC_ID was missing.
          if (identityRetries < MAX_IDENTITY_RETRIES) {
            identityRetries++;
            const delay = ports.retryDelayMs ?? 1500;
            retryTimer = setTimeout(() => ports.youtube().open(), delay);
            return;
          }
          identityRetries = 0;
          // After a sign-out this could be anybody, so their session must not
          // be joined to this account's data.
          if (expired.has(accounts.active)) {
            ports.youtube().drop();
            ports.engine().setSession('signed-out');
            ports.onNotice(
              'Couldn’t check which account this is. Try signing in again.',
            );
            // Its cookies would be taken for this account after a restart.
            await safeClearPartition(partitionForActive(), true);
            return;
          }
          // Otherwise this is the session already in use: carry on.
          ports.youtube().ready?.();
          ports.engine().setSession('ready');
          return;
        }

        identityRetries = 0;

        if (outcome.kind === 'duplicate') {
          // Re-signing into an existing account A as already-added B must NOT
          // delete A or A's data. Clear A's mismatched partition so it stays
          // signed out with its data intact, and switch to B.
          const current = accounts.list.find(
            (one) => one.id === accounts.active,
          );
          const { existing } = outcome;
          ports.youtube().stop();
          if (current) {
            markExpired(current.id, true);
            await safeClearPartition(partitionOf(current));
          }
          activateInternal(existing.id, { save: false });
          ports.onNotice(
            current
              ? `Switched to ${existing.name}. ${current.name} was kept.`
              : `Switched to ${existing.name}`,
          );
          return;
        }

        if (outcome.kind === 'different') {
          // A new Google identity signed into the active account's partition:
          // keep the existing account and all of its data untouched, give it a
          // fresh partition, and add the new identity on the signed-in one.
          const { current } = outcome;
          const signedInPartition = partitionOf(current);
          const freshForCurrent = partitionFor(newAccountId(accounts.list));
          const newId = newAccountId([
            ...accounts.list,
            { id: freshForCurrent.replace(/^persist:youtube-/, ''), name: '' },
          ]);
          markExpired(current.id, true);
          ports.youtube().drop();
          ports.engine().pause();
          ports.engine().remember();
          accounts = {
            active: newId,
            list: [
              ...accounts.list.map((one) =>
                one.id === current.id
                  ? { ...one, partition: freshForCurrent }
                  : one,
              ),
              {
                id: newId,
                name: nextAccountName(accounts.list),
                hash,
                partition: signedInPartition,
              },
            ],
          };
          persistAccounts();
          currentStore = scopeStore(ports.rootStore, newId);
          currentStore.write('account', hash);
          ports.engine().switchStore(currentStore, 'starting', false);
          ports.onSwitched();
          ports.youtube().ready?.();
          ports.engine().setSession('ready');
          return;
        }

        markExpired(accounts.active, false);
        if (outcome.updated) {
          accounts = outcome.state;
          persistAccounts();
          currentStore.write('account', hash);
          ports.onAccounts(accounts);
        }
        ports.youtube().ready?.();
        ports.engine().setSession('ready');
      }),

    onProfile: (
      hash: string | null,
      profile: AccountProfile,
      fromPartition?: string,
    ) =>
      serialize(() => {
        if (
          pending ||
          expired.has(accounts.active) ||
          (fromPartition !== undefined && fromPartition !== expectedPartition())
        ) {
          return;
        }
        const result = applyProfile(accounts, accounts.active, hash, profile);
        if (!result.updated) return;
        accounts = result.state;
        persistAccounts();
        ports.onAccounts(accounts);
      }),

    onSignedOut: (fromPartition?: string) =>
      serialize(async () => {
        if (
          fromPartition !== undefined &&
          fromPartition !== expectedPartition()
        ) {
          return;
        }
        clearRetry();
        if (pending) {
          await restorePreviousFromPending('Couldn’t add account. Try again.');
          return;
        }
        if (accounts.list.some((one) => one.id === accounts.active)) {
          markExpired(accounts.active, true);
        }
        ports.engine().setSession('signed-out');
      }),

    onOffline: (fromPartition?: string) =>
      serialize(async () => {
        if (
          fromPartition !== undefined &&
          fromPartition !== expectedPartition()
        ) {
          return;
        }
        clearRetry();
        if (pending) {
          await restorePreviousFromPending(
            'Couldn’t add account while offline.',
          );
          return;
        }
        ports.engine().setSession('offline');
      }),

    retryStalePartitions: () =>
      serialize(async () => {
        const active = new Set([
          ...accounts.list.map((one) => partitionOf(one)),
          partitionForActive(),
          ...(pending ? [pending.partition] : []),
        ]);
        for (const partition of readStalePartitions()) {
          if (active.has(partition)) continue;
          await safeClearPartition(partition);
        }
      }),

    close: () => {
      clearRetry();
    },
  };
  return controller;
};
