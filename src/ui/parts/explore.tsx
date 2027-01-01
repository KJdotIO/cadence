import {
  createMemo,
  For,
  type JSX,
  Match,
  Show,
  Switch,
  untrack,
} from 'solid-js';

import { explorePlace, moodPlace, readPlace } from '@/engine/places';

import { Art } from './art';
import { Swap } from './icons';
import { cardMenu } from './menus';
import { Page } from './page';
import { isOn, playCard, recommended, Recommendations, Waiting } from './shelf';

import { details, openDetail, player, show, showCard } from '../client';

import type { Card, Explore, Home, Mood } from '@/engine/types';

/** A playlist of new songs. */
function First(props: { card: Card }): JSX.Element {
  let picture!: HTMLSpanElement;
  const card = () => props.card;
  const sounding = () => isOn(card()) && player().status === 'playing';
  return (
    <div
      class="first"
      data-card={card().id}
      data-on={isOn(card()) ? '' : undefined}
      onContextMenu={(event) => cardMenu(event, card())}
    >
      <button
        class="first-open"
        onClick={() => showCard(card(), picture)}
        type="button"
      >
        <span class="tile-art" ref={picture}>
          <Art
            art={card().art}
            eager
            playlist={card().kind === 'playlist' ? card().id : undefined}
            size={112}
          />
        </span>
        <span class="first-words">
          <span class="clip" style={{ display: 'block' }}>
            {card().title}
          </span>
          <span>{card().about}</span>
        </span>
      </button>
      <button
        aria-label={`${sounding() ? 'Pause' : 'Play'} ${card().title}`}
        class="tile-play"
        onClick={() => playCard(card())}
        type="button"
      >
        <Swap first="play" second="pause" showSecond={sounding()} size={20} />
      </button>
    </div>
  );
}

/** Blue, where the first one starts. */
const START = 250;

function Moods(props: { title: string; moods: Mood[] }): JSX.Element {
  const hue = (i: number) =>
    Math.round(START + (i * 360) / props.moods.length) % 360;
  return (
    <section aria-label={props.title} class="shelf">
      <header>
        <h2>{props.title}</h2>
      </header>
      <div class="moods" data-six={props.moods.length === 6 ? '' : undefined}>
        <For each={props.moods}>
          {(mood, i) => (
            <button
              class="mood"
              onClick={() => show(moodPlace(mood.params, hue(i()), mood.title))}
              style={{ '--hue': hue(i()) }}
              type="button"
            >
              <span>{mood.title}</span>
            </button>
          )}
        </For>
      </div>
    </section>
  );
}

/** What is new and popular, and music for a mood. */
export function ExplorePage(): JSX.Element {
  void openDetail(explorePlace);
  const explore = createMemo(
    () => (details()[explorePlace]?.detail as Explore | undefined) ?? null,
  );
  /** The place of an artist says more here than how many people follow them. */
  const artists = createMemo(() => {
    const shelf = explore()?.artists;
    return (
      shelf && {
        ...shelf,
        cards: shelf.cards.map((card, i) => ({
          ...card,
          about: `No. ${i + 1}`,
        })),
      }
    );
  });
  return (
    <Page
      after={70}
      id={explorePlace}
      ready={explore() !== null}
      title="Explore"
    >
      <h1 class="page-title">Explore</h1>
      <Show
        fallback={<Waiting id={explorePlace} what="Explore" />}
        when={explore()}
      >
        {(found) => (
          <>
            <Show when={found().first.some(recommended)}>
              <div class="firsts">
                <For each={found().first.filter(recommended).slice(0, 2)}>
                  {(card) => <First card={card} />}
                </For>
              </div>
            </Show>
            <Show when={found().albums}>
              {(shelf) => <Recommendations shelf={shelf()} />}
            </Show>
            <For each={found().charts}>
              {(shelf) => <Recommendations shelf={shelf} />}
            </For>
            <For each={found().moods.slice(0, 1)}>
              {(group) => <Moods moods={group.moods} title={group.title} />}
            </For>
            <Show when={artists()}>
              {(shelf) => <Recommendations shelf={shelf()} />}
            </Show>
            <For each={found().moods.slice(1)}>
              {(group) => <Moods moods={group.moods} title={group.title} />}
            </For>
          </>
        )}
      </Show>
    </Page>
  );
}

/** A mood or a genre. Made anew for each. */
export function MoodPage(props: { id: string }): JSX.Element {
  const id = untrack(() => props.id);
  const place = readPlace(id);
  const title = place.kind === 'mood' ? place.title : '';
  void openDetail(id);
  const shelves = () =>
    (details()[id]?.detail as Home | undefined)?.shelves ?? [];
  return (
    <Page after={70} id={id} ready={shelves().length > 0} title={title}>
      <h1 class="page-title">{title}</h1>
      <Switch>
        <Match when={shelves().length > 0}>
          <For each={shelves()}>
            {(shelf) => <Recommendations shelf={shelf} />}
          </For>
        </Match>
        <Match when={true}>
          <Waiting id={id} what={title} />
        </Match>
      </Switch>
    </Page>
  );
}
