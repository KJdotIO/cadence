import { SAVED_IN } from './cards';
import { isLocal } from './local';
import { pickOffers } from './offers';
import { likedPlace, readPlace } from './places';
import { readSidebar, type SidePage, sidePages } from './sidebar';
import { sorted } from './sort';

import type { Search } from './search';
import type {
  Card,
  Catalogue,
  Detail,
  DetailView,
  EngineEvent,
  Home,
  LibraryPart,
  LibraryView,
  Offers,
  Page,
  Playlist,
  PlaylistHead,
  PlaylistView,
  PlaylistWords,
  Results,
  Row,
  Shelf,
  SidebarChoice,
  Song,
  Sort,
  Store,
} from './types';

type Ports = {
  catalogue: Catalogue;
  store: Store;
  emit: (event: EngineEvent) => void;
  now: () => number;
};

/** What the pages need from the engine around them. */
type Around = {
  allows: (song: Song) => boolean;
  /** YouTube can be asked. */
  ready: () => boolean;
  /** Says something on screen, with a way back where there is one. */
  notice: (text: string, undo?: () => void) => void;
  /** The songs in the player and in the queue. */
  songs: () => Song[];
  /** A song got a heart, or lost it. */
  liked: (songId: string, liked: boolean) => void;
  /** More of a playlist has arrived. */
  grew: () => void;
  /** A playlist was deleted. */
  gone: (id: string) => void;
};

/** Pages of each kind kept in memory. Others are read again in a moment. */
const MOST_PAGES = 8;
/** Saved pages newer than this are not asked for again. */
const FRESH = 5 * 60_000;
/** Recommendations are different every time. They stay as they are for a
 *  while, so that you can find something again. */
const HOME_LASTS = 60 * 60_000;
/** Parts of Home that are asked for. After these they repeat themselves. */
const MOST_HOME = 5;
/** A shelf with fewer than this says too little. */
const LEAST_ON_SHELF = 3;
/** Playlists change on other devices too. Asking whether one did costs a single
 *  request, so that happens much sooner. */
const CHECK_AFTER = 30_000;
/** And after this long, all of a list is fetched again whatever that says. */
const WHOLE_LASTS = 60 * 60_000;
/** YouTube can take a moment to put something new in its own list. */
const SETTLES = 60_000;
/** Songs to choose from when somebody fills a playlist. */
const MOST_OFFERED = 25;
/** Several likes in a row are followed by one look at the list. */
const LIKE_CHECK = 4000;

const emptyLibrary: LibraryView = {
  playlists: [],
  albums: [],
  artists: [],
  status: { playlists: 'loading', albums: 'loading', artists: 'loading' },
  sidebar: readSidebar(),
};

/** "1 hour, 5 minutes", as YouTube writes it. */
const inMinutes = (rows: Row[]): string => {
  const seconds = rows.reduce((sum, { duration }) => sum + duration, 0);
  const minutes = Math.round(seconds / 60);
  const words = (many: number, word: string) =>
    many > 0 ? [`${many} ${word}${many === 1 ? '' : 's'}`] : [];
  return [
    ...words(Math.floor(minutes / 60), 'hour'),
    ...words(minutes % 60, 'minute'),
  ].join(', ');
};

/** Whether the first part of a list says that nothing in it has changed. */
const sameStart = (known: Playlist, start: Playlist): boolean =>
  !known.partial &&
  known.title === start.title &&
  known.size === start.size &&
  known.description === start.description &&
  known.rows.length >= start.rows.length &&
  (start.partial || known.rows.length === start.rows.length) &&
  start.rows.every(({ key }, i) => known.rows[i].key === key);

/**
 * Everything of one account that can be opened: the library, playlists,
 * artists and the rest. A page is shown from what is saved, and a newer copy
 * replaces it. Hearts and saves show at once, before YouTube has them.
 */
export class Pages {
  library = emptyLibrary;
  sorts: Record<string, Sort>;
  private readonly ports: Ports;
  private readonly around: Around;
  private readonly search: Search;

  private playlists = new Map<string, Playlist>();
  /** Everything that is not a list of songs or the library. */
  private details = new Map<string, { detail: Detail; at: number }>();
  /** What is being fetched, by name. */
  private loading = new Map<string, Promise<void>>();
  /** Whoever waits for the first part of a playlist. */
  private arrivals = new Map<string, () => void>();
  /** When YouTube was last asked about each playlist. */
  private checked = new Map<string, number>();
  private libraryAt = 0;

  /** What was saved or removed lately. YouTube's replies may not know yet. */
  private newSaves = new Map<string, { card: Card; on: boolean; at: number }>();
  /** Likes that YouTube's own list may not have yet, the latest one last. */
  private newLikes = new Map<string, { row: Row | null; at: number }>();
  /** Rows taken out lately. The same goes for these. */
  private newGone = new Map<string, number>();
  /** YouTube's own keys for rows that were shown before it had them. */
  private newKeys = new Map<string, string>();
  /** Covers on their way to YouTube, by playlist. */
  private newCovers = new Map<string, string>();
  /** Songs that were offered for each playlist. */
  private offered = new Map<string, ReadonlySet<string>>();
  private likeTimer?: ReturnType<typeof setTimeout>;
  /** Hearts and saves on their way to YouTube, one after another, so that the
   *  last one asked for is the one that stays. */
  private sending: Promise<unknown> = Promise.resolve();
  /** For each of those: how YouTube has it, and how many are on their way. */
  private sent = new Map<string, { on: boolean; waiting: number }>();
  /** The account has gone, and late answers with it. */
  private closed = false;

