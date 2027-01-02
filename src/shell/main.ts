import { mkdirSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { copyFile, mkdir, stat } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, parse, resolve } from 'node:path';

import betaLightIcon from '@assets/icon/beta-light.png?asset';
import betaIcon from '@assets/icon/beta.png?asset';
import darkIcon from '@assets/icon/dark.png?asset';
import lightIcon from '@assets/icon/light.png?asset';
import updateKey from '@assets/update-key.pem?raw';
import ytdlpKey from '@assets/yt-dlp-key.asc?raw';
import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  ipcMain,
  nativeImage,
  nativeTheme,
  net,
  powerMonitor,
  session,
  shell,
} from 'electron';

import { activityOf } from '@/engine/activity';
import { Engine } from '@/engine/engine';
import { readLink } from '@/engine/links';
import { isLocal } from '@/engine/local';
import { readPlace, settingsPlace } from '@/engine/places';
import { readSettings, type Settings } from '@/engine/settings';
import { sorted } from '@/engine/sort';
import { createDownloads, type DownloadQueue } from '@/local/downloads';
import { createLibrary, idOf, isAudio } from '@/local/library';
import { withCopies } from '@/local/router';
import { createYouTube } from '@/youtube';
import { createHistory } from '@/youtube/history';
import { createStreams } from '@/youtube/stream';

import { createAccountController } from './account-controller';
import { timedLyrics } from './better-lyrics';
import { type Commands, isCommand, type Opened } from './commands';
import { keepDiary } from './diary';
import { createDiscord } from './discord';
import * as install from './install';
import { linkedSong, linkedWords } from './links';
import {
  createLocalPlayer,
  registerMediaScheme,
  serveMedia,
} from './local-player';
import { limitMemory } from './memory';
import { setMenu } from './menu';
import { createMenuBar } from './menu-bar';
import { chapters, transcript } from './public-video';
import { openStore } from './store';
import { createUpdater } from './update';
import { createMainWindow } from './window';
import { cookiesFile, createYtdlp } from './ytdlp';

import { version } from '../../package.json';

import type { EngineEvent, Snapshot, Song } from '@/engine/types';
const rehearse = process.argv.includes('--rehearse');
/** How long a pause lasts before YouTube's page is opened afresh. */
const LONG_PAUSE = 5 * 60_000;

// A beta is a second app, with data of its own.
const beta = version.includes('-');
const name = beta ? 'Cadence Beta' : 'Cadence';
const dockIcons = beta
  ? { dark: betaIcon, light: betaLightIcon }
  : { dark: darkIcon, light: lightIcon };
app.setName(name);
// Its own folder, apart from the one that Cadence 3 used.
if (!app.commandLine.hasSwitch('user-data-dir')) {
  app.setPath('userData', join(app.getPath('appData'), name));
}
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
limitMemory(app);
registerMediaScheme();

if (!app.requestSingleInstanceLock()) app.quit();
else void app.whenReady().then(run);

