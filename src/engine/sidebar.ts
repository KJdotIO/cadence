import { explorePlace, homePlace, libraryPlace, podcastsPlace } from './places';

import type { Card, LibraryView, SidebarChoice } from './types';

/** Pages that can be in the sidebar. Search and Settings always are. */
export const sidePages = [
  { id: homePlace, title: 'Home' },
  { id: explorePlace, title: 'Explore' },
  { id: podcastsPlace, title: 'Podcasts' },
  { id: libraryPlace(), title: 'Library' },
] as const;
export type SidePage = (typeof sidePages)[number]['id'];

/** What was saved may be from before some of this could be chosen. */
export const readSidebar = (saved?: Partial<SidebarChoice>): SidebarChoice => ({
  added: saved?.added ?? [],
  hidden: saved?.hidden ?? [],
  order: saved?.order ?? [],
});

/** What was never moved comes first, in the order that it has. */
const inOrder = <T extends { id: string }>(
  all: readonly T[],
  order: string[],
): T[] => all.toSorted((a, b) => order.indexOf(a.id) - order.indexOf(b.id));

export type Side = {
  pages: { id: SidePage; title: string }[];
  /** Playlists, albums and artists. */
  cards: Card[];
};

/** What the sidebar shows, from top to bottom. */
export const readSide = ({ playlists, sidebar }: LibraryView): Side => {
  const { added, hidden, order } = sidebar;
  const shown = ({ id }: { id: string }) => !hidden.includes(id);
  const saved = new Set(playlists.map(({ id }) => id));
  const more = added.filter(({ id }) => !saved.has(id));
  return {
    pages: inOrder(sidePages.filter(shown), order),
    cards: inOrder([...more, ...playlists.filter(shown)], order),
  };
};

/** What the library has that is not in the sidebar. */
export const readRest = (library: LibraryView): Side => {
  const { pages, cards } = readSide(library);
  const on = new Set([...pages, ...cards].map(({ id }) => id));
  const off = ({ id }: { id: string }) => !on.has(id);
  const { playlists, albums, artists } = library;
  return {
    pages: sidePages.filter(off),
    cards: [...playlists, ...albums, ...artists].filter(off),
  };
};
