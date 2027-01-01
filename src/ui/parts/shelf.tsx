import {
  createEffect,
  createMemo,
  createSignal,
  For,
  type JSX,
  on,
  onCleanup,
  onMount,
  Show,
  untrack,
} from 'solid-js';

import { allows, recommends } from '@/engine/blocked';

import { Art } from './art';
import { Bars } from './bars';
import { Swap, Icon } from './icons';
import { cardMenu, songMenu } from './menus';
import { PageError } from './page';

import {
  blocked,
  details,
  place,
  player,
  queue,
  scrolls,
  send,
  session,
  show,
  showCard,
  sides,
} from '../client';
import { calm } from '../motion';
import { names } from '../words';

import type { Card, Row, Shelf } from '@/engine/types';

/** The height of the words under a cover, as in the styles. */
const WORDS = 44;

/** Whether a card is what plays now. */
export const isOn = (card: Card): boolean =>
  card.song
    ? player().song?.id === card.id
    : queue().source?.id === card.id && player().song !== null;

export const playCard = (card: Card): void =>
  void (isOn(card) ? send('toggle') : send('playCard', card, false));

/** A cover with its name, to open or to play. */
export function Tile(props: {
  card: Card;
  /** How wide its picture is at most. */
  size?: number;
  /** Says what it is, where the heading does not. */
  labelled?: boolean;
}): JSX.Element {
  let picture!: HTMLSpanElement;
  const card = () => props.card;
  const round = () => card().kind === 'artist';
  const sounding = () => isOn(card()) && player().status === 'playing';
  return (
    <div
      class="tile"
      data-card={card().id}
      data-on={isOn(card()) ? '' : undefined}
      data-round={round() ? '' : undefined}
      onContextMenu={(event) => cardMenu(event, card())}
    >
      <button
        class="tile-open"
        onClick={() => showCard(card(), picture)}
        type="button"
      >
        <span class="tile-art" ref={picture}>
          <Art
            art={card().art}
            fluid
            lazy
            playlist={card().kind === 'playlist' ? card().id : undefined}
            size={props.size ?? 190}
          />
        </span>
        <span class="tile-title">
          <span class="clip" title={card().title}>
            {card().title}
          </span>
          <Show when={card().explicit}>
            <abbr class="explicit" title="Explicit">
              E
            </abbr>
          </Show>
        </span>
        <span class="tile-about clip">
          {[props.labelled && card().label, card().about]
            .filter(Boolean)
            .join(' · ')}
        </span>
      </button>
      <Show when={!round()}>
        <button
          aria-label={`${sounding() ? 'Pause' : 'Play'} ${card().title}`}
          class="tile-play"
          data-net
          onClick={() => playCard(card())}
          type="button"
        >
          <Swap first="play" second="pause" showSecond={sounding()} size={20} />
        </button>
      </Show>
    </div>
  );
}

/** One card that matters more than the others around it. */
export function Feature(props: { title: string; card: Card }): JSX.Element {
  let picture!: HTMLSpanElement;
  const card = () => props.card;
  const round = () => card().kind === 'artist';
  const sounding = () => isOn(card()) && player().status === 'playing';
  return (
    <section class="shelf feature">
      <header>
        <h2>{props.title}</h2>
      </header>
      <div
        class="top"
        data-card={card().id}
        data-round={round() ? '' : undefined}
        onContextMenu={(event) => cardMenu(event, card())}
      >
        <button
          class="top-open"
          onClick={() =>
            card().song ? playCard(card()) : showCard(card(), picture)
          }
          type="button"
        >
          <span class="tile-art" ref={picture}>
            <Art
              art={card().art}
              eager
              playlist={card().kind === 'playlist' ? card().id : undefined}
              size={104}
            />
          </span>
          <span class="top-title">{card().title}</span>
          <span class="top-about clip">
            {[card().label, card().about].filter(Boolean).join(' · ')}
          </span>
        </button>
        <Show when={!round()}>
          <button
            aria-label={`${sounding() ? 'Pause' : 'Play'} ${card().title}`}
            class="tile-play"
            data-net
            onClick={() => playCard(card())}
            // The song itself is a button that does the same.
            tabindex={card().song ? -1 : undefined}
            type="button"
          >
            <Swap
              first="play"
              second="pause"
              showSecond={sounding()}
              size={22}
            />
          </button>
        </Show>
      </div>
    </section>
  );
}

