import type { Card, LibraryPart, Row } from './types';

/** Where each thing goes when it is saved. */
export const SAVED_IN: Partial<Record<Card['kind'], LibraryPart>> = {
  playlist: 'playlists',
  album: 'albums',
  artist: 'artists',
};

/** A song among other things to open or play. */
export const songCard = (song: Row): Card => ({
  kind: song.kind ?? 'song',
  id: song.id,
  title: song.title,
  about: song.artists.join(', '),
  ...(song.art && { art: song.art }),
  song: { ...song },
});
