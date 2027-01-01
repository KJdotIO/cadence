import * as Dialog from '@kobalte/core/dialog';
import {
  createEffect,
  createMemo,
  createSignal,
  For,
  type JSX,
  on,
  Show,
} from 'solid-js';

import { isLocal } from '@/engine/local';
import { libraryPlace } from '@/engine/places';

import { setAdding } from './add-songs';
import { Art } from './art';
import { Cover } from './cover';
import { Icon } from './icons';

import {
  leave,
  offline,
  openPlaylist,
  place,
  send,
  session,
  show,
  views,
} from '../client';
import { coverFor, covers } from '../covers';

import type {
  MacPlaylist,
  Playlist,
  PlaylistWords,
  Song,
  Visibility,
} from '@/engine/types';

/** Where the keyboard goes back to. */
type Asked = { focus: Element | null };

/** Without an `id` it makes a new playlist, with `song` in it if there is one. */
type Forming = Asked & {
  id?: string;
  song?: Song;
  dark?: boolean;
  /** A copy on YouTube Music of a playlist kept on this Mac. */
  copy?: { title: string; description?: string; songs: Song[] };
  /** A playlist kept on this Mac: a new one with these songs, or this one. */
  /** With `queue`, YouTube Music can hold it instead. */
  mac?: { list?: MacPlaylist; songs?: Song[]; queue?: boolean };
};
const [forming, setForming] = createSignal<Forming | null>(null);

type Deleting = Asked & { id: string; title: string };
const [deleting, setDeleting] = createSignal<Deleting | null>(null);
export { setDeleting, setForming };

const who: Record<Visibility, [name: string, means: string]> = {
  private: ['Private', 'Only you can see it.'],
  unlisted: ['Unlisted', 'Anyone with the link can see it.'],
  public: ['Public', 'Anyone can find it.'],
};
const visibilities = Object.keys(who) as Visibility[];

/** YouTube shows covers as squares of up to this many pixels. */
const COVER = 1200;
const JPEG = 'data:image/jpeg;base64,';

/** The middle of a picture, as a JPEG in an address. */
const jpeg = (
  picture: CanvasImageSource,
  width: number,
  height: number,
  size: number,
): string => {
  const side = Math.min(width, height);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const on = canvas.getContext('2d')!;
  on.fillStyle = '#fff';
  on.fillRect(0, 0, canvas.width, canvas.height);
  on.imageSmoothingQuality = 'high';
  on.drawImage(
    picture,
    (width - side) / 2,
    (height - side) / 2,
    side,
    side,
    0,
    0,
    canvas.width,
    canvas.height,
  );
  return canvas.toDataURL('image/jpeg', 0.9);
};
const squared = async (file: File): Promise<string> => {
  const picture = await createImageBitmap(file);
  const { width, height } = picture;
  try {
    return jpeg(picture, width, height, Math.min(width, height, COVER));
  } finally {
    picture.close();
  }
};
export { JPEG, squared };

/** One of ours is a drawing, and YouTube only takes pictures. */
const painted = async (address: string): Promise<string> => {
  if (address.startsWith(JPEG)) return address;
  const picture = new Image();
  picture.src = address;
  await picture.decode();
  return jpeg(picture, picture.width, picture.height, COVER);
};

/** YouTube does not take these in a playlist. */
const clean = (words: string) => words.replaceAll(/[<>]/g, '').trim();

const giveBack = (event: Event, asked: Asked | null) => {
  event.preventDefault();
  const focus = asked?.focus;
  if (focus instanceof HTMLElement && focus.isConnected) {
    focus.focus({ preventScroll: true });
  }
};

