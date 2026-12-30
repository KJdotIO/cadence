import { isSafeAccountId } from './accounts';

import type { SidePage } from '@/engine/sidebar';
import type {
  AccountsState,
  Card,
  Details,
  Downloads,
  LocalView,
  PlaylistWords,
  Repeat,
  Snapshot,
  Song,
  Sort,
  Update,
} from '@/engine/types';

/** What a pasted link turned out to be. */
export type Opened =
  | { place: string }
  | { words: string }
  | { played: true }
  | { problem: string };

/** What the shell asks of the interface. */
export type ShellEvent =
  | { type: 'show'; panel: 'lyrics' | 'queue' | 'art' }
  | { type: 'go'; place: string }
  | { type: 'step'; by: number }
  | { type: 'refresh' }
  | { type: 'update'; update: Update | null }
  | { type: 'local'; local: LocalView }
  | { type: 'downloads'; downloads: Downloads }
  | { type: 'accounts'; accounts: AccountsState }
  | { type: 'switched'; snapshot: Snapshot }
  | { type: 'remove-account' };

/**
 * Everything the interface can ask for. Messages are checked on arrival: the
 * page is ours, but it shows text and pictures from elsewhere.
 */
export type Commands = {
  snapshot: () => void;
  /** The window listens now. Answers with what it was opened for. */
  opened: () => void;
  openPlaylist: (id: string) => void;
  /** Every other page that YouTube fills. */
  openDetail: (id: string) => void;
  find: (typed: string) => void;
  suggest: (typed: string) => void;
  match: (typed: string) => void;
  shows: (typed: string) => void;
  chapters: (videoId: string) => void;
  searches: () => void;
  /** What was played lately. */
  played: () => void;
  noteSearch: (words: string) => void;
  noteChoice: (card: Card) => void;
  forgetSearches: () => void;
  /** Remembers which page is open, for the next window. */
  place: (id: string) => void;
  /** What stands beside the picture in Now Playing. */
  panel: (panel: 'lyrics' | 'queue' | null) => void;
  refreshPlaylist: (id: string) => void;
  refreshDetail: (id: string) => void;
  openLibrary: () => void;
  loadLibrary: () => void;
  /** Saves an album or a playlist, or follows an artist. */
  save: (card: Card, on: boolean) => void;
  pin: (card: Card, on: boolean, quiet: boolean) => void;
  pinPage: (id: SidePage, on: boolean, quiet: boolean) => void;
  arrange: (ids: string[]) => void;
  /** Makes a playlist, with a cover and a first song or without them. */
  newPlaylist: (
    words: PlaylistWords,
    cover: string | null,
    songs: Song[],
  ) => void;
  editPlaylist: (
    id: string,
    words: PlaylistWords,
    cover: string | null,
  ) => void;
  deletePlaylist: (id: string) => void;
  /** Songs that may suit a playlist. */
  offers: (id: string) => void;
  /** `quiet` when the interface shows it itself. */
  addTo: (id: string, song: Song, quiet: boolean) => void;
  removeFrom: (id: string, key: string, quiet: boolean) => void;
  playList: (id: string, key: string | null, shuffle: boolean) => void;
  playSong: (song: Song) => void;
  hear: (song: Song) => void;
  setPodcastSpeed: (rate: number) => void;
  startAgain: (song: Song) => void;
  markPlayed: (id: string) => void;
  blockArtist: (id: string | null, name: string, on: boolean) => void;
  startRadio: (song: Song) => void;
  playCard: (card: Card, shuffle: boolean) => void;
  jump: (uid: number) => void;
  toggle: () => void;
  next: () => void;
  previous: () => void;
  seek: (seconds: number) => void;
  setVolume: (percent: number) => void;
  setMuted: (muted: boolean) => void;
  setShuffle: (on: boolean) => void;
  setRepeat: (repeat: Repeat) => void;
  add: (songs: Song[], last: boolean) => void;
  /** All the songs of a playlist or an album. */
  addList: (id: string, last: boolean) => void;
  remove: (uid: number) => void;
  move: (uid: number, place: number) => void;
  clearWaiting: () => void;
  undo: () => void;
  like: (songId: string, liked: boolean) => void;
  retryLyrics: () => void;
  signIn: () => void;
  signOut: () => void;
  switchAccount: (id: string) => void;
  addAccount: () => void;
  removeAccount: (id: string) => void;
  /** Answers with what to show for a pasted link, as `Opened`. */
  openLink: (link: string) => void;
  /** Plays the songs of a playlist or an album that are files here. */
  playDownloaded: (id: string) => void;
  /** Stops the music after these minutes, after this song with -1. */
  sleep: (minutes: number) => void;
  /** Changes one of the settings. The engine checks that it exists. */
  set: (name: string, value: string | boolean | number) => void;
  /** How much is remembered about what somebody did. */
  kept: () => void;
  forgetHeard: () => void;
  /** Opens the page of this project, in the browser. */
  project: () => void;
  /** Opens the newer release page on GitHub, in the browser. */
  openUpdate: () => void;
  /** Downloads and checks the newer version. */
  installUpdate: () => void;
  /** Quits, puts the newer version in place and opens it. */
  restartToUpdate: () => void;
  /** Dismisses the floating notice for the current newer version. */
  dismissUpdate: () => void;
  /** Asks for a folder of music and adds it. */
  addFolder: () => void;
  /** Asks for music files and adds them one by one. */
  addFiles: () => void;
  /** Takes a file that was added by itself off the list. */
  removeFile: (songId: string) => void;
  removeFolder: (folder: string) => void;
  rescanFolders: () => void;
  /** All songs on this Mac, or those of one Mac playlist, from the one given. */
  playLocal: (
    listId: string | null,
    songId: string | null,
    shuffle: boolean,
  ) => void;
  /** Answers with the file's `Details`. */
  songDetails: (songId: string) => void;
  /** `cover` is a JPEG in base64, `''` to remove it, `null` to leave it. */
  editDetails: (songId: string, details: Details, cover: string | null) => void;
  revealSong: (songId: string) => void;
  /** Keeps songs from YouTube Music as files. */
  download: (songs: Song[]) => void;
  /** All the songs of a playlist or an album. */
  downloadList: (id: string) => void;
  stopDownloads: () => void;
  cancelDownloads: (ids: string[]) => void;
  retryDownloads: () => void;
  forgetFailedDownloads: () => void;
  /** Answers with every downloaded song, as `Downloaded`. */
  downloadedSongs: () => void;
  /** All downloads, from the one given. */
  playDownloads: (songId: string | null, shuffle: boolean) => void;
  /** The network is back. */
  reconnect: () => void;
  /** Puts the files of downloaded songs in the Bin. */
  removeDownloads: (ids: string[]) => void;
  chooseDownloadFolder: () => void;
  showDownloads: () => void;
  /** Saves a copy of a file wherever somebody says. */
  exportSong: (songId: string) => void;
  newMacPlaylist: (
    title: string,
    description: string,
    cover: string | null,
    songs: Song[],
  ) => void;
  /** `cover` is a JPEG in base64, `''` to remove it, `null` to leave it. */
  editMacPlaylist: (
    id: string,
    title: string,
    description: string,
    cover: string | null,
  ) => void;
  deleteMacPlaylist: (id: string) => void;
  addToMacPlaylist: (id: string, songs: Song[]) => void;
  removeFromMacPlaylist: (id: string, songId: string) => void;
  /** Copies the address of something on YouTube Music. */
  copy: (link: string) => void;
  sort: (id: string, by: Sort['by'], down: boolean) => void;
  showWindow: (panel: 'lyrics' | 'queue' | 'art' | null) => void;
};

