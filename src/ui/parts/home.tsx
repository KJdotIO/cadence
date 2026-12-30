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

import { homePlace, podcastsPlace } from '@/engine/places';

import { Art } from './art';
import { Swap } from './icons';
import { cardMenu } from './menus';
import { Page, PageError } from './page';
import {
  isOn,
  Pick,
  playCard,
  Recommendations,
  TileBones,
  ShelfRow,
  Waiting,
} from './shelf';

import {
  details,
  episodes,
  openDetail,
  player,
  send,
  session,
  showCard,
} from '../client';
import { time } from '../words';

import type { Card, Home, Podcasts, Row } from '@/engine/types';

const names: Partial<Record<Card['kind'], string>> = {
  album: 'Album',
  playlist: 'Playlist',
  song: 'Song',
  video: 'Video',
  episode: 'Episode',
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

  const ready = () =>
    played() !== undefined && (episodes().length > 0 || shelves().length > 0);

  return (
    <Page after={70} id={homePlace} ready={ready()} title="Home">
      <h1 class="page-title">Home</h1>
      <ContinueListening />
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

function ContinueListening(): JSX.Element {
  return (
    <Show when={episodes().length}>
      <section aria-label="Continue listening" class="shelf">
        <header>
          <h2>Continue listening</h2>
        </header>
        <div class="episodes">
          <For each={episodes().map(({ song }) => song.id)}>
            {(id, i) => {
              const place = () => episodes()[i()];
              const song = () => place().song;
              const left = () => song().duration - place().position;
              return (
                <Pick
                  about={[
                    left() > 0 ? `${time(left())} left` : '',
                    ...song().artists,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                  onPlay={() => void send('playSong', song())}
                  song={{ ...song(), key: id, playable: true }}
                />
              );
            }}
          </For>
        </div>
      </section>
    </Show>
  );
}

function Episodes(props: { songs: Row[]; title: string }): JSX.Element {
  return (
    <section aria-label={props.title} class="shelf">
      <header>
        <h2>{props.title}</h2>
      </header>
      <div class="episodes">
        <For each={props.songs}>
          {(song) => (
            <Pick onPlay={() => void send('playSong', song)} song={song} />
          )}
        </For>
      </div>
    </section>
  );
}

export function PodcastsPage(): JSX.Element {
  void openDetail(podcastsPlace);
  const view = () => details()[podcastsPlace]?.detail as Podcasts | undefined;
  return (
    <Page after={70} id={podcastsPlace} ready={!!view()} title="Podcasts">
      <h1 class="page-title">Podcasts</h1>
      <ContinueListening />
      <Show
        fallback={<Waiting id={podcastsPlace} what="Podcasts" />}
        when={view()}
      >
        {(data) => (
          <>
            <Show
              fallback={
                <p class="podcast-empty">
                  Shows you save on YouTube Music will appear here.
                </p>
              }
              when={data().shows.length}
            >
              <ShelfRow shelf={{ title: 'Your shows', cards: data().shows }} />
            </Show>
            <Show when={data().songs.length}>
              <Episodes songs={data().songs} title="New episodes" />
            </Show>
            <For each={data().discover}>
              {(part) => (
                <>
                  <Show when={part.cards.length}>
                    <ShelfRow
                      shelf={{ title: part.title, cards: part.cards }}
                    />
                  </Show>
                  <Show when={part.songs.length}>
                    <Episodes songs={part.songs} title={part.title} />
                  </Show>
                </>
              )}
            </For>
          </>
        )}
      </Show>
    </Page>
  );
}
