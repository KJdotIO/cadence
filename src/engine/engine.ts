import { allows, type Block, matchesArtist } from './blocked';
import { songCard } from './cards';
import { isLocal } from './local';
import { parseLrc } from './lyrics';
import { Pages } from './pages';
import * as Q from './queue';
import { Search } from './search';
import { isChoice, readSettings, type Settings } from './settings';
import {
  podcastSpeeds,
  type Card,
  type Catalogue,
  type EngineEvent,
  type Entry,
  type EpisodePlace,
  type Kept,
  type LyricLine,
  type Lyrics,
  type Player,
  type PlayerState,
  type QueueState,
  type Repeat,
  type Report,
  type Row,
  type Session,
  type Sleep,
  type Snapshot,
  type Song,
  type Source,
  type Store,
  type TimedLyrics,
} from './types';

const schedule = (run: () => void, ms: number) => {
  const timer = setTimeout(run, ms);
  return () => clearTimeout(timer);
};

type Ports = {
  schedule?: typeof schedule;
  player: Player;
  catalogue: Catalogue;
  timedLyrics: TimedLyrics;
  /** What is said in an episode, from its captions. */
  transcript?: (videoId: string) => Promise<LyricLine[]>;
  /** The words that a file on this Mac carries. */
  fileLyrics?: (songId: string) => string | null;
  store: Store;
  emit: (event: EngineEvent) => void;
  now?: () => number;
  offline?: () => boolean;
  /** A downloaded episode can also be opened by its file on this Mac. */
  origin?: (id: string) => Song | null;
};

type Saved = {
  queue: QueueState;
  position: number;
};

/** Where the music was. It says which song, so it never fits another. */
type Moment = { uid: number; position: number };

/** What was played lately, to go back to. */
const MOST_PLAYED = 12;
/** How long a song has played before the next one is lined up. Somebody who
 *  is skipping through has moved on by then, and nothing is asked for them. */
const SETTLED = 300;
/** Going back after this many seconds restarts the song instead. */
const RESTART_AFTER = 3;
/** How long Fresh Shuffle waits for a whole playlist before it starts. */
const WAIT_FOR_ALL = 2500;
/** Give up when this many songs in a row will not play. */
const MOST_FAILURES = 3;

/** Seconds after which a song counts as heard. */
const HEARD_AFTER = 30;
/** Songs that shuffle remembers. The list never leaves the computer. */
const MOST_HEARD = 1000;

/** A song this long is a mix or a set, and goes on where it was left. */
const LONG = 20 * 60;
/** This near its start or its end, there is no place worth keeping. */
const EDGE = 60;
const MOST_LONG = 100;

/** Where the answers of each choice are saved. The number goes up when what is
 *  saved changes. */
const LYRICS = {
  all: 'lyrics6',
  lrclib: 'lyrics4-lrclib',
  youtube: 'lyrics4-youtube',
};

export class Superseded extends Error {}

/**
 * Decides what happens and remembers it. It knows nothing about Electron,
 * YouTube or the interface: those are handed to it.
 */
export class Engine {
  private readonly ports: Ports;
  private readonly now: () => number;

  private session: Session = 'starting';
  private queue = Q.emptyQueue;
  private player: PlayerState;
  /** These two belong to one account, and are made anew for the next. */
  search!: Search;
  pages!: Pages;
  private lyrics: Lyrics | null = null;
  /** The entry whose place in a long song is not to be noted. */
  private unplaced: number | null = null;

  /** Counts play commands, so a late answer to an old one is ignored. */
  private turn = 0;
  /** Counts choices of what to play, so a slow list cannot replace a later one. */
  private chosen = 0;
  /** The list or radio whose other songs are still on their way to the queue,
   *  and how many of its songs have been there. */
  private filling: { id: string; from: number } | null = null;
  private lyricsAsked = 0;
  private failures = 0;
  /** Where the last freeze was retried. */
  private stuck: { uid: number | null; at: number } | null = null;
  /** The song the player will move to by itself. */
  private lined: string | null | undefined;
  private lineUpTimer?: () => void;
  /** A restored song that the player has not loaded yet. */
  private cold = false;
  private lastSaved = 0;
  private savedQueue: QueueState | null = null;
  private settings: Settings;
  private blocked: Block[] = [];
  private episodes: EpisodePlace[] = [];
  private podcastSpeed = 1;
  private marked: number | null = null;
  private sleep: Sleep = null;
  private sleepTimer?: () => void;
  /** Takes back the last change, however long ago its message left. */
  private undoing: (() => void) | null = null;
  /** The entry that has been counted as heard. */
  private counted: number | null = null;
  /** The length that the player gave for a song while it was still loading. */
  private early = 0;

  constructor(ports: Ports) {
    this.ports = ports;
    this.now = ports.now ?? Date.now;
    const { store } = ports;
    this.player = {
      status: 'idle',
      uid: null,
      song: null,
      hasVideo: false,
      position: 0,
      at: this.now(),
      duration: 0,
      volume: store.read<number>('volume')?.value ?? 80,
      muted: false,
    };

    this.settings = readSettings(store.read('settings')?.value);
    this.restoreAccount();
  }

  private restoreAccount(): void {
    const { store } = this.ports;
    this.episodes = store.read<EpisodePlace[]>('episodes')?.value ?? [];
    this.podcastSpeed = store.read<number>('podcast-speed')?.value ?? 1;
    this.marked = null;
    this.unplaced = null;
    this.blocked = store.read<Block[]>('blocked')?.value ?? [];
    this.queue = Q.emptyQueue;
    this.savedQueue = null;
    this.cold = false;
    this.lyrics = null;
    this.player = {
      status: 'idle',
      uid: null,
      song: null,
      hasVideo: false,
      position: 0,
      at: this.now(),
      duration: 0,
      volume: this.player.volume,
      muted: this.player.muted,
    };
    const saved = store.read<Saved>('playing')?.value;
    const place = store.read<Moment>('place-in-song')?.value;
    const entry = saved?.queue?.entries?.[saved.queue.index];
    if (saved && entry) {
      this.queue = saved.queue;
      this.savedQueue = saved.queue;
      this.cold = true;
      this.player = {
        ...this.player,
        status: 'paused',
        uid: entry.uid,
        song: entry.song,
        position: place?.uid === entry.uid ? place.position : saved.position,
        duration: entry.song.duration,
        speed: this.speedFor(entry.song),
      };
    }
    this.openAccount();
    if (saved && entry) void this.loadLyrics(entry.song);
    // It may have got its heart somewhere else since.
    if (entry && !entry.song.liked && this.pages.withHeart(entry.song).liked) {
      this.markLiked(entry.song.id, true);
    }
  }