/** A song on a shelf. The pages of its artists are in the menu. */
export function Pick(props: {
  song: Row;
  about?: string;
  /** Its place in a ranking. */
  rank?: number;
  onPlay: () => void;
}): JSX.Element {
  const song = () => props.song;
  const current = () => player().song?.id === song().id;
  return (
    <div
      class="pick"
      data-menu-of
      data-playing={current() ? '' : undefined}
      onContextMenu={(event) => songMenu(event, song())}
    >
      <button
        class="pick-open"
        onClick={() => (current() ? void send('toggle') : props.onPlay())}
        type="button"
      >
        <span class="row-art">
          <Art art={song().art} lazy size={40} />
          <span class="row-mark">
            <Show fallback={<Icon name="play" size={18} />} when={current()}>
              <Bars moving={player().status === 'playing'} />
            </Show>
          </span>
        </span>
        <Show when={props.rank}>
          <span class="pick-rank">{props.rank}</span>
        </Show>
        <span class="pick-words">
          <span class="row-title">
            <span class="clip" title={song().title}>
              {song().title}
            </span>
            <Show when={song().explicit}>
              <abbr class="explicit" title="Explicit">
                E
              </abbr>
            </Show>
          </span>
          <span class="row-artist clip">
            {props.about ?? names(song().artists)}
          </span>
        </span>
      </button>
      <button
        aria-haspopup="menu"
        aria-label={`More for ${song().title}`}
        class="icon-button row-more"
        onClick={(event) => songMenu(event, song())}
        type="button"
      >
        <Icon name="moreTall" size={18} />
      </button>
    </div>
  );
}

/** A row of covers that goes on to the side, or four rows of songs. */
export const recommended = (card: Card) => recommends(blocked(), card);

export function Recommendations(props: { shelf: Shelf }): JSX.Element {
  const shelf = createMemo(() => {
    if (!blocked().length) return props.shelf;
    const cards = props.shelf.cards.filter(recommended);
    const songs = props.shelf.songs?.filter((song) => allows(blocked(), song));
    return cards.length || songs?.length
      ? { ...props.shelf, cards, songs }
      : null;
  });
  return <Show when={shelf()}>{(found) => <ShelfRow shelf={found()} />}</Show>;
}

export function ShelfRow(props: { shelf: Shelf }): JSX.Element {
  let row!: HTMLDivElement;
  const [ends, setEnds] = createSignal({ start: true, end: true });
  const page = untrack(place)!;
  const read = () => {
    // A row says that it is at 0 when it goes.
    if (!row.isConnected) return;
    const pressed = document.activeElement;
    setEnds({
      start: row.scrollLeft < 2,
      end: row.scrollLeft + row.clientWidth > row.scrollWidth - 2,
    });
    // At the end its button goes grey, and the keyboard would be lost.
    if (pressed?.matches('.shelf-steps > :disabled')) {
      pressed.parentElement!.querySelector<HTMLElement>(':enabled')?.focus();
    }
  };
  const keep = () => {
    if (!row.isConnected) return;
    const shelves = sides.get(page) ?? new Map<string, number>();
    sides.set(page, shelves.set(props.shelf.title, row.scrollLeft));
  };
  onMount(() => {
    // Back to where this row was left.
    row.scrollLeft = sides.get(page)?.get(props.shelf.title) ?? 0;
    const watcher = new ResizeObserver(read);
    watcher.observe(row);
    onCleanup(() => watcher.disconnect());
  });
  // A filter can take cards away, and give them back.
  createEffect(
    on([() => props.shelf.cards, () => props.shelf.songs], () =>
      queueMicrotask(read),
    ),
  );
  const move = (by: number) =>
    row.scrollBy({
      left: by * (row.clientWidth - 64),
      behavior: calm() ? 'instant' : 'smooth',
    });
  return (
    <section aria-label={props.shelf.title} class="shelf">
      <header>
        <h2>
          <Show when={props.shelf.over}>
            <small>{props.shelf.over}</small>
          </Show>
          <Show fallback={props.shelf.title} when={props.shelf.more}>
            {(more) => (
              <button onClick={() => show(more())} type="button">
                {props.shelf.title}
                <Icon name="forward" size={18} />
                <span class="unseen">See all</span>
              </button>
            )}
          </Show>
        </h2>
        <Show when={!ends().start || !ends().end}>
          <div class="shelf-steps">
            <button
              aria-label={`Earlier in ${props.shelf.title}`}
              class="icon-button"
              disabled={ends().start}
              onClick={() => move(-1)}
              type="button"
            >
              <Icon name="back" size={16} />
            </button>
            <button
              aria-label={`Later in ${props.shelf.title}`}
              class="icon-button"
              disabled={ends().end}
              onClick={() => move(1)}
              type="button"
            >
              <Icon name="forward" size={16} />
            </button>
          </div>
        </Show>
      </header>
      <div
        class="shelf-row"
        data-large={props.shelf.large ? '' : undefined}
        data-songs={props.shelf.songs ? '' : undefined}
        onScroll={() => {
          read();
          keep();
        }}
        ref={row}
      >
        <For each={props.shelf.songs}>
          {(song, i) => (
            <Pick
              onPlay={() => {
                const { ranked, more } = props.shelf;
                if (ranked && more) void send('playList', more, song.id, false);
                else void send('playSong', song);
              }}
              rank={props.shelf.ranked ? i() + 1 : undefined}
              song={song}
            />
          )}
        </For>
        <For each={props.shelf.cards}>{(card) => <Tile card={card} />}</For>
      </div>
    </section>
  );
}