type Check = (value: unknown) => boolean;

const text: Check = (value) => typeof value === 'string' && value.length < 300;
/** The name of a full shelf has YouTube's own long code in it. */
const address: Check = (value) =>
  typeof value === 'string' && value.length < 1000;
const finite: Check = (value) => Number.isFinite(value);
const flag: Check = (value) => typeof value === 'boolean';
const orNull =
  (check: Check): Check =>
  (value) =>
    value === null || check(value);
const song: Check = (value) => {
  const { id, title, artists, duration } = (value ?? {}) as Partial<Song>;
  return (
    text(id) &&
    typeof title === 'string' &&
    typeof duration === 'number' &&
    Array.isArray(artists) &&
    artists.every((name) => typeof name === 'string')
  );
};
/** The id of something on YouTube, which goes into an address. */
const video: Check = (value) =>
  song(value) && /^[A-Za-z0-9_-]{11}$/.test((value as Song).id);
const videos: Check = (value) => Array.isArray(value) && value.every(video);
const songs: Check = (value) => Array.isArray(value) && value.every(song);
const names: Check = (value) => Array.isArray(value) && value.every(text);
const words: Check = (value) => {
  const { title, description, visibility } = (value ??
    {}) as Partial<PlaylistWords>;
  return (
    text(title) &&
    typeof description === 'string' &&
    description.length <= 5000 &&
    ['private', 'unlisted', 'public'].includes(visibility as string)
  );
};
/** A picture in base64. YouTube takes up to 10 MB. */
const picture: Check = (value) =>
  typeof value === 'string' &&
  value.length < 10_000_000 &&
  /^[A-Za-z0-9+/]+=*$/.test(value);
const newCover: Check = (value) =>
  value === null || value === '' || picture(value);
/** A description, as long as YouTube allows one to be. */
const about: Check = (value) =>
  typeof value === 'string' && value.length <= 5000;
const shortText: Check = (value) =>
  typeof value === 'string' && value.length < 1000;
