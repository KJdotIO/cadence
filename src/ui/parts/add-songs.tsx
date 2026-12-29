import {
  createEffect,
  createMemo,
  createSignal,
  For,
  type JSX,
  Match,
  on,
  onCleanup,
  Show,
  Switch,
} from 'solid-js';

import { searchPlace } from '@/engine/places';

import { Art } from './art';
import { Bars } from './bars';
import { Icon, Swap } from './icons';
import { setLanding } from './song-row';

import { details, openDetail, place, player, send, views } from '../client';
import { calm, spring } from '../motion';

import type { Offers, Playlist, Song } from '@/engine/types';

const [adding, setAdding] = createSignal<string | null>(null);
/** Which of your playlists is being filled. Its page has to be open. */
export { adding, setAdding };

/** YouTube is asked at every pause in the typing. */
const PAUSE = 250;
/** With fewer offers than this, more are asked for. */
const FEW = 6;

/** Once a cover is over that of the playlist, it goes into it. */
const sink = (cover: HTMLElement, into: HTMLElement) => {
  const timing = { delay: 330, easing: 'ease-in-out' };
  into.animate([{ scale: 1 }, { scale: 1.025 }, { scale: 1 }], {
    ...timing,
    duration: 420,
  });
  return cover
    .animate(
      [
        { scale: 1, opacity: 1 },
        { scale: 0.8, opacity: 0 },
      ],
      {
        ...timing,
        duration: 360,
        fill: 'forwards',
      },
    )
    .finished.catch(() => undefined);
};

/** Moves a copy of a cover to where the song is now. */
const fly = async (from: HTMLImageElement, songId: string): Promise<void> => {
  const start = from.getBoundingClientRect();
  // The page draws the new row in a moment, unless it is far down the list.
  let home: HTMLElement | null = null;
  const late = performance.now() + 80;
  while (!home && performance.now() < late) {
    await new Promise(requestAnimationFrame);
    home = document.querySelector(
      `.page [data-song="${CSS.escape(songId)}"] .art`,
    );
  }
  const seen = (box: DOMRect | undefined) =>
    box && box.top > 0 && box.bottom < window.innerHeight - 100;
  // At the end of a long list nobody would see it land, so it goes in the cover.
  if (!seen(home?.getBoundingClientRect())) {
    home = document.querySelector('.page .cover-box');
  }
  const end = home?.getBoundingClientRect();
  if (!home || !end || !seen(end)) return;
  const row = home.classList.contains('art');
  const size = Math.min(end.width, start.width);
  const left = end.left + (end.width - size) / 2;
  const top = end.top + (end.height - size) / 2;
  const cover = new Image();
  cover.className = 'flying';
  cover.src = from.currentSrc;
  Object.assign(cover.style, {
    left: `${left}px`,
    top: `${top}px`,
    width: `${size}px`,
    height: `${size}px`,
  });
  document.body.append(cover);
  if (row) setLanding(songId);
  const away = `translate(${start.left - left}px, ${start.top - top}px) scale(${start.width / size})`;
  const flight = cover.animate([{ transform: away }, { transform: 'none' }], {
    duration: spring.room,
    easing: spring.curve,
    fill: 'forwards',
  });
  if (row) await flight.finished.catch(() => undefined);
  else await sink(cover, home);
  setLanding((now) => (now === songId ? null : now));
  cover.remove();
};