  constructor(ports: Ports, search: Search, around: Around) {
    this.ports = ports;
    this.search = search;
    this.around = around;
    const { store } = ports;
    this.sorts = store.read<Record<string, Sort>>('sorts')?.value ?? {};
    for (const part of Object.values(SAVED_IN)) {
      const cards = store.read<Card[]>(`library:${part}`)?.value;
      if (cards) this.setPart(part, cards, 'saved');
    }
    const chosen = store.read<Partial<SidebarChoice>>('sidebar')?.value;
    this.library = { ...this.library, sidebar: readSidebar(chosen) };
  }

  /** The playlists on this computer, with their songs, to search in. */
  saved(): { playlists: Card[]; rows: Row[] } {
    const { playlists } = this.library;
    const rows = playlists.flatMap(({ id }) => this.savedList(id)?.rows ?? []);
    return { playlists, rows };
  }

  close(): void {
    this.closed = true;
    clearTimeout(this.likeTimer);
  }

  // Playlists and albums

  /** A playlist that is in memory. */
  playlist(id: string): Playlist | undefined {
    return this.playlists.get(id);
  }

  /** Its songs that can be played, in the order that is on the screen. */
  playable({ id, rows }: Playlist): Row[] {
    return sorted(rows, this.sorts[id]).filter((row) => row.playable);
  }

  /** All of its songs, and not only the first part. */
  async allSongs(id: string): Promise<Row[] | null> {
    if (!(await this.arrive(id))) return null;
    await this.loading.get(id);
    // One that stopped partway before is fetched again.
    if (this.playlists.get(id)?.partial && this.around.ready()) {
      await this.refreshPlaylist(id);
    }
    const playlist = this.playlists.get(id);
    // Part of a list is not the list: the rest failed to load.
    return playlist && !playlist.partial ? this.playable(playlist) : null;
  }

  /** Gives back what is saved, and asks for a newer copy when it is old. */
  openPlaylist(id: string): PlaylistView {
    const saved = this.ports.store.read<Playlist | null>(`playlist:${id}`);
    const playlist = this.playlists.get(id) ?? saved?.value ?? null;
    if (playlist) this.keep(id, playlist);
    const old =
      !saved?.value ||
      saved.value.partial ||
      this.ports.now() - (this.checked.get(id) ?? 0) > CHECK_AFTER;
    if (old && this.around.ready()) void this.refreshPlaylist(id);
    return {
      id,
      playlist,
      status: playlist ? (old ? 'saved' : 'ready') : 'loading',
    };
  }

  refreshPlaylist(id: string): Promise<void> {
    return this.once(id, () => this.loadPlaylist(id));
  }

  /** A playlist with at least its first songs, fetched when it is not here. */
  async arrive(id: string): Promise<Playlist | null> {
    const here = this.playlists.get(id) ?? this.openPlaylist(id).playlist;
    if (here) return here;
    if (this.around.ready()) {
      const first = new Promise<void>((done) => this.arrivals.set(id, done));
      await Promise.race([first, this.refreshPlaylist(id)]);
      this.arrivals.delete(id);
    }
    return this.playlists.get(id) ?? null;
  }

  /** Remembers the order for one playlist. */
  sort(id: string, by: Sort['by'], down: boolean): void {
    this.sorts = { ...this.sorts, [id]: { by, down } };
    this.ports.store.write('sorts', this.sorts);
  }

  private async loadPlaylist(id: string): Promise<void> {
    const show = (from: Playlist, status: PlaylistView['status']) => {
      const playlist = {
        ...this.withNewCover(
          id === likedPlace
            ? this.withNewLikes(from)
            : this.withNewHearts(from),
        ),
        saved: this.isSaved(id, from.saved),
      };
      playlist.rows = this.withoutGone(playlist.rows);
      this.keep(id, playlist);
      this.around.grew();
      this.arrivals.get(id)?.();
      this.ports.emit({ type: 'playlist', view: { id, playlist, status } });
    };
    const before = this.playlists.get(id);
    try {
      const page: Page = await this.ports.catalogue.playlist(id);
      if (this.closed) return;
      this.checked.set(id, this.ports.now());
      let { more, playlist } = page;
      // As long as before and yet empty: YouTube changed its reply, and the
      // copy we have is better.
      if (
        before?.rows.length &&
        playlist.rows.length === 0 &&
        playlist.size &&
        playlist.size === before.size
      ) {
        throw new Error('No songs in the reply');
      }
      const saved = this.ports.store.read<Playlist>(`playlist:${id}`);
      if (
        before &&
        saved &&
        this.ports.now() - saved.at < WHOLE_LASTS &&
        sameStart(before, playlist)
      ) {
        // The same songs, but a heart can have changed on another device.
        // And the cover on any.
        const { rows } = playlist;
        const all = [...rows, ...before.rows.slice(rows.length)];
        show({ ...playlist, rows: all, partial: false }, 'ready');
        return;
      }
      // A saved copy stays on screen until the whole new one is here, so a
      // long list does not shrink to its first hundred songs and grow again.
      if (!before || before.partial) show(playlist, 'ready');
      const asked = new Set<string>();
      while (more) {
        // The same part twice would go round for ever.
        if (asked.has(more)) throw new Error('YouTube repeats itself');
        asked.add(more);
        const part = await this.ports.catalogue.more(more, playlist.title);
        if (this.closed) return;
        more = part.more;
        playlist = {
          ...playlist,
          rows: [...playlist.rows, ...part.rows],
          partial: more !== undefined,
        };
        if (!before || before.partial) {
          show(playlist, 'ready');
        }
      }
      show(playlist, 'ready');
      this.ports.store.write(`playlist:${id}`, this.playlists.get(id));
      this.search.forgetLists();
    } catch {
      if (this.closed) return;
      const playlist = this.playlists.get(id) ?? null;
      this.ports.emit({
        type: 'playlist',
        view: { id, playlist, status: playlist ? 'saved' : 'error' },
      });
    }
  }

