import {
  createEffect,
  createMemo,
  createSignal,
  type JSX,
  Match,
  on,
  onCleanup,
  Show,
  Switch,
  untrack,
} from 'solid-js';

import { likedPlace } from '@/engine/places';
import { sorted } from '@/engine/sort';

import { adding, setAdding } from './add-songs';
import { Cover } from './cover';
import { KeepAll } from './downloads';
import { Filter, simple } from './filter';
import { Icon } from './icons';
import { cardMenu } from './menus';
import { Page, PageError } from './page';
import { PlayButton, playsFrom } from './play-button';
import { setForming } from './playlist-form';
import { ROW, Rows, type RowsHandle } from './rows';
import { SaveButton } from './save-button';
import { arrives, RowBones, songKeys, SongRow } from './song-row';
import { SortMenu } from './sort-menu';

import {
  isOwn,
  openPlaylist,
  queue,
  send,
  session,
  sort,
  sortOf,
  takeHint,
  views,
} from '../client';
import { calm, createFlight, spring } from '../motion';

import type { Card, Playlist, Row } from '@/engine/types';

const cardOf = ({ id, title, owner, art }: Playlist): Card => ({
  kind: 'playlist',
  id,
  title,
  ...(owner && { about: owner }),
  ...(art && { art }),
});

/** Rows under this much of the page's top are behind the buttons. */
const TOOLBAR = 52;

