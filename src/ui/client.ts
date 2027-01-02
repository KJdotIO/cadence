import {
  batch,
  createEffect,
  createMemo,
  createRoot,
  createSignal,
  on,
  onCleanup,
} from 'solid-js';

import { readPlace, searchPlace, settingsPlace } from '@/engine/places';
import { emptyQueue } from '@/engine/queue';
import { readSettings, type Settings } from '@/engine/settings';
import { readSide, readSidebar } from '@/engine/sidebar';

import type {
  AccountsState,
  Card,
  Chapter,
  DetailView,
  EngineEvent,
  LibraryView,
  PlaylistView,
  Song,
  Sleep,
  Snapshot,
  Sort,
  Downloads,
  LocalView,
  Update,
} from '@/engine/types';
import type { Commands, ShellEvent } from '@/shell/commands';

/** What the interface shows, and how it asks for things to happen. */

// This module holds everything that is known. A changed copy of it would know
// nothing, so in dev mode the whole window starts again instead.
import.meta.hot?.accept(() => window.location.reload());

export type Panel = 'lyrics' | 'queue' | null;

export type Bridge = {
  platform: string;
  /** Adds the folders among dropped files. Not there in the demo. */
  dropFolders?: (files: File[]) => void;
  send: (name: string, args: unknown[]) => Promise<unknown>;
  listen: (hear: (event: EngineEvent | ShellEvent) => void) => void;
};

let bridge: Bridge;

const empty: Snapshot = {
  blocked: [],
  episodes: [],
  settings: readSettings(null),
  session: 'starting',
  player: {
    status: 'idle',
    uid: null,
    song: null,
    hasVideo: false,
    position: 0,
    at: 0,
    duration: 0,
    volume: 80,
    muted: false,
  },
  queue: emptyQueue,
  library: {
    playlists: [],
    albums: [],
    artists: [],
    status: { playlists: 'loading', albums: 'loading', artists: 'loading' },
    sidebar: readSidebar(),
  },
  lyrics: null,
  sorts: {},
};

const [session, setSession] = createSignal(empty.session);
const [player, setPlayer] = createSignal(empty.player);
const [queue, setQueue] = createSignal(empty.queue);
const [library, setLibrary] = createSignal(empty.library);
const [lyrics, setLyrics] = createSignal(empty.lyrics);
const [sorts, setSorts] = createSignal(empty.sorts);
const [views, setViews] = createSignal<Record<string, PlaylistView>>({});
const [details, setDetails] = createSignal<Record<string, DetailView>>({});
const [likes, setLikes] = createSignal<ReadonlyMap<string, boolean>>(new Map());
export type NoticeAction = { label: string; run: () => void };

export type Notice = {
  id: number;
  text: string;
  tone?: 'default' | 'error';
  action?: NoticeAction;
  undo?: boolean;
};

type NoticeOptions = {
  tone?: 'default' | 'error';
  action?: NoticeAction;
  undo?: boolean;
};

let nextNoticeId = 1;

const [notice, setNotice] = createSignal<Notice | null>(null);
const [episodes, setEpisodes] = createSignal(empty.episodes);
const [blocked, setBlocked] = createSignal(empty.blocked);
export { blocked };
const [settings, setSettings] = createSignal(empty.settings);
const [version, setVersion] = createSignal('');
const [update, setUpdate] = createSignal<Update | null>(null);
const [local, setLocal] = createSignal<LocalView>({
  folders: [],
  songs: [],
  scanning: false,
  playlists: [],
});
const [downloads, setDownloads] = createSignal<Downloads>({
  folder: '',
  saved: {},
  bytes: 0,
  pending: [],
  failed: [],
});
const [accounts, setAccounts] = createSignal<AccountsState>({
  active: 'default',
  list: [],
});
/** Increments whenever the active account changes, so account-specific pages
 *  remount cleanly and late replies from the previous account are dropped. */
