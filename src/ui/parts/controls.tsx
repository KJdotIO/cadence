import { type JSX, Show } from 'solid-js';

import { isLocal } from '@/engine/local';
import { podcastSpeeds, type Repeat } from '@/engine/types';

import { Icon, Swap } from './icons';
import { Slider } from './slider';

import { isLiked, player, position, queue, seek, send } from '../client';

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

function Skip(props: { seconds: -15 | 30; size: number }): JSX.Element {
  const back = () => props.seconds < 0;
  const label = () => (back() ? 'Back 15 seconds' : 'Forward 30 seconds');
  return (
    <button
      aria-label={label()}
      class="icon-button"
      disabled={!player().duration || player().status === 'loading'}
      onClick={() => seek(position() + props.seconds)}
      title={label()}
      type="button"
    >
      <svg
        aria-hidden="true"
        height={props.size}
        viewBox="0 0 28 28"
        width={props.size}
      >
        <path
          d="M10 2 6 6l4 4M6 6a10.7 10.7 0 1 1-2.3 12"
          fill="none"
          stroke="currentColor"
          stroke-linecap="round"
          stroke-linejoin="round"
          stroke-width="1.8"
          transform={back() ? undefined : 'translate(28 0) scale(-1 1)'}
        />
        <text
          fill="currentColor"
          font-size="10"
          font-weight="650"
          text-anchor="middle"
          x="14"
          y="18"
        >
          {Math.abs(props.seconds)}
        </text>
      </svg>
    </button>
  );
}

function Speed(): JSX.Element {
  const speed = () => player().speed ?? 1;
  const next = () =>
    podcastSpeeds[(podcastSpeeds.indexOf(speed()) + 1) % podcastSpeeds.length];
  return (
    <button
      aria-label={`Playback speed, ${speed()}×`}
      class="icon-button podcast-speed"
      onClick={() => void send('setPodcastSpeed', next())}
      title="Playback speed"
      type="button"
    >
      {speed()}×
    </button>
  );
}

export function Controls(props: { size: 'bar' | 'room' }): JSX.Element {
  const room = () => props.size === 'room';
  const episode = () => player().song?.kind === 'episode';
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
        <Show
          fallback={
            <>
              <Speed />
              <Skip seconds={-15} size={room() ? 30 : 24} />
            </>
          }
          when={!episode()}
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
        </Show>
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
        <Show
          fallback={<Skip seconds={30} size={room() ? 30 : 24} />}
          when={!episode()}
        >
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
        </Show>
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