  /** Switches to another account's store, pausing playback and preserving the
   *  previous account's queue and position unless `save` is false. */
  switchStore(store: Store, session: Session = 'starting', save = true): void {
    this.setSleep(0);
    if (save) {
      if (['playing', 'loading'].includes(this.player.status)) this.pause();
      else this.remember();
    } else {
      this.ports.player.pause();
    }
    this.lineUpTimer?.();
    this.turn++;
    this.chosen++;
    this.lyricsAsked++;
    this.filling = null;
    this.undoing = null;
    this.counted = null;
    this.early = 0;
    this.lined = undefined;
    this.failures = 0;
    this.pages.close();
    this.ports.store = store;
    this.session = session;
    this.restoreAccount();
  }

  private openAccount(): void {
    const { catalogue, store, emit } = this.ports;
    const ready = () => this.session === 'ready';
    this.search = new Search(catalogue, store, {
      ready,
      lists: () => this.pages.saved(),
    });
    const ports = { catalogue, store, emit, now: this.now };
    this.pages = new Pages(ports, this.search, {
      ready,
      allows: (song) => allows(this.blocked, song),
      notice: (text, undo) => this.notice(text, undo),
      songs: () => {
        const waiting = this.queue.entries.map((entry) => entry.song);
        return this.player.song ? [this.player.song, ...waiting] : waiting;
      },
      liked: (songId, liked) => this.markLiked(songId, liked),
      grew: () => this.fillQueue(),
      gone: (id) => {
        const others = this.played().filter((card) => card.id !== id);
        this.ports.store.write('played', others);
      },
    });
  }

  snapshot(): Snapshot {
    const { session, player, queue, lyrics, settings, sleep } = this;
    const { library, sorts } = this.pages;
    return {
      blocked: this.blocked,
      episodes: this.episodes,
      session,
      player,
      queue,
      library,
      lyrics,
      sorts,
      settings,
      sleep,
    };
  }

  // Settings

  set(name: string, value: unknown): void {
    if (!isChoice(name, value)) return;
    const before = this.settings;
    this.settings = { ...before, [name]: value };
    this.ports.store.write('settings', this.settings);
    this.ports.emit({ type: 'settings', settings: this.settings });
    const { song } = this.player;
    if (song && before.lyricsFrom !== this.settings.lyricsFrom) {
      void this.loadLyrics(song);
    }
  }

  blockArtist(id: string | null, name: string, on: boolean): void {
    if (!name.trim()) return;
    const others = this.blocked.filter(
      (block) => !matchesArtist(block, id, name),
    );
    this.blocked = on ? [...others, { id, name }] : others;
    this.ports.store.write('blocked', this.blocked);
    this.ports.emit({ type: 'blocked', blocked: this.blocked });
    if (!on) return;
    this.notice(`${name} blocked on this Mac`);
    // A radio can already be playing. Keep the current song and manual additions.
    if (!this.queue.source?.id.startsWith('radio/')) return;
    const waiting = this.queue.entries.slice(this.queue.index + 1);
    const queue = waiting.reduce(
      (list, entry) =>
        entry.added || allows(this.blocked, entry.song)
          ? list
          : Q.remove(list, entry.uid),
      this.queue,
    );
    if (queue !== this.queue) {
      this.undoing = null;
      this.setQueue(queue);
      this.lineUp(0);
      this.remember();
    }
  }

  private async radio(id: string): Promise<Song[]> {
    const songs = await this.ports.catalogue.radio(id).catch(() => []);
    return songs.filter((song) => allows(this.blocked, song));
  }

  kept(): Kept {
    return {
      heard: this.heardIds().length,
      // Places in long songs say what was listened to as well.
      played:
        this.played().length +
        Object.keys(this.longPlaces()).length +
        this.episodes.length,
      searches: this.search.searches().length,
    };
  }

  forgetHeard(): void {
    this.ports.store.write('heard', []);
    this.ports.store.write('played', []);
    this.ports.store.write('long-places', {});
    this.saveEpisodes([]);
    // Where the paused song stands must not be noted again.
    if (this.player.status !== 'playing') this.unplaced = this.player.uid;
  }

  /** Albums, playlists and songs that somebody chose to play, the last one
   *  first. The list never leaves the computer. */
  played(): Card[] {
    return this.ports.store.read<Card[]>('played')?.value ?? [];
  }

  // Sleep timer

  /** Stops the music after these minutes, after this song with `-1`, or not
   *  at all with `0`. */
  setSleep(minutes: number): void {
    if (minutes === 0 && this.sleep === null) return;
    this.sleepTimer?.();
    const sleep: Sleep =
      minutes < 0 ? 'song' : minutes > 0 ? this.now() + minutes * 60_000 : null;
    if (typeof sleep === 'number') {
      this.sleepTimer = (this.ports.schedule ?? schedule)(() => {
        this.setSleep(0);
        this.pause();
      }, minutes * 60_000);
    }
    this.sleep = sleep;
    this.ports.emit({ type: 'sleep', sleep });
    // The player must not move on by itself, or round again.
    this.ports.player.loop(sleep !== 'song' && this.queue.repeat === 'one');
    this.lineUp(0);
  }