/** Finds songs beside a playlist, and puts them in it. */
export function AddSongs(): JSX.Element {
  const id = createMemo<string | null>((before) => adding() ?? before, null);
  const list = (): Playlist | null => views()[id() ?? '']?.playlist ?? null;
  const [typed, setTyped] = createSignal('');
  const [query, setQuery] = createSignal('');
  const [offers, setOffers] = createSignal<Offers | null>(null);
  let field!: HTMLInputElement;
  let results!: HTMLDivElement;
  let before: Element | null = null;

  const offer = async (to: string) => {
    const all = (await send('offers', to)) as Offers | undefined;
    if (adding() === to) setOffers(all ?? { from: 'liked', songs: [] });
  };
  createEffect(
    on(
      adding,
      (now) => {
        if (!now) {
          if (before instanceof HTMLElement && before.isConnected) {
            before.focus({ preventScroll: true });
          }
          return;
        }
        const from = document.activeElement;
        before = from?.matches(':focus-visible') ? from : null;
        setTyped('');
        setOffers(null);
        void offer(now);
        // It cannot take the keyboard before it is on screen.
        queueMicrotask(() => field.focus({ preventScroll: true }));
      },
      { defer: true },
    ),
  );
  // It belongs to its page.
  createEffect(() => {
    if (adding() && place() !== adding()) setAdding(null);
  });

  createEffect(
    on(typed, (words) => {
      const wanted = words.trim();
      if (!wanted) {
        setQuery('');
        return;
      }
      const timer = setTimeout(() => {
        setQuery(wanted);
        void openDetail(searchPlace(wanted, 'songs'));
      }, PAUSE);
      onCleanup(() => clearTimeout(timer));
    }),
  );
  const view = () => details()[searchPlace(query(), 'songs')];
  const found = (): Song[] | null => {
    const detail = view()?.detail;
    return detail?.kind === 'results' ? detail.songs : null;
  };
  /** What was found stays while more is typed, so that nothing blinks. */
  const shown = createMemo<Song[] | null>((old) => {
    if (!query()) return offers()?.songs ?? null;
    return found() ?? (view()?.status === 'error' ? [] : old);
  }, null);
  createEffect(on(query, () => results?.scrollTo({ top: 0 }), { defer: true }));

  const has = (song: Song) =>
    list()?.rows.some((row) => row.id === song.id) ?? false;

  const more = async (to: string) => {
    const all = (await send('offers', to)) as Offers | undefined;
    const now = offers();
    if (adding() !== to || !now || !all) return;
    const have = new Set(now.songs.map((song) => song.id));
    const fresh = all.songs.filter((song) => !have.has(song.id));
    setOffers({ ...now, songs: [...now.songs, ...fresh] });
  };

  /** It stays, with a tick, so that another press takes it out again. */
  const press = (song: Song, line: HTMLElement) => {
    const to = adding();
    if (!to) return;
    const row = list()?.rows.find((one) => one.id === song.id);
    if (row) {
      void send('removeFrom', to, row.key, true);
      return;
    }
    const cover = line.querySelector('img');
    void send('addTo', to, { ...song }, true);
    if (cover && !calm()) void fly(cover, song.id);
    const left = offers()?.songs.filter((one) => one !== song && !has(one));
    if (!query() && left && left.length < FEW) void more(to);
  };

  const keys = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      if (typed()) setTyped('');
      else setAdding(null);
      return;
    }
    const by = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (!by) return;
    const all = [field, ...results.querySelectorAll<HTMLElement>('.find-add')];
    const line = document.activeElement?.closest('.find');
    const at = line
      ? all.findIndex((one) => line.contains(one))
      : all.indexOf(document.activeElement as HTMLElement);
    if (at < 0) return;
    event.preventDefault();
    all[at + by]?.focus();
  };

  return (
    <aside
      aria-label="Add songs"
      class="finder"
      data-open={adding() ? '' : undefined}
      inert={!adding()}
      onKeyDown={keys}
    >
      <div class="finder-top">
        <label class="finder-field">
          <Icon name="search" size={16} />
          <input
            aria-label="Find songs"
            onInput={(event) => setTyped(event.currentTarget.value)}
            placeholder="Find songs"
            ref={field}
            spellcheck={false}
            type="text"
            value={typed()}
          />
        </label>
        <button
          aria-label="Close"
          class="icon-button"
          onClick={() => setAdding(null)}
          title="Close"
          type="button"
        >
          <Icon name="close" size={18} />
        </button>
      </div>
      <div class="finder-list scroll" ref={results}>
        <Switch>
          <Match when={!shown()}>
            <div aria-label="Loading" class="bones" role="status">
              <For each={[120, 90, 150, 110, 140, 80, 130]}>
                {(width) => (
                  <div class="find">
                    <span
                      class="art"
                      style={{ width: '48px', height: '48px' }}
                    />
                    <span
                      class="bone"
                      style={{ width: `${width}px`, height: '12px' }}
                    />
                  </div>
                )}
              </For>
            </div>
          </Match>
          <Match when={shown()?.length === 0}>
            <div class="message" role="status">
              <strong>
                {!query()
                  ? 'Search for songs to add'
                  : view()?.status === 'error'
                    ? 'Search didn’t work'
                    : `No songs for “${query()}”`}
              </strong>
            </div>
          </Match>
          <Match when={true}>
            <Show when={!query()}>
              <h2 class="finder-title">
                {offers()?.from === 'playlist' ? (
                  <>
                    <span>Based on</span>
                    <span class="clip">{list()?.title}</span>
                  </>
                ) : (
                  <span>From Liked Music</span>
                )}
              </h2>
            </Show>
            <For each={shown()}>
              {(song) => {
                let line!: HTMLDivElement;
                const current = () => player().song?.id === song.id;
                return (
                  <div
                    class="find"
                    data-on={current() ? '' : undefined}
                    ref={line}
                  >
                    <button
                      aria-label={`Play ${song.title}, ${song.artists.join(', ')}`}
                      class="find-play"
                      onClick={() =>
                        void (current()
                          ? send('toggle')
                          : send('hear', { ...song }))
                      }
                      type="button"
                    >
                      <span class="find-art">
                        <Art art={song.art} lazy size={48} />
                        <span class="row-mark">
                          <Show
                            fallback={<Icon name="play" size={20} />}
                            when={current()}
                          >
                            <Bars moving={player().status === 'playing'} />
                          </Show>
                        </span>
                      </span>
                      <span class="find-words">
                        <span class="clip">{song.title}</span>
                        <span class="clip">{song.artists.join(', ')}</span>
                      </span>
                    </button>
                    <button
                      aria-label={`Add ${song.title}, ${song.artists.join(', ')}`}
                      aria-pressed={has(song)}
                      class="icon-button find-add"
                      onClick={() => press(song, line)}
                      title={
                        has(song) ? 'Remove from playlist' : 'Add to playlist'
                      }
                      type="button"
                    >
                      <Swap
                        first="plus"
                        second="check"
                        showSecond={has(song)}
                        size={20}
                      />
                    </button>
                  </div>
                );
              }}
            </For>
          </Match>
        </Switch>
      </div>
    </aside>
  );
}
