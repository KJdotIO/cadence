import * as Dialog from '@kobalte/core/dialog';
import * as Menu from '@kobalte/core/dropdown-menu';
import { createMemo, createSignal, For, type JSX, Show } from 'solid-js';

import { artAddress } from './art';
import { Icon } from './icons';

import { accounts, openAccountsSettings, send } from '../client';

import type { Account } from '@/engine/types';

type Removing = {
  account: Account;
  focus: Element | null;
};

const [removing, setRemoving] = createSignal<Removing | null>(null);

export const setRemovingAccount = setRemoving;

const initialOf = (name: string): string => name.trim().charAt(0).toUpperCase();

/** Circular account photo, or the first letter of the account's name. */
export function AccountAvatar(props: {
  account: Pick<Account, 'name' | 'avatar'>;
  size: number;
}): JSX.Element {
  const [broken, setBroken] = createSignal(false);
  const src = () => artAddress(props.account.avatar, props.size * 2);
  const letter = () => initialOf(props.account.name);
  return (
    <span
      aria-hidden="true"
      class="account-avatar"
      style={{ width: `${props.size}px`, height: `${props.size}px` }}
    >
      <Show
        fallback={
          letter() ? (
            <span>{letter()}</span>
          ) : (
            <Icon name="person" size={Math.round(props.size * 0.6)} />
          )
        }
        when={!broken() ? src() : undefined}
      >
        {(url) => <img alt="" onError={() => setBroken(true)} src={url()} />}
      </Show>
    </span>
  );
}

/** Switches accounts or adds another, from the bottom of the sidebar. */
export function AccountSwitcher(): JSX.Element {
  const [open, setOpen] = createSignal(false);
  let trigger: HTMLButtonElement | undefined;
  let after: (() => void) | null = null;
  const active = createMemo(() => {
    const { active: id, list } = accounts();
    return list.find((account) => account.id === id) ?? list[0] ?? null;
  });

  return (
    <Show when={active()}>
      {(current) => (
        <Menu.Root
          gutter={6}
          onOpenChange={setOpen}
          open={open()}
          placement="top-start"
        >
          <Menu.Trigger
            aria-label={`Account: ${current().name}`}
            class="place account-trigger"
            data-tip
            ref={trigger}
            type="button"
          >
            <span class="place-icon">
              <AccountAvatar account={current()} size={22} />
            </span>
            <span class="clip">{current().name}</span>
            <span aria-hidden="true" class="account-chevron">
              <Icon name="down" size={14} />
            </span>
          </Menu.Trigger>
          <Menu.Portal>
            <Menu.Content
              aria-label="Accounts"
              class="menu account-menu"
              onCloseAutoFocus={(event) => {
                if (!after) return;
                event.preventDefault();
                const run = after;
                after = null;
                queueMicrotask(run);
              }}
            >
              <Menu.RadioGroup
                onChange={(id) => {
                  setOpen(false);
                  void send('switchAccount', id);
                }}
                value={accounts().active}
              >
                <For each={accounts().list}>
                  {(account) => (
                    <Menu.RadioItem
                      class="menu-item account-item"
                      closeOnSelect
                      value={account.id}
                    >
                      <AccountAvatar account={account} size={22} />
                      <span class="account-item-words">
                        <span class="clip">{account.name}</span>
                        <Show when={account.handle}>
                          {(handle) => (
                            <span class="clip account-item-sub">
                              {handle()}
                            </span>
                          )}
                        </Show>
                      </span>
                      <Menu.ItemIndicator class="account-check">
                        <Icon name="check" size={15} />
                      </Menu.ItemIndicator>
                    </Menu.RadioItem>
                  )}
                </For>
              </Menu.RadioGroup>
              <Menu.Separator class="menu-line" />
              <Menu.Item
                class="menu-item"
                onSelect={() => void send('addAccount')}
              >
                <Icon name="plus" size={16} />
                <span class="clip">Add account…</span>
              </Menu.Item>
              <Menu.Item
                class="menu-item"
                onSelect={() => {
                  after = () => openAccountsSettings();
                }}
              >
                <Icon name="settings" size={16} />
                <span class="clip">Manage accounts…</span>
              </Menu.Item>
              <Menu.Item
                class="menu-item"
                onSelect={() => {
                  const account = current();
                  after = () =>
                    setRemoving({ account, focus: trigger ?? null });
                }}
              >
                <Icon name="bin" size={16} />
                <span class="clip">Remove account…</span>
              </Menu.Item>
            </Menu.Content>
          </Menu.Portal>
        </Menu.Root>
      )}
    </Show>
  );
}

/** Confirms before deleting an account's sign-in and local data. */
export function RemoveAccount(): JSX.Element {
  const last = createMemo<Removing | null>(
    (before) => removing() ?? before,
    null,
  );
  let cancel!: HTMLButtonElement;
  const confirm = () => {
    const target = removing();
    if (!target) return;
    setRemoving(null);
    void send('removeAccount', target.account.id);
  };
  return (
    <Dialog.Root
      onOpenChange={(open) => !open && setRemoving(null)}
      open={removing() !== null}
    >
      <Dialog.Portal>
        <Dialog.Overlay class="veil" data-over />
        <div class="dialog-place" data-over>
          <Dialog.Content
            class="dialog dialog-small"
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              const back = last()?.focus;
              if (back instanceof HTMLElement && back.isConnected) {
                back.focus({ preventScroll: true });
              }
            }}
            onOpenAutoFocus={(event) => {
              event.preventDefault();
              cancel.focus();
            }}
            role="alertdialog"
          >
            <div class="ask">
              <Dialog.Title class="ask-title">
                Remove “{last()?.account.name}”?
              </Dialog.Title>
              <Dialog.Description class="ask-about">
                This signs out of this account and deletes its queue, listening
                history, recent searches and saved pages on{' '}
                {document.documentElement.dataset.platform === 'darwin'
                  ? 'this Mac'
                  : 'this computer'}
                .
              </Dialog.Description>
              <div class="ask-actions">
                <Dialog.CloseButton
                  aria-label="Cancel"
                  class="button settings-button"
                  data-plain
                  ref={cancel}
                >
                  Cancel
                </Dialog.CloseButton>
                <button
                  class="button settings-button"
                  data-danger
                  onClick={confirm}
                  type="button"
                >
                  Remove
                </button>
              </div>
            </div>
          </Dialog.Content>
        </div>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