  /** The song is over, and it was to be the last one. What follows waits. */
  private stopAfterSong(): void {
    const entry = this.following();
    this.setSleep(0);
    if (!entry) {
      this.finish();
      return;
    }
    this.turn++;
    this.ports.player.pause();
    this.cold = true;
    this.lined = undefined;
    this.setQueue(Q.jump(this.queue, entry.uid), false);
    const at = this.leftAt(entry.song);
    this.begin(entry, 'paused', at, entry.song.duration);
    this.remember();
  }

  // Session

  setSession(session: Session): void {
    const changed = session !== this.session;
    if (changed) {
      this.session = session;
      this.ports.emit({ type: 'session', session });
    }
    if (session !== 'ready') return;
    // YouTube's page can be a new one, which knows none of this.
    this.ports.player.volume(this.player.muted ? 0 : this.player.volume);
    this.ports.player.loop(
      this.sleep !== 'song' && this.queue.repeat === 'one',
    );
    if (!changed) {
      this.pages.openLibrary();
      return;
    }
    void this.pages.loadLibrary();
    // Words that only YouTube has could not be asked for until now.
    const { song } = this.player;
    if (song && ['none', 'error'].includes(this.lyrics?.status ?? '')) {
      void this.loadLyrics(song);
    }
  }

  /** Another account must not see this one's music. */
  forget(): void {
    this.setSleep(0);
    this.ports.player.pause();
    this.ports.store.clear();
    this.blocked = [];
    this.episodes = [];
    this.podcastSpeed = 1;
    this.marked = null;
    // These belong to the computer, not to the account.
    this.ports.store.write('settings', this.settings);
    this.ports.store.write('volume', this.player.volume);
    this.pages.close();
    this.openAccount();
    this.turn++;
    this.chosen++;
    this.filling = null;
    this.cold = false;
    this.undoing = null;
    this.lyrics = null;
    this.lyricsAsked++;
    this.setQueue({ ...Q.emptyQueue, nextUid: this.queue.nextUid });
    this.setPlayer({
      status: 'idle',
      uid: null,
      song: null,
      hasVideo: false,
      position: 0,
      duration: 0,
    });
    this.ports.emit({ type: 'library', library: this.pages.library });
    this.ports.emit({ type: 'lyrics', lyrics: null });
    // Last, so that nothing old is left to fall back on.
    this.ports.emit({ type: 'forgotten' });
  }

  // Playing

  async playList(
    id: string,
    key: string | null,
    shuffle: boolean,
  ): Promise<void> {
    const { turn } = this;
    const mine = ++this.chosen;
    const { pages } = this;
    const playlist = await pages.arrive(id);
    // Extending a shuffled queue keeps the first pick. Give the last page
    // the same chance as the first, unless somebody picked a particular row.
    const whole =
      playlist?.partial &&
      shuffle &&
      key === null &&
      this.settings.freshShuffle;
    // A very long list takes a while, and the music doesn't wait for all of it.
    let timer: (() => void) | undefined;
    if (whole) {
      await Promise.race([
        pages.allSongs(id),
        new Promise<void>(
          (done) =>
            (timer = (this.ports.schedule ?? schedule)(done, WAIT_FOR_ALL)),
        ),
      ]);
      timer?.();
    }
    // Something else was chosen in the meantime.
    if (pages !== this.pages || mine !== this.chosen || turn !== this.turn) {
      return;
    }
    if (!playlist) {
      this.notice('That didn’t load. Try again.');
      return;
    }
    // Whatever has arrived by now. The rest joins the queue as it comes.
    const list = pages.playlist(id) ?? playlist;
    const rows = pages.playable(list);
    if (rows.length === 0) return;
    const found = rows.findIndex((row) => row.key === key);
    // An artist's page names the same songs by their ids.
    const start = found >= 0 ? found : rows.findIndex((row) => row.id === key);
    const source: Source = { id, title: playlist.title };
    this.notePlayed({
      kind: playlist.album ? 'album' : 'playlist',
      id,
      title: playlist.title,
      about: playlist.album?.artists.join(', ') ?? playlist.owner,
      art: playlist.art,
    });
    this.setQueue(
      Q.playList(
        this.queue,
        rows,
        start >= 0 ? start : null,
        source,
        shuffle,
        Math.random,
        this.heard(),
      ),
    );
    this.filling = list.partial ? { id, from: list.rows.length } : null;
    this.failures = 0;
    await this.start();
  }

  /** Plays these songs, from the one chosen. For lists that are not YouTube's. */
  /** Says later whether that was the last choice, on the same account. For
   *  what has to be looked up before it can play. */
  hold(): () => boolean {
    const { pages } = this;
    const mine = ++this.chosen;
    return () => pages === this.pages && mine === this.chosen;
  }

  /** Plays the songs of a playlist or an album that `keep` accepts. */
  async playSome(id: string, keep: (songId: string) => boolean): Promise<void> {
    const { turn, pages } = this;
    const mine = ++this.chosen;
    const all = await pages.allSongs(id);
    // Another account, or something else was chosen in the meantime.
    if (pages !== this.pages || mine !== this.chosen || turn !== this.turn) {
      return;
    }
    const songs = all?.filter((song) => keep(song.id)) ?? [];
    if (songs.length === 0) return;
    const title = pages.openPlaylist(id).playlist?.title ?? '';
    await this.playSongs(songs, songs[0].id, { id, title }, false);
  }

  async playSongs(
    songs: Song[],
    startId: string | null,
    source: Source,
    shuffle: boolean,
  ): Promise<void> {
    if (songs.length === 0) return;
    this.chosen++;
    this.filling = null;
    const rows = songs.map((song) => ({
      ...this.pages.withHeart(song),
      key: (song as Partial<Row>).key ?? song.id,
      playable: true,
    }));
    const start = rows.findIndex((row) => row.id === startId);
    this.setQueue(
      Q.playList(
        this.queue,
        rows,
        start >= 0 ? start : null,
        source,
        shuffle,
        Math.random,
        this.heard(),
      ),
    );
    this.failures = 0;
    await this.start();
  }

