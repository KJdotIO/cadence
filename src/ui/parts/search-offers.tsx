import {
  batch,
  createEffect,
  createMemo,
  createSignal,
  For,
  type JSX,
  on,
  onCleanup,
  Show,
  untrack,
} from 'solid-js';

import { songCard } from '@/engine/cards';

import { Art } from './art';
import { Icon } from './icons';
import { cardMenu } from './menus';

import { player, send, session } from '../client';
import { names } from '../words';

import type {
  Card,
  Found,
  PlaylistSummary,
  Row,
  Suggestions,
} from '@/engine/types';

/** A line to choose while typing. */
export type Option =
  | { kind: 'song'; song: Row }
  | { kind: 'list'; list: PlaylistSummary }
  | { kind: 'text'; text: string }
  | { kind: 'card'; card: Card };

/** Everything but words can be shown as a card. */
export const cardOf = (option: Exclude<Option, { kind: 'text' }>): Card => {
  if (option.kind === 'card') return { ...option.card };
  if (option.kind === 'list') {
    const { id, title, art } = option.list;
    return { kind: 'playlist', id, title, art };
  }
  return songCard(option.song);
};
const idOf = (option: Option): string =>
  option.kind === 'text' ? option.text : cardOf(option).id;

const nothing = {
  found: { songs: [], playlists: [] } as Found,
  offered: { texts: [], cards: [] } as Suggestions,
};
const BEST = 'Best match';
/** Long enough to skip the letters of a fast typist. */
const PAUSE = 110;
/** The best match comes from YouTube and stands on top, so the library waits
 * this long rather than jump down under the pointer. */
const PATIENCE = 350;

/** What to offer for the words in the field. No words, no offers. */
export function createOffers(typed: () => string) {
  const words = createMemo(typed);
  const [found, setFound] = createSignal(nothing.found);
  const [offered, setOffered] = createSignal(nothing.offered);
  const [shows, setShows] = createSignal<Card[]>([]);
  /** YouTube has answered. Until then nobody knows the best match. */
  const [answered, setAnswered] = createSignal(false);
  /** It has, or it has had long enough. */
  const [settled, setSettled] = createSignal(false);

  // The library answers at every letter, and YouTube at every pause.
  let timer: ReturnType<typeof setTimeout> | undefined;
  let patience: ReturnType<typeof setTimeout> | undefined;
  createEffect(
    on(words, (wanted) => {
      clearTimeout(timer);
      const still = () => words() === wanted;
      if (!wanted) {
        setFound(nothing.found);
        setOffered(nothing.offered);
        setShows([]);
        setSettled(false);
        setAnswered(false);
        clearTimeout(patience);
        patience = undefined;
        return;
      }
      patience ??= setTimeout(() => setSettled(true), PATIENCE);
      void send('find', wanted).then(
        (all) =>
          still() && setFound((all as Found | undefined) ?? nothing.found),
      );
      setShows([]);
      timer = setTimeout(() => {
        void send('shows', wanted).then(
          (all) => still() && setShows((all as Card[] | undefined) ?? []),
        );
        void send('suggest', wanted).then(async (all) => {
          if (!still()) return;
          const offer = (all as Suggestions | undefined) ?? nothing.offered;
          // The words need not wait for the best match.
          setOffered(offer);
          if (offer.cards.length === 0) {
            const cards = (await send('match', wanted)) as Card[] | undefined;
            if (!still()) return;
            setOffered({ ...offer, cards: cards ?? [] });
          }
          batch(() => {
            setSettled(true);
            setAnswered(true);
          });
        });
      }, PAUSE);
    }),
  );
  onCleanup(() => {
    clearTimeout(timer);
    clearTimeout(patience);
  });

  /** Words on the left. On the right what can be opened or played, with the
   *  most likely on top. */
  const texts = createMemo<Option[]>(() =>
    offered()
      .texts.slice(0, 8)
      .map((text) => ({ kind: 'text', text })),
  );
  const groups = createMemo<{ title: string; options: Option[] }[]>(() => {
    if (!settled()) return [];
    const mine: Option[] = [
      ...found().playlists.map((list) => ({ kind: 'list' as const, list })),
      ...found().songs.map((song) => ({ kind: 'song' as const, song })),
    ];
    const theirs: Option[] = offered().cards.map((card) => ({
      kind: 'card' as const,
      card,
    }));
    const known = answered() || session() === 'offline';
    const best = known ? (theirs[0] ?? mine[0]) : undefined;
    const seen = new Set(best && [idOf(best)]);
    const rest = (options: Option[]) =>
      options.filter((option) => {
        const id = idOf(option);
        return !seen.has(id) && seen.add(id);
      });
    const podcasts: Option[] = shows().map((card) => ({
      kind: 'card' as const,
      card,
    }));
    return [
      { title: BEST, options: best ? [best] : [] },
      { title: 'In your music', options: rest(mine) },
      { title: 'Podcasts', options: rest(podcasts) },
      { title: 'On YouTube Music', options: rest(theirs) },
    ].filter(
      (group) => group.options.length > 0 || (group.title === BEST && !known),
    );
  });
  const flat = createMemo(() => [
    ...texts(),
    ...groups().flatMap((group) => group.options),
  ]);

  return { texts, groups, flat };
}