const [generation, setGeneration] = createSignal(0);
/** Counts requests to jump straight to the Accounts section in Settings. */
const [accountsFocus, setAccountsFocus] = createSignal(0);
const [known, setKnown] = createSignal(false);

export const openAccountsSettings = (): void => {
  show(settingsPlace);
  setAccountsFocus((count) => count + 1);
};

/** Pages visited in this window, and which one is open. */
const MOST_STEPS = 50;
const [path, setPath] = createSignal<{ steps: string[]; at: number }>({
  steps: [],
  at: -1,
});
/** The address of the open page. */
const place = createRoot(() =>
  createMemo<string | null>(() => path().steps[path().at] ?? null),
);
/** Where each page was left. */
export const scrolls = new Map<string, number>();
/** And each shelf on it, by its title. */
export const sides = new Map<string, Map<string, number>>();

/** The next window opens on this page. On music, though, not on settings. */
const keepPlace = (id: string) => {
  if (id !== settingsPlace) void send('place', id);
};

/** Playlists open where they were left. Other pages do so only on the way
 *  back, as in a browser. */
export const show = (id: string, replace = false): void => {
  if (id === place()) return;
  if (readPlace(id).kind !== 'playlist') scrolls.delete(id);
  sides.delete(id);
  const { steps, at } = path();
  const before = steps.slice(0, replace ? at : at + 1).slice(-MOST_STEPS);
  setPath({ steps: [...before, id], at: before.length });
  keepPlace(id);
};

/** The cover of the page that was just left, to go back to its place. */
type Landing = { id: string; from: DOMRect; picture: string };
let landing: Landing | null = null;
export const takeLanding = (): Landing | null => {
  const mine = landing;
  landing = null;
  return mine;
};

export const canStep = (by: number): boolean =>
  path().steps[path().at + by] !== undefined;
export const step = (by: number): void => {
  if (!canStep(by)) return;
  const { steps, at } = path();
  const cover = document.querySelector('[data-cover]');
  const pictures = cover?.querySelectorAll('img') ?? [];
  landing =
    cover && pictures.length === 1
      ? {
          id: steps[at],
          from: cover.getBoundingClientRect(),
          picture: pictures[0].currentSrc,
        }
      : null;
  setPath({ steps, at: at + by });
  keepPlace(steps[at + by]);
};

/** Forgets a page that is no longer there. */
export const leave = (id: string): void => {
  const { steps, at } = path();
  const others = (all: string[]) => all.filter((step) => step !== id);
  setPath({
    steps: others(steps),
    at: others(steps.slice(0, at + 1)).length - 1,
  });
};

/** Now Playing opens as it was left: the picture alone, or with something
 *  beside it. */
const [panel, showPanel] = createSignal<Panel>(null);
export { panel };
export const setPanel = (to: Panel): void => {
  if (to === panel()) return;
  showPanel(to);
  void send('panel', to);
};

/** Counts up when somebody asks for the search field. */
const [searchCalls, setSearchCalls] = createSignal(0);
export { searchCalls };
export const openSearch = (): void => {
  const open = place();
  if (!open || readPlace(open).kind !== 'search') show(searchPlace());
  setSearchCalls((count) => count + 1);
};

/** What is known about a page before it arrives, from the card that led to
 *  it, and where that card's picture was. */
type Hint = { card: Card; from: DOMRect | null };
let hint: Hint | null = null;
/** Where the picture of each opened card was. The same album can be on a page
 *  twice, and its cover goes back to the one that was clicked. */
export const homes = new Map<string, DOMRect>();
export const showCard = (card: Card, picture: Element | null): void => {
  if (card.song) {
    void send('playSong', card.song);
    return;
  }
  const from = picture?.getBoundingClientRect() ?? null;
  if (from) homes.set(card.id, from);
  hint = { card, from };
  show(card.id);
};
/** Each hint is for one visit. */
export const takeHint = (id: string): Hint | null => {
  const mine = hint?.card.id === id ? hint : null;
  hint = null;
  return mine;
};