  /** Plays one song, and then songs like it. An episode goes in ahead of what
   *  was lined up, which is still there afterwards. */
  async playSong(chosen: Song, from = 0): Promise<void> {
    // A file has no radio. It plays on its own.
    if (isLocal(chosen.id)) {
      const source = { id: chosen.id, title: chosen.title };
      await this.playSongs([chosen], chosen.id, source, false);
      return;
    }
    const song = this.pages.withHeart(chosen);
    // A radio is music. Nobody wants it after somebody talking.
    const alone = song.kind === 'episode';
    const source: Source = alone
      ? { id: song.id, title: song.title }
      : { id: `radio/${song.id}`, title: `${song.title} radio` };
    const shuffle = this.queue.unshuffled !== null;
    this.chosen++;
    this.notePlayedSong(song);
    this.failures = 0;
    if (alone && this.queue.index >= 0) {
      // A list still on its way carries on filling the queue behind this.
      if (this.player.song?.id !== song.id) {
        this.setQueue(Q.add(this.queue, [song], false));
        this.setQueue(
          Q.jump(this.queue, this.queue.entries[this.queue.index + 1].uid),
        );
      }
      await this.start(from);
      return;
    }
    this.setQueue(Q.playList(this.queue, [song], 0, source, shuffle));
    const filling = alone ? null : { id: source.id, from: 0 };
    this.filling = filling;
    if (!filling) {
      await this.start(from);
      return;
    }
    const { pages } = this;
    const started = this.start(from);
    // The song matters more than what follows it.
    const songs = await this.radio(song.id);
    if (pages === this.pages && this.filling === filling) {
      this.filling = null;
      this.setQueue(Q.extend(this.queue, songs, Math.random, this.heard()));
    }
    await started;
  }

  /** Plays one song now, and then the queue goes on. For somebody who tries
   *  songs out, and wants to keep what was playing. */
  async hear(song: Song): Promise<void> {
    if (this.queue.index < 0) {
      await this.playSong(song);
      return;
    }
    this.setQueue(Q.add(this.queue, [this.pages.withHeart(song)], false));
    await this.jump(this.queue.entries[this.queue.index + 1].uid);
  }

  /** Songs like this one. When it is the one that plays, it plays on, and only
   *  what follows changes. */
  async startRadio(song: Song): Promise<void> {
    if (isLocal(song.id)) {
      this.notice('There is no radio for a file on this Mac.');
      return;
    }
    const { uid, song: current } = this.player;
    if (!current || current.id !== song.id) {
      await this.playSong(song);
      return;
    }
    const { pages } = this;
    void this.resume();
    const { nextUid } = this.queue;
    // The old queue stays until there is something to put in its place.
    const songs = await this.radio(song.id);
    if (pages !== this.pages || uid !== this.player.uid) return;
    if (songs.length === 0) {
      this.notice('The radio didn’t load. Try again.');
      return;
    }
    const source: Source = {
      id: `radio/${song.id}`,
      title: `${song.title} radio`,
    };
    const shuffle = this.queue.unshuffled !== null;
    // What was added while the radio loaded still plays next.
    const added = this.queue.entries
      .filter((entry, i) => i > this.queue.index && entry.uid >= nextUid)
      .filter((entry) => entry.added)
      .map((entry) => entry.song);
    const alone = Q.playList(this.queue, [current], 0, source, shuffle);
    const first = Q.add(alone, added, true);
    this.setQueue(Q.extend(first, songs, Math.random, this.heard()));
    this.filling = null;
    this.setPlayer({
      uid: Q.current(this.queue)!.uid,
      position: this.position(),
    });
    this.notePlayedSong(current);
    this.notice(`Playing radio from ${song.title}`);
  }

  async jump(uid: number): Promise<void> {
    this.chosen++;
    this.setQueue(Q.jump(this.queue, uid));
    this.failures = 0;
    await this.start();
  }

  async toggle(): Promise<void> {
    if (['playing', 'loading'].includes(this.player.status)) this.pause();
    else await this.resume();
  }

  pause(): void {
    if (this.player.status === 'loading') {
      this.turn++;
      // The player may not have the song yet, so it has to load again.
      this.cold = true;
    }
    this.ports.player.pause();
    this.setPlayer({ status: 'paused', position: this.position() });
    this.remember();
  }

  async resume(): Promise<void> {
    const { song, status } = this.player;
    if (!song || status === 'playing' || status === 'loading') return;
    if (this.cold || status !== 'paused') {
      await this.start(
        this.cold ? this.player.position : 0,
        false,
        status === 'error',
      );
      return;
    }
    this.ports.player.resume();
    this.setPlayer({ status: 'playing' });
  }

  async next(): Promise<void> {
    const entry = this.following();
    this.chosen++;
    this.failures = 0;
    if (entry) await this.go(entry);
    else this.finish();
  }

  async previous(): Promise<void> {
    const before = this.queue.entries[this.queue.index - 1];
    if (this.position() > RESTART_AFTER || !before) {
      this.seek(0);
      return;
    }
    this.chosen++;
    this.failures = 0;
    await this.go(before);
  }

  seek(seconds: number): void {
    const { duration } = this.player;
    const position = Math.min(Math.max(0, seconds), Math.max(0, duration - 1));
    if (!this.cold) this.ports.player.seek(position);
    this.setPlayer({ position });
    if (this.player.song?.kind === 'episode') this.remember();
  }

  setVolume(volume: number): void {
    const level = Math.round(Math.min(100, Math.max(0, volume)));
    this.ports.player.volume(level);
    this.setPlayer({
      volume: level,
      muted: false,
      position: this.position(),
    });
    this.ports.store.write('volume', level);
  }

  setMuted(muted: boolean): void {
    this.ports.player.volume(muted ? 0 : this.player.volume);
    this.setPlayer({ muted, position: this.position() });
  }

