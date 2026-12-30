import {
  createEffect,
  createMemo,
  createSignal,
  For,
  type JSX,
  Match,
  on,
  Show,
  Switch,
} from 'solid-js';

import { homePlace } from '@/engine/places';

import { Art } from './art';
import { Swap } from './icons';
import { cardMenu } from './menus';
import { Page, PageError } from './page';
import { isOn, playCard, Recommendations, TileBones } from './shelf';

import {
  details,
  openDetail,
  player,
  send,
  session,
  showCard,
} from '../client';

import type { Card, Home } from '@/engine/types';

const names: Partial<Record<Card['kind'], string>> = {
  album: 'Album',
  playlist: 'Playlist',
  song: 'Song',
};

/** Something played lately. The last one leads, because most people go on where
 *  they were. The others are small: you know them. */
function Recent(props: { card: Card; lead: boolean }): JSX.Element {
  let picture!: HTMLSpanElement;
  const card = () => props.card;
  const sounding = () => isOn(card()) && player().status === 'playing';
  return (
    <div
      class="recent-tile"
      data-card={card().id}
      data-lead={props.lead ? '' : undefined}
      data-menu-of
      data-on={isOn(card()) ? '' : undefined}
      onContextMenu={(event) => cardMenu(event, card())}
    >
      <button
        class="recent-open"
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
            size={props.lead ? 140 : 48}
          />
        </span>
        <span class="pick-words">
          <span class="row-title clip" title={card().title}>
            {card().title}
          </span>
          <span class="row-artist clip">
            {[names[card().kind], card().about].filter(Boolean).join(' · ')}
          </span>
        </span>
      </button>
      <button
        aria-label={`${sounding() ? 'Pause' : 'Play'} ${card().title}`}
        class="tile-play"
        data-net
        onClick={() => playCard(card())}
        // The song itself is a button that does the same.
        tabindex={card().song ? -1 : undefined}
        type="button"
      >
        <Swap first="play" second="pause" showSecond={sounding()} size={18} />
      </button>
    </div>
  );
}

/** What you played last, and then what YouTube recommends. */
export function HomePage(): JSX.Element {
  // Read once for each visit. In a list that changed while you use it, the
  // next click would land on something else.
  const [played, setPlayed] = createSignal<Card[]>();
  createEffect(
    on(session, async () => setPlayed((await send('played')) as Card[])),
  );
  void openDetail(homePlace);
  const view = () => details()[homePlace];
  const shelves = createMemo(
    () => (view()?.detail as Home | undefined)?.shelves ?? [],
  );

  const ready = () => played() !== undefined && shelves().length > 0;

  return (
    <Page after={70} id={homePlace} ready={ready()} title="Home">
      <h1 class="page-title">Home</h1>
      <Show when={played()}>
        {(cards) => (
          <>
            <Show when={cards().length > 0}>
              <section aria-label="Recently played" class="shelf">
                <header>
                  <h2>Recently played</h2>
                </header>
                <div class="recents">
                  <For each={cards().slice(0, 10)}>
                    {(card, i) => <Recent card={card} lead={i() === 0} />}
                  </For>
                </div>
              </section>
            </Show>
            <Switch>
              <Match when={shelves().length > 0}>
                <For each={shelves()}>
                  {(shelf) => <Recommendations shelf={shelf} />}
                </For>
              </Match>
              <Match
                when={view()?.status === 'error' || session() === 'offline'}
              >
                <PageError
                  command="refreshDetail"
                  id={homePlace}
                  what="Recommendations"
                />
              </Match>
              <Match when={view()?.status === 'ready'}>{null}</Match>
              <Match when={true}>
                <div class="home-bones">
                  <TileBones />
                </div>
              </Match>
            </Switch>
          </>
        )}
      </Show>
    </Page>
  );
}
