import { join } from 'node:path';

import betaLightIcon from '@assets/icon/beta-light.png?asset';
import betaIcon from '@assets/icon/beta.png?asset';
import darkIcon from '@assets/icon/dark.png?asset';
import lightIcon from '@assets/icon/light.png?asset';
import {
  app,
  BrowserWindow,
  clipboard,
  ipcMain,
  nativeTheme,
  net,
  powerMonitor,
  shell,
} from 'electron';

import { activityOf } from '@/engine/activity';
import { Engine } from '@/engine/engine';
import { readPlace } from '@/engine/places';
import { createYouTube } from '@/youtube';

import { timedLyrics } from './better-lyrics';
import { type Commands, isCommand } from './commands';
import { keepDiary } from './diary';
import { createDiscord } from './discord';
import { limitMemory } from './memory';
import { setMenu } from './menu';
import { createMenuBar } from './menu-bar';
import { openStore } from './store';
import { createUpdater } from './update';
import { createMainWindow } from './window';

import { version } from '../../package.json';

import type { Settings } from '@/engine/settings';
import type { EngineEvent, PlayerState } from '@/engine/types';

/** `--rehearse` runs against a copied profile without touching the account. */
const rehearse = process.argv.includes('--rehearse');
const folder = import.meta.dirname;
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

if (!app.requestSingleInstanceLock()) app.quit();
else void app.whenReady().then(run);

