import { createSignal, type JSX, Show } from 'solid-js';

import { Icon } from './icons';

import { nudge, setNudge } from '../client';

const STEP = 500;

/** Moves the lines of this song alone, for when its timing is wrong. */
export function Nudge(): JSX.Element {
  const [open, setOpen] = createSignal(false);
  const value = () =>
    nudge() === 0
      ? 'As it is'
      : `${Math.abs(nudge()) / 1000} s ${nudge() < 0 ? 'earlier' : 'later'}`;
  return (
    <div class="lyrics-nudge" data-open={open() ? '' : undefined}>
      <Show
        fallback={
          <button
            aria-label="Adjust timing"
            class="icon-button"
            onClick={() => setOpen(true)}
            title="Out of time?"
            type="button"
          >
            <Icon name="timing" size={16} />
          </button>
        }
        when={open()}
      >
        <button
          class="button"
          onClick={() => setNudge(nudge() - STEP)}
          type="button"
        >
          Earlier
        </button>
        <output aria-live="polite">{value()}</output>
        <button
          class="button"
          onClick={() => setNudge(nudge() + STEP)}
          type="button"
        >
          Later
        </button>
        <button
          aria-label="Done"
          class="icon-button"
          onClick={() => setOpen(false)}
          type="button"
        >
          <Icon name="check" size={16} />
        </button>
      </Show>
    </div>
  );
}