export {
  accounts,
  accountsFocus,
  details,
  episodes,
  generation,
  known,
  library,
  downloads,
  local,
  lyrics,
  notice,
  place,
  player,
  queue,
  session,
  settings,
  update,
  version,
  views,
};
/** Whether there is a network, and whether it has only just come back. */
const [online, setOnline] = createSignal(navigator.onLine);
const [back, setBack] = createSignal(false);
export { back };
/** Nothing that needs the internet can be used now. */
const [sleep, setSleep] = createSignal<Sleep>(null);
/** When the music stops by itself. */
export { sleep };

export const offline = (): boolean => !online() || session() === 'offline';

const [moved, setMoved] = createSignal('');
/** Where a song went in the queue, for somebody who cannot see it. */
export { moved };
/** Moves a song to a place in the queue. */
export const move = (uid: number, to: number): void => {
  const { entries, index } = queue();
  const title = entries.find((entry) => entry.uid === uid)?.song.title;
  void send('move', uid, to - index - 1);
  setMoved(`${title}, ${to - index} of ${entries.length - 1 - index} to come`);
};

export const dismiss = () => setNotice(null);
export const say = (text: string, options?: NoticeOptions): void => {
  const undo = options?.undo === true;
  const action =
    options?.action ??
    (undo ? { label: 'Undo', run: () => void send('undo') } : undefined);
  setNotice({
    id: nextNoticeId++,
    text,
    tone: options?.tone ?? 'default',
    action,
    undo,
  });
};

export const isLiked = (song: Song): boolean =>
  likes().get(song.id) ?? song.liked === true;

const savedIds = createRoot(() =>
  createMemo(() => {
    const { albums, artists, playlists } = library();
    return new Set([albums, artists, playlists].flat().map(({ id }) => id));
  }),
);
/** A playlist that can be changed. */
export const isOwn = (id: string): boolean =>
  library().playlists.some((card) => card.id === id && card.own === true);

const sameCards = (before: unknown[], now: unknown[]) =>
  before.length === now.length && before.every((one, i) => one === now[i]);

/** What the sidebar has under Search. */
export const side = createRoot(() =>
  createMemo(() => readSide(library()), undefined, {
    // The library is often read again without a change. A drag goes on then.
    equals: (before, now) =>
      sameCards(before.pages, now.pages) && sameCards(before.cards, now.cards),
  }),
);

const [editing, setEditing] = createSignal(false);
/** Whether the sidebar is being changed, and shows what else could be in it. */
export { editing, setEditing };

const [arranged, setArranged] = createSignal('');
/** Where something went in the sidebar, for somebody who cannot see it. */
export { arranged };
/** Moves something in the sidebar, among the others of its kind. */
export const arrange = (
  all: { id: string; title: string }[],
  from: number,
  to: number,
): void => {
  const one = all[from];
  void send(
    'arrange',
    all
      .toSpliced(from, 1)
      .toSpliced(to, 0, one)
      .map(({ id }) => id),
  );
  setArranged(`${one.title}, ${to + 1} of ${all.length}`);
};

/** The library can still be on its way when a page already says so. */
export const isSaved = (id: string): boolean => {
  if (savedIds().has(id)) return true;
  const detail = details()[id]?.detail;
  return (
    views()[id]?.playlist?.saved === true ||
    (detail?.kind === 'artist' && detail.followed === true)
  );
};

/** Covers that did not change stay the same objects, so only what is new is
 *  drawn. */
const keepCards = (before: Card[], after: Card[]): Card[] => {
  const known = new Map(before.map((card) => [card.id, card]));
  return after.map((card) => {
    const old = known.get(card.id);
    return old && JSON.stringify(old) === JSON.stringify(card) ? old : card;
  });
};
const keepLibrary = (next: LibraryView) => {
  const { albums, artists, playlists, sidebar } = library();
  setLibrary({
    albums: keepCards(albums, next.albums),
    artists: keepCards(artists, next.artists),
    playlists: keepCards(playlists, next.playlists),
    status: next.status,
    sidebar: {
      ...next.sidebar,
      added: keepCards(sidebar.added, next.sidebar.added),
    },
  });
};

