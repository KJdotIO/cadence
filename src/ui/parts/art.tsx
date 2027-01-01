import {
  createEffect,
  createSignal,
  type JSX,
  on,
  onCleanup,
  Show,
} from 'solid-js';

import { likedPlace } from '@/engine/places';

import { Icon } from './icons';

import { back } from '../client';
import { coverFor } from '../covers';

/** Few sizes, so that the same picture is not fetched in ten. */
const SIZES = [120, 240, 544, 1200];

export const artAddress = (
  art: string | undefined,
  pixels: number,
): string | undefined => {
  const wanted = pixels * Math.min(2, window.devicePixelRatio);
  const size = SIZES.find((one) => one >= wanted) ?? SIZES.at(-1)!;
  return art?.replaceAll('{size}', String(size));
};

/** Videos often have a sharper picture than the one that comes with them. */
type Pictures = { art?: string; sharp?: string };

/**
 * The best picture there is, once it is ready to be shown. For a picture it
 * does not have, YouTube sends a tiny grey one instead of an error.
 */
export const bestArt = async (
  of: Pictures | null | undefined,
  pixels: number,
): Promise<string | undefined> => {
  for (const address of [of?.sharp, artAddress(of?.art, pixels)]) {
    if (!address) continue;
    const picture = new Image();
    picture.crossOrigin = 'anonymous';
    picture.src = address;
    const ready = await picture.decode().then(
      () => picture.naturalWidth > 120,
      () => false,
    );
    if (ready) return address;
  }
  return undefined;
};

export function Art(props: {
  art?: string;
  /** Of which playlist. Without a picture it gets one of ours, and Liked Music
   *  gets the heart everywhere. */
  playlist?: string;
  size: number;
  /** As wide as its place. `size` is then only a guess, for the picture. */
  fluid?: boolean;
  /** A small copy that is here already, until the picture is. */
  under?: string;
  class?: string;
  eager?: boolean;
  lazy?: boolean;
}): JSX.Element {
  const address = () => artAddress(props.art, props.size);
  const liked = () => props.playlist === likedPlace;
  const [broken, setBroken] = createSignal(false);
  const picture = () => {
    if (liked()) return undefined;
    const found = broken() ? undefined : address();
    return found ?? (props.playlist && coverFor(props.playlist));
  };
  // A picture server can refuse for a moment, and the network can drop. It is
  // asked twice more, and the last time as a plain picture, which some allow
  // when they refuse to share one.
  const [tries, setTries] = createSignal(0);
  let again: ReturnType<typeof setTimeout> | undefined;
  const retry = () => {
    clearTimeout(again);
    setBroken(false);
  };
  const failed = () => {
    setBroken(true);
    if (tries() >= 2) return;
    clearTimeout(again);
    again = setTimeout(
      () => {
        setTries(tries() + 1);
        retry();
      },
      2000 * 4 ** tries(),
    );
  };
  onCleanup(() => clearTimeout(again));
  createEffect(
    on(address, () => {
      setTries(0);
      retry();
    }),
  );
  createEffect(
    on(back, (now) => {
      if (now && broken()) retry();
    }),
  );

  return (
    <span
      class={`art ${liked() ? 'art-liked' : ''} ${props.class ?? ''}`}
      style={{
        ...(props.fluid
          ? { width: '100%', 'aspect-ratio': '1' }
          : { width: `${props.size}px`, height: `${props.size}px` }),
        ...(props.under && {
          'background-image': `url("${props.under}")`,
          'background-size': 'cover',
          'background-position': 'center',
        }),
      }}
    >
      <Show
        fallback={<Icon name={liked() ? 'heartFull' : 'note'} />}
        when={picture()}
      >
        {(source) => (
          <img
            alt=""
            // YouTube refuses to share the covers of its users' playlists, but
            // it does let anybody show them.
            crossorigin={
              source().includes('/pl_c/') || tries() > 1
                ? undefined
                : 'anonymous'
            }
            decoding={props.eager ? 'sync' : 'async'}
            draggable={false}
            loading={props.lazy ? 'lazy' : undefined}
            onError={failed}
            onLoad={(event) => delete event.currentTarget.dataset.waiting}
            ref={(image) => {
              // Pictures already in memory show at once, without a fade.
              queueMicrotask(() => {
                if (!image.complete) image.dataset.waiting = '';
              });
            }}
            src={source()}
          />
        )}
      </Show>
    </span>
  );
}
