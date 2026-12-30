/** One player for the engine, out of YouTube's and the one for files. Only one
 *  of the two is ever heard. */
import { isLocal } from '@/engine/local';

import type { Player } from '@/engine/types';

export type Source = 'youtube' | 'local';

export const sourceOf = (id: string): Source =>
  isLocal(id) ? 'local' : 'youtube';

export const combine = (youtube: Player, local: Player) => {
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

  const player: Player = {
    play: (id, at) => take(sourceOf(id)).play(id, at),
    // The next song was never lined up if the other one has it.
    skip: (id) =>
      sourceOf(id) === active
        ? players[active].skip(id)
        : take(sourceOf(id)).play(id),
    prepare: (id) =>
      players[active].prepare(id && sourceOf(id) === active ? id : null),
    resume: () => players[active].resume(),
    pause: () => players[active].pause(),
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
  return { player, active: (): Source => active };
};
