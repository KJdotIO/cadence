import { For, type JSX } from 'solid-js';

import { Icon } from './icons';

import { dismiss, isSaved, send } from '../client';

import type { Card } from '@/engine/types';

/** Saves an album or a playlist, or follows an artist. */
export function SaveButton(props: {
  card: Card;
  disabled?: boolean;
}): JSX.Element {
  const words = () =>
    props.card.kind === 'artist' ? ['Follow', 'Following'] : ['Save', 'Saved'];
  const on = () => isSaved(props.card.id);
  return (
    <button
      // The word that is shown comes first, for somebody who says it.
      aria-label={`${words()[on() ? 1 : 0]} ${props.card.title}`}
      class="button save"
      disabled={props.disabled}
      onClick={() => {
        // It may still offer to undo what this does.
        dismiss();
        void send('save', { ...props.card }, !on());
      }}
      type="button"
    >
      {/* Both icon+word states share one grid cell so the button keeps its
          width and the shorter label centres together with its icon. */}
      <For each={words()}>
        {(word, i) => {
          const active = () => on() === (i() === 1);
          return (
            <span
              aria-hidden={active() ? undefined : 'true'}
              class="save-state"
              data-off={active() ? undefined : ''}
            >
              <Icon name={i() === 0 ? 'plus' : 'check'} size={18} />
              {word}
            </span>
          );
        }}
      </For>
    </button>
  );
}
