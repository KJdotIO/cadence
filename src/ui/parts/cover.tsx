import {
  createEffect,
  createMemo,
  createSignal,
  For,
  type JSX,
  Match,
  on,
  Switch,
} from 'solid-js';

import { likedPlace } from '@/engine/places';

import { Art, bestArt } from './art';

import type { Playlist, Row } from '@/engine/types';

/** The picture of its first song, or a sharper one if there is one. */
function FirstArt(props: {
  song: Row | undefined;
  playlist: string;
  size: number;
}): JSX.Element {
  const [better, setBetter] = createSignal<string>();
  const sharp = createMemo(() => props.song?.sharp);
  createEffect(
    on(sharp, async (address) => {
      setBetter();
      if (!address) return;
      const found = await bestArt({ sharp: address }, props.size);
      if (address === sharp()) setBetter(found);
    }),
  );
  return (
    <Art
      art={better() ?? props.song?.art}
      class="cover-art"
      playlist={props.playlist}
      size={props.size}
    />
  );
}

/** The picture of a playlist, or one made from its first songs. */
export function Cover(props: {
  playlist: Playlist;
  size: number;
}): JSX.Element {
  const four = () => {
    const found = new Set<string>();
    for (const { art } of props.playlist.rows) {
      if (art) found.add(art);
      if (found.size === 4) return [...found];
    }
    return null;
  };
  return (
    <Switch
      fallback={
        <FirstArt
          playlist={props.playlist.id}
          size={props.size}
          song={props.playlist.rows[0]}
        />
      }
    >
      <Match when={props.playlist.id === likedPlace}>
        <Art class="cover-art" playlist={likedPlace} size={props.size} />
      </Match>
      <Match when={props.playlist.art}>
        {(art) => (
          <Art
            art={art()}
            class="cover-art"
            playlist={props.playlist.id}
            size={props.size}
          />
        )}
      </Match>
      <Match when={four()}>
        {(all) => (
          <span
            class="art cover-art art-four"
            style={{ width: `${props.size}px`, height: `${props.size}px` }}
          >
            <For each={all()}>
              {(art) => <Art art={art} size={props.size / 2} />}
            </For>
          </span>
        )}
      </Match>
    </Switch>
  );
}
