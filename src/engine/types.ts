import type { Block } from './blocked';
import type { Only } from './places';
import type { Settings } from './settings';

/** Everything the engine, the interface and the player agree on. */

export const podcastSpeeds = [1, 1.25, 1.5, 1.75, 2, 0.75];

export type EpisodePlace = { song: Song; position: number };

export type Song = {
  kind?: 'episode' | 'video';
  /** Original ID when the episode was opened as a file. */
  episodeId?: string;
  /** What the player plays. The same song can be in a list more than once. */
  id: string;
  title: string;
  artists: string[];
  /** One for each artist, or `null` for an artist without a page. */
  artistIds?: (string | null)[];
  album?: string;
  albumId?: string;
  /** Of an episode: how long ago it came out, as YouTube writes it. */
  when?: string;
  /** Of an episode: what it is about. */
  about?: string;
  /** "14m plays", as YouTube writes it. */
  plays?: string;
  /** Seconds. */
  duration: number;
  /** An image address. `{size}` stands for the width wanted, in pixels. */
  art?: string;
  /** A sharper picture that YouTube may or may not have. */
  sharp?: string;
  explicit?: boolean;
  liked?: boolean;
};

/** A song in a playlist. `key` tells two copies of the same song apart. */
export type Row = Song & {
  key: string;
  playable: boolean;
  /** Its place on the album. */
  number?: number;
};

/** Something to open or play, in search results and on shelves. */
export type Card = {
  kind:
    | 'artist'
    | 'album'
    | 'playlist'
    | 'podcast'
    | 'episode'
    | 'song'
    | 'video';
  id: string;
  title: string;
  /** "Album", in the language of the account. */
  label?: string;
  about?: string;
  art?: string;
  explicit?: boolean;
  /** What to play, when it is not a page of its own. */
  song?: Row;
  credits?: Pick<Song, 'artists' | 'artistIds'>;
  /** YouTube saves an album as a playlist, under this other name. */
  playlistId?: string;
  /** A playlist of the account itself, which can be changed. */
  own?: boolean;
};

export type Shelf = {
  title: string;
  /** What the title is about: "Similar to", above an artist's name. */
  over?: string;
  cards: Card[];
  /** Songs in place of covers. */
  songs?: Row[];
  /** The page with the rest of it. */
  more?: string;
  /** Worth bigger covers than the others. */
  large?: boolean;
  /** The order is a ranking. Its songs play in that order. */
  ranked?: boolean;
};

export type PlaylistSummary = {
  id: string;
  title: string;
  owner?: string;
  art?: string;
};

/** Who can see a playlist. With `unlisted`, everybody who has the link. */
export type Visibility = 'private' | 'unlisted' | 'public';

/** What the owner of a playlist writes and chooses. */
export type PlaylistWords = {
  title: string;
  description: string;
  visibility: Visibility;
};

export type Playlist = PlaylistSummary & {
  /** "Private, 2026" */
  about?: string;
  /** "21 songs, 1 hour, 8 minutes" */
  size?: string;
  description?: string;
  /** Only your own playlists say so. */
  visibility?: Visibility;
  /** Only albums have these. Everything else about them is the same. */
  album?: { artists: string[]; artistIds: (string | null)[] };
  /** Other albums that YouTube shows with this one. */
  shelves?: Shelf[];
  /** Not there when it cannot be saved, because it is your own. */
  saved?: boolean;
  /** As on a card. */
  playlistId?: string;
  rows: Row[];
  /** Still loading the rest of a long playlist. */
  partial: boolean;
};

/** The top of its page. */
export type PlaylistHead = Partial<Omit<Playlist, 'id' | 'rows' | 'partial'>>;

export type Page = {
  playlist: Playlist;
  /** Asks for the next part of a long playlist. */
  more?: string;
};

export type Artist = {
  kind: 'artist';
  title: string;
  /** A large photo, of any shape. */
  banner?: string;
  art?: string;
  /** "212m monthly audience" */
  audience?: string;
  followed?: boolean;
  description?: string;
  /** The best known songs, and the playlist that has all of them. */
  songs: Row[];
  songsId?: string;
  latest?: Card;
  shelves: Shelf[];
};