const count: Check = (value) =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0;
const details: Check = (value) => {
  const one = (value ?? {}) as Partial<Details>;
  return (
    text(one.title) &&
    names(one.artists) &&
    [one.album, one.albumArtist, one.genre].every(shortText) &&
    count(one.year) &&
    count(one.track)
  );
};
const KINDS: Record<Card['kind'], true> = {
  artist: true,
  album: true,
  playlist: true,
  podcast: true,
  episode: true,
  song: true,
  video: true,
};

const card: Check = (value) => {
  const { id, title, kind, song: one } = (value ?? {}) as Partial<Card>;
  return (
    text(id) &&
    typeof title === 'string' &&
    typeof kind === 'string' &&
    Object.hasOwn(KINDS, kind) &&
    (one === undefined || song(one))
  );
};

const checks: Record<keyof Commands, Check[]> = {
  snapshot: [],
  opened: [],
  openPlaylist: [text],
  openDetail: [address],
  find: [text],
  suggest: [text],
  match: [text],
  shows: [text],
  chapters: [text],
  searches: [],
  played: [],
  noteSearch: [text],
  noteChoice: [card],
  forgetSearches: [],
  place: [address],
  panel: [orNull((value) => value === 'lyrics' || value === 'queue')],
  refreshPlaylist: [text],
  refreshDetail: [address],
  openLibrary: [],
  loadLibrary: [],
  save: [card, flag],
  pin: [card, flag, flag],
  pinPage: [text, flag, flag],
  arrange: [(value) => Array.isArray(value) && value.every(text)],
  newPlaylist: [words, orNull(picture), videos],
  editPlaylist: [text, words, orNull(picture)],
  deletePlaylist: [text],
  offers: [text],
  addTo: [text, song, flag],
  removeFrom: [text, text, flag],
  playList: [text, orNull(text), flag],
  playSong: [song],
  hear: [song],
  setPodcastSpeed: [finite],
  startAgain: [song],
  markPlayed: [text],
  blockArtist: [orNull(text), text, flag],
  startRadio: [song],
  playCard: [card, flag],
  jump: [finite],
  toggle: [],
  next: [],
  previous: [],
  seek: [finite],
  setVolume: [finite],
  setMuted: [flag],
  setShuffle: [flag],
  setRepeat: [(value) => ['off', 'all', 'one'].includes(value as string)],
  add: [(value) => Array.isArray(value) && value.every(song), flag],
  addList: [text, flag],
  remove: [finite],
  move: [finite, finite],
  clearWaiting: [],
  undo: [],
  like: [text, flag],
  retryLyrics: [],
  signIn: [],
  signOut: [],
  switchAccount: [isSafeAccountId],
  addAccount: [],
  removeAccount: [isSafeAccountId],
  openLink: [address],
  playDownloaded: [text],
  sleep: [finite],
  set: [text, (value) => flag(value) || text(value) || finite(value)],
  kept: [],
  forgetHeard: [],
  project: [],
  openUpdate: [],
  addFolder: [],
  addFiles: [],
  removeFile: [text],
  removeFolder: [address],
  rescanFolders: [],
  playLocal: [orNull(text), orNull(text), flag],
  songDetails: [text],
  editDetails: [text, details, newCover],
  revealSong: [text],
  download: [(value) => Array.isArray(value) && value.every(video)],
  downloadList: [text],
  stopDownloads: [],
  cancelDownloads: [names],
  retryDownloads: [],
  forgetFailedDownloads: [],
  downloadedSongs: [],
  playDownloads: [orNull(text), flag],
  reconnect: [],
  removeDownloads: [names],
  chooseDownloadFolder: [],
  showDownloads: [],
  exportSong: [text],
  newMacPlaylist: [text, about, orNull(picture), songs],
  editMacPlaylist: [text, text, about, newCover],
  deleteMacPlaylist: [text],
  addToMacPlaylist: [text, songs],
  removeFromMacPlaylist: [text, text],
  installUpdate: [],
  restartToUpdate: [],
  dismissUpdate: [],
  copy: [
    (value) =>
      address(value) &&
      ['https://music.youtube.com/', 'https://youtu.be/'].some((start) =>
        (value as string).startsWith(start),
      ),
  ],
  sort: [
    text,
    (value) =>
      ['order', 'title', 'artist', 'album', 'length'].includes(value as string),
    flag,
  ],
  showWindow: [
    orNull((value) => ['lyrics', 'queue', 'art'].includes(value as string)),
  ],
};

export const isCommand = (
  name: unknown,
  args: unknown,
): name is keyof Commands => {
  if (typeof name !== 'string' || !Object.hasOwn(checks, name)) return false;
  const wanted = checks[name as keyof Commands];
  return (
    Array.isArray(args) &&
    args.length === wanted.length &&
    wanted.every((check, i) => check(args[i]))
  );
};
