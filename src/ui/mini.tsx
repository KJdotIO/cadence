import { type JSX, Show } from 'solid-js';

import { known, player, send } from './client';
import { artAddress } from './parts/art';
import { Controls, LikeButton } from './parts/controls';
import { Icon } from './parts/icons';
import { createCover } from './parts/now-playing';
import { SeekBar } from './parts/seek-bar';
import { names } from './words';

/** The player that opens from the menu bar. */
export function Mini(): JSX.Element {
  const cover = createCover();
  return (
    <Show when={known()}>
      <section
        aria-label="Player"
        class="mini"
        style={{
          '--fill': cover().palette.fill ?? 'rgb(255 255 255 / 0.92)',
          '--a': cover().palette.wash[0],
          '--c': cover().palette.wash[2],
        }}
      >
        <button
          aria-label="Open Cadence"
          class="mini-art"
          onClick={() => void send('showWindow', player().song ? 'art' : null)}
          title="Open Cadence"
          type="button"
        >
          <Show
            fallback={<Icon name="note" size={72} />}
            when={artAddress(player().song?.art, 300)}
          >
            {(address) => (
              <img alt="" crossorigin="anonymous" src={address()} />
            )}
          </Show>
        </button>
        <div class="mini-names">
          <div>
            <p class="clip">{player().song?.title ?? 'Nothing playing'}</p>
            <p class="clip">
              {player().error ??
                (player().song
                  ? names(player().song!.artists)
                  : 'Pick something in Cadence')}
            </p>
          </div>
          <LikeButton />
        </div>
        <SeekBar class="seek-mini" />
        <Controls size="bar" />
      </section>
    </Show>
  );
}