  setShuffle(on: boolean): void {
    this.setQueue(Q.setShuffle(this.queue, on, Math.random, this.heard()));
  }

  setRepeat(repeat: Repeat): void {
    this.ports.player.loop(this.sleep !== 'song' && repeat === 'one');
    this.setQueue(Q.setRepeat(this.queue, repeat));
  }

  // The queue

  add(songs: Song[], last: boolean): void {
    if (songs.length === 0) return;
    const wasEmpty = this.queue.index < 0;
    const back = this.restoring();
    this.setQueue(Q.add(this.queue, songs, last));
    if (wasEmpty) {
      void this.start();
      return;
    }
    const what = songs.length === 1 ? songs[0].title : `${songs.length} songs`;
    const many = songs.length > 1;
    this.notice(
      last
        ? `${what} added to queue`
        : `${what} ${many ? 'play' : 'plays'} next`,
      back,
    );
  }

  /** Adds a whole album or playlist. */
  async addList(id: string, last: boolean): Promise<void> {
    const { pages } = this;
    const songs = await pages.allSongs(id);
    if (pages !== this.pages) return;
    if (songs) this.add(songs, last);
    else this.notice('That didn’t load. Try again.');
  }

  remove(uid: number): void {
    const entry = this.queue.entries.find((item) => item.uid === uid);
    const queue = Q.remove(this.queue, uid);
    if (!entry || queue === this.queue) return;
    const back = this.restoring();
    this.setQueue(queue);
    this.notice(`${entry.song.title} removed`, back);
  }

  move(uid: number, place: number): void {
    const back = this.restoring();
    this.setQueue(Q.move(this.queue, uid, place));
    // The song is seen to move, so there is nothing to say.
    this.undoing = back;
  }

  clearWaiting(): void {
    const back = this.restoring();
    this.filling = null;
    this.setQueue(Q.clearWaiting(this.queue));
    this.notice('Queue cleared', back);
  }

  undo(): void {
    const back = this.undoing;
    this.undoing = null;
    back?.();
  }

  // Lyrics

  /** Plays what a card stands for. */
  async playCard(card: Card, shuffle: boolean): Promise<void> {
    if (card.song)
      await this.playSong(
        card.kind === 'episode' ? { ...card.song, kind: 'episode' } : card.song,
      );
    else if (card.kind !== 'artist')
      await this.playList(card.id, null, shuffle);
  }

  async loadLyrics(song: Song): Promise<void> {
    /** Only the last question counts, whichever answer comes last. */
    const mine = ++this.lyricsAsked;
    const { pages } = this;
    const { lyricsFrom } = this.settings;
    const show = (lyrics: Lyrics) => {
      if (pages !== this.pages || this.player.song?.id !== song.id) return;
      this.lyrics = lyrics;
      this.ports.emit({ type: 'lyrics', lyrics: this.lyrics });
    };
    // Words in a file come first. They are read each time, as they can change.
    const own = isLocal(song.id) ? this.ports.fileLyrics?.(song.id) : null;
    if (own) {
      const timed = parseLrc(own);
      const lines =
        timed.length > 0
          ? timed
          : own.split('\n').map((line) => ({ time: 0, text: line.trim() }));
      const status = timed.length > 0 ? 'synced' : 'plain';
      show({ songId: song.id, status, lines });
      return;
    }
    // An episode is talk: its captions stand where lyrics would. They are long,
    // and are not kept.
    if (song.kind === 'episode' && this.ports.transcript) {
      show({ songId: song.id, status: 'loading', lines: [] });
      const lines = await this.ports
        .transcript(song.episodeId ?? song.id)
        .catch(() => null);
      if (mine !== this.lyricsAsked) return;
      const source = 'YouTube captions';
      show(
        lines?.length
          ? { songId: song.id, status: 'synced', lines, source }
          : { songId: song.id, status: lines ? 'none' : 'error', lines: [] },
      );
      return;
    }
    const key = `${LYRICS[lyricsFrom]}:${song.id}`;
    const saved = this.ports.store.read<Lyrics>(key)?.value;
    if (saved) {
      show(saved);
      return;
    }
    show({ songId: song.id, status: 'loading', lines: [] });
    // Timed lyrics are chosen by length. They are asked for once it is known.
    if (!song.duration && lyricsFrom !== 'youtube') return;
    let failed = false;
    const nothing = () => {
      failed = true;
      return null;
    };
    const timed =
      lyricsFrom === 'youtube'
        ? null
        : await this.ports.timedLyrics.find(song, lyricsFrom).catch(nothing);
    if (pages !== this.pages || mine !== this.lyricsAsked) return;
    let lyrics: Lyrics | null = null;
    if (timed?.synced && timed.lines.length > 0) {
      const { lines, source } = timed;
      lyrics = { songId: song.id, status: 'synced', lines, source };
    } else {
      const text =
        this.session === 'ready' && !isLocal(song.id)
          ? await this.ports.catalogue.lyrics(song.id).catch(nothing)
          : null;
      if (pages !== this.pages || mine !== this.lyricsAsked) return;
      const lines =
        text?.split('\n').map((line) => ({ time: 0, text: line.trim() })) ??
        timed?.lines;
      if (lines?.length) {
        lyrics = { songId: song.id, status: 'plain', lines };
        // Without words from YouTube, these are the other source's.
        if (!text && timed) lyrics.source = timed.source;
      }
    }
    // After a failure there can be better ones next time.
    if (lyrics && !failed) this.ports.store.write(key, lyrics);
    const status = failed ? 'error' : 'none';
    // Offline, what an older version kept is better than nothing.
    const older = failed
      ? [
          key.replace(/^lyrics6:/, 'lyrics5:'),
          key.replace(/^lyrics6:/, 'lyrics4:'),
          key.replace(/^lyrics[456]/, 'lyrics3'),
        ]
          .map((old) => this.ports.store.read<Lyrics>(old)?.value)
          .find(Boolean)
      : undefined;
    show(lyrics ?? older ?? { songId: song.id, status, lines: [] });
  }

