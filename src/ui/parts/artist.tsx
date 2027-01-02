import {
  createSignal,
  For,
  type JSX,
  Match,
  Show,
  Switch,
  untrack,
} from 'solid-js';

import { AboutArtist } from './about-artist';
import { Art, artAddress } from './art';
import { Icon } from './icons';
import { cardMenu } from './menus';
import { Page, PageError } from './page';
import { PlayButton, playsFrom } from './play-button';
import { SaveButton } from './save-button';
import { Recommendations, Tile } from './shelf';
import { RowBones, SongList } from './song-row';

import {
  details,
  openDetail,
  queue,
  send,
  session,
  show,
  takeHint,
} from '../client';

import type { Artist } from '@/engine/types';

/** Made anew for every artist, so `id` never changes. */
export function ArtistPage(props: { id: string }): JSX.Element {
  const id = untrack(() => props.id);
  const hint = takeHint(id);
  const view = () => details()[id];
  const artist = () => (view()?.detail as Artist | undefined) ?? null;
  const name = () => artist()?.title ?? hint?.card.title;
  const card = () => ({
    kind: 'artist' as const,
    id,
    title: name() ?? '',
    about: artist()?.audience,
    art: artist()?.art,
  });
  void openDetail(id);
  const [shown, setShown] = createSignal(false);

  /** All the best known songs, or only the few that the page has. */
  const play = (songId: string | null, shuffle: boolean) => {
    const { songs, songsId } = artist()!;
    const song = songs.find((one) => one.id === songId) ?? songs[0];
    if (songsId) void send('playList', songsId, songId, shuffle);
    else if (song) void send('playSong', song);
  };
  /** Its best known songs play, or one of them and songs like it. */
  const here = () =>
    playsFrom(artist()?.songsId) ||
    (artist()?.songs.some((song) => playsFrom(`radio/${song.id}`)) ?? false);
  const ready = () => (artist()?.songs.length ?? 0) > 0;
  const plain = () => artist() !== null && !artist()!.banner;

  return (
    <Page
      behind={
        <div class="hero-behind">
          <Show when={artist()?.banner}>
            {(banner) => (
              <img
                alt=""
                class="hero-photo"
                crossorigin="anonymous"
                data-shown={shown() ? '' : undefined}
                draggable={false}
                onLoad={() => setShown(true)}
                src={banner()}
              />
            )}
          </Show>
        </div>
      }
      here={here()}
      id={id}
      onPlay={ready() ? () => play(null, false) : undefined}
      over={shown()}
      ready={artist() !== null}
      title={name()}
    >
      <Show
        fallback={
          <PageError command="refreshDetail" id={id} what="This artist" />
        }
        when={
          artist() || (view()?.status !== 'error' && session() !== 'offline')
        }
      >
        <header class="hero" data-plain={plain() ? '' : undefined}>
          <Show when={plain()}>
            <Art art={artist()?.art} class="hero-face" size={144} />
          </Show>
          <div class="hero-text">
            <h1>{name()}</h1>
            <p>{artist()?.audience ?? hint?.card.about}&#8203;</p>
            <div class="cover-actions" data-net>
              <PlayButton
                disabled={!ready()}
                here={here()}
                onPlay={() => play(null, false)}
              />
              <button
                class="button"
                disabled={!artist()?.songsId}
                onClick={() => play(null, true)}
                type="button"
              >
                <Icon name="shuffle" size={18} />
                Shuffle
              </button>
              <SaveButton card={card()} disabled={artist() === null} />
              <button
                aria-haspopup="menu"
                aria-label="Artist options"
                class="icon-button cover-more"
                disabled={!name()}
                onClick={(event) => cardMenu(event, card())}
                type="button"
              >
                <Icon name="more" size={20} />
              </button>
            </div>
          </div>
        </header>
        <Switch>
          <Match when={artist()}>
            {(found) => (
              <>
                <div
                  class="best"
                  data-alone={found().latest && ready() ? undefined : ''}
                >
                  <Show when={found().latest}>
                    {(card) => (
                      <section class="shelf latest">
                        <header>
                          <h2>Latest release</h2>
                        </header>
                        <Tile card={card()} labelled size={252} />
                      </section>
                    )}
                  </Show>
                  <Show when={ready()}>
                    <section class="shelf best-songs">
                      <header>
                        <h2>
                          <Show fallback="Top songs" when={found().songsId}>
                            {(songsId) => (
                              <button
                                onClick={() => show(songsId())}
                                type="button"
                              >
                                Top songs
                                <Icon name="forward" size={18} />
                                <span class="unseen">See all</span>
                              </button>
                            )}
                          </Show>
                        </h2>
                      </header>
                      <SongList
                        label="Top songs"
                        look="artist"
                        onPlay={(song) =>
                          play(song.id, queue().unshuffled !== null)
                        }
                        songs={found().songs.slice(0, 5)}
                      />
                    </section>
                  </Show>
                </div>
                <For each={found().shelves}>
                  {(shelf) => <Recommendations shelf={shelf} />}
                </For>
                <Show when={found().description}>
                  {(words) => (
                    <AboutArtist
                      artist={found()}
                      photo={
                        found().banner?.replace(/=w\d+/, '=w640') ??
                        artAddress(found().art, 320)
                      }
                      words={words()}
                    />
                  )}
                </Show>
              </>
            )}
          </Match>
          <Match when={true}>
            <RowBones look="artist" />
          </Match>
        </Switch>
      </Show>
    </Page>
  );
}
