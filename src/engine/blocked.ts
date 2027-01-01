import type { Card, Song } from './types';

export type Block = { id: string | null; name: string };

export const matchesArtist = (
  block: Block,
  id: string | null | undefined,
  name: string,
) =>
  block.id && id
    ? block.id === id
    : block.name.trim().toLowerCase() === name.trim().toLowerCase();

export const allows = (
  blocks: Block[],
  song: Pick<Song, 'artists' | 'artistIds'>,
): boolean =>
  !song.artists.some((name, i) =>
    blocks.some((block) => matchesArtist(block, song.artistIds?.[i], name)),
  );

export const recommends = (blocks: Block[], card: Card): boolean => {
  if (card.song) return allows(blocks, card.song);
  if (card.kind === 'artist')
    return !blocks.some((block) => matchesArtist(block, card.id, card.title));
  if (card.kind !== 'album') return true;
  return allows(
    blocks,
    card.credits ?? { artists: card.about?.split(' · ') ?? [] },
  );
};
