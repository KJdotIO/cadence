import {
  createEffect,
  createMemo,
  createSignal,
  For,
  type JSX,
  Match,
  on,
  onMount,
  Show,
  Switch,
} from 'solid-js';

import { libraryPlace } from '@/engine/places';
import { sortedCards } from '@/engine/sort';

import { Filter, simple } from './filter';
import { Icon } from './icons';
import { Page } from './page';
import { setForming } from './playlist-form';
import { ShelfBones, ShelfRow, TileBones, Tiles } from './shelf';
import { type Field, SortMenu } from './sort-menu';

import {
  library,
  openSearch,
  send,
  session,
  show,
  sort,
  sortOf,
} from '../client';

import type { LibraryPart } from '@/engine/types';

const names: Record<LibraryPart, string> = {
  albums: 'Albums',
  artists: 'Artists',
  playlists: 'Playlists',
};
const parts = Object.keys(names) as LibraryPart[];

const none: Record<LibraryPart, [string, string]> = {
  albums: ['No albums yet', 'Save an album and it’ll show up here.'],
  artists: ['No artists yet', 'Follow an artist and they’ll show up here.'],
  playlists: ['No playlists yet', 'Create or save one and it’ll show up here.'],
};

const recent: Field = {
  by: 'order',
  name: 'Recent',
  ways: ['Newest first', 'Oldest first'],
};
const title: Field = { by: 'title', name: 'Title', ways: ['A to Z', 'Z to A'] };
const fields: Record<LibraryPart, Field[]> = {
  albums: [
    recent,
    title,
    { by: 'artist', name: 'Artist', ways: ['A to Z', 'Z to A'] },
  ],
  artists: [recent, { ...title, name: 'Name' }],
  playlists: [recent, title],
};

/** How many of each stand on the first page. The rest are one click away. */
const MOST = 24;

/** What somebody saved: everything at a glance, or all of one kind. */
export function LibraryPage(props: {
  id: string;
  part: LibraryPart | null;
}): JSX.Element {
  const [filter, setFilter] = createSignal('');
  onMount(() => void send('openLibrary'));
  createEffect(
    on(
      () => props.id,
      () => setFilter(''),
      { defer: true },
    ),
  );

  const cards = (part: LibraryPart) => {
    const wanted = simple(filter().trim());
    const all = library()[part];
    return wanted
      ? all.filter((card) =>
          simple(`${card.title} ${card.about ?? ''}`).includes(wanted),
        )
      : all;
  };
  const shown = createMemo(() =>
    props.part ? sortedCards(cards(props.part), sortOf(props.id)) : [],
  );
  const shelves = createMemo(() =>
    props.part
      ? []
      : parts
          .map((part) => ({
            title: names[part],
            cards: cards(part).slice(0, MOST),
            more: libraryPlace(part),
            large: part === 'albums',
          }))
          .filter((shelf) => shelf.cards.length > 0),
  );

  const wanted = () => (props.part ? [props.part] : parts);
  const has = () => wanted().some((part) => library()[part].length > 0);
  // Together, so that nothing moves down when another part arrives.
  const loading = () =>
    session() !== 'offline' &&
    wanted().some((part) => library().status[part] === 'loading');
  const failed = () =>
    wanted().filter(
      (part) =>
        library()[part].length === 0 &&
        (library().status[part] === 'error' ||
          (session() === 'offline' && library().status[part] === 'loading')),
    );

  const Message = (message: {
    title: string;
    text?: string;
    action: string;
    onAction: () => void;
    failed?: boolean;
  }) => (
    <div
      class="message page-message library-message"
      role={message.failed ? 'alert' : undefined}
    >
      <strong>{message.title}</strong>
      <Show when={message.text}>
        <span>{message.text}</span>
      </Show>
      <button
        class="button"
        data-plain
        onClick={() => message.onAction()}
        type="button"
      >
        {message.action}
      </button>
    </div>
  );

  return (
    <Page
      after={70}
      id={props.id}
      ready={!loading()}
      title={props.part ? names[props.part] : 'Library'}
      tools={
        <Show when={has()}>
          <Show when={props.part}>
            {(part) => (
              <SortMenu
                fields={fields[part()]}
                onSort={(to) => sort(props.id, to)}
                sort={sortOf(props.id)}
              />
            )}
          </Show>
          <Filter
            label="Filter your library"
            onValue={setFilter}
            value={filter()}
          />
        </Show>
      }
    >
      <h1 class="page-title library-title">Library</h1>
      <div aria-label="Show" class="chips" role="group">
        <For each={[null, ...parts]}>
          {(part) => (
            <button
              aria-pressed={props.part === part}
              class="chip"
              onClick={() => show(libraryPlace(part ?? undefined), true)}
              type="button"
            >
              {part ? names[part] : 'All'}
            </button>
          )}
        </For>
        <Show when={props.part === 'playlists'}>
          <button
            class="chip chip-new"
            onClick={(event) => setForming({ focus: event.currentTarget })}
            type="button"
          >
            <Icon name="plus" size={14} />
            New playlist
          </button>
        </Show>
      </div>
      <Switch>
        <Match when={loading()}>
          <Show fallback={<ShelfBones />} when={props.part}>
            <TileBones />
          </Show>
        </Match>
        <Match when={!has() && failed().length > 0}>
          <Message
            action="Try again"
            failed
            onAction={() => void send('loadLibrary')}
            text={
              session() === 'offline'
                ? 'You’re offline.'
                : 'Something went wrong on YouTube Music’s side.'
            }
            title="Your library didn’t load"
          />
        </Match>
        <Match when={!has()}>
          <Message
            action="Search"
            onAction={() => openSearch()}
            text={
              props.part
                ? none[props.part][1]
                : 'Save some music and it’ll show up here.'
            }
            title={
              props.part ? none[props.part][0] : 'Nothing in your library yet'
            }
          />
        </Match>
        <Match when={shown().length === 0 && shelves().length === 0}>
          <Message
            action="Clear filter"
            onAction={() => setFilter('')}
            title={`Nothing matches “${filter().trim()}”`}
          />
        </Match>
        <Match when={props.part}>
          <Tiles cards={shown()} />
        </Match>
        <Match when={true}>
          <For each={shelves().map((shelf) => shelf.title)}>
            {(name) => (
              <ShelfRow
                shelf={shelves().find((shelf) => shelf.title === name)!}
              />
            )}
          </For>
          <For each={failed()}>
            {(part) => (
              <p class="library-lost" role="alert">
                {names[part]} didn’t load.
                <button
                  class="more"
                  onClick={() => void send('loadLibrary')}
                  type="button"
                >
                  Try again
                </button>
              </p>
            )}
          </For>
        </Match>
      </Switch>
    </Page>
  );
}