export type Results = {
  kind: 'results';
  only: Only;
  /** What YouTube searched for, when it corrected the spelling. */
  corrected?: string;
  top: Card | null;
  songs: Row[];
  cards: Record<
    'artists' | 'albums' | 'playlists' | 'videos' | 'podcasts' | 'episodes',
    Card[]
  >;
};

/** All of a shelf. */
export type Grid = { kind: 'grid'; cards: Card[] };

/** What YouTube recommends. */
export type Home = { kind: 'home'; shelves: Shelf[] };

/** What is new and popular, for everybody. YouTube can leave out any of it. */
export type Explore = {
  kind: 'explore';
  /** Playlists with new songs, to start with. */
  first: Card[];
  albums?: Shelf;
  /** What people play most, in order. */
  charts: Shelf[];
  artists?: Shelf;
  moods: { title: string; moods: Mood[] }[];
};

export type Mood = { title: string; params: string };

export type Podcasts = {
  kind: 'podcasts';
  shows: Card[];
  songs: Row[];
  /** What YouTube Music recommends, a titled part at a time. */
  discover: { title: string; cards: Card[]; songs: Row[] }[];
};
export type Detail = Podcasts | Artist | Results | Grid | Home | Explore;

export type DetailView = {
  id: string;
  detail: Detail | null;
  status: PlaylistView['status'];
};

/** Something searched for, or opened straight from what search offered. */
export type Recent = {
  words: string;
  art?: string;
  card?: Card;
};

/** What YouTube offers while somebody types. */
export type Suggestions = { texts: string[]; cards: Card[] };

/** What the library has, while somebody types. */
export type Found = { songs: Row[]; playlists: PlaylistSummary[] };

/** Songs to put in a playlist. */
export type Offers = {
  /** What they go with: the playlist, or the songs with a heart. */
  from: 'playlist' | 'liked';
  songs: Song[];
};

export type Repeat = 'off' | 'all' | 'one';

export type Entry = {
  uid: number;
  song: Song;
  /** Put there by hand, rather than by playing a list. */
  added?: boolean;
};

export type Source = { id: string; title: string };

export type QueueState = {
  entries: Entry[];
  /** Which entry is current, or -1 for an empty queue. */
  index: number;
  /** The order before shuffling, while shuffle is on. */
  unshuffled: Entry[] | null;
  repeat: Repeat;
  source: Source | null;
  nextUid: number;
};

type PlayerStatus = 'idle' | 'loading' | 'playing' | 'paused' | 'error';

export type PlayerState = {
  status: PlayerStatus;
  speed?: number;
  uid: number | null;
  song: Song | null;
  /** The current item has a picture that can play alongside its sound. */
  hasVideo: boolean;
  /** Seconds into the song at the moment `at`. */
  position: number;
  /** Clock time in milliseconds when `position` was true. */
  at: number;
  duration: number;
  volume: number;
  muted: boolean;
  error?: string;
};

export type LyricLine = {
  time: number;
  text: string;
  /** When its last word ends, if the source knows. */
  end?: number;
  /** When each word is sung, if the source knows. Together they are `text`. */
  words?: { time: number; end: number; text: string }[];
  /** Somebody else starts to speak here. */
  turn?: true;
};

/** A named part of an episode or a video, from where it starts. */
export type Chapter = { time: number; title: string };

export type Lyrics = {
  songId: string;
  status: 'loading' | 'synced' | 'plain' | 'none' | 'error';
  lines: LyricLine[];
  source?: string;
};

/** When the music stops by itself: at a time, or after the song. */
export type Sleep = number | 'song' | null;

export type Session = 'starting' | 'signed-out' | 'ready' | 'offline';

/** How a playlist is ordered. `down` turns the order round. */
export type Sort = {
  by: 'order' | 'title' | 'artist' | 'album' | 'length';
  down: boolean;
};

export type PlaylistView = {
  id: string;
  playlist: Playlist | null;
  status: 'loading' | 'ready' | 'saved' | 'error';
};

