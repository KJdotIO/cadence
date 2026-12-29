import { showsPause } from './controls';
import { Swap } from './icons';

import { player, queue, send } from '../client';

import type { JSX } from 'solid-js';

/** Whether what plays was started from this list. */
export const playsFrom = (id: string | undefined): boolean =>
  id !== undefined && queue().source?.id === id && player().song !== null;

/**
 * Plays what a page is about. Once that plays, the button pauses it and plays
 * it on, and does not start again from the first song.
 */
export function PlayButton(props: {
  /** This is what plays, or what is paused. */
  here: boolean;
  onPlay: () => void;
  disabled?: boolean;
  /** Only an icon, for the bar at the top. This is the name of the page. */
  small?: string;
}): JSX.Element {
  const pauses = () => props.here && showsPause();
  const word = () => (pauses() ? 'Pause' : 'Play');
  const small = () => props.small !== undefined;
  return (
    <button
      aria-label={small() ? `${word()} ${props.small}` : undefined}
      class={small() ? 'icon-button' : 'button button-play'}
      data-main={small() ? undefined : ''}
      disabled={props.disabled}
      onClick={() => (props.here ? void send('toggle') : props.onPlay())}
      type="button"
    >
      <Swap
        first="play"
        second="pause"
        showSecond={pauses()}
        size={small() ? 20 : 18}
      />
      {!small() && word()}
    </button>
  );
}
