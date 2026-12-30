/** The music on this computer: its folders, its songs and Mac playlists. */
import {
  createEffect,
  createMemo,
  createSignal,
  For,
  type JSX,
  Show,
} from 'solid-js';

import { macPlace } from '@/engine/places';

import { Art } from './art';
import { Icon } from './icons';
import { localMenu, menuKeys } from './menus';
import { Page } from './page';

import { local, player, send, show } from '../client';
import { time } from '../words';

import type { Song } from '@/engine/types';

/** Lists can be long, so they are drawn a part at a time. */
const SOME = 200;

const [editing, setEditingTags] = createSignal<Song | null>(null);
export const editTags = (song: Song) => setEditingTags(song);

export function LocalPage(props: { id: string; list: string | null }) {
  const [typed, setTyped] = createSignal('');
  const [most, setMost] = createSignal(SOME);
  const [naming, setNaming] = createSignal(false);
  const list = () => local().playlists.find((one) => one.id === props.list);
  const title = () => list()?.title ?? 'On this Mac';
  const songs = createMemo(() => {
    const all = props.list ? (list()?.songs ?? []) : local().songs;
    const words = typed().trim().toLowerCase();
    if (!words) return all;
    return all.filter((song) =>
      [song.title, song.album, ...song.artists]
        .join(' ')
        .toLowerCase()
        .includes(words),
    );
  });
  const play = (songId: string | null, shuffle: boolean) =>
    void send('playLocal', props.list, songId, shuffle);

  return (
    <Page after={70} id={props.id} ready title={title()}>
      <h1 class="page-title">{title()}</h1>
      <div class="mac">
        <div class="mac-tools">
          <button
            class="button"
            data-main
            data-plain
            disabled={songs().length === 0}
            onClick={() => play(null, false)}
            type="button"
          >
            Play
          </button>
          <button
            class="button"
            data-plain
            disabled={songs().length === 0}
            onClick={() => play(null, true)}
            type="button"
          >
            Shuffle
          </button>
          <Show
            fallback={
              <button
                class="button"
                data-plain
                onClick={() => {
                  void send('deleteMacPlaylist', props.list!);
                  show(macPlace());
                }}
                type="button"
              >
                Delete playlist
              </button>
            }
            when={!props.list}
          >
            <button
              class="button"
              data-plain
              onClick={() => void send('addFolder')}
              type="button"
            >
              Add folder
            </button>
            <button
              class="button"
              data-plain
              disabled={local().scanning || local().folders.length === 0}
              onClick={() => void send('rescanFolders')}
              type="button"
            >
              {local().scanning ? 'Scanning' : 'Rescan'}
            </button>
            <button
              class="button"
              data-plain
              onClick={() => setNaming(!naming())}
              type="button"
            >
              New playlist
            </button>
          </Show>
          <input
            aria-label="Filter songs"
            class="field mac-filter"
            onInput={(event) => {
              setTyped(event.currentTarget.value);
              setMost(SOME);
            }}
            placeholder="Filter"
            type="search"
            value={typed()}
          />
        </div>

        <Show when={naming()}>
          <form
            class="mac-tools"
            onSubmit={(event) => {
              event.preventDefault();
              const name = new FormData(event.currentTarget).get('name');
              const words = typeof name === 'string' ? name.trim() : '';
              if (words) void send('newMacPlaylist', words, []);
              setNaming(false);
            }}
          >
            <input
              aria-label="Playlist name"
              autofocus
              class="field"
              name="name"
              placeholder="Playlist name"
            />
            <button class="button" data-main data-plain type="submit">
              Create
            </button>
          </form>
        </Show>

        <Show when={!props.list && local().playlists.length > 0}>
          <h2 class="mac-heading">Mac playlists</h2>
          <div class="mac-lists">
            <For each={local().playlists}>
              {(one) => (
                <button
                  class="button"
                  data-plain
                  onClick={() => show(macPlace(one.id))}
                  type="button"
                >
                  <Icon name="mac" size={16} />
                  {one.title}
                </button>
              )}
            </For>
          </div>
        </Show>

        <Show
          fallback={
            <p class="mac-empty">
              {typed()
                ? 'No songs match.'
                : props.list
                  ? 'Add songs from a song’s menu.'
                  : local().folders.length === 0
                    ? 'Add a folder of music to see it here.'
                    : 'No songs in these folders yet.'}
            </p>
          }
          when={songs().length > 0}
        >
          <ul class="mac-songs">
            <For each={songs().slice(0, most())}>
              {(song) => (
                <li>
                  <button
                    class="mac-song"
                    data-menu-of
                    data-playing={
                      player().song?.id === song.id ? '' : undefined
                    }
                    onClick={() => play(song.id, false)}
                    onContextMenu={(event) =>
                      localMenu(event, song, props.list)
                    }
                    onKeyDown={(event) => menuKeys(event, event.currentTarget)}
                    type="button"
                  >
                    <Art art={song.art} lazy size={40} />
                    <span class="mac-name">
                      <span class="clip">{song.title}</span>
                      <span class="clip mac-faint">
                        {song.artists.join(', ')}
                      </span>
                    </span>
                    <span class="clip mac-faint">{song.album}</span>
                    <span class="mac-faint">{time(song.duration)}</span>
                  </button>
                </li>
              )}
            </For>
          </ul>
          <Show when={songs().length > most()}>
            <button
              class="button"
              data-plain
              onClick={() => setMost(most() + SOME)}
              type="button"
            >
              Show more
            </button>
          </Show>
        </Show>

        <Show when={!props.list && local().folders.length > 0}>
          <h2 class="mac-heading">Folders</h2>
          <For each={local().folders}>
            {(folder) => (
              <div class="mac-folder">
                <span class="clip">{folder}</span>
                <button
                  class="button"
                  data-plain
                  onClick={() => void send('removeFolder', folder)}
                  type="button"
                >
                  Remove
                </button>
              </div>
            )}
          </For>
        </Show>
      </div>
    </Page>
  );
}

/** Changes what a file says about itself. */
export function TagEditor(): JSX.Element {
  let dialog!: HTMLDialogElement;
  createEffect(() => {
    if (editing() && !dialog.open) dialog.showModal();
  });
  return (
    <dialog class="tags" onClose={() => setEditingTags(null)} ref={dialog}>
      <Show keyed when={editing()}>
        {(song) => (
          <form
            method="dialog"
            onSubmit={(event) => {
              const form = new FormData(event.currentTarget);
              const read = (name: string) => {
                const value = form.get(name);
                return typeof value === 'string' ? value.trim() : '';
              };
              void send(
                'editTags',
                song.id,
                read('title') || song.title,
                read('artists')
                  .split(';')
                  .map((one) => one.trim())
                  .filter(Boolean),
                read('album'),
              );
            }}
          >
            <h2>Edit details</h2>
            <label>
              Title
              <input class="field" name="title" value={song.title} />
            </label>
            <label>
              Artists, separated by semicolons
              <input
                class="field"
                name="artists"
                value={song.artists.join('; ')}
              />
            </label>
            <label>
              Album
              <input class="field" name="album" value={song.album ?? ''} />
            </label>
            <p class="mac-faint">Saving changes the file.</p>
            <div class="ask-actions">
              <button
                class="button"
                data-plain
                onClick={() => dialog.close()}
                type="button"
              >
                Cancel
              </button>
              <button class="button" data-main data-plain type="submit">
                Save
              </button>
            </div>
          </form>
        )}
      </Show>
    </dialog>
  );
}