export type LibraryPart = 'albums' | 'artists' | 'playlists';

/** What somebody saved. The latest comes first. */
export type LibraryView = Record<LibraryPart, Card[]> & {
  /** Each part comes in its own reply, and can fail on its own. */
  status: Record<LibraryPart, PlaylistView['status']>;
  sidebar: SidebarChoice;
};

/** Every page and saved playlist is in the sidebar, apart from what was chosen
 *  here. */
export type SidebarChoice = {
  /** Albums, artists, and playlists that are not saved. The latest is first. */
  added: Card[];
  /** Pages and saved playlists that were taken out. */
  hidden: string[];
  /** What was moved by hand, from top to bottom. */
  order: string[];
};

/** How far an update from inside Cadence has got. */
export type Install =
  | { step: 'available' }
  | { step: 'downloading'; percent: number }
  | { step: 'verifying' }
  | { step: 'ready' }
  | { step: 'failed'; problem: string }
  /** It has to be downloaded by hand, for the reason given, if there is one. */
  | { step: 'manual'; why: string | null };

export type Update = {
  install: Install;
  /** Version number without leading `v`, e.g. `1.0.1`. */
  version: string;
  /** Release page on GitHub. */
  url: string;
  /** Whether the sidebar update pill for this version has been dismissed. */
  dismissed: boolean;
};

export type Account = {
  id: string;
  name: string;
  handle?: string;
  avatar?: string;
  /** SHA-256 of YouTube's account identifier. */
  hash?: string | null;
  /** Custom Electron partition if adopted from a newer sign-in session. */
  partition?: string;
};

export type AccountsState = {
  active: string;
  list: Account[];
};

/** A playlist kept on this computer. Its songs can be files or YouTube's. */
/** What a music file says about itself, as the editor shows it. */
export type Details = {
  title: string;
  artists: string[];
  album: string;
  /** Several names or genres are separated by semicolons. */
  albumArtist: string;
  genre: string;
  /** `0` when the file does not say. */
  year: number;
  track: number;
  /** Plain, or in the LRC format with a time on each line. */
};

export type MacPlaylist = {
  id: string;
  title: string;
  description?: string;
  /** A cover that somebody chose. */
  art?: string;
  songs: Song[];
};

/** The music on this computer. */
/** Songs from YouTube Music that are kept as files. */
export type Downloads = {
  folder: string;
  /** The library's id of the file of each downloaded song. */
  saved: Record<string, string>;
  /** Of all the downloaded files together. */
  bytes: number;
  /** The one being fetched first, with its percentage. */
  pending: { id: string; title: string; progress: number | null }[];
  /** The ones that didn't arrive, until they are tried again or let go. */
  failed: { id: string; title: string; reason?: string }[];
};

/** A downloaded song, with the size of its file. */
export type Downloaded = Row & { bytes: number };

export type LocalView = {
  /** The songs that were added one by one, not as part of a folder. */
  loose?: string[];
  folders: string[];
  songs: Song[];
  scanning: boolean;
  playlists: MacPlaylist[];
};

export type Snapshot = {
  episodes: EpisodePlace[];
  blocked: Block[];
  local?: LocalView;
  downloads?: Downloads;
  /** By playlist. A list that is not here has its own order. */
  sorts: Record<string, Sort>;
  settings: Settings;
  sleep?: Sleep;
  session: Session;
  player: PlayerState;
  queue: QueueState;
  library: LibraryView;
  lyrics: Lyrics | null;
  /** The playlist that was open last. The shell adds it. */
  place?: string | null;
  /** What stood beside the picture in Now Playing last. Also the shell's. */
  panel?: 'lyrics' | 'queue' | null;
  version?: string;
  /** Newer release found by the shell, if any. */
  update?: Update | null;
  /** Signed-in accounts managed by the shell. */
  accounts?: AccountsState;
};

/** How much is remembered about what somebody did. */
export type Kept = { heard: number; played: number; searches: number };

