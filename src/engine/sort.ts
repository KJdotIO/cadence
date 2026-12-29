import type { Card, Row, Sort } from './types';

const text = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: 'base',
});

const compare: Record<Sort['by'], ((a: Row, b: Row) => number) | null> = {
  order: null,
  title: (a, b) => text.compare(a.title, b.title),
  artist: (a, b) => text.compare(a.artists.join(), b.artists.join()),
  album: (a, b) => text.compare(a.album ?? '', b.album ?? ''),
  length: (a, b) => a.duration - b.duration,
};

/** Songs in the order that somebody asked for. Equal ones keep their places. */
export const sorted = (rows: Row[], sort: Sort | undefined): Row[] => {
  if (!sort) return rows;
  const by = compare[sort.by];
  if (!by) return sort.down ? rows.toReversed() : rows;
  const way = sort.down ? -1 : 1;
  // A song without an album comes last both ways.
  const missing = (row: Row) => (sort.by === 'album' && !row.album ? 1 : 0);
  return rows.toSorted((a, b) => missing(a) - missing(b) || way * by(a, b));
};

/** The same for covers. The line under an album starts with its artist. */
export const sortedCards = (cards: Card[], { by, down }: Sort): Card[] => {
  if (by === 'order') return down ? cards.toReversed() : cards;
  const words = (card: Card) =>
    (by === 'artist' ? card.about : card.title) ?? '';
  const way = down ? -1 : 1;
  return cards.toSorted((a, b) => way * text.compare(words(a), words(b)));
};