/** The offers below the field. The field keeps the focus, and says which one
 *  the arrows have reached. */
export function Offers(props: {
  offers: ReturnType<typeof createOffers>;
  active: number | null;
  typed: string;
  onChoose: (option: Option, line: Element) => void;
}): JSX.Element {
  const line = (option: Option) => {
    const index = () => props.offers.flat().indexOf(option);
    return (
      <div
        aria-selected={index() === props.active}
        class="option"
        id={`option-${index()}`}
        onClick={(event) => props.onChoose(option, event.currentTarget)}
        onContextMenu={(event) =>
          option.kind !== 'text' && cardMenu(event, cardOf(option))
        }
        role="option"
      >
        <OptionLine
          option={option}
          size={props.offers.groups()[0]?.options[0] === option ? 96 : 40}
          typed={props.typed}
        />
      </div>
    );
  };

  return (
    <div
      aria-label="Suggestions"
      class="offers"
      id="search-options"
      role="listbox"
    >
      <div class="offers-words">
        <For each={props.offers.texts()}>{line}</For>
      </div>
      <div class="offers-things">
        <For each={props.offers.groups()}>
          {(group) => (
            <div
              aria-label={group.title}
              data-best={group.title === BEST ? '' : undefined}
              role="group"
            >
              <h2 aria-hidden="true">{group.title}</h2>
              <For
                each={group.options}
                fallback={<div class="option" data-waiting />}
              >
                {line}
              </For>
            </div>
          )}
        </For>
      </div>
    </div>
  );
}

function OptionLine(props: {
  option: Option;
  size: number;
  typed: string;
}): JSX.Element {
  const line = (): { title: string; about: string; art?: string } => {
    const { option } = props;
    if (option.kind === 'song') {
      const { title, artists, art } = option.song;
      return { title, about: names(artists), art };
    }
    if (option.kind === 'list') {
      return {
        title: option.list.title,
        about: 'Playlist',
        art: option.list.art,
      };
    }
    if (option.kind === 'card') {
      const { title, label, about, art } = option.card;
      return { title, about: [label, about].filter(Boolean).join(' · '), art };
    }
    return { title: option.text, about: '' };
  };
  /** The id of a playlist, whose cover may have to be one of ours. */
  const playlist = () => {
    const { option } = props;
    if (option.kind === 'list') return option.list.id;
    if (option.kind !== 'card') return undefined;
    return option.card.kind === 'playlist' ? option.card.id : undefined;
  };
  const starts = () =>
    line().title.toLowerCase().startsWith(props.typed.toLowerCase());
  const current = () => {
    const { option } = props;
    const song = option.kind === 'card' ? option.card.song : undefined;
    const id = option.kind === 'song' ? option.song.id : song?.id;
    return id !== undefined && player().song?.id === id;
  };
  // Another option is another line.
  const option = untrack(() => props.option);
  return (
    <Show
      fallback={
        <>
          <span
            class="option-art"
            data-round={
              option.kind === 'card' && option.card.kind === 'artist'
                ? ''
                : undefined
            }
          >
            <Art art={line().art} playlist={playlist()} size={props.size} />
            {/* The whole line plays it. This says so. */}
            <Show
              when={
                option.kind === 'song' ||
                (option.kind === 'card' && option.card.song)
              }
            >
              <span
                aria-hidden="true"
                class="option-play"
                data-current={current() ? '' : undefined}
              >
                <Icon
                  name={
                    current() && player().status === 'playing'
                      ? 'pause'
                      : 'play'
                  }
                  size={16}
                />
              </span>
            </Show>
          </span>
          <span class="option-text">
            <span class="clip">{line().title}</span>
            <span class="clip">{line().about}</span>
          </span>
        </>
      }
      when={option.kind === 'text'}
    >
      <span class="option-icon">
        <Icon name="search" size={16} />
      </span>
      <span class="option-words clip">
        <Show fallback={line().title} when={starts()}>
          <b>{line().title.slice(0, props.typed.length)}</b>
          {line().title.slice(props.typed.length)}
        </Show>
      </span>
    </Show>
  );
}