/** Pages kept here. The engine gives any other back in a moment. */
const MOST_VIEWS = 8;
const keep = <T extends { id: string }>(all: Record<string, T>, view: T) => {
  const { [view.id]: _, ...others } = all;
  const old = Object.entries(others);
  const spare = old.length + 1 - MOST_VIEWS;
  // The open page stays, however old it is.
  const kept = old.filter(([id], i) => i >= spare || id === place());
  return { ...Object.fromEntries(kept), [view.id]: view };
};
const keepView = (view: PlaylistView) => setViews(keep(views(), view));
/** What did not change stays the same object, so nothing is drawn again. */
const keepDetail = (view: DetailView) => {
  const before = details()[view.id]?.detail ?? null;
  const same = JSON.stringify(before) === JSON.stringify(view.detail);
  if (!same && before?.kind === 'home' && view.detail?.kind === 'home') {
    // It arrives in parts. Shelves that are there already stay as they are.
    const old = new Map(
      before.shelves.map((shelf) => [JSON.stringify(shelf), shelf]),
    );
    const shelves = view.detail.shelves.map(
      (shelf) => old.get(JSON.stringify(shelf)) ?? shelf,
    );
    view = { ...view, detail: { kind: 'home', shelves } };
  }
  setDetails(keep(details(), same ? { ...view, detail: before } : view));
};

const failed = () => say('That didn’t work. Try again.', { tone: 'error' });

export const send = async <Name extends keyof Commands>(
  name: Name,
  ...args: Parameters<Commands[Name]>
): Promise<unknown> => bridge.send(name, args).catch(failed);

/** Shows the choice at once. The engine remembers it. */
export const choose = <Name extends keyof Settings>(
  name: Name,
  value: Settings[Name],
): void => {
  setSettings({ ...settings(), [name]: value });
  void send('set', name, value);
};

const usual: Sort = { by: 'order', down: false };
export const sortOf = (id: string): Sort => sorts()[id] ?? usual;
export const sort = (id: string, to: Sort): void => {
  setSorts({ ...sorts(), [id]: to });
  void send('sort', id, to.by, to.down);
};

/** Shows a playlist from what is saved, while a newer copy is fetched. */
export const openPlaylist = async (id: string): Promise<void> => {
  const mine = generation();
  const view = (await send('openPlaylist', id)) as PlaylistView | undefined;
  if (mine !== generation()) return;
  // A newer copy may have arrived first.
  if (view && (view.playlist || !views()[id]?.playlist)) {
    keepView(view);
  }
};

/** The same for every other page that YouTube fills. */
export const openDetail = async (id: string): Promise<void> => {
  const mine = generation();
  const view = (await send('openDetail', id)) as DetailView | undefined;
  if (mine !== generation()) return;
  if (view && (view.detail || !details()[id]?.detail)) keepDetail(view);
};

/** Whether you are in Cadence, and not in another app beside it. */
const [attended, setAttended] = createSignal(document.hasFocus());
export { attended };

let followers = 0;
/** Keeps exact time while you work in another app, for as long as the caller
 *  is on the page. For lyrics. */
export const keepTime = (): void => {
  followers += 1;
  onCleanup(() => (followers -= 1));
};

/** Chromium gives back some 150 MB of drawing memory once nothing has been
 *  drawn for a second, so beside another app the seek bar moves this often. */
const GLANCE = 5000;

/** With lighter graphics it moves as often as the time beside it. */
const SECOND = 990;

/** The bar has to be at its end when the song is. */
const CLOSE = 10;
const pace = () => {
  if (followers > 0) return 0;
  if (!attended()) {
    return player().duration - position() < CLOSE ? SECOND : GLANCE;
  }
  return settings().lighter ? SECOND : 0;
};