  // What the player says

  report(report: Report): void {
    const { player } = this;
    if (player.status === 'loading' && report.id === player.song?.id) {
      // YouTube may not say it again for several seconds.
      this.early = report.duration;
    }
    // Sound that nothing on screen accounts for is stopped.
    if (this.cold && report.playing && player.status !== 'loading') {
      this.ports.player.pause();
      return;
    }
    if (player.status === 'loading' || this.cold || !player.song) return;

    const finished =
      player.duration > 0 && this.position() > player.duration - 3;
    const movedOn =
      report.id !== player.song.id ||
      // The same song twice in a row: only the clock shows the change.
      (this.lined === report.id && finished && report.position < 2);

    if (this.sleep === 'song' && movedOn) {
      this.keepPlace(player.duration);
      this.stopAfterSong();
      return;
    }

    if (movedOn && this.queue.repeat !== 'one') {
      const entry = Q.upNext(this.queue);
      if (entry && report.id === entry.song.id) {
        this.failures = 0;
        this.keepPlace(player.duration);
        this.setQueue(Q.jump(this.queue, entry.uid), false);
        this.begin(entry, 'playing', report.position, report.duration);
        const left = this.leftAt(entry.song);
        if (left > 0) this.seek(left);
        this.lined = undefined;
        this.lineUp(SETTLED);
      } else if (entry) {
        // YouTube chose something else. Play what was asked for.
        void this.go(entry);
      } else {
        this.finish();
      }
      return;
    }
    if (report.id !== player.song.id) {
      void this.start();
      return;
    }

    if (report.stalled && player.status === 'playing') {
      this.recover(player.song, report.position);
      return;
    }
    const speed =
      player.song.kind === 'episode' &&
      report.speed &&
      podcastSpeeds.includes(report.speed)
        ? report.speed
        : player.speed;
    const drift = Math.abs(report.position - this.position());
    const status = report.playing ? 'playing' : 'paused';
    const duration = report.duration || player.duration;
    const hasVideo = report.video === true;
    if (
      speed !== player.speed ||
      status !== player.status ||
      hasVideo !== player.hasVideo ||
      drift > 0.25 ||
      Math.abs(duration - player.duration) > 0.5
    ) {
      this.setPlayer({
        status,
        position: report.position,
        duration,
        speed,
        hasVideo,
      });
    }
    this.learnLength(report.duration);
    this.count();
    if (this.now() - this.lastSaved > 5000) this.remember();
  }

  /** The song ran out with nothing lined up behind it. */
  ended(): void {
    if (this.player.status === 'loading' || this.cold) return;
    if (this.player.song?.kind === 'episode')
      this.markPlayed(this.player.song.id);
    else this.keepPlace(this.player.duration);
    if (this.sleep === 'song') {
      this.stopAfterSong();
      return;
    }
    const entry = Q.upNext(this.queue);
    if (entry) void this.go(entry);
    else this.finish();
  }

  /** The details of a file on this Mac changed. */
  retag(fresh: Song): void {
    for (const { uid, song } of this.queue.entries) {
      if (song.id !== fresh.id) continue;
      const renewed = { ...song, art: undefined, album: undefined, ...fresh };
      this.setQueue(Q.renew(this.queue, uid, renewed), false);
    }
    const { song, status } = this.player;
    if (song?.id !== fresh.id) return;
    const renewed = { ...song, art: undefined, album: undefined, ...fresh };
    this.setPlayer({ song: renewed });
    void this.loadLyrics(renewed);
    // The file was written under the player, so it has to load it again.
    if (status === 'playing' || status === 'loading') {
      void this.start(this.position());
    } else this.cold = true;
    this.remember();
  }

  /** The player went away, for example because its page crashed. */
  playerLost(): void {
    if (this.player.status === 'idle') return;
    const playing =
      this.player.status === 'playing' || this.player.status === 'loading';
    const position = this.position();
    const { song } = this.player;
    this.cold = true;
    this.lined = undefined;
    this.setPlayer({ status: 'paused', position });
    // Like a freeze: a song that takes the player down twice is not tried again.
    if (playing && song) this.recover(song, position);
  }

  remember(): void {
    this.keepPlace();
    this.lastSaved = this.now();
    if (this.queue.index < 0) return;
    // A long queue is a lot to write every few seconds, and rarely changes.
    const position = this.position();
    if (this.queue !== this.savedQueue) {
      this.savedQueue = this.queue;
      const saved: Saved = { queue: this.queue, position };
      this.ports.store.write('playing', saved);
    }
    const { uid } = this.queue.entries[this.queue.index];
    const place: Moment = { uid, position };
    this.ports.store.write('place-in-song', place);
  }

  // Inside

  private speedFor(song: Song): number {
    return song.kind === 'episode' ? this.podcastSpeed : 1;
  }

  setPodcastSpeed(rate: number): void {
    if (this.player.song?.kind !== 'episode' || !podcastSpeeds.includes(rate))
      return;
    this.podcastSpeed = rate;
    this.ports.store.write('podcast-speed', rate);
    this.setPlayer({ position: this.position(), speed: rate });
    if (!this.cold && this.player.status !== 'loading')
      this.ports.player.speed(rate);
  }

  private saveEpisodes(episodes: EpisodePlace[]): void {
    this.episodes = episodes;
    this.ports.store.write('episodes', episodes);
    this.ports.emit({ type: 'episodes', episodes });
  }

  markPlayed(id: string): void {
    if (this.player.song?.id === id) this.marked = this.player.uid;
    const places = this.longPlaces();
    if (Object.hasOwn(places, id)) {
      delete places[id];
      this.ports.store.write('long-places', places);
    }
    const key =
      this.player.song?.id === id ? (this.player.song.episodeId ?? id) : id;
    this.saveEpisodes(
      this.episodes.filter(
        ({ song }) => song.id !== id && (song.episodeId ?? song.id) !== key,
      ),
    );
  }

