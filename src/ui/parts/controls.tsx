import { type JSX, Show } from 'solid-js';

import { isLocal } from '@/engine/local';

import { Icon, Swap } from './icons';
import { Slider } from './slider';

import { isLiked, player, queue, send } from '../client';

import type { Repeat } from '@/engine/types';

const canPlay = () => player().song !== null;
/** A press shows its result at once, before the sound has started. */
export const showsPause = () =>
  player().status === 'playing' || player().status === 'loading';

const nextRepeat: Record<Repeat, Repeat> = {
  off: 'all',
  all: 'one',
  one: 'off',
};
const repeatNames: Record<Repeat, string> = {
  off: 'Repeat is off',
  all: 'Repeating the queue',
  one: 'Repeating this song',
};

export function Controls(props: { size: 'bar' | 'room' }): JSX.Element {
  const room = () => props.size === 'room';
  return (
    <div class="controls" data-size={props.size}>
      <Show
        fallback={
          <>
            <button
              class="button"
              onClick={() => void send('toggle')}
              type="button"
            >
              Retry
            </button>
            <button
              class="button"
              data-plain
              onClick={() => void send('next')}
              type="button"
            >
              Skip
            </button>
          </>
        }
        when={player().status !== 'error'}
      >
        <button
          aria-label="Shuffle"
          aria-pressed={queue().unshuffled !== null}
          class="icon-button"
          disabled={!canPlay()}
          onClick={() => void send('setShuffle', queue().unshuffled === null)}
          title="Shuffle"
          type="button"
        >
          <Icon name="shuffle" size={room() ? 20 : 18} />
        </button>
        <button
          aria-label="Previous song"
          class="icon-button"
          disabled={!canPlay()}
          onClick={() => void send('previous')}
          title="Previous"
          type="button"
        >
          <Icon name="previous" size={room() ? 28 : 22} />
        </button>
        <button
          aria-label={showsPause() ? 'Pause' : 'Play'}
          class="icon-button controls-play"
          data-waiting={player().status === 'loading' ? '' : undefined}
          disabled={!canPlay()}
          onClick={() => void send('toggle')}
          type="button"
        >
          <Swap
            first="play"
            second="pause"
            showSecond={showsPause()}
            size={room() ? 40 : 30}
          />
        </button>
        <button
          aria-label="Next song"
          class="icon-button"
          disabled={!canPlay()}
          onClick={() => void send('next')}
          title="Next"
          type="button"
        >
          <Icon name="next" size={room() ? 28 : 22} />
        </button>
        <button
          aria-label={repeatNames[queue().repeat]}
          class="icon-button"
          data-on={queue().repeat === 'off' ? undefined : ''}
          disabled={!canPlay()}
          onClick={() => void send('setRepeat', nextRepeat[queue().repeat])}
          title={repeatNames[queue().repeat]}
          type="button"
        >
          <Icon
            name={queue().repeat === 'one' ? 'repeatOne' : 'repeat'}
            size={room() ? 20 : 18}
          />
        </button>
      </Show>
    </div>
  );
}

export function LikeButton(props: { size?: number }): JSX.Element {
  const liked = () => {
    const { song } = player();
    return song !== null && isLiked(song);
  };
  return (
    // A file has no heart: YouTube knows nothing of it.
    <Show when={!isLocal(player().song?.id ?? '') && player().song}>
      {(song) => (
        <button
          aria-label="Like"
          aria-pressed={liked()}
          class="icon-button like"
          data-net
          onClick={() => void send('like', song().id, !liked())}
          title={liked() ? 'Remove like' : 'Like'}
          type="button"
        >
          <Swap
            first="heart"
            second="heartFull"
            showSecond={liked()}
            size={props.size ?? 18}
          />
        </button>
      )}
    </Show>
  );
}

export function Volume(): JSX.Element {
  const level = () => (player().muted ? 0 : player().volume);
  return (
    <div class="volume">
      <button
        aria-label="Mute"
        aria-pressed={player().muted}
        class="icon-button volume-mute"
        onClick={() => void send('setMuted', !player().muted)}
        title={player().muted ? 'Unmute' : 'Mute'}
        type="button"
      >
        <Icon name={level() === 0 ? 'muted' : 'volume'} size={18} />
      </button>
      <Slider
        label="Volume"
        onChange={(value) => void send('setVolume', value)}
        value={level()}
      />
    </div>
  );
}
