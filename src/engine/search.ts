import uFuzzy from '@leeoniya/ufuzzy';

import { songCard } from './cards';

import type {
  Card,
  Catalogue,
  Found,
  PlaylistSummary,
  Recent,
  Results,
  Row,
  Store,
  Suggestions,
} from './types';

/** What is saved on this computer, to search in. */
type Lists = { playlists: PlaylistSummary[]; rows: Row[] };

type Around = {
  /** YouTube can be asked. */
  ready: () => boolean;
  lists: () => Lists;
};

/** Searches offered again when the field is empty. */
const MOST_SEARCHES = 12;
/** How long the words of the whole library stay in memory after a search. */
const FINDER_LASTS = 2 * 60_000;

// The settings that uFuzzy's documentation gives for every alphabet. One
// mistake in a word is allowed.
const fuzzy = new uFuzzy({
  unicode: true,
  interSplit: String.raw`[^\p{L}\d']+`,
  intraSplit: String.raw`\p{Ll}\p{Lu}`,
  intraBound: String.raw`\p{L}\d|\d\p{L}|\p{Ll}\p{Lu}`,
  intraChars: String.raw`[\p{L}\d']`,
  intraContr: String.raw`'\p{L}{1,2}\b`,
  intraMode: 1,
});

const plain = (text: string) => uFuzzy.latinize(text);

const search = <T>(
  all: T[],
  words: string[],
  typed: string,
  most: number,
): T[] => {
  const [found, info, order] = fuzzy.search(words, plain(typed), 1);
  if (!found) return [];
  const best = info && order ? order.map((at) => info.idx[at]) : found;
  return best.slice(0, most).map((at) => all[at]);
};

/** Finds songs and playlists that are saved on this computer. */
const createFinder = ({ playlists, rows }: Lists) => {
  const songs = [
    ...new Map(
      // One song can be in a library twice, from an album and from a video.
      rows
        .filter((row) => row.playable)
        .map((row) => [plain(`${row.title}\n${row.artists.join()}`), row]),
    ).values(),
  ];
  const songWords = songs.map(({ title, artists, album }) =>
    plain(`${title} ${artists.join(' ')} ${album ?? ''}`),
  );
  const names = playlists.map(({ title }) => plain(title));
  return (typed: string) => ({
    songs: search(songs, songWords, typed, 5),
    playlists: search(playlists, names, typed, 3),
  });
};

/** What appears while you type, and what you searched for before. */
export class Search {
  private readonly catalogue: Catalogue;
  private readonly store: Store;
  private readonly around: Around;
  private finder: ReturnType<typeof createFinder> | null = null;
  private finderTimer?: ReturnType<typeof setTimeout>;

  constructor(catalogue: Catalogue, store: Store, around: Around) {
    this.catalogue = catalogue;
    this.store = store;
    this.around = around;
  }

  /** The library has changed, so its words are collected again. */
  forgetLists(): void {
    this.finder = null;
  }

  /** What the library has, at once. */
  find(typed: string): Found {
    clearTimeout(this.finderTimer);
    this.finderTimer = setTimeout(() => (this.finder = null), FINDER_LASTS);
    this.finderTimer.unref?.();
    this.finder ??= createFinder(this.around.lists());
    return this.finder(typed);
  }

  /** What YouTube offers. Nobody needs to hear that it failed. */
  async suggest(typed: string): Promise<Suggestions> {
    const none: Suggestions = { texts: [], cards: [] };
    if (!this.around.ready()) return none;
    return this.catalogue.suggest(typed).catch(() => none);
  }

  /** What a real search puts first. YouTube suggests only words for artists
   *  that are less well known, although its search does find them. */
  async match(typed: string): Promise<Card[]> {
    if (!this.around.ready()) return [];
    const found = await this.catalogue.search(typed, 'all').catch(() => null);
    if (!found) return [];
    const songs = found.songs.slice(0, 4).map(songCard);
    return [found.top, ...songs].filter((card) => card !== null);
  }

  /** Podcasts named like what is typed. YouTube's suggestions leave them out. */
  async shows(typed: string): Promise<Card[]> {
    if (!this.around.ready()) return [];
    const found = await this.catalogue
      .search(typed, 'podcasts')
      .catch(() => null);
    const words = typed.toLowerCase().split(/\s+/);
    return (found?.cards.podcasts ?? [])
      .filter(({ title }) =>
        words.every((word) => title.toLowerCase().includes(word)),
      )
      .slice(0, 2);
  }

  searches(): Recent[] {
    // Before there were pictures, only the words were kept.
    const saved = this.store.read<(Recent | string)[]>('searches');
    return (saved?.value ?? []).map((one) =>
      typeof one === 'string' ? { words: one } : one,
    );
  }

  /** Remembers what was opened from the suggestions, to open it again. */
  noteChoice(card: Card): void {
    this.noteSearch(card.title, { card, ...(card.art && { art: card.art }) });
  }

  /** Remembers a search, to do it again. */
  noteSearch(words: string, opened: Omit<Recent, 'words'> = {}): void {
    if (!words) return;
    const same = (one: Recent) =>
      one.words.toLowerCase() === words.toLowerCase() &&
      one.card?.id === opened.card?.id;
    const all = this.searches();
    const art = opened.art ?? all.find(same)?.art;
    this.store.write(
      'searches',
      [
        { words, ...opened, ...(art && { art }) },
        ...all.filter((one) => !same(one)),
      ].slice(0, MOST_SEARCHES),
    );
  }

  forgetSearches(): void {
    this.store.write('searches', []);
  }

  /** Gives a search the picture of what it found, once that is known. */
  notePicture(words: string, { top, songs, cards }: Results): void {
    const art = [top, ...songs, ...Object.values(cards).flat()].find(
      (one) => one?.art,
    )?.art;
    const all = this.searches();
    const at = all.findIndex((one) => !one.card && one.words === words);
    if (!art || at < 0) return;
    this.store.write('searches', all.with(at, { words, art }));
  }
}