const [clock, setClock] = createSignal(Date.now());
createRoot(() => {
  // Four times a second is less than a pixel of the seek bar. A hidden window
  // needs none at all.
  setInterval(() => {
    if (player().status !== 'playing' || document.hidden) return;
    const now = Date.now();
    if (now - clock() >= pace()) setClock(now);
  }, 250);
  const back = () => setClock(Date.now());
  document.addEventListener('visibilitychange', back);
  window.addEventListener('blur', () => setAttended(false));
  window.addEventListener('focus', () => {
    setAttended(true);
    back();
  });
});

/** Seconds into the song, worked out between the player's reports. */
export const position = (): number => {
  const now = player();
  if (now.status !== 'playing') return now.position;
  const later =
    now.position + (Math.max(0, clock() - now.at) * (now.speed ?? 1)) / 1000;
  return now.duration > 0 ? Math.min(later, now.duration) : later;
};

/** How far lyrics are moved for one song, on top of the setting for all. */
const NUDGES = 'lyrics-nudges';
const [nudges, setNudges] = createSignal<Record<string, number>>(
  JSON.parse(localStorage.getItem(NUDGES) ?? '{}') as Record<string, number>,
);
export const nudge = (): number => nudges()[player().song?.id ?? ''] ?? 0;
export const setNudge = (ms: number): void => {
  const id = player().song?.id;
  if (!id) return;
  const { [id]: _, ...others } = nudges();
  const next = ms === 0 ? others : { ...others, [id]: ms };
  localStorage.setItem(NUDGES, JSON.stringify(next));
  setNudges(next);
};
/** Milliseconds that the lines of this song are moved altogether. */
export const lyricsShift = (): number => settings().lyricsDelay + nudge();

/** The parts of the episode or video that plays, if it has any. */
const [chapters, setChapters] = createSignal<Chapter[]>([]);
export { chapters };
createRoot(() => {
  const video = createMemo(() => {
    const { song } = player();
    return song?.kind ? (song.episodeId ?? song.id) : null;
  });
  createEffect(
    on(video, (id) => {
      setChapters([]);
      if (!id) return;
      void send('chapters', id).then(
        (found) => video() === id && setChapters((found as Chapter[]) ?? []),
      );
    }),
  );
});

/**
 * Where the song is this instant. `position` steps a few times a second, which
 * would start an animation late by a different amount each time.
 */
export const exact = (): number => {
  const { status, position: from, at, speed } = player();
  return status === 'playing'
    ? from + ((Date.now() - at) * (speed ?? 1)) / 1000
    : from;
};

/** Goes to a moment at once, without waiting for the player to say so. */
export const seek = (seconds: number): void => {
  const now = Date.now();
  batch(() => {
    setPlayer({ ...player(), position: Math.max(0, seconds), at: now });
    setClock(now);
  });
  void send('seek', seconds);
};

type Listener = (event: ShellEvent) => void;
const listeners = new Set<Listener>();
/** Hears what the menus and the small player ask, also from before. */
export const dropFolders = (files: File[]) => bridge.dropFolders?.(files);

export const onShell = (hear: Listener) => {
  listeners.add(hear);
  void send('opened').then((event) => event && hear(event as ShellEvent));
  return () => listeners.delete(hear);
};

const take = (snapshot: Snapshot) =>
  batch(() => {
    setEpisodes(snapshot.episodes);
    setBlocked(snapshot.blocked);
    setSettings(snapshot.settings);
    setSleep(snapshot.sleep ?? null);
    setVersion(snapshot.version ?? '');
    setUpdate(snapshot.update ?? null);
    if (snapshot.local) setLocal(snapshot.local);
    if (snapshot.downloads) setDownloads(snapshot.downloads);
    setAccounts(snapshot.accounts ?? { active: 'default', list: [] });
    setSession(snapshot.session);
    setPlayer(snapshot.player);
    setQueue(snapshot.queue);
    setLibrary(snapshot.library);
    setLyrics(snapshot.lyrics);
    setSorts(snapshot.sorts);
    // The snapshot has every like in it already.
    setLikes(new Map<string, boolean>());
    showPanel(snapshot.panel ?? null);
    if (!place() && snapshot.place) {
      setPath({ steps: [snapshot.place], at: 0 });
    }
    setClock(Date.now());
    setKnown(true);
  });

