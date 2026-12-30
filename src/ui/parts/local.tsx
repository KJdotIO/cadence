/** The music on this computer: its folders, its songs and Mac playlists. */
import {
  createEffect,
  createMemo,
  createSignal,
  on,
  onCleanup,
  Show,
} from 'solid-js';

import { sorted } from '@/engine/sort';

import { Cover } from './cover';
import { KeepAll } from './downloads';
import { Filter, simple } from './filter';
import { Icon } from './icons';
import { setFolders } from './mac-dialogs';
import { pageMenu } from './menus';
import { Page } from './page';
import { PlayButton, playsFrom } from './play-button';
import { ROW, Rows, type RowsHandle } from './rows';
import { arrives, songKeys, SongRow } from './song-row';
import { songFields, SortMenu } from './sort-menu';

import { local, player, queue, send, sort, sortOf } from '../client';
import { total } from '../words';

import type { Row } from '@/engine/types';

/** The order of the list of all files has no playlist behind it. */
const fields = songFields.map((field) =>
  field.by === 'order' ? { ...field, name: 'Usual order' } : field,
);

export function LocalPage(props: { id: string; list: string | null }) {
  let scroller!: HTMLDivElement;
  let songs!: HTMLDivElement;
  let handle: RowsHandle | undefined;

  const list = () => local().playlists.find((one) => one.id === props.list);
  /** What the queue calls this list. */
  const source = () => props.list ?? 'mac';
  const title = () => list()?.title ?? 'On this Mac';
  const [filter, setFilter] = createSignal('');
  const [active, setActive] = createSignal<number | null>(null);
  const [head, setHead] = createSignal(0);
  createEffect(
    on(
      () => props.id,
      () => {
        setFilter('');
        setActive(null);
      },
    ),
  );

  const all = createMemo<Row[]>(() =>
    (props.list ? (list()?.songs ?? []) : local().songs).map((song) => ({
      ...song,
      key: song.id,
      playable: true,
    })),
  );
  const rows = createMemo(() => {
    const wanted = simple(filter().trim());
    const found = wanted
      ? all().filter((row) =>
          simple(
            `${row.title} ${row.artists.join(' ')} ${row.album ?? ''}`,
          ).includes(wanted),
        )
      : all();
    return sorted(found, sortOf(source()));
  });

  const current = () => {
    if (queue().source?.id !== source()) return null;
    return queue().entries[queue().index]?.song.id ?? null;
  };
  const play = (songId: string | null, shuffle: boolean) =>
    void send('playLocal', props.list, songId, shuffle);
  const press = (row: Row) => {
    if (row.id === current() && player().song) void send('toggle');
    else play(row.id, queue().unshuffled !== null);
  };

  const keys = (event: KeyboardEvent) =>
    songKeys(event, {
      songs: rows(),
      at: active(),
      page: Math.floor(scroller.clientHeight / ROW) - 2,
      go: (to) => {
        setActive(to);
        if (to === 0) scroller.scrollTop = 0;
        else handle?.scrollTo(to, 'nearest');
      },
      press,
    });

  /** "Mac playlist · 12 songs · 48 min" */
  const about = () => {
    const count = all().length;
    const seconds = all().reduce((sum, song) => sum + song.duration, 0);
    return [
      props.list ? 'Mac playlist' : 'Your files',
      `${count} ${count === 1 ? 'song' : 'songs'}`,
      seconds > 0 && total(seconds),
      !props.list && local().scanning && 'Scanning…',
    ]
      .filter(Boolean)
      .join(' · ');
  };

  return (
    <Page
      here={playsFrom(source())}
      id={props.id}
      onPlay={rows().length > 0 ? () => play(null, false) : undefined}
      ready
      scroller={(element) => (scroller = element)}
      title={title()}
      tools={
        <>
          <SortMenu
            fields={props.list ? undefined : fields}
            onSort={(to) => {
              setActive(null);
              sort(source(), to);
            }}
            sort={sortOf(source())}
          />
          <Filter
            label="Filter these songs"
            onDown={() => {
              if (rows().length === 0) return;
              setActive(0);
              songs.focus();
            }}
            onValue={(value) => {
              setFilter(value);
              setActive(null);
              if (scroller.scrollTop > head()) scroller.scrollTop = head();
            }}
            value={filter()}
          />
        </>
      }
    >
      <div
        class="cover"
        ref={(element) => {
          const watcher = new ResizeObserver(() =>
            setHead(element.offsetHeight),
          );
          watcher.observe(element);
          onCleanup(() => watcher.disconnect());
        }}
      >
        <div class="cover-box">
          <Cover
            playlist={{
              id: source(),
              title: title(),
              art: list()?.art,
              rows: all(),
              partial: false,
            }}
            size={264}
          />
        </div>
        <div class="cover-text">
          <p class="cover-kind clip">{about()}</p>
          <h1>{title()}</h1>
          <p class="cover-by clip">
            {props.list ? 'Saved on this Mac' : 'Music from your folders'}
          </p>
          <Show when={list()?.description}>
            {(words) => (
              <p class="cover-words" title={words()}>
                {words()}
              </p>
            )}
          </Show>
          <div class="cover-actions">
            <PlayButton
              disabled={rows().length === 0}
              here={playsFrom(source())}
              onPlay={() => play(null, false)}
            />
            <button
              class="button"
              disabled={rows().length === 0}
              onClick={() => play(null, true)}
              title="Shuffle"
              type="button"
            >
              <Icon name="shuffle" size={18} />
              Shuffle
            </button>
            <Show when={props.list}>
              {(id) => <KeepAll here id={id()} rows={all()} />}
            </Show>
            <Show when={!props.list}>
              <button
                class="button"
                onClick={(event) => setFolders({ from: event.currentTarget })}
                title="Folders"
                type="button"
              >
                <Icon name="folder" size={18} />
                Folders
              </button>
            </Show>
            <button
              aria-haspopup="menu"
              aria-label={`More for ${title()}`}
              class="icon-button cover-more"
              onClick={(event) => pageMenu(event, props.list)}
              type="button"
            >
              <Icon name="more" size={20} />
            </button>
          </div>
        </div>
      </div>

      <Show
        fallback={
          <div class="message">
            <Show
              fallback={
                <Show
                  fallback={
                    <>
                      <strong>No songs yet</strong>
                      <span>
                        {props.list
                          ? 'Right-click a song and choose Add to Mac playlist.'
                          : local().folders.length === 0
                            ? 'Add a folder of music to play it here.'
                            : 'There’s no music in your folders yet.'}
                      </span>
                      <Show when={!props.list && local().folders.length === 0}>
                        <button
                          class="button"
                          onClick={() => void send('addFolder')}
                          type="button"
                        >
                          <Icon name="plus" size={18} />
                          Add folder
                        </button>
                      </Show>
                    </>
                  }
                  when={filter()}
                >
                  <strong>No songs match “{filter()}”</strong>
                  <button
                    class="button"
                    data-plain
                    onClick={() => setFilter('')}
                    type="button"
                  >
                    Clear filter
                  </button>
                </Show>
              }
              when={!props.list && local().scanning}
            >
              <strong>Looking through your folders…</strong>
            </Show>
          </div>
        }
        when={rows().length > 0}
      >
        <div
          aria-activedescendant={
            active() === null ? undefined : `row-${active()}`
          }
          aria-label={title()}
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
                current={row().id === current()}
                index={index()}
                list={props.list ?? undefined}
                onActive={() => setActive(index())}
                onPress={() => press(row())}
                song={row()}
              />
            )}
          </Rows>
        </div>
      </Show>
    </Page>
  );
}