/** Makes a playlist, or changes what one of your own says about itself. */
export function PlaylistForm(): JSX.Element {
  /** It stays while the window leaves. */
  const last = createMemo<Forming | null>(
    (before) => forming() ?? before,
    null,
  );
  const mac = () => last()?.mac;
  /** It changes something that is there already. */
  const editing = () => Boolean(last()?.id ?? mac()?.list);
  const list = (): Playlist | null | undefined => {
    const own = mac()?.list;
    if (own) {
      const rows = own.songs.map((song) => ({
        ...song,
        key: song.id,
        playable: true,
      }));
      return {
        id: own.id,
        title: own.title,
        art: own.art,
        rows,
        partial: false,
      };
    }
    const id = last()?.id;
    return id ? views()[id]?.playlist : undefined;
  };
  const [title, setTitle] = createSignal('');
  const [description, setDescription] = createSignal('');
  const [visibility, setVisibility] = createSignal<Visibility>('private');
  /** Without one it keeps what it has, or YouTube makes one from its songs. */
  const [cover, setCover] = createSignal<string | null>(null);
  const [where, setWhere] = createSignal<'youtube' | 'mac'>('youtube');
  /** The songs of the queue that YouTube Music can hold: not files. */
  const theirs = () => (mac()?.songs ?? []).filter((one) => !isLocal(one.id));
  const reachable = () => session() === 'ready' && !offline();
  /** Decided as the form opens. A lost connection must not move a choice to
   *  this Mac, where every account can see it. */
  const [canChoose, setCanChoose] = createSignal(false);
  const onMac = () =>
    mac() !== undefined && !(canChoose() && where() === 'youtube');
  const left = () => (mac()?.songs?.length ?? 0) - theirs().length;
  const [busy, setBusy] = createSignal(false);
  const [wrong, setWrong] = createSignal('');
  /** Something is being dragged over the cover. */
  const [over, setOver] = createSignal(false);
  let name!: HTMLInputElement;

  /** A playlist can be opened here before its page has been. */
  const [filled, setFilled] = createSignal(false);
  createEffect(
    on(forming, (now) => {
      if (!now) return;
      setTitle('');
      setDescription('');
      setVisibility('private');
      setWhere('youtube');
      setCanChoose(
        Boolean(now.mac?.queue) &&
          reachable() &&
          Boolean(now.mac?.songs?.some((one) => !isLocal(one.id))),
      );
      // An empty playlist has nothing to make a cover from.
      setCover(
        now.id || now.song || now.mac || now.copy
          ? null
          : coverFor(String(Date.now())),
      );
      setBusy(false);
      setWrong('');
      setFilled(!now.id);
      if (now.id) void openPlaylist(now.id);
      if (now.copy) {
        setTitle(now.copy.title);
        setDescription(now.copy.description ?? '');
      }
      if (now.mac?.list) {
        setTitle(now.mac.list.title);
        setDescription(now.mac.list.description ?? '');
      }
    }),
  );
  createEffect(() => {
    const known = list();
    if (!forming() || filled() || !known?.visibility) return;
    setTitle(known.title);
    setDescription(known.description ?? '');
    setVisibility(known.visibility);
    setFilled(true);
  });

  const choose = async (file: File | undefined) => {
    if (!file) return;
    setWrong('');
    try {
      setCover(await squared(file));
    } catch {
      setWrong('That image can’t be used. Try a JPEG or PNG.');
    }
  };

  const save = async (event: SubmitEvent) => {
    event.preventDefault();
    const now = forming();
    if (!now || !clean(title()) || busy() || !filled()) return;
    // Read before anything is waited for.
    const toMac = onMac();
    if (now.mac && !toMac && !reachable()) {
      setWrong('You’re offline. Try again, or choose This Mac.');
      return;
    }
    setBusy(true);
    setWrong('');
    const words: PlaylistWords = {
      title: clean(title()),
      description: clean(description()),
      visibility: visibility(),
    };
    const chosen = cover();
    const picture = chosen
      ? (await painted(chosen)).slice(JPEG.length)
      : chosen;
    if (now.mac && toMac) {
      const made = now.mac.list
        ? await send(
            'editMacPlaylist',
            now.mac.list.id,
            words.title,
            words.description,
            picture,
          )
        : await send(
            'newMacPlaylist',
            words.title,
            words.description,
            picture || null,
            now.mac.songs ?? [],
          );
      if (forming() !== now) return;
      setBusy(false);
      if (made) setForming(null);
      else setWrong('That wasn’t saved. Try again.');
      return;
    }
    const done = now.id
      ? await send('editPlaylist', now.id, words, picture)
      : await send(
          'newPlaylist',
          words,
          picture,
          now.mac
            ? theirs().map((one) => ({ ...one }))
            : now.copy
              ? now.copy.songs.map((one) => ({ ...one }))
              : now.song
                ? [{ ...now.song }]
                : [],
        );
    // Closed in the meantime.
    if (forming() !== now) return;
    setBusy(false);
    if (!done) {
      setWrong(
        now.id
          ? 'Your changes weren’t saved. Try again.'
          : 'The playlist wasn’t created. Try again.',
      );
      return;
    }
    // Somebody who adds a song carries on where they are.
    if (now.copy) show(done as string);
    else if (!now.id && !now.song && !now.mac) {
      show(done as string);
      setAdding(done as string);
    }
    setForming(null);
  };

  return (
    <Dialog.Root
      onOpenChange={(open) => !open && setForming(null)}
      open={forming() !== null}
    >
      <Dialog.Portal>
        <Dialog.Overlay class="veil" data-over />
        <div class="dialog-place" data-over>
          <Dialog.Content
            class="dialog dialog-form"
            data-dark={last()?.dark ? '' : undefined}
            onCloseAutoFocus={(event) => giveBack(event, last())}
            onOpenAutoFocus={(event) => {
              event.preventDefault();
              name.focus();
            }}
          >
            <form
              aria-busy={busy()}
              class="ask"
              onKeyDown={(event) => {
                if (event.key !== 'Enter' || !event.metaKey) return;
                event.currentTarget.requestSubmit();
              }}
              onSubmit={(event) => void save(event)}
            >
              <Dialog.Title class="ask-title">
                {editing()
                  ? 'Edit playlist'
                  : last()?.copy
                    ? 'Save to YouTube Music'
                    : mac()?.queue
                      ? 'Save queue'
                      : mac()
                        ? 'New Mac playlist'
                        : 'New playlist'}
              </Dialog.Title>
              <div class="form-body">
                <label
                  class="form-cover"
                  data-over={over() ? '' : undefined}
                  onDragLeave={() => setOver(false)}
                  onDragOver={(event) => {
                    event.preventDefault();
                    setOver(true);
                  }}
                  onDrop={(event) => {
                    event.preventDefault();
                    setOver(false);
                    void choose(event.dataTransfer?.files[0]);
                  }}
                >
                  <input
                    accept="image/jpeg,image/png,image/webp"
                    class="unseen"
                    onChange={(event) => {
                      void choose(event.currentTarget.files?.[0]);
                      // The same file can be chosen again.
                      event.currentTarget.value = '';
                    }}
                    type="file"
                  />
                  <Show
                    fallback={
                      <Show
                        fallback={
                          <Art
                            art={last()?.song?.art}
                            class="cover-art"
                            size={160}
                          />
                        }
                        when={list()}
                      >
                        {(known) => (
                          <Cover
                            playlist={{
                              ...known(),
                              art: cover() === '' ? undefined : known().art,
                            }}
                            size={160}
                          />
                        )}
                      </Show>
                    }
                    when={cover()}
                  >
                    {(picture) => (
                      <Art art={picture()} class="cover-art" size={160} />
                    )}
                  </Show>
                  <span class="form-choose">
                    <Icon name="image" size={16} />
                    Choose cover
                  </span>
                </label>
                <div class="form-words">
                  <input
                    aria-label="Name"
                    class="field"
                    disabled={!filled()}
                    maxlength="150"
                    onInput={(event) => setTitle(event.currentTarget.value)}
                    placeholder="Name"
                    ref={name}
                    spellcheck={false}
                    type="text"
                    value={title()}
                  />
                  <textarea
                    aria-label="Description"
                    class="field scroll"
                    disabled={!filled()}
                    maxlength="5000"
                    onInput={(event) =>
                      setDescription(event.currentTarget.value)
                    }
                    placeholder="Description (optional)"
                    value={description()}
                  />
                </div>
              </div>
              <div aria-label="Cover" class="form-covers" role="radiogroup">
                <label
                  title={editing() ? 'Current cover' : 'Made from its songs'}
                >
                  <input
                    aria-label={
                      editing() ? 'Current cover' : 'Made from its songs'
                    }
                    checked={cover() === null}
                    class="unseen"
                    name="cover"
                    onChange={() => setCover(null)}
                    type="radio"
                  />
                  <Show fallback={<Icon name="four" size={20} />} when={list()}>
                    {(known) => <Cover playlist={known()} size={44} />}
                  </Show>
                </label>
                <Show when={mac()?.list?.art}>
                  <label title="Made from its songs">
                    <input
                      aria-label="Made from its songs"
                      checked={cover() === ''}
                      class="unseen"
                      name="cover"
                      onChange={() => setCover('')}
                      type="radio"
                    />
                    <Icon name="four" size={20} />
                  </label>
                </Show>
                <For each={covers}>
                  {(one) => (
                    <label title={one.name}>
                      <input
                        aria-label={one.name}
                        checked={cover() === one.address}
                        class="unseen"
                        name="cover"
                        onChange={() => setCover(one.address)}
                        type="radio"
                      />
                      <img alt="" draggable={false} src={one.address} />
                    </label>
                  )}
                </For>
              </div>
              <Show when={mac()?.queue}>
                <Show when={canChoose()}>
                  <div
                    aria-label="Where to save it"
                    class="segments"
                    role="radiogroup"
                    style={{ '--at': where() === 'youtube' ? 0 : 1, '--of': 2 }}
                  >
                    <For each={['youtube', 'mac'] as const}>
                      {(one) => (
                        <label>
                          <input
                            checked={where() === one}
                            class="unseen"
                            name="where"
                            onChange={() => setWhere(one)}
                            type="radio"
                          />
                          {one === 'youtube' ? 'YouTube Music' : 'This Mac'}
                        </label>
                      )}
                    </For>
                  </div>
                </Show>
                <p class="form-note">
                  {onMac()
                    ? 'Every account on this Mac can see it.'
                    : left() > 0
                      ? 'Saved to this account. Files on this Mac are left out.'
                      : 'Saved to this account.'}
                </p>
              </Show>
              <Show when={!onMac()}>
                <div
                  aria-label="Who can see it"
                  class="segments"
                  role="radiogroup"
                  style={{ '--at': visibilities.indexOf(visibility()) }}
                >
                  <For each={visibilities}>
                    {(one) => (
                      <label>
                        <input
                          checked={visibility() === one}
                          class="unseen"
                          disabled={!filled()}
                          name="visibility"
                          onChange={() => setVisibility(one)}
                          type="radio"
                        />
                        {who[one][0]}
                      </label>
                    )}
                  </For>
                </div>
                <p aria-live="polite" class="form-note">
                  {who[visibility()][1]}
                </p>
              </Show>
              <div class="ask-actions">
                <p class="form-wrong" role="alert">
                  {wrong()}
                </p>
                <Dialog.CloseButton
                  aria-label="Cancel"
                  class="button settings-button"
                  data-plain
                  type="button"
                >
                  Cancel
                </Dialog.CloseButton>
                <button
                  class="button settings-button"
                  data-main
                  disabled={!clean(title()) || !filled()}
                  type="submit"
                >
                  {editing()
                    ? busy()
                      ? 'Saving…'
                      : 'Save'
                    : busy()
                      ? 'Creating…'
                      : 'Create'}
                </button>
              </div>
            </form>
          </Dialog.Content>
        </div>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** YouTube cannot bring one back, so this one asks first. */
export function DeletePlaylist(): JSX.Element {
  const last = createMemo<Deleting | null>(
    (before) => deleting() ?? before,
    null,
  );
  let cancel!: HTMLButtonElement;
  const remove = () => {
    const { id } = deleting()!;
    setDeleting(null);
    if (place() === id) show(libraryPlace('playlists'));
    leave(id);
    void send('deletePlaylist', id);
  };
  return (
    <Dialog.Root
      onOpenChange={(open) => !open && setDeleting(null)}
      open={deleting() !== null}
    >
      <Dialog.Portal>
        <Dialog.Overlay class="veil" data-over />
        <div class="dialog-place" data-over>
          <Dialog.Content
            class="dialog dialog-small"
            onCloseAutoFocus={(event) => giveBack(event, last())}
            onOpenAutoFocus={(event) => {
              event.preventDefault();
              cancel.focus();
            }}
            role="alertdialog"
          >
            <div class="ask">
              <Dialog.Title class="ask-title">
                Delete “{last()?.title}”?
              </Dialog.Title>
              <Dialog.Description class="ask-about">
                This deletes it from YouTube Music too. You can’t undo it.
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
          </Dialog.Content>
        </div>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