/** Fewer covers than this are all drawn. */
const MANY = 80;
/** Rows of covers drawn beyond each edge. */
const SPARE = 2;

/** All of a shelf, on a page. Of a long one, only the rows near the window
 *  are there. The rest is empty space of the right height. */
export function Tiles(props: { cards: Card[] }): JSX.Element {
  let grid!: HTMLDivElement;
  const many = () => props.cards.length > MANY;
  // From where the page is about to go back to, so that its covers are there.
  const [top, setTop] = createSignal(scrolls.get(untrack(place) ?? '') ?? 0);
  const [size, setSize] = createSignal({ columns: 5, row: 260, view: 1000 });

  onMount(() => {
    const scroller = grid.closest<HTMLElement>('.page-scroll')!;
    const measure = () => {
      const { gridTemplateColumns, rowGap } = getComputedStyle(grid);
      const columns = gridTemplateColumns.split(' ');
      setSize({
        columns: columns.length,
        // A square, and the two lines under it.
        row: parseFloat(columns[0]) + WORDS + parseFloat(rowGap),
        view: scroller.clientHeight,
      });
    };
    // Where the first row would be, which is above the first one drawn.
    const start = () => grid.offsetTop - first() * size().row;
    const read = () => setTop(scroller.scrollTop - start());
    measure();
    const watcher = new ResizeObserver(measure);
    watcher.observe(grid);
    watcher.observe(scroller);
    scroller.addEventListener('scroll', read, { passive: true });
    onCleanup(() => {
      watcher.disconnect();
      scroller.removeEventListener('scroll', read);
    });
  });

  const rows = () => Math.ceil(props.cards.length / size().columns);
  const first = createMemo(() => {
    const last = Math.max(0, rows() - Math.ceil(size().view / size().row));
    const seen = Math.floor(top() / size().row);
    return many() ? Math.max(0, Math.min(seen, last) - SPARE) : 0;
  });
  const drawn = createMemo(() =>
    many() ? Math.ceil(size().view / size().row) + SPARE * 2 + 1 : rows(),
  );
  const cards = createMemo(() =>
    props.cards.slice(
      first() * size().columns,
      (first() + drawn()) * size().columns,
    ),
  );
  const after = () => Math.max(0, rows() - first() - drawn());
  const space = (count: number) =>
    many() ? `${count * size().row}px` : undefined;
  return (
    <div
      class="tiles"
      ref={grid}
      style={{ 'margin-top': space(first()), 'margin-bottom': space(after()) }}
    >
      <For each={cards()}>{(card) => <Tile card={card} />}</For>
    </div>
  );
}

function Bones(): JSX.Element {
  return (
    <For each={Array.from({ length: 12 })}>
      {() => (
        <div class="tile">
          <div class="art" style={{ width: '100%', 'aspect-ratio': '1' }} />
          <span
            class="bone"
            style={{ width: '70%', height: '11px', 'margin-top': '12px' }}
          />
        </div>
      )}
    </For>
  );
}

export function TileBones(): JSX.Element {
  return (
    <div aria-label="Loading" class="tiles bones" role="status">
      <Bones />
    </div>
  );
}

/** A large shelf that is on its way. */
export function ShelfBones(): JSX.Element {
  return (
    <div aria-label="Loading" class="shelf bones" role="status">
      <header>
        <span class="bone" style={{ width: '90px', height: '14px' }} />
      </header>
      <div class="shelf-row" data-large>
        <Bones />
      </div>
    </div>
  );
}

/** While a page of covers has nothing yet, or never will. */
export function Waiting(props: { id: string; what: string }): JSX.Element {
  return (
    <Show
      fallback={<TileBones />}
      when={details()[props.id]?.status === 'error' || session() === 'offline'}
    >
      <PageError command="refreshDetail" id={props.id} what={props.what} />
    </Show>
  );
}