  private savedList(id: string): Playlist | null {
    return (
      this.playlists.get(id) ??
      this.ports.store.read<Playlist>(`playlist:${id}`)?.value ??
      null
    );
  }

  /** Puts a playlist last in line to be let go, and lets go of the first. */
  private keep(id: string, playlist: Playlist): void {
    this.playlists.delete(id);
    this.playlists.set(id, playlist);
    for (const old of this.playlists.keys()) {
      if (this.playlists.size <= MOST_PAGES) break;
      if (!this.loading.has(old) && old !== id) this.playlists.delete(old);
    }
  }

  // Artists, search results, full shelves, Home and Explore

  /** The same for every other page that YouTube fills. */
  openDetail(id: string): DetailView {
    const place = readPlace(id);
    const searching = place.kind === 'search';
    let known = this.details.get(id);
    if (!known && !searching) {
      const saved = this.ports.store.read<Detail>(`detail:${id}`);
      if (saved) known = { detail: saved.value, at: saved.at };
    }
    if (known) this.keepDetail(id, known);
    const slow = ['home', 'explore', 'mood'].includes(place.kind);
    const lasts = slow ? HOME_LASTS : FRESH;
    const old = !known || this.ports.now() - known.at > lasts;
    if (old && this.around.ready()) void this.refreshDetail(id);
    return {
      id,
      detail: known?.detail ?? null,
      status: known ? (old ? 'saved' : 'ready') : 'loading',
    };
  }

  refreshDetail(id: string): Promise<void> {
    return this.once(`detail:${id}`, () => this.loadDetail(id));
  }

  private async loadDetail(id: string): Promise<void> {
    const { catalogue, store, emit } = this.ports;
    const place = readPlace(id);
    try {
      const detail: Detail =
        place.kind === 'search'
          ? await catalogue.search(place.query, place.only)
          : place.kind === 'podcasts'
            ? await catalogue.podcasts()
            : place.kind === 'grid'
              ? await catalogue.grid(place.id, place.params)
              : place.kind === 'home'
                ? await this.loadHome(id)
                : place.kind === 'explore'
                  ? await catalogue.explore()
                  : place.kind === 'mood'
                    ? await catalogue.mood(place.params, place.hue)
                    : await catalogue.artist(id);
      if (this.closed) return;
      if (detail.kind === 'artist') {
        detail.followed = this.isSaved(id, detail.followed);
      }
      this.keepDetail(id, { detail, at: this.ports.now() });
      if (place.kind === 'search') {
        this.search.notePicture(place.query, detail as Results);
      }
      if (place.kind !== 'search') store.write(`detail:${id}`, detail);
      emit({ type: 'detail', view: { id, detail, status: 'ready' } });
    } catch {
      if (this.closed) return;
      const detail = this.details.get(id)?.detail ?? null;
      const status = detail ? 'saved' : 'error';
      emit({ type: 'detail', view: { id, detail, status } });
    }
  }

  /** All the parts together. The first appears at once, unless something from
   *  before is on the screen: that is replaced only once. */
  private async loadHome(id: string): Promise<Home> {
    const known = this.details.has(id);
    // What is in the library needs no recommending.
    if (Object.values(this.library.status).includes('loading')) {
      await this.loading.get('library');
    }
    const shelves: Shelf[] = [];
    let more: string | undefined;
    for (let part = 0; part < MOST_HOME; part++) {
      const found = await this.ports.catalogue.home(more).catch((error) => {
        if (part === 0) throw error;
        return null;
      });
      if (!found || this.closed) break;
      shelves.push(...this.unsaved(found.shelves, shelves));
      ({ more } = found);
      if (!more) break;
      if (known || shelves.length === 0) continue;
      const detail: Home = { kind: 'home', shelves: [...shelves] };
      const view: DetailView = { id, detail, status: 'loading' };
      this.ports.emit({ type: 'detail', view });
    }
    return { kind: 'home', shelves };
  }

  /** Shelves without what is in the library, and without shelves that are
   *  there already. */
  private unsaved(shelves: Shelf[], before: Shelf[]): Shelf[] {
    const saved = new Set(
      Object.values(SAVED_IN).flatMap((part) =>
        this.library[part].map(({ id }) => id),
      ),
    );
    const titles = new Set(before.map(({ title }) => title));
    return shelves
      .filter(({ title }) => !titles.has(title))
      .map((shelf) => ({
        ...shelf,
        cards: shelf.cards.filter(({ id }) => !saved.has(id)),
      }))
      .filter(({ cards, songs }) => (songs ?? cards).length >= LEAST_ON_SHELF);
  }

