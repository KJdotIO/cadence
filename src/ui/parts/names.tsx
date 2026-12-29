import { For, type JSX, Show } from 'solid-js';

import { show } from '../client';

import type { Song } from '@/engine/types';

/** A name that opens a page. Inside a row it does not also press the row. */
export function Link(props: {
  to: string;
  /** Rows have the keyboard to themselves. Their menu has the same pages. */
  quiet?: boolean;
  onGo?: () => void;
  children: JSX.Element;
}): JSX.Element {
  const go = (event: Event) => {
    event.stopPropagation();
    props.onGo?.();
    show(props.to);
  };
  return (
    <a
      class="link"
      onClick={go}
      onKeyDown={(event) => event.key === 'Enter' && go(event)}
      role="link"
      tabindex={props.quiet ? undefined : 0}
    >
      {props.children}
    </a>
  );
}

/** The artists of a song or an album, each with a way to their page. */
export function Names(props: {
  of: Pick<Song, 'artists' | 'artistIds'>;
  quiet?: boolean;
  onGo?: () => void;
}): JSX.Element {
  return (
    <For each={props.of.artists}>
      {(name, i) => (
        <>
          {i() > 0 && ', '}
          <Show fallback={name} when={props.of.artistIds?.[i()]}>
            {(id) => (
              <Link onGo={props.onGo} quiet={props.quiet} to={id()}>
                {name}
              </Link>
            )}
          </Show>
        </>
      )}
    </For>
  );
}
