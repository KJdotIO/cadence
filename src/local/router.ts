/** Plays a file in place of a song from YouTube when that is wanted, under the
 *  name that the engine knows the song by. */
import { isLocal } from '@/engine/local';

import type { Player } from '@/engine/types';

export type Source = 'youtube' | 'local';

export const sourceOf = (id: string): Source =>
  isLocal(id) ? 'local' : 'youtube';

export const withCopies = (
  inner: Player,
  /** The file to play in place of a song from YouTube, if there is one. */
  copyOf: (id: string) => string | null = () => null,
) => {
  let active: Source = 'youtube';
  /** The file that stands in for a song, while one does. */
  let stand: { file: string; id: string } | null = null;
  const from = (id: string): string => (isLocal(id) ? id : (copyOf(id) ?? id));
  const begin = (asked: string): string => {
    const found = from(asked);
    stand = found === asked ? null : { file: found, id: asked };
    active = sourceOf(found);
    return found;
  };

  const player: Player = {
    ...inner,
    play: (id, at) => inner.play(begin(id), at),
    skip: (id) => inner.skip(begin(id)),
    prepare: (id) => inner.prepare(id && from(id)),
  };
  return {
    player,
    active: (): Source => active,
    /** The engine's name for a song that the player reports. */
    asked: (id: string): string => (stand?.file === id ? stand.id : id),
  };
};