  private keepDetail(id: string, known: { detail: Detail; at: number }): void {
    this.details.delete(id);
    this.details.set(id, known);
    if (this.details.size > MOST_PAGES) {
      this.details.delete(this.details.keys().next().value!);
    }
  }

  // The library

  /** Somebody looks at the library. It can have changed on a phone. */
  openLibrary(): void {
    const old = this.ports.now() - this.libraryAt > CHECK_AFTER;
    if (old && this.around.ready()) void this.loadLibrary();
  }

  loadLibrary(): Promise<void> {
    return this.once('library', async () => {
      this.libraryAt = this.ports.now();
      const parts = Object.values(SAVED_IN);
      await Promise.all(parts.map((part) => this.loadPart(part)));
    });
  }

  private async loadPart(part: LibraryPart): Promise<void> {
    try {
      const cards = await this.ports.catalogue.library(part);
      if (this.closed) return;
      const all = this.withNewSaves(part, cards);
      this.setPart(
        part,
        all.map((card) => this.withNewCover(card)),
        'ready',
      );
      this.ports.store.write(`library:${part}`, this.library[part]);
    } catch {
      if (this.closed) return;
      const known = ['ready', 'saved'].includes(this.library.status[part]);
      this.setPart(part, this.library[part], known ? 'saved' : 'error');
    }
    this.ports.emit({ type: 'library', library: this.library });
  }

  private setPart(
    part: LibraryPart,
    cards: Card[],
    status: LibraryView['status'][LibraryPart],
  ): void {
    this.library = {
      ...this.library,
      [part]: cards,
      status: { ...this.library.status, [part]: status },
    };
    if (part === 'playlists') this.search.forgetLists();
  }

  /** Puts something in the sidebar, or takes it out. `quiet` is for somebody who
   *  sees it happen, and can take it back there. */
  pin(card: Card, on: boolean, quiet: boolean): void {
    const { added, hidden } = this.library.sidebar;
    if (this.library.playlists.some(({ id }) => id === card.id)) {
      this.hide(card, !on, quiet);
      return;
    }
    const others = added.filter(({ id }) => id !== card.id);
    this.putSidebar(card, on, quiet, {
      added: on ? [card, ...others] : others,
      hidden: hidden.filter((id) => id !== card.id),
    });
  }

  pinPage(id: SidePage, on: boolean, quiet: boolean): void {
    const page = sidePages.find((one) => one.id === id);
    if (page) this.hide(page, !on, quiet);
  }

  /** Puts these in this order, and leaves the rest of the sidebar as it is. */
  arrange(ids: string[]): void {
    const { sidebar } = this.library;
    const others = sidebar.order.filter((id) => !ids.includes(id));
    this.setSidebar({ ...sidebar, order: [...ids, ...others] });
  }

  private hide(
    one: { id: string; title: string },
    hide: boolean,
    quiet: boolean,
  ): void {
    const { added, hidden } = this.library.sidebar;
    const others = hidden.filter((id) => id !== one.id);
    this.putSidebar(one, !hide, quiet, {
      added: added.filter(({ id }) => id !== one.id),
      hidden: hide ? [...others, one.id] : others,
    });
  }

  private putSidebar(
    { title }: { title: string },
    on: boolean,
    quiet: boolean,
    change: Partial<SidebarChoice>,
  ): void {
    const before = this.library.sidebar;
    this.setSidebar({ ...before, ...change });
    if (quiet) return;
    this.around.notice(
      `${title} ${on ? 'added to' : 'removed from'} sidebar`,
      on ? undefined : () => this.setSidebar(before),
    );
  }

  private setSidebar(sidebar: SidebarChoice): void {
    this.library = { ...this.library, sidebar };
    this.ports.store.write('sidebar', sidebar);
    this.ports.emit({ type: 'library', library: this.library });
  }

  /** Saves an album or a playlist, or follows an artist. `at` is where it goes
   *  among the others. */
  async save(card: Card, on: boolean, at = 0): Promise<void> {
    const part = SAVED_IN[card.kind];
    if (!part) return;
    const { newSaves } = this;
    const { id, title } = card;
    const was = this.library[part].findIndex((one) => one.id === id);
    const known = this.library[part][was] ?? card;
    const change = { card: known, on, at: this.ports.now() };
    newSaves.set(id, change);
    this.markSaved(part, known, on, at);
    if (!on) {
      this.around.notice(
        part === 'artists'
          ? `Unfollowed ${title}`
          : `${title} removed from Library`,
        () => void this.save(known, true, Math.max(0, was)),
      );
    }
    const refused = await this.sendChange(id, on, was >= 0, async () => {
      const wanted = await this.withPlaylistId(known);
      if (this.closed) return;
      await this.ports.catalogue.save(wanted, on);
    });
    if (!refused) return;
    newSaves.delete(id);
    this.markSaved(part, known, !on, Math.max(0, was));
    this.around.notice(
      `${title} wasn’t ${on ? 'saved' : 'removed'}. Try again.`,
    );
  }