export type EngineEvent =
  | { type: 'episodes'; episodes: EpisodePlace[] }
  | { type: 'blocked'; blocked: Block[] }
  | { type: 'session'; session: Session }
  | { type: 'settings'; settings: Settings }
  | { type: 'player'; player: PlayerState }
  | { type: 'queue'; queue: QueueState }
  | { type: 'library'; library: LibraryView }
  | { type: 'playlist'; view: PlaylistView }
  | { type: 'detail'; view: DetailView }
  | { type: 'lyrics'; lyrics: Lyrics | null }
  | { type: 'forgotten' }
  | { type: 'sleep'; sleep: Sleep }
  | { type: 'liked'; songId: string; liked: boolean }
  | {
      type: 'notice';
      text: string;
      undo?: boolean;
      tone?: 'default' | 'error';
    };

/** What the player can do. The YouTube adapter provides it. */
export type Player = {
  /** Resolves once the right song is really playing. */
  play: (id: string, at?: number) => Promise<void>;
  /** Moves on to the song given to `prepare`. Resolves like `play`. */
  skip: (id: string) => Promise<void>;
  /** Lines up what follows, so the change has no gap. `null` means stop. */
  prepare: (id: string | null) => Promise<void>;
  resume: () => void;
  pause: () => void;
  seek: (seconds: number) => void;
  speed: (rate: number) => void;
  volume: (percent: number) => void;
  loop: (on: boolean) => void;
};

/** What the player reports. */
export type Report = {
  speed?: number;
  stalled?: boolean;
  /** The current item has a video track that may be shown. */
  video?: boolean;
  id: string;
  playing: boolean;
  position: number;
  duration: number;
};

export type Catalogue = {
  library: (part: LibraryPart) => Promise<Card[]>;
  /** Saves an album or a playlist, or follows an artist. */
  save: (card: Card, on: boolean) => Promise<void>;
  playlist: (id: string) => Promise<Page>;
  /** Makes a playlist with these songs in it, and gives its id. */
  newPlaylist: (words: PlaylistWords, songIds: string[]) => Promise<string>;
  /** The rest changes one of the account's own playlists. The first two give
   *  back what its page says at the top from now on. */
  editPlaylist: (id: string, words: PlaylistWords) => Promise<PlaylistHead>;
  /** `jpeg` is a square picture, in base64. */
  setCover: (id: string, jpeg: string) => Promise<PlaylistHead>;
  deletePlaylist: (id: string) => Promise<void>;
  /** Puts a song in it: before another row, or at the end. Gives the key of its row, or `null` when it was in there. */
  addTo: (
    id: string,
    songId: string,
    before?: string,
  ) => Promise<string | null>;
  removeFrom: (id: string, row: Pick<Row, 'id' | 'key'>) => Promise<void>;
  more: (
    token: string,
    title: string,
  ) => Promise<{ rows: Row[]; more?: string }>;
  like: (songId: string, liked: boolean) => Promise<void>;
  lyrics: (songId: string) => Promise<string | null>;
  artist: (id: string) => Promise<Artist>;
  grid: (id: string, params: string) => Promise<Grid>;
  /** Recommendations come in parts. `more` asks for the next one. */
  home: (more?: string) => Promise<{ shelves: Shelf[]; more?: string }>;
  podcasts: () => Promise<Podcasts>;
  explore: () => Promise<Explore>;
  /** `hue` goes along to the pages that this one leads to. */
  mood: (params: string, hue: number) => Promise<Home>;
  search: (query: string, only: Only) => Promise<Results>;
  suggest: (typed: string) => Promise<Suggestions>;
  /** Songs like this one, without the song itself. */
  radio: (songId: string) => Promise<Song[]>;
  /** Songs that go with all of a playlist. They are different every time. */
  playlistRadio: (playlistId: string) => Promise<Song[]>;
};

export type TimedLyrics = {
  find: (
    song: Song,
    from: Exclude<Settings['lyricsFrom'], 'youtube'>,
  ) => Promise<{
    lines: LyricLine[];
    synced: boolean;
    /** Who to thank. */
    source: string;
  } | null>;
};

export type Store = {
  read: <T>(key: string) => { value: T; at: number } | null;
  write: (key: string, value: unknown) => void;
  clear: () => void;
};