export function PlaylistPage(props: {
  id: string;
  /** Counts up when the current song has been asked for. */
  reveal: number;
}): JSX.Element {
  let scroller!: HTMLDivElement;
  const podcast = () => props.id.startsWith('MPSP');
  let songs!: HTMLDivElement;
  let cover: HTMLDivElement | undefined;
  let handle: RowsHandle | undefined;

  const view = () => views()[props.id];
  const playlist = () => view()?.playlist ?? null;
  const [filter, setFilter] = createSignal('');
  const [active, setActive] = createSignal<number | null>(null);
  const [head, setHead] = createSignal(0);

  createEffect(
    on(
      () => props.id,
      (id) => {
        setFilter('');
        setActive(null);
        void openPlaylist(id);
      },
    ),
  );

  const rows = createMemo(() => {
    const all = playlist()?.rows ?? [];
    const wanted = simple(filter().trim());
    const found = wanted
      ? all.filter((row) =>
          simple(
            `${row.title} ${row.artists.join(' ')} ${row.album ?? ''}`,
          ).includes(wanted),
        )
      : all;
    return sorted(found, sortOf(props.id));
  });

  /** The row that is playing: this list, this song. */
  const playing = createMemo(() => {
    if (queue().source?.id !== props.id) return null;
    const entry = queue().entries[queue().index];
    return entry && !entry.added ? (entry.song as Row).key : null;
  });

  const play = (key: string | null, shuffle: boolean) =>
    void send('playList', props.id, key, shuffle);
  const press = (row: Row) => {
    if (!row.playable) return;
    if (row.key === playing()) void send('toggle');
    else play(row.key, queue().unshuffled !== null);
  };

  // The song can be asked for before the list has arrived.
  let revealed = untrack(() => props.reveal);
  createEffect(
    on([() => props.reveal, playlist], ([asked, list]) => {
      if (asked === revealed || !list) return;
      setFilter('');
      const index = rows().findIndex((row) => row.key === playing());
      if (index < 0 && list.partial) return;
      revealed = asked;
      if (index < 0) return;
      setActive(index);
      // After the page is back where it was left.
      requestAnimationFrame(() => handle?.scrollTo(index, 'center'));
    }),
  );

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

  /** The first row in view, unless one was chosen before. */
  const chooseFirst = () => {
    if (active() !== null) return;
    const top = scroller.scrollTop + TOOLBAR - head();
    setActive(Math.min(rows().length - 1, Math.max(0, Math.ceil(top / ROW))));
    handle?.scrollTo(active()!, 'nearest');
  };

  const status = () => view()?.status;
  const own = () => isOwn(props.id);
  const edit = (event: MouseEvent) =>
    setForming({
      id: props.id,
      focus: event.detail === 0 ? (event.currentTarget as Element) : null,
    });

  /** What the cover that led here already said. */
  const hint = createMemo(on(() => props.id, takeHint));
  const about = (): Playlist | null => {
    const card = hint()?.card;
    return (
      playlist() ??
      (card
        ? {
            id: card.id,
            title: card.title,
            art: card.art,
            rows: [],
            partial: true,
          }
        : null)
    );
  };
  const failed = () => status() === 'error' || session() === 'offline';

  // The cover comes along from the shelf it was on.
  createEffect(
    on(hint, (from) => {
      if (!from?.from || calm() || !cover?.isConnected) return;
      void createFlight({ here: 12, there: 8 }).fly(
        cover,
        from.from,
        'here',
        spring.snap,
      );
    }),
  );

  return (
    <Page
      here={playsFrom(props.id)}
      id={props.id}
      onPlay={rows().length > 0 ? () => play(null, false) : undefined}
      ready={playlist() !== null}
      scroller={(element) => (scroller = element)}
      title={playlist()?.title}
      tools={
        <Show when={playlist()}>
          <SortMenu
            onSort={(to) => {
              setActive(null);
              sort(props.id, to);
            }}
            sort={sortOf(props.id)}
          />
          <Filter
            label={podcast() ? 'Filter episodes' : 'Filter this playlist'}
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
        </Show>
      }
    >
      <Switch>
        <Match when={!playlist() && failed()}>
          <PageError
            command="refreshPlaylist"
            id={props.id}
            what={podcast() ? 'This podcast' : 'This playlist'}
          />
        </Match>
        <Match when={about()}>
          {(list) => (
            <>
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
                <div class="cover-box" data-cover ref={cover}>
                  <Cover playlist={list()} size={264} />
                  <Show when={own()}>
                    {/* The button beside the title does the same, and is the
                        one for the keyboard. */}
                    <button
                      aria-hidden="true"
                      class="cover-edit"
                      onClick={edit}
                      tabindex="-1"
                      type="button"
                    >
                      <Icon name="edit" size={28} />
                    </button>
                  </Show>
                </div>
                <div class="cover-text">
                  <p class="cover-kind clip">
                    {[
                      list().about ?? (podcast() ? 'Podcast' : 'Playlist'),
                      list().size,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                    <Show when={list().partial && list().rows.length > 0}>
                      {' '}
                      · {list().rows.length} loaded
                    </Show>
                  </p>
                  <h1>{list().title}</h1>
                  <p class="cover-by clip">{list().owner}&#8203;</p>
                  <Show when={list().description}>
                    {(words) => (
                      <p class="cover-words" title={words()}>
                        {words()}
                      </p>
                    )}
                  </Show>
                  <div class="cover-actions" data-net-actions>
                    <PlayButton
                      disabled={rows().length === 0}
                      here={playsFrom(props.id)}
                      onPlay={() => play(null, false)}
                    />
                    <Show when={!podcast()}>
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
                      <KeepAll
                        id={props.id}
                        partial={list().partial}
                        rows={list().rows}
                      />
                      <Show when={own()}>
                        <button
                          aria-expanded={adding() === props.id}
                          class="button"
                          onClick={() =>
                            setAdding(adding() === props.id ? null : props.id)
                          }
                          title="Add songs"
                          type="button"
                        >
                          <Icon name="plus" size={18} />
                          Add songs
                        </button>
                        <button
                          aria-label="Edit playlist"
                          class="icon-button cover-more"
                          onClick={edit}
                          title="Edit playlist"
                          type="button"
                        >
                          <Icon name="edit" size={18} />
                        </button>
                      </Show>
                      <Show when={list().saved !== undefined}>
                        <SaveButton card={cardOf(list())} />
                      </Show>
                      <button
                        aria-haspopup="menu"
                        aria-label={`More for ${list().title}`}
                        class="icon-button cover-more"
                        onClick={(event) => cardMenu(event, cardOf(list()))}
                        type="button"
                      >
                        <Icon name="more" size={20} />
                      </button>
                    </Show>
                  </div>
                </div>
              </div>

              <Show
                fallback={
                  <Show fallback={<RowBones />} when={playlist()}>
                    <div class="message">
                      <Show
                        fallback={
                          <>
                            <strong>
                              {podcast() ? 'No episodes yet' : 'No songs yet'}
                            </strong>
                            <Show when={own() && adding() !== props.id}>
                              <button
                                class="button"
                                onClick={() => setAdding(props.id)}
                                type="button"
                              >
                                <Icon name="plus" size={18} />
                                Add songs
                              </button>
                            </Show>
                          </>
                        }
                        when={filter()}
                      >
                        <strong>
                          No {podcast() ? 'episodes' : 'songs'} match “
                          {filter()}”
                        </strong>
                        <button
                          class="button"
                          data-plain
                          onClick={() => setFilter('')}
                          type="button"
                        >
                          Clear filter
                        </button>
                      </Show>
                    </div>
                  </Show>
                }
                when={rows().length > 0}
              >
                <div
                  aria-activedescendant={
                    active() === null ? undefined : `row-${active()}`
                  }
                  aria-label={list().title}
                  aria-rowcount={rows().length}
                  class="rows"
                  onKeyDown={keys}
                  onKeyUp={(event) => arrives(event, chooseFirst)}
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
                        current={row().key === playing()}
                        hearts={props.id !== likedPlace}
                        index={index()}
                        list={props.id}
                        onActive={() => setActive(index())}
                        onPress={() => press(row())}
                        song={row()}
                      />
                    )}
                  </Rows>
                </div>
              </Show>
            </>
          )}
        </Match>
        <Match when={true}>
          <Bones />
        </Match>
      </Switch>
    </Page>
  );
}

function Bones(): JSX.Element {
  return (
    <div aria-label="Loading" class="bones" role="status">
      <div class="cover">
        <div
          class="art cover-art"
          style={{ width: '264px', height: '264px' }}
        />
        <div class="cover-text">
          <div class="bone" style={{ width: '280px', height: '36px' }} />
          <div
            class="bone"
            style={{ width: '150px', height: '13px', 'margin-top': '12px' }}
          />
        </div>
      </div>
      <RowBones />
    </div>
  );
}
