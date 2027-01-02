/** The downloaded songs, and the button that keeps a whole album or playlist. */
import {
  createEffect,
  createResource,
  createSignal,
  For,
  type JSX,
  on,
  onCleanup,
  Show,
} from 'solid-js';

import { isLocal } from '@/engine/local';
import { downloadsPlace } from '@/engine/places';

import { Icon } from './icons';
import { Page } from './page';
import { PlayButton, playsFrom } from './play-button';
import { Rows, type RowsHandle } from './rows';
import { Sure } from './settings-parts';
import { arrives, songKeys, SongRow } from './song-row';

import { downloads, offline, player, send } from '../client';

import type { Downloaded, Row } from '@/engine/types';

const count = (songs: number) => `${songs} song${songs === 1 ? '' : 's'}`;

export const size = (bytes: number): string =>
  bytes >= 1e9
    ? `${(bytes / 1e9).toFixed(1)} GB`
    : `${Math.round(bytes / 1e6)} MB`;

/** Beside Play on an album or a playlist: keep it all, or let it go. */
export function KeepAll(props: {
  id: string;
  rows: Row[];
  /** More songs are still to come. */
  partial?: boolean;
  /** For a list that only this Mac knows, so its songs go one by one. */
  here?: boolean;
}): JSX.Element {
  const songs = () =>
    props.rows.filter((row) => row.playable && !isLocal(row.id));
  const saved = () => songs().filter((row) => downloads().saved[row.id]);
  const coming = () => {
    const pending = new Set(downloads().pending.map((one) => one.id));
    return songs().filter((row) => pending.has(row.id));
  };
  const ids = (rows: Row[]) => rows.map((row) => row.id);
  return (
    <Show when={songs().length > 0}>
      <Show
        fallback={
          <Show
            fallback={
              <button
                class="button"
                data-net
                disabled={offline()}
                onClick={() =>
                  void (props.here
                    ? send(
                        'download',
                        songs()
                          .filter((row) => !downloads().saved[row.id])
                          .map((row) => ({ ...row })),
                      )
                    : send('downloadList', props.id))
                }
                title={
                  saved().length > 0 ? 'Download the rest' : 'Download all'
                }
                type="button"
              >
                <Icon name="download" size={18} />
                {saved().length > 0 ? 'Download the rest' : 'Download'}
              </button>
            }
            when={!props.partial && saved().length === songs().length}
          >
            <Sure
              again={`Remove ${count(saved().length)}?`}
              class="button keep-done"
              label="Downloaded"
              name="Remove downloads"
              onSure={() => void send('removeDownloads', ids(saved()))}
            />
          </Show>
        }
        when={coming().length > 0}
      >
        <button
          class="button"
          onClick={() => void send('cancelDownloads', ids(coming()))}
          title="Cancel these downloads"
          type="button"
        >
          <Icon name="close" size={18} />
          {`${coming().length} to go`}
        </button>
      </Show>
    </Show>
  );
}

