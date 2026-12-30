import { type JSX, Show } from 'solid-js';

import { Art } from './art';
import { Bars } from './bars';
import { Icon } from './icons';
import { songMenu } from './menus';

import { episodes, player, send } from '../client';
import { time } from '../words';

import type { Row } from '@/engine/types';

/** An episode as a picture to choose by: how long it is, and how far you are. */
export function EpisodeCard(props: { song: Row }): JSX.Element {
  const song = () => props.song;
  const current = () => player().song?.id === song().id;
  const reached = () =>
    episodes().find((one) => one.song.id === song().id)?.position ?? 0;
  const length = () => {
    const { duration } = song();
    if (!duration) return '';
    return reached() > 0
      ? `${time(Math.max(0, duration - reached()))} left`
      : time(duration);
  };
  return (
    <div
      class="episode"
      data-menu-of
      data-playing={current() ? '' : undefined}
      onContextMenu={(event) => songMenu(event, song())}
    >
      <button
        class="episode-open"
        onClick={() =>
          void (current() ? send('toggle') : send('playSong', song()))
        }
        type="button"
      >
        <span class="episode-frame">
          <Art art={song().art} fluid lazy size={320} />
          <span class="episode-mark">
            <Show
              fallback={<Icon name="play" size={18} />}
              when={current() && player().status === 'playing'}
            >
              <Bars moving />
            </Show>
          </span>
          <Show when={length()}>
            <span class="episode-length">{length()}</span>
          </Show>
          <Show when={reached() > 0 && song().duration}>
            <span
              class="episode-reached"
              style={{
                width: `${Math.min(100, (reached() / song().duration) * 100)}%`,
              }}
            />
          </Show>
        </span>
        <span class="episode-title">{song().title}</span>
        <span class="episode-meta clip">
          {[...song().artists, song().when].filter(Boolean).join(' · ')}
        </span>
      </button>
      <button
        aria-haspopup="menu"
        aria-label={`More for ${song().title}`}
        class="icon-button row-more"
        onClick={(event) => songMenu(event, song())}
        type="button"
      >
        <Icon name="moreTall" size={18} />
      </button>
    </div>
  );
}
