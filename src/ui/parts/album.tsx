import {
  createEffect,
  For,
  type JSX,
  Match,
  onMount,
  Show,
  Switch,
  untrack,
} from 'solid-js';

import { Art, artAddress } from './art';
import { KeepAll } from './downloads';
import { Icon } from './icons';
import { cardMenu } from './menus';
import { Names } from './names';
import { About, Page, PageError } from './page';
import { PlayButton, playsFrom } from './play-button';
import { SaveButton } from './save-button';
import { Recommendations } from './shelf';
import { RowBones, SongList } from './song-row';

import {
  details,
  openDetail,
  openPlaylist,
  queue,
  send,
  session,
  takeHint,
  views,
} from '../client';
import { calm, createFlight, spring } from '../motion';
import { names } from '../words';

import type { Artist, Card, Shelf } from '@/engine/types';

/** Made anew for every album, so `id` never changes. */
export function AlbumPage(props: { id: string }): JSX.Element {
  let cover: HTMLDivElement | undefined;
  const id = untrack(() => props.id);
  const hint = takeHint(id);
  const view = () => views()[id];
  const album = () => view()?.playlist ?? null;
  const title = () => album()?.title ?? hint?.card.title;
  const art = () => album()?.art ?? hint?.card.art;
  void openPlaylist(id);

  // The page of the artist has the rest of their albums.
  const artistId = () => album()?.album?.artistIds[0];
  createEffect(() => {
    const maker = artistId();
    if (maker) void openDetail(maker);
  });
  const others = (): Shelf | null => {
    const detail = details()[artistId() ?? '']?.detail as Artist | undefined;
    const shelf = detail?.shelves.find(({ large }) => large);
    const cards = shelf?.cards.filter((card) => card.id !== id) ?? [];
    return detail && shelf && cards.length > 0
      ? { title: `More by ${detail.title}`, cards, more: shelf.more }
      : null;
  };

  // The cover comes along from the shelf it was on.
  onMount(() => {
    if (!hint?.from || !cover || calm()) return;
    void createFlight({ here: 12, there: 8 }).fly(
      cover,
      hint.from,
      'here',
      spring.snap,
    );
  });

  const card = (): Card => {
    const { album: by, about, art: cover, playlistId } = album() ?? {};
    const year = about?.match(/\b\d{4}\b/)?.[0];
    const line = [by && names(by.artists), year].filter(Boolean).join(' · ');
    return {
      ...hint?.card,
      kind: 'album',
      id,
      title: title() ?? '',
      ...(line && { about: line }),
      ...(cover && { art: cover }),
      ...(playlistId && { playlistId }),
    };
  };
  const play = (key: string | null, shuffle: boolean) =>
    void send('playList', id, key, shuffle);
  const ready = () => (album()?.rows.length ?? 0) > 0;

  return (
    <Page
      here={playsFrom(id)}
      id={id}
      onPlay={() => play(null, false)}
      ready={album() !== null}
      title={title()}
    >
      <Show
        fallback={
          <PageError command="refreshPlaylist" id={id} what="This album" />
        }
        when={
          album() || (view()?.status !== 'error' && session() !== 'offline')
        }
      >
        <div class="cover">
          <div class="cover-box" data-cover ref={cover}>
            <Art
              art={art()}
              class="cover-art"
              eager
              size={264}
              under={hint ? artAddress(hint.card.art, 190) : undefined}
            />
          </div>
          <div class="cover-text">
            <p class="cover-kind clip">
              {[album()?.about ?? hint?.card.label, album()?.size]
                .filter(Boolean)
                .join(' · ')}
              &#8203;
            </p>
            <h1>{title()}&#8203;</h1>
            <p class="cover-by clip">
              <Show when={album()?.album}>
                {(credit) => <Names of={credit()} />}
              </Show>
              &#8203;
            </p>
            <div class="cover-actions" data-net-actions>
              <PlayButton
                disabled={!ready()}
                here={playsFrom(id)}
                onPlay={() => play(null, false)}
              />
              <button
                class="button"
                disabled={!ready()}
                onClick={() => play(null, true)}
                type="button"
              >
                <Icon name="shuffle" size={18} />
                Shuffle
              </button>
              <SaveButton card={card()} disabled={album() === null} />
              <KeepAll id={card().id} rows={album()?.rows ?? []} />
              <button
                aria-haspopup="menu"
                aria-label={`More for ${title()}`}
                class="icon-button cover-more"
                onClick={(event) => cardMenu(event, card())}
                type="button"
              >
                <Icon name="more" size={20} />
              </button>
            </div>
          </div>
        </div>
      </Show>
      <Switch>
        <Match when={album()}>
          {(found) => (
            <>
              <SongList
                label={found().title}
                look="album"
                onPlay={(song) => play(song.key, queue().unshuffled !== null)}
                songs={found().rows}
              />
              <Show when={others()}>
                {(shelf) => <Recommendations shelf={shelf()} />}
              </Show>
              <For each={found().shelves}>
                {(shelf) => <Recommendations shelf={shelf} />}
              </For>
              <Show when={found().description}>
                {(words) => <About title="About this album" words={words()} />}
              </Show>
            </>
          )}
        </Match>
        <Match when={view()?.status !== 'error' && session() !== 'offline'}>
          <RowBones look="album" />
        </Match>
      </Switch>
    </Page>
  );
}