function run() {
  const note = keepDiary(join(app.getPath('userData'), 'diary.log'));
  const rootStore = openStore(join(app.getPath('userData'), 'cadence.db'));
  let quitting = false;

  const library = createLibrary(
    rootStore,
    (local) => {
      window.send({ type: 'local', local });
      // A file may have come or gone.
      downloads?.changed();
      sendDownloads();
    },
    join(app.getPath('userData'), 'covers'),
  );
  // The players and Discord ask about downloads before they are set up.
  let downloads: DownloadQueue | undefined;
  const sendDownloads = () => {
    if (!downloads) return;
    window.send({ type: 'downloads', downloads: downloads.view() });
  };
  const streams = createStreams({
    fetch: (url, init) => net.fetch(url, init),
    fallback: (id) => wholeFile(id),
    note,
    forget: ({ file }) => {
      if (file) rmSync(dirname(file), { recursive: true, force: true });
    },
  });
  serveMedia(library, streams);

  const mediaKey = (action: string, time?: number) => {
    if (action === 'play') void engine.resume();
    else if (action === 'pause') engine.pause();
    else if (action === 'nexttrack') void engine.next();
    else if (action === 'previoustrack') void engine.previous();
    else if (action === 'seekto' && time !== undefined) engine.seek(time);
  };

  const emit = (event: EngineEvent) => {
    if (quitting) return;
    window.send(event);
    menuBar.hear(event);
    if (event.type === 'settings') follow(event.settings);
    if (event.type === 'player' || event.type === 'settings') share();
  };

  const discord = createDiscord();
  const share = () => {
    if (rehearse) return;
    const { player, settings } = engine.snapshot();
    // A downloaded file still has its cover and links on YouTube Music.
    const { song } = player;
    const origin = song && isLocal(song.id) && downloads?.origin(song.id);
    const shown = origin
      ? {
          ...player,
          song: {
            ...origin,
            title: song.title,
            artists: song.artists,
            album: song.album,
          },
        }
      : player;
    discord.show(settings.discord ? activityOf(shown, settings) : null);
  };

  const buildSnapshot = (): Snapshot => ({
    ...engine.snapshot(),
    place: accounts.store().read<string>('place')?.value,
    panel: accounts.store().read<'lyrics' | 'queue' | null>('panel')?.value,
    version,
    local: library.view(),
    downloads: downloads?.view(),
    update: updater.current(),
    accounts: accounts.state(),
  });

  /** Stops a song that is being fetched whole, with the account's cookies. */
  let fetching = new AbortController();
  const stopFetching = () => {
    fetching.abort();
    fetching = new AbortController();
  };

  /** The warning was agreed to for one account, not for the next. */
  const forgetConsent = () => {
    stopFetching();
    streams.clear();
    if (engine.snapshot().settings.downloadCookies) {
      engine.set('downloadCookies', false);
    }
  };

  const syncAfterSwitch = () => {
    forgetConsent();
    const snap = buildSnapshot();
    window.send({ type: 'switched', snapshot: snap });
    menuBar.hear({ type: 'player', player: snap.player });
    menuBar.hear({ type: 'queue', queue: snap.queue });
    menuBar.hear({ type: 'session', session: snap.session });
    share();
  };

  const accounts = createAccountController({
    rootStore,
    engine: () => engine,
    youtube: () => ({
      open: youtube.open,
      stop: youtube.stop,
      drop: youtube.drop,
      ready: youtube.ready,
      closeSignIn: youtube.closeSignIn,
      switchPartition: youtube.switchPartition,
      clearPartition: youtube.clearPartition,
      signIn: () => youtube.signIn(window.get()),
      signInNew: (partition, onDone, onCancel) =>
        youtube.signInNew(window.get(), partition, onDone, onCancel),
    }),
    onBeforeSwitch: () => {
      history.drop();
      forgetConsent();
    },
    onSwitched: syncAfterSwitch,
    onAccounts: (next) => window.send({ type: 'accounts', accounts: next }),
    onNotice: (text) => window.send({ type: 'notice', text }),
  });

  const youtube = createYouTube(
    {
      signedIn: (hash, partition) => void accounts.onSignedIn(hash, partition),
      profile: (hash, profile, partition) =>
        void accounts.onProfile(hash, profile, partition),
      signedOut: (partition) => {
        if (partition === accounts.activePartition()) history.drop();
        // Whoever signs in next has agreed to nothing.
        if (partition === accounts.activePartition()) forgetConsent();
        void accounts.onSignedOut(partition);
      },
      starting: () => {
        history.drop();
        if (!accounts.isPending()) engine.setSession('starting');
      },
      offline: (partition) => void accounts.onOffline(partition),
    },
    {
      rehearse,
      partition: accounts.activePartition(),
    },
  );

  const window = createMainWindow({
    store: rootStore,
    quitting: () => quitting,
    // Something may have been changed elsewhere, on a phone for example.
    onFocus: () => {
      const place = accounts.store().read<string>('place')?.value;
      if (place && readPlace(place).kind === 'playlist') {
        engine.pages.openPlaylist(place);
      }
    },
    onClosed: () => {
      if (process.platform !== 'darwin' && !menuBar.isOn()) app.quit();
    },
  });
  const menuBar = createMenuBar(() => engine, window.open);
  /** The running app's folder, such as /Applications/Cadence.app. */
  const bundle = resolve(process.execPath, '../../..');
  if (app.isPackaged) void install.tidy(bundle).catch(() => undefined);
  const updater = createUpdater({
    installer: {
      blocked: () =>
        app.isPackaged && process.platform === 'darwin'
          ? install.blocked(bundle)
          : 'This copy of Cadence can’t update itself.',
      prepare: (version, files, onProgress, onVerify) =>
        install.prepare({
          ...files,
          bundle,
          version,
          publicKey: updateKey,
          onProgress,
          onVerify,
          fetch: (url, signal) =>
            net.fetch(url, { credentials: 'omit', signal }),
        }),
    },
    current: app.getVersion(),
    fetch: (input, init) => net.fetch(input, init),
    store: rootStore,
    open: (url) => void shell.openExternal(url),
    onUpdate: (update) => window.send({ type: 'update', update }),
  });

  const history = createHistory(youtube.transport, note);
  const audio = createLocalPlayer(
    {
      report: (report) => {
        engine.report({ ...report, id: players.asked(report.id) });
        // A file has taken over from a song of YouTube's.
        if (isLocal(report.id)) history.end();
        // While a song changes, the report can still be about the file before.
        if (
          !isLocal(report.id) &&
          players.active() === 'youtube' &&
          !rehearse &&
          engine.snapshot().session === 'ready'
        ) {
          history.report(report);
        }
      },
      ended: () => {
        if (players.active() === 'youtube') history.end();
        engine.ended();
      },
      media: mediaKey,
      // Nothing more is reported once paused, so the listen is told now.
      paused: () => history.pause(),
      lost: () => engine.playerLost(),
    },
    (id) =>
      library.view().songs.find((song) => song.id === id) ??
      engine.snapshot().queue.entries.find((entry) => entry.song.id === id)
        ?.song,
    streams,
  );
  const players = withCopies(audio.player, (id) => {
    // Offline there is nothing else to play them from.
    const chosen = readSettings(
      accounts.store().read('settings')?.value,
    ).playDownloads;
    const offline = !net.isOnline() || engine.snapshot().session === 'offline';
    if (!offline && !chosen) return null;
    const path = downloads?.path(id);
    return path && library.path(idOf(path)) ? idOf(path) : null;
  });

  const engine: Engine = new Engine({
    player: players.player,
    origin: (id) => downloads?.origin(id) ?? null,
    offline: () => players.active() === 'youtube' && !net.isOnline(),
    catalogue: youtube.catalogue,
    timedLyrics,
    transcript,
    fileLyrics: (id) => library.lyrics(id),
    store: accounts.store(),
    emit,
  });

  /** Does what the settings say about everything outside the window. */
  const follow = (settings: Settings) => {
    nativeTheme.themeSource = settings.look;
    app.dock?.setIcon(dockIcons[settings.icon]);
    menuBar.turn(settings.menuBar);
    updater.turn(settings.checkUpdates);
  };
  follow(engine.snapshot().settings);

  // The engine tells its player these once YouTube is there. Files must not
  // wait for that: they play without a connection too.
  const { player: saved, queue } = engine.snapshot();
  audio.player.volume(saved.muted ? 0 : saved.volume);
  audio.player.loop(queue.repeat === 'one');

  // Emptied at both ends, so that a crash leaves nothing behind for long.
  const downloadWork = join(app.getPath('userData'), 'download-work');
  rmSync(downloadWork, { recursive: true, force: true });
  mkdirSync(downloadWork, { recursive: true });
  const downloadFolder = () =>
    rootStore.read<string>('download-folder')?.value ??
    join(app.getPath('music'), 'Cadence');
  const ytdlp = createYtdlp({
    folder: join(app.getPath('userData'), 'yt-dlp'),
    node: process.execPath,
    key: ytdlpKey,
    fetch: (url, init) => net.fetch(url, init),
  });
  /** The account's cookies for yt-dlp, if it may have them. */
  const accountCookies = (partition: string) => {
    // Only the account that asked for the song, and still agrees when the
    // cookies are read: the song may have waited, and much can change.
    const agreed = () =>
      engine.snapshot().settings.downloadCookies &&
      engine.snapshot().session === 'ready' &&
      accounts.activePartition() === partition;
    return agreed()
      ? async () => {
          const jar = session.fromPartition(partition).cookies;
          const all = await jar.get({});
          return cookiesFile(agreed() ? all : []);
        }
      : undefined;
  };

  // Songs that were fetched whole, to be played. Gone at the next start.
  const playbackWork = join(app.getPath('userData'), 'playback-work');
  rmSync(playbackWork, { recursive: true, force: true });
  /** What has no address to play from, such as a song with an age limit, is
   *  fetched as a download is. */
  const wholeFile = async (id: string) => {
    if (!/^[\w-]{11}$/.test(id)) throw new Error('That is not a song');
    mkdirSync(playbackWork, { recursive: true });
    // A folder of its own, so that clearing up one try leaves the next alone.
    const into = mkdtempSync(join(playbackWork, `${id}-`));
    const file = await ytdlp
      .song(id, into, {
        cookies: accountCookies(accounts.activePartition()),
        signal: AbortSignal.any([
          fetching.signal,
          AbortSignal.timeout(120_000),
        ]),
      })
      .catch((error: unknown) => {
        rmSync(into, { recursive: true, force: true });
        throw error;
      });
    const { size } = statSync(file);
    const type = 'audio/mp4';
    return { url: '', file, type, size, loudness: 0, expires: Infinity };
  };
  const MOST_COVER = 10_000_000;
  const isCover = (address: string): boolean => {
    const url = URL.parse(address);
    return (
      url?.protocol === 'https:' &&
      /(^|\.)(ytimg\.com|googleusercontent\.com|ggpht\.com|gstatic\.com)$/.test(
        url.hostname,
      )
    );
  };
  /** The cover of a song, square and in the format that tags take. */
  const coverOf = async (song: Song) => {
    const address = song.art?.replaceAll('{size}', '1200');
    if (!address || !isCover(address)) return null;
    const answer = await net.fetch(address, {
      credentials: 'omit',
      // Electron doesn't say where a redirect led, so none is followed.
      redirect: 'error',
      signal: AbortSignal.timeout(20_000),
    });
    const size = Number(answer.headers.get('content-length'));
    if (!answer.ok || size > MOST_COVER) return null;
    const bytes = await answer.arrayBuffer();
    if (bytes.byteLength > MOST_COVER) return null;
    const picture = nativeImage.createFromBuffer(Buffer.from(bytes));
    if (picture.isEmpty()) return null;
    const { width, height } = picture.getSize();
    const side = Math.min(width, height);
    return picture
      .crop({
        x: Math.floor((width - side) / 2),
        y: Math.floor((height - side) / 2),
        width: side,
        height: side,
      })
      .toJPEG(92)
      .toString('base64');
  };
  downloads = createDownloads({
    store: rootStore,
    folder: downloadFolder,
    temp: downloadWork,
    fetch: (id, into, options) => {
      const cookies = accountCookies(options.owner);
      return ytdlp.song(id, into, { ...options, cookies });
    },
    cover: coverOf,
    arrived: (folder) => library.addFolder(folder),
    wait: (ms) => new Promise((done) => setTimeout(done, ms)),
    changed: sendDownloads,
    failed: (song, error, rest) => {
      console.error('Download failed:', error.message);
      emit({
        type: 'notice',
        text: rest
          ? `Downloads stopped after several failures. ${rest} weren’t tried.`
          : `Couldn’t download ${song.title}.`,
        undo: false,
      });
    },
  });

  const show = (panel: 'lyrics' | 'queue' | 'art') =>
    window.tell({ type: 'show', panel });
  const signIn = () => youtube.signIn(window.get());
  const switchAccount = (id: string) => accounts.switchAccount(id);
  const addAccount = () => accounts.addAccount();
  const removeAccount = (id: string) => accounts.removeAccount(id);
  const signOut = () => {
    history.drop();
    const active = accounts.state().active;
    if (accounts.state().list.some((one) => one.id === active)) {
      void accounts.removeAccount(active);
      return;
    }
    forgetConsent();
    engine.forget();
    engine.setSession('signed-out');
    void youtube.signOut();
  };
  const askRemoveAccount = () => {
    if (accounts.state().list.length === 0) return;
    window.tell({ type: 'remove-account' });
  };
  const openProject = () =>
    void shell.openExternal('https://github.com/KJdotIO/cadence');

  // Commands from the interface

  const commands: {
    [Name in keyof Commands]: (...args: Parameters<Commands[Name]>) => unknown;
  } = {
    snapshot: buildSnapshot,
    opened: window.opened,
    openPlaylist: (id) => engine.pages.openPlaylist(id),
    openDetail: (id) => engine.pages.openDetail(id),
    find: (typed) => engine.search.find(typed),
    suggest: (typed) => engine.search.suggest(typed),
    match: (typed) => engine.search.match(typed),
    shows: (typed) => engine.search.shows(typed),
    chapters: (id) => chapters(id),
    searches: () => engine.search.searches(),
    played: () => engine.played(),
    noteSearch: (words) => engine.search.noteSearch(words),
    noteChoice: (card) => engine.search.noteChoice(card),
    forgetSearches: () => engine.search.forgetSearches(),
    place: (id) => accounts.store().write('place', id),
    panel: (panel) => accounts.store().write('panel', panel),
    sort: (id, by, down) => engine.pages.sort(id, by, down),
    refreshPlaylist: (id) => engine.pages.refreshPlaylist(id),
    refreshDetail: (id) => engine.pages.refreshDetail(id),
    openLibrary: () => engine.pages.openLibrary(),
    loadLibrary: () => engine.pages.loadLibrary(),
    save: (card, on) => engine.pages.save(card, on),
    pin: (card, on, quiet) => engine.pages.pin(card, on, quiet),
    pinPage: (id, on, quiet) => engine.pages.pinPage(id, on, quiet),
    arrange: (ids) => engine.pages.arrange(ids),
    newPlaylist: (words, cover, songs) =>
      engine.pages.newPlaylist(words, cover, songs),
    editPlaylist: (id, words, cover) =>
      engine.pages.editPlaylist(id, words, cover),
    deletePlaylist: (id) => engine.pages.deletePlaylist(id),
    offers: (id) => engine.pages.offers(id),
    addTo: (id, song, quiet) => engine.pages.addTo(id, song, quiet),
    removeFrom: (id, key, quiet) => engine.pages.removeFrom(id, key, quiet),
    playList: (id, key, shuffle) => engine.playList(id, key, shuffle),
    playSong: (song) => engine.playSong(song),
    hear: (song) => engine.hear(song),
    setPodcastSpeed: (rate) => engine.setPodcastSpeed(rate),
    startAgain: (song) => engine.startAgain(song),
    markPlayed: (id) => engine.markPlayed(id),
    blockArtist: (id, name, on) => engine.blockArtist(id, name, on),
    startRadio: (song) => engine.startRadio(song),
    playCard: (card, shuffle) => engine.playCard(card, shuffle),
    jump: (uid) => engine.jump(uid),
    toggle: () => engine.toggle(),
    next: () => engine.next(),
    previous: () => engine.previous(),
    seek: (seconds) => engine.seek(seconds),
    setVolume: (percent) => engine.setVolume(percent),
    setMuted: (muted) => engine.setMuted(muted),
    setShuffle: (on) => engine.setShuffle(on),
    setRepeat: (repeat) => engine.setRepeat(repeat),
    sleep: (minutes) => engine.setSleep(minutes),
    openLink: async (text): Promise<Opened> => {
      const link = readLink(text);
      if (!link) return { problem: 'Cadence can’t open that link.' };
      if (link.kind === 'place') return { place: link.id };
      const latest = engine.hold();
      try {
        if (link.kind === 'song') {
          const song = await linkedSong(
            (url, init) => net.fetch(url, init),
            link.id,
          );
          if (latest()) void engine.playSong(song, link.at);
          return { played: true };
        }
        const words = await linkedWords(
          (url, init) => net.fetch(url, init),
          link,
        );
        if (!latest()) return { played: true };
        if (words) return { words };
      } catch (error) {
        console.error('A link didn’t open:', error);
      }
      return { problem: 'That link didn’t open. Try again.' };
    },
    playDownloaded: (id) => {
      const { saved } = downloads.view();
      return engine.playSome(id, (songId) => saved[songId] !== undefined);
    },
    add: (songs, last) => engine.add(songs, last),
    addList: (id, last) => engine.addList(id, last),
    remove: (uid) => engine.remove(uid),
    move: (uid, place) => engine.move(uid, place),
    clearWaiting: () => engine.clearWaiting(),
    undo: () => engine.undo(),
    like: (songId, liked) => engine.pages.like(songId, liked),
    retryLyrics: () => {
      const { song } = engine.snapshot().player;
      if (song) void engine.loadLyrics(song);
    },
    signIn,
    signOut,
    switchAccount,
    addAccount,
    removeAccount,
    set: (name, value) => engine.set(name, value),
    kept: () => engine.kept(),
    forgetHeard: () => engine.forgetHeard(),
    project: openProject,
    openUpdate: () => updater.open(),
    addFolder: async () => {
      const parent = window.get();
      if (!parent) return;
      const picked = await dialog.showOpenDialog(parent, {
        properties: ['openDirectory'],
        buttonLabel: 'Add folder',
      });
      const [folder] = picked.filePaths;
      if (folder) await library.addFolder(folder);
    },
    addFiles: async () => {
      const parent = window.get();
      if (!parent) return;
      const picked = await dialog.showOpenDialog(parent, {
        properties: ['openFile', 'multiSelections'],
        filters: [
          {
            name: 'Music',
            extensions: 'aac aif aiff flac m4a mp3 ogg opus wav'.split(' '),
          },
        ],
        buttonLabel: 'Add',
      });
      if (picked.filePaths.length > 0) {
        await library.addFiles(picked.filePaths);
      }
    },
    removeFile: (songId) => library.removeFile(songId),
    removeFolder: (folder) => library.removeFolder(folder),
    rescanFolders: () => library.scan(),
    playLocal: (listId, songId, shuffle) => {
      const { songs, playlists } = library.view();
      const list = playlists.find((one) => one.id === listId);
      const source = list
        ? { id: list.id, title: list.title }
        : { id: 'mac', title: 'On this Mac' };
      // In the order that the page shows them.
      const order = engine.snapshot().sorts[source.id];
      const rows = (list?.songs ?? songs).map((song) => ({
        ...song,
        key: song.id,
        playable: true,
      }));
      return engine.playSongs(sorted(rows, order), songId, source, shuffle);
    },
    songDetails: (songId) => library.details(songId),
    editDetails: async (songId, details, cover) => {
      engine.retag(await library.edit(songId, details, cover));
      // The editor stays open unless it hears that the file was written.
      return true;
    },
    revealSong: (songId) => {
      const path = library.path(songId);
      if (path) shell.showItemInFolder(path);
    },
    download: (songs) => void downloads.add(songs, accounts.activePartition()),
    downloadList: async (id) => {
      const owner = accounts.activePartition();
      const songs = await engine.pages.allSongs(id);
      if (!songs) {
        emit({
          type: 'notice',
          text: 'That didn’t load. Try again.',
          undo: false,
        });
        return;
      }
      void downloads.add(
        songs.filter((song) => /^[A-Za-z0-9_-]{11}$/.test(song.id)),
        owner,
      );
    },
    stopDownloads: () => downloads.stop(),
    cancelDownloads: (ids) => downloads.cancel(ids),
    retryDownloads: () => void downloads.retry(),
    forgetFailedDownloads: () => downloads.forgetFailed(),
    downloadedSongs: () =>
      downloads.list().map((row) => ({
        ...row,
        liked: engine.pages.withHeart(row).liked,
      })),
    playDownloads: (songId, shuffle) => {
      const source = { id: 'downloads', title: 'Downloads' };
      return engine.playSongs(downloads.list(), songId, source, shuffle);
    },
    reconnect: () => youtube.wake(),
    removeDownloads: async (ids) => {
      const done = { discarded: 0, kept: 0, gone: 0, failed: 0 };
      for (const id of ids) {
        const one = await downloads
          .remove(id, (path) => shell.trashItem(path))
          .catch(() => 'failed' as const);
        done[one]++;
      }
      const { discarded, kept, failed } = done;
      const files = (count: number) =>
        count === 1 ? '1 file' : `${count} files`;
      const parts = [
        discarded > 0 && `Moved ${files(discarded)} to the Bin.`,
        kept > 0 && `Kept ${files(kept)} that changed.`,
        failed > 0 && `Couldn’t move ${files(failed)}.`,
      ].filter(Boolean);
      const text = parts.join(' ') || 'Download removed';
      emit({ type: 'notice', text, undo: false });
      await library.scan();
    },
    chooseDownloadFolder: async () => {
      const parent = window.get();
      if (!parent) return;
      const picked = await dialog.showOpenDialog(parent, {
        defaultPath: downloadFolder(),
        properties: ['openDirectory', 'createDirectory'],
        buttonLabel: 'Use folder',
      });
      const [folder] = picked.filePaths;
      if (!folder) return;
      rootStore.write('download-folder', folder);
      await library.addFolder(folder);
      sendDownloads();
    },
    showDownloads: async () => {
      await mkdir(downloadFolder(), { recursive: true });
      await shell.openPath(downloadFolder());
    },
    exportSong: async (songId) => {
      const path = library.path(songId);
      const parent = window.get();
      if (!path || !parent) return;
      const { filePath } = await dialog.showSaveDialog(parent, {
        defaultPath: basename(path),
        buttonLabel: 'Export',
      });
      if (!filePath || filePath === path) return;
      await copyFile(path, filePath);
    },
    newMacPlaylist: (title, description, cover, songs) => {
      library.createPlaylist(title, songs, description, cover);
      return true;
    },
    editMacPlaylist: (id, title, description, cover) => {
      library.editPlaylist(id, title, description, cover);
      return true;
    },
    deleteMacPlaylist: (id) => library.deletePlaylist(id),
    addToMacPlaylist: (id, songs) => library.addToPlaylist(id, songs),
    removeFromMacPlaylist: (id, songId) =>
      library.removeFromPlaylist(id, songId),
    installUpdate: () => void updater.install(),
    restartToUpdate: () => {
      if (!updater.staged()) return;
      restarting = true;
      app.relaunch();
      app.quit();
    },
    dismissUpdate: () => updater.dismiss(),
    copy: (link) => clipboard.writeText(link),
    showWindow: (panel) => {
      menuBar.hideMini();
      if (panel) show(panel);
      else window.open();
    },
  };

  // Folders dropped on the window. The preload finds their paths itself, so
  // the page can't name one.
  ipcMain.on('drop-folders', async (event, paths: unknown) => {
    const from = BrowserWindow.fromWebContents(event.sender);
    if (from === null || from !== window.get() || !Array.isArray(paths)) return;
    let folders = 0;
    const single: string[] = [];
    for (const given of paths.slice(0, 200)) {
      // Not the whole disk.
      if (typeof given !== 'string' || !isAbsolute(given)) continue;
      const path = resolve(given);
      if (parse(path).root === path) continue;
      const found = await stat(path).catch(() => null);
      if (found?.isDirectory()) {
        await library.addFolder(path);
        folders++;
      } else if (found?.isFile() && isAudio(path)) single.push(path);
    }
    if (single.length > 0) await library.addFiles(single);
    const count = (many: number, what: string) =>
      many ? `${many} ${what}${many === 1 ? '' : 's'}` : '';
    const added = [count(folders, 'folder'), count(single.length, 'song')]
      .filter(Boolean)
      .join(' and ');
    emit({
      type: 'notice',
      text: added
        ? `Added ${added} to On this Mac.`
        : 'Drop music files or a folder.',
      undo: false,
    });
  });

  ipcMain.handle('command', (event, name: unknown, args: unknown) => {
    const from = BrowserWindow.fromWebContents(event.sender);
    const ours = from !== null && from === window.get();
    if (!(ours || menuBar.isMini(from)) || !isCommand(name, args)) {
      throw new Error('Unknown command');
    }
    // Checked above, one check for each argument.
    const command = commands[name] as (...args: unknown[]) => unknown;
    return command(...(args as unknown[]));
  });

  let restarting = false;
  let swapped = false;
  const checkUpdates = () => {
    void updater.check().then((result) => {
      if (quitting) return;
      const open = window.get() !== null;
      if (result.status === 'error') {
        if (open) {
          window.send({
            type: 'notice',
            text: 'Couldn’t check for updates.',
            tone: 'error',
          });
        } else {
          void dialog.showMessageBox({
            type: 'warning',
            message: 'Couldn’t check for updates.',
            detail: 'Check your internet connection and try again.',
          });
        }
        return;
      }
      if (result.status === 'current') {
        if (open) {
          window.send({ type: 'notice', text: 'You’re up to date.' });
        } else {
          void dialog.showMessageBox({
            type: 'info',
            message: 'You’re up to date.',
            detail: `Cadence ${version} is the newest version.`,
          });
        }
        return;
      }
      const found = result.update;
      const { step } = found.install;
      if (!open) {
        window.tell({ type: 'go', place: settingsPlace });
        return;
      }
      if (step === 'ready') {
        window.send({
          type: 'notice',
          text: `Cadence ${found.version} is ready to install.`,
        });
      } else if (step === 'downloading' || step === 'verifying') {
        window.send({
          type: 'notice',
          text: `Downloading Cadence ${found.version}…`,
        });
      } else {
        window.tell({ type: 'go', place: settingsPlace });
      }
    });
  };

  setMenu({
    engine,
    openWindow: window.open,
    openProject,
    checkUpdates,
    zoom: window.zoom,
    signIn,
    addAccount,
    removeAccount: askRemoveAccount,
    go: (place) => window.tell({ type: 'go', place }),
    step: (by) => window.send({ type: 'step', by }),
    show,
  });

  app.on('second-instance', window.open);
  app.on('activate', window.open);
  // The menu bar keeps Cadence alive without a window.
  app.on('window-all-closed', () => undefined);
  let asleep = Date.now();
  powerMonitor.on('suspend', () => {
    asleep = Date.now();
    engine.remember();
  });
  powerMonitor.on('resume', () => {
    // After a long sleep, what YouTube said about us may be out of date, so it
    // is asked again.
    const long = Date.now() - asleep > LONG_PAUSE;
    if (long && engine.snapshot().player.status === 'paused') youtube.open();
    else youtube.wake();
  });
  app.on('before-quit', () => {
    if (quitting) return;
    quitting = true;
    accounts.close();
    downloads?.stop();
    library.close();
    rmSync(downloadWork, { recursive: true, force: true });
    stopFetching();
    rmSync(playbackWork, { recursive: true, force: true });
    engine.remember();
    const opened = window.get();
    if (opened) rootStore.write('window', opened.getNormalBounds());
    youtube.close();
    audio.close();
    updater.close();
    menuBar.turn(false);
  });
  app.on('will-quit', () => {
    discord.close();
    rootStore.close();
  });
  // Swapped as the very last thing, so that the old app reads nothing from
  // the new one. Runs on normal quit too, without relaunching.
  app.on('quit', () => {
    const staged = updater.staged();
    if (!staged || swapped) return;
    swapped = true;
    try {
      install.swap(bundle, staged);
    } catch (error) {
      console.error('Update failed:', (error as Error).message);
      if (restarting) {
        dialog.showErrorBox(
          'Cadence couldn’t update itself',
          'You still have the version you had. Try again, or download the new release from GitHub.',
        );
      }
    }
  });

  // Covers that don't arrive leave no other trace. The server and the reason
  // are noted, and not which picture it was.
  const pictures = { urls: ['https://*/*'], types: ['image' as const] };
  const noted = new Map<string, number>();
  const refused = (url: string, why: string | number) => {
    const what = `art refused: ${new URL(url).hostname} ${why}`;
    // Once a minute: a page can ask for a hundred covers at once.
    if (Date.now() - (noted.get(what) ?? 0) < 60_000) return;
    noted.set(what, Date.now());
    note(what);
  };
  session.defaultSession.webRequest.onCompleted(pictures, (details) => {
    if (details.statusCode >= 400) refused(details.url, details.statusCode);
  });
  session.defaultSession.webRequest.onErrorOccurred(pictures, (details) => {
    if (details.error !== 'net::ERR_ABORTED') {
      refused(details.url, details.error);
    }
  });

  // Our own page first, so that it never waits for YouTube's.
  window.open();
  youtube.open();
  library.watch();
  void library.scan();
  void accounts.retryStalePartitions();
}