  /** Shows it in the library and on its own page at once. */
  private markSaved(
    part: LibraryPart,
    card: Card,
    on: boolean,
    at: number,
  ): void {
    const { store, emit } = this.ports;
    const { id } = card;
    const others = this.library[part].filter((one) => one.id !== id);
    const cards = on ? others.toSpliced(at, 0, card) : others;
    this.setPart(part, cards, this.library.status[part]);
    if (this.library.status[part] !== 'loading') {
      store.write(`library:${part}`, cards);
    }
    emit({ type: 'library', library: this.library });

    if (part === 'artists') {
      const known = this.details.get(id);
      const artist = known?.detail ?? store.read<Detail>(`detail:${id}`)?.value;
      if (artist?.kind !== 'artist') return;
      const detail = { ...artist, followed: on };
      store.write(`detail:${id}`, detail);
      if (!known) return;
      this.details.set(id, { ...known, detail });
      emit({ type: 'detail', view: { id, detail, status: 'ready' } });
      return;
    }
    const list = this.savedList(id);
    if (list?.saved === undefined) return;
    const playlist = { ...list, saved: on };
    store.write(`playlist:${id}`, playlist);
    if (!this.playlists.has(id)) return;
    this.playlists.set(id, playlist);
    emit({ type: 'playlist', view: { id, playlist, status: 'ready' } });
  }

  /** Cards made from a page or a link may not have the name YouTube needs. */
  private async withPlaylistId(card: Card): Promise<Card> {
    if (card.kind !== 'album' || card.playlistId) return card;
    const playlistId =
      this.savedList(card.id)?.playlistId ??
      (await this.ports.catalogue.playlist(card.id)).playlist.playlistId;
    if (!playlistId) throw new Error('This album cannot be saved');
    return { ...card, playlistId };
  }

  private withNewSaves(part: LibraryPart, cards: Card[]): Card[] {
    let all = cards;
    for (const [id, { card, on, at }] of this.newSaves) {
      if (this.ports.now() - at > SETTLES) this.newSaves.delete(id);
      else if (SAVED_IN[card.kind] !== part) continue;
      else if (!on) all = all.filter((one) => one.id !== id);
      else if (!all.some((one) => one.id === id)) {
        // It can have been given another name since.
        const now = this.library[part].find((one) => one.id === id);
        all = [now ?? card, ...all];
      }
    }
    return all;
  }

  /** What a page says about itself, unless that has only now been changed. */
  private isSaved(id: string, said: boolean | undefined): boolean | undefined {
    const change = this.newSaves.get(id);
    if (said === undefined || !change) return said;
    return this.ports.now() - change.at > SETTLES ? said : change.on;
  }

  // Your own playlists

  /** Whether it can be changed. Liked Music changes with the hearts. */
  private ownCard(id: string): Card | undefined {
    return this.library.playlists.find((card) => card.id === id && card.own);
  }

  /** With these songs in it, or empty. Gives its id, or `null` when YouTube did not
   *  make it. */
  async newPlaylist(
    words: PlaylistWords,
    cover: string | null,
    songs: Song[],
  ): Promise<string | null> {
    const { store, now, catalogue } = this.ports;
    const { title, description, visibility } = words;
    let id: string;
    try {
      id = await this.inOrder(() =>
        catalogue.newPlaylist(
          words,
          songs.map((song) => song.id),
        ),
      );
    } catch {
      return null;
    }
    if (this.closed) return null;
    const [song] = songs;
    const card: Card = {
      kind: 'playlist',
      id,
      title,
      about: songs.length === 1 ? '1 song' : `${songs.length} songs`,
      own: true,
      ...(song?.art && { art: song.art }),
    };
    this.newSaves.set(id, { card, on: true, at: now() });
    if (!song) {
      // Its page can open before YouTube has one.
      store.write(`playlist:${id}`, {
        id,
        title,
        ...(description && { description }),
        about: visibility[0].toUpperCase() + visibility.slice(1),
        visibility,
        size: '0 songs',
        rows: [],
        partial: false,
      } satisfies Playlist);
    }
    this.markSaved('playlists', card, true, 0);
    if (song) {
      this.around.notice(
        songs.length === 1
          ? `${song.title} added to ${title}`
          : `Saved ${songs.length} songs to ${title}`,
      );
    }
    if (cover) void this.setCover(id, cover);
    return id;
  }

  /** False when YouTube did not take the words. A cover takes longer, so that
   *  shows at once, and says so itself when it fails. */
  async editPlaylist(
    id: string,
    words: PlaylistWords,
    cover: string | null,
  ): Promise<boolean> {
    if (!this.ownCard(id)) return false;
    const { title, description, visibility } = words;
    const list = this.savedList(id);
    const same =
      list?.title === title &&
      (list.description ?? '') === description &&
      list.visibility === visibility;
    if (!same) {
      try {
        const head = await this.inOrder(() =>
          this.ports.catalogue.editPlaylist(id, words),
        );
        if (this.closed) return false;
        this.putHead(id, {
          about: head.about,
          title,
          description: description || undefined,
          visibility,
        });
      } catch {
        return false;
      }
    }
    if (cover) void this.setCover(id, cover);
    return true;
  }