function run() {
  keepDiary(join(app.getPath('userData'), 'diary.log'));
  const store = openStore(join(app.getPath('userData'), 'cadence.db'));
  let quitting = false;

  const emit = (event: EngineEvent) => {
    if (quitting) return;
    window.send(event);
    menuBar.hear(event);
    if (event.type === 'player') tidyLater(event.player);
    else if (event.type === 'settings') follow(event.settings);
    if (event.type === 'player' || event.type === 'settings') share();
  };

  const discord = createDiscord();
  const share = () => {
    if (rehearse) return;
    const { player, settings } = engine.snapshot();
    discord.show(settings.discord ? activityOf(player, settings) : null);
  };

  // YouTube's page grows by a few megabytes with every song. A long pause is
  // the moment to start it again: the engine keeps the song and the place.
  let used = false;
  let tidy: ReturnType<typeof setTimeout> | undefined;
  const tidyLater = ({ status }: PlayerState) => {
    clearTimeout(tidy);
    if (status === 'playing') used = true;
    if (status !== 'paused' || !used) return;
    tidy = setTimeout(startAfresh, LONG_PAUSE);
  };
  const startAfresh = () => {
    used = false;
    youtube.open();
    engine.playerLost();
  };

  const youtube = createYouTube(
    {
      report: (report) => engine.report(report),
      ended: () => engine.ended(),
      media: (action, time) => {
        if (action === 'play') void engine.resume();
        else if (action === 'pause') engine.pause();
        else if (action === 'nexttrack') void engine.next();
        else if (action === 'previoustrack') void engine.previous();
        else if (action === 'seekto' && time !== undefined) engine.seek(time);
      },
      signedIn: (account) => {
        const before = store.read<string>('account')?.value;
        // Without a name it could be anybody, so nothing is kept.
        if (!account || before !== account) {
          youtube.drop();
          engine.forget();
          store.write('account', account);
        }
        engine.setSession('ready');
      },
      signedOut: () => engine.setSession('signed-out'),
      starting: () => engine.setSession('starting'),
      offline: () => engine.setSession('offline'),
      lost: () => engine.playerLost(),
    },
    { preload: join(folder, '../preload/youtube.cjs'), rehearse },
  );

  const window = createMainWindow({
    store,
    quitting: () => quitting,
    // Something may have been changed elsewhere, on a phone for example.
    onFocus: () => {
      const place = store.read<string>('place')?.value;
      if (place && readPlace(place).kind === 'playlist') {
        engine.pages.openPlaylist(place);
      }
    },
    onClosed: () => {
      if (process.platform !== 'darwin' && !menuBar.isOn()) app.quit();
    },
  });
  const menuBar = createMenuBar(() => engine, window.open);
  const updater = createUpdater({
    current: app.getVersion(),
    fetch: (input, init) => net.fetch(input, init),
    store,
    open: (url) => void shell.openExternal(url),
    onUpdate: (update) => window.send({ type: 'update', update }),
  });

  const engine: Engine = new Engine({
    player: youtube.player,
    catalogue: youtube.catalogue,
    timedLyrics,
    store,
    emit,
  });

  /** Does what the settings say about everything outside the page. */
  const follow = (settings: Settings) => {
    nativeTheme.themeSource = settings.look;
    app.dock?.setIcon(dockIcons[settings.icon]);
    menuBar.turn(settings.menuBar);
    updater.turn(settings.checkUpdates);
  };
  follow(engine.snapshot().settings);

  const show = (panel: 'lyrics' | 'queue' | 'art') =>
    window.tell({ type: 'show', panel });
  const signIn = () => youtube.signIn(window.get());
  const signOut = () => {
    engine.forget();
    engine.setSession('signed-out');
    void youtube.signOut();
  };
  const openProject = () =>
    void shell.openExternal('https://github.com/KJdotIO/cadence');

  // Commands from the interface

  const commands: {
    [Name in keyof Commands]: (...args: Parameters<Commands[Name]>) => unknown;
  } = {
    snapshot: () => ({
      ...engine.snapshot(),
      place: store.read<string>('place')?.value,
      panel: store.read<'lyrics' | 'queue' | null>('panel')?.value,
      version,
      update: updater.current(),
    }),
    opened: window.opened,
    openPlaylist: (id) => engine.pages.openPlaylist(id),
    openDetail: (id) => engine.pages.openDetail(id),
    find: (typed) => engine.search.find(typed),
    suggest: (typed) => engine.search.suggest(typed),
    match: (typed) => engine.search.match(typed),
    searches: () => engine.search.searches(),
    played: () => engine.played(),
    noteSearch: (words) => engine.search.noteSearch(words),
    noteChoice: (card) => engine.search.noteChoice(card),
    forgetSearches: () => engine.search.forgetSearches(),
    place: (id) => store.write('place', id),
    panel: (panel) => store.write('panel', panel),
    sort: (id, by, down) => engine.pages.sort(id, by, down),
    refreshPlaylist: (id) => engine.pages.refreshPlaylist(id),
    refreshDetail: (id) => engine.pages.refreshDetail(id),
    openLibrary: () => engine.pages.openLibrary(),
    loadLibrary: () => engine.pages.loadLibrary(),
    save: (card, on) => engine.pages.save(card, on),
    pin: (card, on, quiet) => engine.pages.pin(card, on, quiet),
    pinPage: (id, on, quiet) => engine.pages.pinPage(id, on, quiet),
    arrange: (ids) => engine.pages.arrange(ids),
    newPlaylist: (words, cover, song) =>
      engine.pages.newPlaylist(words, cover, song),
    editPlaylist: (id, words, cover) =>
      engine.pages.editPlaylist(id, words, cover),
    deletePlaylist: (id) => engine.pages.deletePlaylist(id),
    offers: (id) => engine.pages.offers(id),
    addTo: (id, song, quiet) => engine.pages.addTo(id, song, quiet),
    removeFrom: (id, key, quiet) => engine.pages.removeFrom(id, key, quiet),
    playList: (id, key, shuffle) => engine.playList(id, key, shuffle),
    playSong: (song) => engine.playSong(song),
    hear: (song) => engine.hear(song),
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
    set: (name, value) => engine.set(name, value),
    kept: () => engine.kept(),
    forgetHeard: () => engine.forgetHeard(),
    project: openProject,
    openUpdate: () => updater.open(),
    dismissUpdate: () => updater.dismiss(),
    copy: (link) => clipboard.writeText(link),
    showWindow: (panel) => {
      menuBar.hideMini();
      if (panel) show(panel);
      else window.open();
    },
  };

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

  setMenu({
    engine,
    openWindow: window.open,
    openProject,
    zoom: window.zoom,
    signIn,
    signOut,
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
    // Timers stand still while the computer sleeps, so a long sleep is a long
    // pause that nobody noticed. The addresses of songs run out too.
    const long = Date.now() - asleep > LONG_PAUSE;
    if (long && engine.snapshot().player.status === 'paused') startAfresh();
    else youtube.wake();
  });
  app.on('before-quit', () => {
    if (quitting) return;
    quitting = true;
    clearTimeout(tidy);
    engine.remember();
    const opened = window.get();
    if (opened) store.write('window', opened.getNormalBounds());
    youtube.close();
    updater.close();
    menuBar.turn(false);
  });
  app.on('will-quit', () => {
    discord.close();
    store.close();
  });

  // Our own page first, so that it never waits for YouTube's.
  window.open();
  youtube.open();
}