const reload = async () => {
  take((await bridge.send('snapshot', [])) as Snapshot);
};

export const connect = async (to: Bridge): Promise<void> => {
  bridge = to;
  let gone: ReturnType<typeof setTimeout> | undefined;
  window.addEventListener('offline', () => {
    clearTimeout(gone);
    setBack(false);
    setOnline(false);
  });
  window.addEventListener('online', () => {
    setOnline(true);
    setBack(true);
    gone = setTimeout(() => setBack(false), 3000);
    // Whatever failed meanwhile is asked for again, without being told.
    void send('reconnect');
    for (const id of Object.keys(views())) void openPlaylist(id);
    for (const id of Object.keys(details())) void openDetail(id);
    void send('openLibrary');
  });
  bridge.listen((event) => {
    switch (event.type) {
      case 'session':
        setSession(event.session);
        // Pages opened before YouTube was ready still need fetching.
        if (event.session === 'ready') {
          for (const id of Object.keys(views())) void openPlaylist(id);
          for (const id of Object.keys(details())) void openDetail(id);
        }
        break;
      case 'episodes':
        setEpisodes(event.episodes);
        break;
      case 'blocked':
        setBlocked(event.blocked);
        break;
      case 'settings':
        setSettings(event.settings);
        break;
      case 'player':
        batch(() => {
          setPlayer(event.player);
          setClock(Date.now());
        });
        break;
      case 'queue':
        setQueue(event.queue);
        break;
      case 'library':
        keepLibrary(event.library);
        break;
      case 'playlist':
        keepView(event.view);
        break;
      case 'detail':
        keepDetail(event.view);
        break;
      case 'lyrics':
        setLyrics(event.lyrics);
        break;
      case 'forgotten':
        batch(() => {
          setEpisodes([]);
          setBlocked([]);
          setGeneration((count) => count + 1);
          setPath({ steps: [], at: -1 });
          showPanel(null);
          scrolls.clear();
          sides.clear();
          homes.clear();
          setViews({});
          setDetails({});
          setSorts({});
          setLikes(new Map<string, boolean>());
          setNotice(null);
        });
        break;
      case 'sleep':
        setSleep(event.sleep);
        break;
      case 'liked':
        setLikes(new Map(likes()).set(event.songId, event.liked));
        break;
      case 'notice':
        say(event.text, { undo: event.undo === true, tone: event.tone });
        break;
      case 'update': {
        const previous = update()?.install.step;
        setUpdate(event.update);
        if (event.update?.install.step === 'failed' && previous !== 'failed') {
          say('Update failed. Try again in Settings.', {
            tone: 'error',
            action: {
              label: 'Open Settings',
              run: () => show(settingsPlace),
            },
          });
        }
        break;
      }
      case 'local':
        setLocal(event.local);
        break;
      case 'downloads':
        setDownloads(event.downloads);
        break;
      case 'accounts':
        setAccounts(event.accounts);
        break;
      case 'switched': {
        const stayInSettings = place() === settingsPlace;
        batch(() => {
          setGeneration((count) => count + 1);
          scrolls.clear();
          sides.clear();
          homes.clear();
          setViews({});
          setDetails({});
          setLikes(new Map<string, boolean>());
          setNotice(null);
          setPath(
            stayInSettings
              ? { steps: [settingsPlace], at: 0 }
              : event.snapshot.place
                ? { steps: [event.snapshot.place], at: 0 }
                : { steps: [], at: -1 },
          );
          take(event.snapshot);
        });
        break;
      }
      case 'refresh':
        void reload();
        break;
      default:
        for (const hear of listeners) hear(event);
    }
  });
  await reload();
};
