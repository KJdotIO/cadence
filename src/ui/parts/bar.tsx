import { createResource, type JSX, Show } from 'solid-js';

import { Art } from './art';
import { Controls, LikeButton, Volume } from './controls';
import { Icon } from './icons';
import { songMenu } from './menus';
import { Names } from './names';
import { SeekBar } from './seek-bar';
import { playCard } from './shelf';
import { Slide } from './slide';

import { type Panel, player, send, session } from '../client';

import type { Card } from '@/engine/types';

/** The player along the bottom. All of its left side opens Now Playing, which
 *  begins at the artwork. */
export function Bar(props: {
  away: boolean;
  artRef: (element: HTMLElement) => void;
  onOpen: (panel?: Panel) => void;
}): JSX.Element {
  // Asked again whenever the player has nothing left to play.
  const [played] = createResource(
    () => player().song === null && session() !== 'signed-out' && session(),
    async () => (await send('played')) as Card[] | undefined,
  );
  /** Something to go on with, in place of an empty player. */
  const last = () =>
    player().song || session() === 'signed-out' ? undefined : played()?.[0];
  return (
    <section
      aria-label="Player"
      class="bar"
      data-away={props.away ? '' : undefined}
      inert={props.away}
    >
      <div
        class="bar-song"
        onContextMenu={(event) => {
          const { song } = player();
          if (song) songMenu(event, song);
        }}
      >
        <button
          aria-label="Open Now Playing"
          class="bar-art"
          disabled={!player().song}
          onClick={() => props.onOpen()}
          ref={props.artRef}
          title="Now Playing"
          type="button"
        >
          <Art
            art={player().song?.art ?? last()?.art}
            eager
            playlist={
              player().song
                ? undefined
                : last()?.kind === 'playlist'
                  ? last()?.id
                  : undefined
            }
            size={48}
          />
        </button>
        <Show
          fallback={
            <Show
              fallback={
                <p class="bar-nothing">
                  {session() === 'signed-out'
                    ? 'Not signed in'
                    : 'Nothing playing'}
                </p>
              }
              when={last()}
            >
              {(card) => (
                <button
                  class="bar-last"
                  onClick={() => playCard(card())}
                  type="button"
                >
                  <span class="clip">{card().title}</span>
                  <span class="clip">Play again</span>
                </button>
              )}
            </Show>
          }
          when={player().song}
        >
          {(song) => (
            <>
              <div class="bar-names">
                <Slide words={song().title} />
                <Show
                  fallback={
                    <span class="bar-error clip" role="alert">
                      {player().error}
                    </span>
                  }
                  when={player().status !== 'error'}
                >
                  <span class="clip">
                    <Names of={song()} />
                  </span>
                </Show>
              </div>
              <Show
                fallback={
                  <button
                    class="button bar-retry"
                    data-plain
                    onClick={() => void send('toggle')}
                    type="button"
                  >
                    Try again
                  </button>
                }
                when={player().status !== 'error'}
              >
                <LikeButton />
              </Show>
            </>
          )}
        </Show>
      </div>
      <div class="bar-middle">
        <Controls size="bar" />
        <SeekBar />
      </div>
      <div class="bar-side">
        <button
          aria-label="Lyrics"
          class="icon-button"
          disabled={!player().song}
          onClick={() => props.onOpen('lyrics')}
          title="Lyrics"
          type="button"
        >
          <Icon name="lyrics" size={18} />
        </button>
        <button
          aria-label="Queue"
          class="icon-button"
          disabled={!player().song}
          onClick={() => props.onOpen('queue')}
          title="Queue"
          type="button"
        >
          <Icon name="queue" size={18} />
        </button>
        <Volume />
      </div>
    </section>
  );
}
