/** One player for the engine, out of YouTube's and the one for files. Only one
 *  of the two is ever heard. */
import { isLocal } from '@/engine/local';

import type { Player } from '@/engine/types';

export type Source = 'youtube' | 'local';

export const sourceOf = (id: string): Source =>
  isLocal(id) ? 'local' : 'youtube';

export const combine = (
  youtube: Player,
  local: Player,
  /** The file to play in place of a song from YouTube, when there is one and
   *  YouTube can't be reached. */
  copyOf: (id: string) => string | null = () => null,
) => {
  const players: Record<Source, Player> = { youtube, local };
  let active: Source = 'youtube';

  /** Silences the one that stops being used. */
  const take = (source: Source): Player => {
    if (source !== active) {
      players[active].pause();
      void players[active].prepare(null).catch(() => undefined);
      active = source;
    }
    return players[source];
  };

  /** The file that stands in for a song, while one does. */
  let stand: { file: string; id: string } | null = null;
  /** Where a song is played from, and by what name there. */
  const from = (id: string): { source: Source; id: string } => {
    const file = isLocal(id) ? null : copyOf(id);
    return file ? { source: 'local', id: file } : { source: sourceOf(id), id };
  };
  const begin = (asked: string): { source: Source; id: string } => {
    const found = from(asked);
    stand = found.id === asked ? null : { file: found.id, id: asked };
    return found;
  };

  const player: Player = {
    play: (id, at) => {
      const found = begin(id);
      return take(found.source).play(found.id, at);
    },
    // The next song was never lined up if the other one has it.
    skip: (id) => {
      const found = begin(id);
      return found.source === active
        ? players[active].skip(found.id)
        : take(found.source).play(found.id);
    },
    prepare: (id) => {
      const found = id ? from(id) : null;
      return players[active].prepare(
        found && found.source === active ? found.id : null,
      );
    },
    resume: () => players[active].resume(),
    pause: () => players[active].pause(),
    speed: (rate) => players[active].speed(rate),
    seek: (seconds) => players[active].seek(seconds),
    volume: (percent) => {
      youtube.volume(percent);
      local.volume(percent);
    },
    loop: (on) => {
      youtube.loop(on);
      local.loop(on);
    },
  };
  return {
    player,
    active: (): Source => active,
    /** The engine's name for a song that a player reports. */
    asked: (id: string): string => (stand?.file === id ? stand.id : id),
  };
};