  async startAgain(song: Song): Promise<void> {
    if (song.kind !== 'episode') return;
    this.markPlayed(song.id);
    if (this.player.song?.id === song.id) {
      this.marked = null;
      await this.start(0, false, true);
    } else await this.playSong(song);
  }

  private longPlaces(): Record<string, number> {
    const { store } = this.ports;
    return store.read<Record<string, number>>('long-places')?.value ?? {};
  }

  private leftAt(song: Song): number {
    const songId = song.episodeId ?? song.id;
    return (
      this.episodes.find(
        (one) => (one.song.episodeId ?? one.song.id) === songId,
      )?.position ??
      this.longPlaces()[songId] ??
      0
    );
  }

  /** Notes how far into a long song somebody is, or forgets it at either end. */
  private keepPlace(at = this.position()): void {
    const { song, duration } = this.player;
    if (!song || this.player.uid === this.unplaced) return;
    if (song.kind === 'episode') {
      if (this.marked === this.player.uid || this.player.status === 'loading')
        return;
      const rest = this.episodes.filter(
        (one) =>
          (one.song.episodeId ?? one.song.id) !== (song.episodeId ?? song.id),
      );
      if (at > 0 && (!duration || at < duration)) {
        this.saveEpisodes(
          [{ song: { ...song, duration }, position: at }, ...rest].slice(
            0,
            MOST_LONG,
          ),
        );
      } else if (rest.length !== this.episodes.length) this.saveEpisodes(rest);
      return;
    }
    if (duration < LONG) return;
    const { [song.id]: before, ...others } = this.longPlaces();
    const keep = at > EDGE && at < duration - EDGE;
    if (!keep && before === undefined) return;
    const rest = Object.entries(others).slice(1 - MOST_LONG);
    this.ports.store.write(
      'long-places',
      Object.fromEntries(keep ? [...rest, [song.id, Math.floor(at)]] : rest),
    );
  }

  /** Home and artist pages do not say how long a song is. The player does. */
  private learnLength(duration: number): void {
    const entry = Q.current(this.queue);
    if (!entry || entry.song.duration > 0 || !(duration > 0)) return;
    const song = { ...entry.song, duration };
    this.setQueue(Q.renew(this.queue, entry.uid, song), false);
    this.setPlayer({ song, position: this.position() });
    void this.loadLyrics(song);
  }

  /** Notes a song once enough of it has played to say it was heard. */
  private count(): void {
    const { uid, song, duration } = this.player;
    if (!song || !duration || uid === this.counted) return;
    if (!this.settings.freshShuffle) return;
    if (this.position() < Math.min(HEARD_AFTER, duration / 2)) return;
    this.counted = uid;
    this.ports.store.write('heard', [
      ...this.heardIds()
        .filter((id) => id !== song.id)
        .slice(1 - MOST_HEARD),
      song.id,
    ]);
  }

  private heardIds(): string[] {
    return this.ports.store.read<string[]>('heard')?.value ?? [];
  }

  /** How lately each song was heard, for a shuffle that avoids repeats. */
  private heard(): Q.Heard | undefined {
    if (!this.settings.freshShuffle) return undefined;
    const ids = this.heardIds();
    const rank = new Map(ids.map((id, i) => [id, (i + 1) / ids.length]));
    return (id) => rank.get(id) ?? 0;
  }

  private position(): number {
    const { status, position, at, duration } = this.player;
    if (status !== 'playing') return position;
    const later =
      position + ((this.now() - at) * (this.player.speed ?? 1)) / 1000;
    return duration > 0 ? Math.min(later, duration) : later;
  }

  private async go(entry: Entry): Promise<void> {
    const ready =
      this.lined === entry.song.id &&
      !isLocal(entry.song.id) &&
      !this.cold &&
      this.leftAt(entry.song) === 0;
    this.keepPlace();
    this.setQueue(Q.jump(this.queue, entry.uid), false);
    await this.start(0, ready);
  }

  private async start(from = 0, skip = false, retry = false): Promise<void> {
    let entry = Q.current(this.queue);
    if (!entry) return;
    if (isLocal(entry.song.id) && !entry.song.kind) {
      const original = this.ports.origin?.(entry.song.id);
      if (original?.kind === 'episode') {
        entry = {
          ...entry,
          song: { ...entry.song, kind: 'episode', episodeId: original.id },
        };
        this.setQueue(Q.renew(this.queue, entry.uid, entry.song), false);
      }
    }
    if (this.player.uid !== entry.uid) this.keepPlace();
    const at = retry ? from : from || (skip ? 0 : this.leftAt(entry.song));
    if (at === 0) this.marked = null;
    const turn = ++this.turn;
    this.cold = false;
    this.lined = undefined;
    this.lineUpTimer?.();
    this.early = 0;
    this.begin(entry, 'loading', at, entry.song.duration);
    try {
      if (skip) await this.ports.player.skip(entry.song.id);
      else await this.ports.player.play(entry.song.id, at);
      if (turn !== this.turn) return;
      this.failures = 0;
      this.noteSounding(entry.song);
      const duration = this.early || this.player.duration;
      if (entry.song.kind === 'episode')
        this.ports.player.speed(this.podcastSpeed);
      this.setPlayer({ status: 'playing', position: at, duration });
      this.learnLength(this.early);
      this.lineUp(SETTLED);
      this.remember();
    } catch (error) {
      if (turn !== this.turn || error instanceof Superseded) return;
      this.failures++;
      const next = this.following();
      const offline = this.isOffline(entry.song);
      if (!offline && !retry && next && this.failures < MOST_FAILURES) {
        this.notice(`${entry.song.title} couldn’t be played`);
        await this.go(next);
        return;
      }
      // The bar names this song. The message must not name the one before.
      if (!retry && this.failures > 1) {
        this.notice(`${this.failures} songs couldn’t be played`);
      }
      this.stopWithError(offline);
    }
  }