  private async setCover(id: string, jpeg: string): Promise<void> {
    const before = this.savedList(id)?.art ?? this.ownCard(id)?.art;
    const art = `data:image/jpeg;base64,${jpeg}`;
    /** Another one can have been chosen while this one was on its way. */
    const last = () => !this.closed && this.newCovers.get(id) === art;
    this.newCovers.set(id, art);
    this.putHead(id, { art });
    try {
      const head = await this.ports.catalogue.setCover(id, jpeg);
      if (!last()) return;
      this.newCovers.delete(id);
      if (head.art) this.putHead(id, { art: head.art });
    } catch {
      if (!last()) return;
      this.newCovers.delete(id);
      this.putHead(id, { art: before });
      const title = this.ownCard(id)?.title ?? 'this playlist';
      this.around.notice(`The cover for ${title} wasn’t saved. Try again.`);
    }
  }

  private withNewCover<Of extends { id: string; art?: string }>(of: Of): Of {
    const art = this.newCovers.get(of.id);
    return art ? { ...of, art } : of;
  }

  async deletePlaylist(id: string): Promise<void> {
    const card = this.ownCard(id);
    if (!card) return;
    const at = this.library.playlists.indexOf(card);
    this.newSaves.set(id, { card, on: false, at: this.ports.now() });
    this.markSaved('playlists', card, false, at);
    try {
      await this.inOrder(() => this.ports.catalogue.deletePlaylist(id));
      if (this.closed) return;
      this.playlists.delete(id);
      this.ports.store.write(`playlist:${id}`, null);
      this.around.gone(id);
      this.around.notice(`${card.title} deleted`);
    } catch {
      if (this.closed) return;
      this.newSaves.delete(id);
      this.markSaved('playlists', card, true, at);
      this.around.notice(`${card.title} wasn’t deleted. Try again.`);
    }
  }

  /** Songs that go with a playlist, or else songs with a heart. Those that were
   *  not offered lately come first. */
  async offers(id: string): Promise<Offers> {
    const rows = (await this.arrive(id))?.rows ?? [];
    const { catalogue } = this.ports;
    if (rows.length > 0) {
      let found = await catalogue.playlistRadio(id).catch(() => []);
      // YouTube may not know a new playlist yet.
      if (found.length === 0) {
        found = await catalogue.radio(rows.at(-1)!.id).catch(() => []);
      }
      const before = this.offered.get(id) ?? new Set();
      const songs = pickOffers(
        rows,
        found.filter(this.around.allows),
        before,
        MOST_OFFERED,
      );
      if (songs.length > 0) {
        this.offered.set(
          id,
          new Set([...before, ...songs.map((one) => one.id)]),
        );
        return {
          from: 'playlist',
          songs: songs.map((song) => this.withHeart(song)),
        };
      }
    }
    const liked = await this.arrive(likedPlace);
    const songs = liked ? this.playable(liked) : [];
    return {
      from: 'liked',
      songs: pickOffers(
        rows,
        songs.filter(this.around.allows),
        new Set(),
        MOST_OFFERED,
      ),
    };
  }

  /** `quiet` is for somebody who sees it happen. Failures are always said. */
  async addTo(id: string, song: Song, quiet = false): Promise<void> {
    if (isLocal(song.id)) {
      this.around.notice('A file on this Mac can only go in a Mac playlist.');
      return;
    }
    const card = this.ownCard(id);
    if (!card) return;
    const already = `${song.title} is already in ${card.title}`;
    if (this.savedList(id)?.rows.some((row) => row.id === song.id)) {
      if (!quiet) this.around.notice(already);
      return;
    }
    const mine = `new-${song.id}`;
    const row: Row = { ...song, key: mine, playable: true };
    const out = () =>
      this.putRows(id, (rows) => rows.filter((one) => one.key !== mine), -1);
    this.putRows(id, (rows) => [...rows, row], 1);
    if (!card.art && song.art) this.putHead(id, { art: song.art }, 'card');
    try {
      const key = await this.inOrder(() =>
        this.ports.catalogue.addTo(id, song.id),
      );
      if (this.closed) return;
      if (key === null) {
        out();
        if (quiet) void this.refreshPlaylist(id);
        else this.around.notice(already);
        return;
      }
      this.newKeys.set(mine, key);
      this.putRows(
        id,
        (rows) => rows.map((one) => (one.key === mine ? { ...one, key } : one)),
        0,
      );
      if (quiet) return;
      this.around.notice(`${song.title} added to ${card.title}`, () => {
        void this.removeFrom(id, key, false, { ...row, key });
      });
    } catch {
      if (this.closed) return;
      out();
      this.around.notice(
        `${song.title} wasn’t added to ${card.title}. Try again.`,
      );
    }
  }