export function DownloadsPage(): JSX.Element {
  let songs!: HTMLDivElement;
  let scroller!: HTMLDivElement;
  let handle: RowsHandle | undefined;
  const [head, setHead] = createSignal(0);
  const [active, setActive] = createSignal<number | null>(null);
  const [selecting, setSelecting] = createSignal(false);
  const [picked, setPicked] = createSignal(new Set<string>());

  // Asked again when a file comes or goes, and not at every percent.
  const [found] = createResource(
    () => Object.keys(downloads().saved).join(),
    async () => (await send('downloadedSongs')) as Downloaded[] | undefined,
  );
  const rows = () => found.latest ?? [];
  const bytes = () => rows().reduce((sum, row) => sum + row.bytes, 0);
  const chosen = () => rows().filter((row) => picked().has(row.id));
  const stop = () => {
    setSelecting(false);
    setPicked(new Set<string>());
  };
  createEffect(
    on(
      () => rows().length === 0,
      (none) => none && stop(),
    ),
  );

  const play = (songId: string | null, shuffle: boolean) =>
    void send('playDownloads', songId, shuffle);
  const press = (row: Row) => {
    if (selecting()) {
      const next = new Set(picked());
      if (!next.delete(row.id)) next.add(row.id);
      setPicked(next);
    } else if (player().song?.id === row.id) void send('toggle');
    else play(row.id, false);
  };
  const keys = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && selecting()) {
      event.stopPropagation();
      return stop();
    }
    songKeys(event, {
      songs: rows(),
      at: active(),
      go: (to) => {
        setActive(to);
        handle?.scrollTo(to, 'nearest');
      },
      press,
    });
  };

  return (
    <Page
      after={70}
      here={playsFrom(downloadsPlace)}
      id={downloadsPlace}
      onPlay={rows().length > 0 ? () => play(null, false) : undefined}
      ready
      scroller={(element) => (scroller = element)}
      title="Downloads"
    >
      <div
        class="downloads-head"
        ref={(element) => {
          const watcher = new ResizeObserver(() =>
            setHead(element.offsetHeight),
          );
          watcher.observe(element);
          onCleanup(() => watcher.disconnect());
        }}
      >
        <h1>Downloads</h1>
        <p class="cover-kind">
          {rows().length > 0
            ? `${count(rows().length)} · ${size(bytes())}`
            : 'Nothing is downloaded yet'}
        </p>
        <div class="cover-actions">
          <Show
            fallback={
              <>
                <PlayButton
                  disabled={rows().length === 0}
                  here={playsFrom(downloadsPlace)}
                  onPlay={() => play(null, false)}
                />
                <button
                  class="button"
                  disabled={rows().length === 0}
                  onClick={() => play(null, true)}
                  type="button"
                >
                  <Icon name="shuffle" size={18} />
                  Shuffle
                </button>
                <button
                  class="button"
                  disabled={rows().length === 0}
                  onClick={() => setSelecting(true)}
                  type="button"
                >
                  Select
                </button>
                <button
                  class="button"
                  onClick={() => void send('showDownloads')}
                  type="button"
                >
                  <Icon name="folder" size={18} />
                  Show in Finder
                </button>
              </>
            }
            when={selecting()}
          >
            <button
              class="button"
              onClick={() => setPicked(new Set(rows().map((row) => row.id)))}
              type="button"
            >
              Select all
            </button>
            <Sure
              again={`Remove ${count(chosen().length)}?`}
              class="button"
              disabled={chosen().length === 0}
              label={
                chosen().length > 0
                  ? `Remove ${count(chosen().length)}`
                  : 'Remove'
              }
              onSure={() => {
                void send(
                  'removeDownloads',
                  chosen().map((row) => row.id),
                );
                stop();
              }}
            />
            <button class="button" data-plain onClick={stop} type="button">
              Done
            </button>
          </Show>
        </div>

        <Show when={downloads().pending.length > 0}>
          <section aria-label="Downloading" class="downloads-list">
            <header>
              <h2>Downloading {count(downloads().pending.length)}</h2>
              <button
                class="button"
                data-plain
                onClick={() => void send('stopDownloads')}
                type="button"
              >
                Cancel all
              </button>
            </header>
            <For each={downloads().pending.slice(0, 5)}>
              {(one) => (
                <p>
                  <span class="clip">{one.title}</span>
                  <span>
                    {one.progress === null ? 'Waiting' : `${one.progress}%`}
                  </span>
                  <button
                    aria-label={`Cancel ${one.title}`}
                    class="icon-button"
                    onClick={() => void send('cancelDownloads', [one.id])}
                    title="Cancel"
                    type="button"
                  >
                    <Icon name="close" size={16} />
                  </button>
                </p>
              )}
            </For>
          </section>
        </Show>
        <Show when={downloads().failed.length > 0}>
          <section aria-label="Failed downloads" class="downloads-list">
            <header>
              <h2>{count(downloads().failed.length)} didn’t download</h2>
              <button
                class="button"
                data-plain
                onClick={() => void send('retryDownloads')}
                type="button"
              >
                Try again
              </button>
              <button
                class="button"
                data-plain
                onClick={() => void send('forgetFailedDownloads')}
                type="button"
              >
                Dismiss
              </button>
            </header>
            <For each={downloads().failed.slice(0, 5)}>
              {(one) => (
                <p>
                  <span class="clip">{one.title}</span>
                  <Show when={one.reason}>
                    <span class="downloads-reason clip" title={one.reason}>
                      {one.reason}
                    </span>
                  </Show>
                </p>
              )}
            </For>
          </section>
        </Show>
      </div>

      <Show
        fallback={
          <Show when={downloads().pending.length === 0}>
            <div class="message">
              <span>
                Right-click a song, an album or a playlist to download it.
              </span>
            </div>
          </Show>
        }
        when={rows().length > 0}
      >
        <div
          aria-activedescendant={
            active() === null ? undefined : `row-${active()}`
          }
          aria-label="Downloads"
          aria-multiselectable={selecting()}
          aria-rowcount={rows().length}
          class="rows"
          onKeyDown={keys}
          onKeyUp={(event) => arrives(event, () => setActive(active() ?? 0))}
          ref={songs}
          role="grid"
          tabindex="0"
        >
          <Rows
            handle={(ready) => (handle = ready)}
            items={rows()}
            keep={active()}
            key={(row) => row.key}
            margin={head()}
            scroller={() => scroller}
            slides
          >
            {(row, index) => (
              <SongRow
                active={index() === active()}
                current={row().id === player().song?.id}
                index={index()}
                onActive={() => setActive(index())}
                onPress={() => press(row())}
                picked={selecting() ? picked().has(row().id) : undefined}
                song={row()}
              />
            )}
          </Rows>
        </div>
      </Show>
    </Page>
  );
}