  private isOffline(song: Song): boolean {
    return (
      !isLocal(song.id) &&
      (this.session === 'offline' || Boolean(this.ports.offline?.()))
    );
  }

  private stopWithError(offline: boolean): void {
    // YouTube may have started something else. It stops, and what it still
    // says no longer matters.
    this.ports.player.pause();
    this.cold = true;
    this.setPlayer({
      status: 'error',
      error: offline ? 'You’re offline' : 'Can’t play this',
    });
    this.remember();
  }

  /** A first freeze is retried. A second one in the same place is not, or the
   *  song would start over for ever. */
  private recover(song: Song, position: number): void {
    const { uid } = this.player;
    const again =
      this.stuck?.uid === uid && Math.abs(position - this.stuck.at) < 5;
    this.stuck = again ? null : { uid, at: position };
    if (!again) {
      void this.start(position, false, true);
      return;
    }
    this.turn++;
    this.setPlayer({ position });
    this.stopWithError(this.isOffline(song));
  }

  /** What Next plays. Repeating one song does not hold it back. */
  private following(): Entry | undefined {
    const { entries, index, repeat } = this.queue;
    return entries[index + 1] ?? (repeat === 'all' ? entries[0] : undefined);
  }

  /** Shows a song as current. */
  private begin(
    entry: Entry,
    status: PlayerState['status'],
    position: number,
    duration: number,
  ): void {
    const changed = this.player.song?.id !== entry.song.id;
    this.setPlayer({
      status,
      uid: entry.uid,
      song: entry.song,
      hasVideo: false,
      speed: this.speedFor(entry.song),
      position,
      duration: duration || entry.song.duration,
      error: undefined,
    });
    if (changed || !this.lyrics) void this.loadLyrics(entry.song);
  }

  /** The end of the queue: stay on the last song, ready to play it again. */
  private finish(): void {
    this.turn++;
    this.ports.player.pause();
    this.cold = true;
    this.setPlayer({ status: 'paused', position: 0 });
    this.remember();
  }

  /** Gives the player the song that follows, once things have settled. */
  private lineUp(wait: number): void {
    this.lineUpTimer?.();
    this.lineUpTimer = (this.ports.schedule ?? schedule)(() => {
      const { status } = this.player;
      if (this.cold || status === 'loading' || status === 'idle') return;
      // Repeating one song is the player's own loop.
      if (this.queue.repeat === 'one' && this.sleep !== 'song') return;
      // A change of speed needs a fresh load. Never run straight from
      // an episode into music at the podcast speed.
      const next = Q.upNext(this.queue)?.song;
      const id =
        this.sleep === 'song' ||
        this.player.song?.kind === 'episode' ||
        next?.kind === 'episode'
          ? null
          : (next?.id ?? null);
      if (id === this.lined) return;
      const turn = this.turn;
      this.lined = undefined;
      this.ports.player.prepare(id).then(
        () => {
          if (turn === this.turn) this.lined = id;
        },
        () => undefined,
      );
    }, wait);
  }

  /** Puts the queue back as it is now, unless the song has changed since. */
  private restoring(): () => void {
    const { pages, queue: before, filling } = this;
    return () => {
      if (
        pages !== this.pages ||
        Q.current(before)?.uid !== Q.current(this.queue)?.uid
      ) {
        return;
      }
      const { nextUid, repeat } = this.queue;
      this.setQueue({ ...before, nextUid, repeat });
      this.filling = filling;
      this.fillQueue();
    };
  }

  private setQueue(queue: QueueState, lineUp = true): void {
    if (queue === this.queue) return;
    this.queue = queue;
    this.ports.emit({ type: 'queue', queue });
    if (lineUp) this.lineUp(300);
  }

  private setPlayer(change: Partial<PlayerState>): void {
    if (change.status === 'playing') this.unplaced = null;
    this.player = { ...this.player, ...change, at: this.now() };
    this.ports.emit({ type: 'player', player: this.player });
  }

  private notePlayed(card: Card): void {
    const others = this.played().filter(({ id }) => id !== card.id);
    this.ports.store.write('played', [card, ...others].slice(0, MOST_PLAYED));
  }

  /** The song now playing leads what was played, with the list it came from
   *  behind it, so that a long list does not push itself out. */
  private noteSounding(song: Song): void {
    const source = this.queue.source?.id;
    const list = this.played().find(
      (card) => card.id === source && card.kind !== 'song',
    );
    if (list) this.notePlayed(list);
    this.notePlayedSong(song);
  }

  private notePlayedSong(song: Song): void {
    this.notePlayed(songCard({ ...song, key: song.id, playable: true }));
  }

  private notice(text: string, undo?: () => void): void {
    if (undo) this.undoing = undo;
    this.ports.emit({ type: 'notice', text, undo: undo !== undefined });
  }

  private markLiked(songId: string, liked: boolean): void {
    const mark = (song: Song): Song =>
      song.id === songId ? { ...song, liked } : song;
    const inEntry = (entry: Entry): Entry =>
      entry.song.id === songId ? { ...entry, song: mark(entry.song) } : entry;
    this.queue = {
      ...this.queue,
      entries: this.queue.entries.map(inEntry),
      unshuffled: this.queue.unshuffled?.map(inEntry) ?? null,
    };
    if (this.player.song) {
      this.player = { ...this.player, song: mark(this.player.song) };
    }
  }

  /** The rest of a long list joins the queue while that list is playing. */
  private fillQueue(): void {
    const { filling } = this;
    const list = filling && this.pages.playlist(filling.id);
    if (!list) return;
    const { id, from } = filling;
    const { rows, partial } = list;
    this.filling = partial ? { id, from: Math.max(from, rows.length) } : null;
    const songs = rows.slice(from).filter((row) => row.playable);
    if (songs.length === 0) return;
    this.setQueue(Q.extend(this.queue, songs, Math.random, this.heard()));
  }
}