  /** `known` is for a list that is not on this computer. */
  async removeFrom(
    id: string,
    key: string,
    quiet = false,
    known?: Row,
  ): Promise<void> {
    const card = this.ownCard(id);
    const rows = this.savedList(id)?.rows ?? [];
    const at = rows.findIndex((row) => row.key === key);
    const row = rows[at] ?? known;
    if (!card || !row) return;
    const next = rows[at + 1]?.key;
    const back = (as: string) =>
      this.putRows(
        id,
        (now) => {
          // Its neighbours may have changed since.
          const place = now.findIndex((one) => one.key === next);
          const end = next === undefined ? now.length : Math.max(0, at);
          return now.toSpliced(place < 0 ? end : place, 0, { ...row, key: as });
        },
        1,
      );
    const out = (gone: string) => {
      this.newGone.set(gone, this.ports.now());
      this.putRows(id, (now) => now.filter((one) => one.key !== gone), -1);
    };

    let removed = false;
    let undone = false;
    out(key);
    const undo = async () => {
      undone = true;
      this.newGone.delete(key);
      back(key);
      try {
        const fresh = await this.inOrder(async () =>
          // When YouTube still has it, there is nothing to put back.
          removed ? this.ports.catalogue.addTo(id, row.id, next) : key,
        );
        if (this.closed || fresh === null || fresh === key) return;
        this.putRows(
          id,
          (now) =>
            now.map((one) => (one.key === key ? { ...one, key: fresh } : one)),
          0,
        );
      } catch {
        if (this.closed) return;
        out(key);
        this.around.notice(`${row.title} wasn’t put back. Try again.`);
      }
    };
    if (!quiet) {
      this.around.notice(
        `${row.title} removed from ${card.title}`,
        () => void undo(),
      );
    }
    try {
      await this.inOrder(() => {
        // Its own key can have come since, when it was only now added.
        const now = this.newKeys.get(row.key) ?? row.key;
        this.newGone.set(now, this.ports.now());
        return this.ports.catalogue.removeFrom(id, { ...row, key: now });
      });
      removed = true;
    } catch {
      if (this.closed || undone) return;
      this.newGone.delete(key);
      back(key);
      this.around.notice(
        `${row.title} wasn’t removed from ${card.title}. Try again.`,
      );
    }
  }

  /** Changes what a playlist says about itself, wherever it shows. */
  private putHead(id: string, head: PlaylistHead, where?: 'card'): void {
    const { store, emit } = this.ports;
    const { title, art } = head;
    const playlists = this.library.playlists.map((card) =>
      card.id === id
        ? { ...card, ...(title && { title }), ...('art' in head && { art }) }
        : card,
    );
    this.setPart('playlists', playlists, this.library.status.playlists);
    store.write('library:playlists', playlists);
    emit({ type: 'library', library: this.library });

    const list = this.savedList(id);
    if (!list || where === 'card') return;
    const playlist = { ...list, ...head };
    store.write(`playlist:${id}`, playlist);
    if (!this.playlists.has(id)) return;
    this.playlists.set(id, playlist);
    emit({ type: 'playlist', view: { id, playlist, status: 'ready' } });
  }

  /** Changes the songs of a playlist, wherever it shows. */
  private putRows(id: string, change: (rows: Row[]) => Row[], by: number) {
    const { store, emit } = this.ports;
    const count = (words?: string) =>
      words?.replace(/([\d,]+) songs?/, (_, digits: string) => {
        const many = Math.max(0, Number(digits.replaceAll(',', '')) + by);
        return `${many.toLocaleString('en-GB')} ${many === 1 ? 'song' : 'songs'}`;
      });
    const playlists = this.library.playlists.map((card) =>
      card.id === id ? { ...card, about: count(card.about) } : card,
    );
    this.setPart('playlists', playlists, this.library.status.playlists);
    store.write('library:playlists', playlists);
    emit({ type: 'library', library: this.library });

    const list = this.savedList(id);
    if (!list) return;
    const all = change(list.rows);
    // "17 songs, 52 minutes". The time is known once all of the songs are.
    const songs = count(list.size)?.split(',')[0];
    const size = [songs, !list.partial && inMinutes(all)];
    const playlist = {
      ...list,
      rows: all,
      size: size.filter(Boolean).join(', ') || undefined,
    };
    store.write(`playlist:${id}`, playlist);
    // YouTube's own reply can be a moment behind.
    this.checked.set(id, this.ports.now());
    if (!this.playlists.has(id)) return;
    this.playlists.set(id, playlist);
    this.around.grew();
    emit({ type: 'playlist', view: { id, playlist, status: 'ready' } });
  }

  private withoutGone(rows: Row[]): Row[] {
    for (const [key, at] of this.newGone) {
      if (this.ports.now() - at > SETTLES) this.newGone.delete(key);
    }
    if (this.newGone.size === 0) return rows;
    return rows.filter(({ key }) => !this.newGone.has(key));
  }

  // Hearts

  async like(songId: string, liked: boolean): Promise<void> {
    // YouTube knows nothing of a file.
    if (isLocal(songId)) return;
    const before = this.savedList(likedPlace);
    this.markLiked(songId, liked);
    this.noteLike(songId, liked);
    const refused = await this.sendChange(songId, liked, !liked, () =>
      this.ports.catalogue.like(songId, liked),
    );
    if (this.closed) return;
    if (!refused) {
      clearTimeout(this.likeTimer);
      this.likeTimer = setTimeout(() => {
        if (this.playlists.has(likedPlace))
          void this.refreshPlaylist(likedPlace);
      }, LIKE_CHECK);
      this.likeTimer.unref?.();
      return;
    }
    this.markLiked(songId, !liked);
    this.newLikes.delete(songId);
    // Back to where it was, among whatever has changed since.
    const list = this.savedList(likedPlace);
    if (list) {
      const rows = list.rows.filter(({ id }) => id !== songId);
      const at = before?.rows.findIndex(({ id }) => id === songId) ?? -1;
      if (before && at >= 0) rows.splice(at, 0, before.rows[at]);
      this.putLiked({ ...list, rows });
    }
    this.around.notice(
      liked
        ? 'Couldn’t like this song. Try again.'
        : 'Couldn’t remove the like. Try again.',
    );
  }

