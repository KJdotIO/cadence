/** Small questions about Mac playlists and the folders of music. */
import * as Dialog from '@kobalte/core/dialog';
import { createMemo, createSignal, For, type JSX, Show } from 'solid-js';

import { macPlace } from '@/engine/places';

import { Icon } from './icons';

import { local, place, send, show } from '../client';

import type { MacPlaylist, Song } from '@/engine/types';

/** Where the keyboard goes back to. */
type Asked = { from?: Element | null };

/** A new playlist, with these songs in it, or a new name for one. */
type Naming = Asked & { list?: MacPlaylist; songs?: Song[] };
const [naming, setNaming] = createSignal<Naming | null>(null);
const [deleting, setDeleting] = createSignal<MacPlaylist | null>(null);
const [folders, setFolders] = createSignal<Asked | null>(null);
export { setDeleting, setFolders, setNaming };

/** What was asked stays while the dialog leaves. */
const lasting = <T,>(value: () => T | null) =>
  createMemo<T | null>((before) => value() ?? before, null);

const giveBack = (event: Event, from: Element | null | undefined) => {
  event.preventDefault();
  if (from instanceof HTMLElement && from.isConnected) {
    from.focus({ preventScroll: true });
  }
};

function Small(props: {
  open: boolean;
  onClose: () => void;
  from?: Element | null;
  role?: 'alertdialog';
  wide?: boolean;
  focus: () => HTMLElement | undefined;
  children: JSX.Element;
}): JSX.Element {
  return (
    <Dialog.Root
      onOpenChange={(open) => !open && props.onClose()}
      open={props.open}
    >
      <Dialog.Portal>
        <Dialog.Overlay class="veil" data-over />
        <div class="dialog-place" data-over>
          <Dialog.Content
            class={`dialog ${props.wide ? 'dialog-form' : 'dialog-small'}`}
            onCloseAutoFocus={(event) => giveBack(event, props.from)}
            onOpenAutoFocus={(event) => {
              event.preventDefault();
              props.focus()?.focus();
            }}
            role={props.role}
          >
            {props.children}
          </Dialog.Content>
        </div>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function Name(): JSX.Element {
  const last = lasting(naming);
  let field: HTMLInputElement | undefined;
  const save = (event: SubmitEvent) => {
    event.preventDefault();
    const now = naming();
    const title = field!.value.trim();
    if (!now || !title) return;
    setNaming(null);
    if (now.list) void send('renameMacPlaylist', now.list.id, title);
    else void send('newMacPlaylist', title, now.songs ?? []);
  };
  return (
    <Small
      focus={() => field}
      from={last()?.from}
      onClose={() => setNaming(null)}
      open={naming() !== null}
    >
      <form class="ask" onSubmit={save}>
        <Dialog.Title class="ask-title">
          {last()?.list ? 'Rename playlist' : 'New Mac playlist'}
        </Dialog.Title>
        <input
          aria-label="Name"
          autocomplete="off"
          class="field"
          maxlength="150"
          placeholder="Name"
          ref={field}
          spellcheck={false}
          type="text"
          value={last()?.list?.title ?? ''}
        />
        <div class="ask-actions">
          <Dialog.CloseButton
            aria-label="Cancel"
            class="button settings-button"
            data-plain
            type="button"
          >
            Cancel
          </Dialog.CloseButton>
          <button class="button settings-button" data-main type="submit">
            {last()?.list ? 'Save' : 'Create'}
          </button>
        </div>
      </form>
    </Small>
  );
}

function Delete(): JSX.Element {
  const last = lasting(deleting);
  let cancel: HTMLButtonElement | undefined;
  const remove = () => {
    const { id } = deleting()!;
    setDeleting(null);
    if (place() === macPlace(id)) show(macPlace());
    void send('deleteMacPlaylist', id);
  };
  return (
    <Small
      focus={() => cancel}
      onClose={() => setDeleting(null)}
      open={deleting() !== null}
      role="alertdialog"
    >
      <div class="ask">
        <Dialog.Title class="ask-title">Delete “{last()?.title}”?</Dialog.Title>
        <Dialog.Description class="ask-about">
          Your music files stay where they are.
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
            onClick={remove}
            type="button"
          >
            Delete
          </button>
        </div>
      </div>
    </Small>
  );
}

function Folders(): JSX.Element {
  const last = lasting(folders);
  let done: HTMLButtonElement | undefined;
  return (
    <Small
      focus={() => done}
      from={last()?.from}
      onClose={() => setFolders(null)}
      open={folders() !== null}
      wide
    >
      <div class="ask">
        <Dialog.Title class="ask-title">Folders</Dialog.Title>
        <Dialog.Description class="ask-about">
          Cadence lists the music in these folders. Removing one keeps its
          files.
        </Dialog.Description>
        <Show when={local().folders.length > 0}>
          <ul class="folders">
            <For each={local().folders}>
              {(folder) => (
                <li>
                  <Icon name="folder" size={18} />
                  <span class="folder-words" title={folder}>
                    <span class="clip">{folder.split('/').at(-1)}</span>
                    <span class="clip">{folder}</span>
                  </span>
                  <button
                    aria-label={`Remove ${folder}`}
                    class="icon-button"
                    onClick={() => void send('removeFolder', folder)}
                    title="Remove"
                    type="button"
                  >
                    <Icon name="close" size={16} />
                  </button>
                </li>
              )}
            </For>
          </ul>
        </Show>
        <div class="ask-actions folders-actions">
          <button
            class="button settings-button"
            data-plain
            onClick={() => void send('addFolder')}
            type="button"
          >
            Add folder
          </button>
          <Dialog.CloseButton
            aria-label="Done"
            class="button settings-button"
            data-main
            ref={done}
          >
            Done
          </Dialog.CloseButton>
        </div>
      </div>
    </Small>
  );
}

export function MacDialogs(): JSX.Element {
  return (
    <>
      <Name />
      <Delete />
      <Folders />
    </>
  );
}