  /** Not everything that YouTube sends says whether a song has a heart. */
  withHeart(song: Song): Song {
    if (song.liked) return song;
    const rows = this.savedList(likedPlace)?.rows ?? [];
    return rows.some(({ id }) => id === song.id)
      ? { ...song, liked: true }
      : song;
  }

  private markLiked(songId: string, liked: boolean): void {
    const mark = (song: Row): Row =>
      song.id === songId ? { ...song, liked } : song;
    this.around.liked(songId, liked);
    for (const [id, playlist] of this.playlists) {
      if (!playlist.rows.some((row) => row.id === songId)) continue;
      const marked = { ...playlist, rows: playlist.rows.map(mark) };
      this.playlists.set(id, marked);
      if (!marked.partial) this.ports.store.write(`playlist:${id}`, marked);
    }
    this.ports.emit({ type: 'liked', songId, liked });
  }

  /** Liked Music changes along with the hearts. */
  private noteLike(songId: string, liked: boolean): void {
    const song = liked ? this.findSong(songId) : null;
    // Deleted first, so that the latest is always the last.
    this.newLikes.delete(songId);
    if (song === undefined) return;
    this.newLikes.set(songId, {
      row: song && {
        ...song,
        liked: true,
        key: `liked-${songId}`,
        playable: true,
      },
      at: this.ports.now(),
    });
    const list = this.savedList(likedPlace);
    if (list) this.putLiked(this.withNewLikes(list));
  }

  private putLiked(list: Playlist): void {
    this.ports.store.write(`playlist:${likedPlace}`, list);
    this.search.forgetLists();
    if (!this.playlists.has(likedPlace)) return;
    this.playlists.set(likedPlace, list);
    this.ports.emit({
      type: 'playlist',
      view: { id: likedPlace, playlist: list, status: 'ready' },
    });
  }

  /** Liked Music with the hearts that YouTube has not put in it yet. */
  private withNewLikes(list: Playlist): Playlist {
    let { rows } = list;
    for (const [songId, { row, at }] of this.newLikes) {
      if (this.ports.now() - at > SETTLES) this.newLikes.delete(songId);
      else if (!row) rows = rows.filter(({ id }) => id !== songId);
      else if (!rows.some(({ id }) => id === songId)) rows = [row, ...rows];
    }
    return rows === list.rows ? list : { ...list, rows };
  }

  /** The same for the hearts in any other list. */
  private withNewHearts(list: Playlist): Playlist {
    if (this.newLikes.size === 0) return list;
    const rows = list.rows.map((song) => {
      const change = this.newLikes.get(song.id);
      if (!change || this.ports.now() - change.at > SETTLES) return song;
      return { ...song, liked: change.row !== null };
    });
    return { ...list, rows };
  }

  /** A song that is on screen or in the queue somewhere. */
  private findSong(songId: string): Song | undefined {
    const inDetail = ({ detail }: { detail: Detail }): Song[] => {
      if (detail.kind === 'grid') return [];
      if (detail.kind === 'home' || detail.kind === 'explore') {
        const shelves = detail.kind === 'home' ? detail.shelves : detail.charts;
        return shelves.flatMap(({ cards, songs }) => [
          ...(songs ?? []),
          ...cards.flatMap(({ song }) => song ?? []),
        ]);
      }
      const top = detail.kind === 'results' ? detail.top?.song : undefined;
      return top ? [top, ...detail.songs] : detail.songs;
    };
    const places: (() => Song[])[] = [
      () => this.around.songs(),
      ...[...this.playlists.values()].map((list) => () => list.rows),
      ...[...this.details.values()].map((known) => () => inDetail(known)),
    ];
    for (const songs of places) {
      const found = songs().find((song) => song.id === songId);
      if (found) return found;
    }
    return undefined;
  }

  // Asking YouTube

  /** The same work is not done twice at the same time. */
  private once(name: string, start: () => Promise<void>): Promise<void> {
    const running = this.loading.get(name);
    if (running) return running;
    const work = start().finally(() => {
      if (this.loading.get(name) === work) this.loading.delete(name);
    });
    this.loading.set(name, work);
    return work;
  }

  /** Changes reach YouTube one after another, in the order they were made. */
  private inOrder<T>(work: () => Promise<T>): Promise<T> {
    const mine = this.sending.then(() => {
      if (this.closed) throw new Error('The account has gone');
      return work();
    });
    this.sending = mine.catch(() => undefined);
    return mine;
  }

  /** Sends a heart or a save. Says whether it has to be taken back: not when
   *  something newer was asked for, or when YouTube has it like this anyway. */
  private async sendChange(
    id: string,
    on: boolean,
    before: boolean,
    send: () => Promise<void>,
  ): Promise<boolean> {
    const known = this.sent.get(id) ?? { on: before, waiting: 0 };
    known.waiting++;
    this.sent.set(id, known);
    const work = this.sending.then(async () => {
      if (this.closed) return;
      await send();
      known.on = on;
    });
    this.sending = work.catch(() => undefined);
    await this.sending;
    known.waiting--;
    if (this.closed || known.waiting > 0) return false;
    this.sent.delete(id);
    return known.on !== on;
  }
}
