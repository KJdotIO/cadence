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

import {
  accountPrefix,
  applyProfile,
  DEFAULT_ACCOUNT,
  newAccountId,
  nextAccountName,
  partitionFor,
  recordSignIn,
  removeAccountState,
  scopeStore,
  upgradeStore,
} from './accounts';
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
import type {
  EngineEvent,
  PlayerState,
  Session,
  Snapshot,
} from '@/engine/types';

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
  const rootStore = openStore(join(app.getPath('userData'), 'cadence.db'));
  let accounts = upgradeStore(rootStore);
  let accountStore = scopeStore(rootStore, accounts.active);
  let quitting = false;

  const saveAccounts = () => rootStore.write('accounts', accounts);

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

  const buildSnapshot = (): Snapshot => ({
    ...engine.snapshot(),
    place: accountStore.read<string>('place')?.value,
    panel: accountStore.read<'lyrics' | 'queue' | null>('panel')?.value,
    version,
    update: updater.current(),
    accounts,
  });

  const syncAfterSwitch = () => {
    const snap = buildSnapshot();
    window.send({ type: 'switched', snapshot: snap });
    menuBar.hear({ type: 'player', player: snap.player });
    menuBar.hear({ type: 'queue', queue: snap.queue });
    menuBar.hear({ type: 'session', session: snap.session });
    share();
  };

  const activateAccount = (
    id: string,
    {
      save = true,
      session = 'starting',
    }: { save?: boolean; session?: Session } = {},
  ) => {
    clearTimeout(tidy);
    used = false;
    if (save) {
      engine.pause();
      engine.remember();
    }
    // Stop the old hidden page before starting the new one.
    youtube.stop();
    accounts = { ...accounts, active: id };
    saveAccounts();
    accountStore = scopeStore(rootStore, id);
    engine.switchStore(accountStore, session, false);
    syncAfterSwitch();
    youtube.switchPartition(partitionFor(id));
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
      signedIn: (hash) => {
        const outcome = recordSignIn(accounts, accounts.active, hash);
        if (outcome.kind === 'duplicate') {
          const duplicateId = accounts.active;
          const { existing } = outcome;
          youtube.stop();
          accounts = {
            active: existing.id,
            list: accounts.list.filter((account) => account.id !== duplicateId),
          };
          saveAccounts();
          rootStore.removePrefix(accountPrefix(duplicateId));
          void youtube.clearPartition(partitionFor(duplicateId));
          accountStore = scopeStore(rootStore, existing.id);
          engine.switchStore(accountStore, 'starting', false);
          syncAfterSwitch();
          window.send({
            type: 'notice',
            text: `Already signed in as ${existing.name}`,
          });
          youtube.switchPartition(partitionFor(existing.id));
          return;
        }
        if (outcome.kind === 'changed') {
          youtube.drop();
          engine.forget();
          accounts = outcome.state;
          saveAccounts();
          accountStore.write('account', hash);
          window.send({ type: 'accounts', accounts });
        } else if (outcome.updated) {
          accounts = outcome.state;
          saveAccounts();
          accountStore.write('account', hash);
          window.send({ type: 'accounts', accounts });
        }
        engine.setSession('ready');
      },
      profile: (hash, profile) => {
        const result = applyProfile(accounts, accounts.active, hash, profile);
        if (!result.updated) return;
        accounts = result.state;
        saveAccounts();
        window.send({ type: 'accounts', accounts });
      },
      signedOut: () => engine.setSession('signed-out'),
      starting: () => engine.setSession('starting'),
      offline: () => engine.setSession('offline'),
      lost: () => engine.playerLost(),
    },
    {
      preload: join(folder, '../preload/youtube.cjs'),
      rehearse,
      partition: partitionFor(accounts.active),
    },
  );

  const window = createMainWindow({
    store: rootStore,
    quitting: () => quitting,
    // Something may have been changed elsewhere, on a phone for example.
    onFocus: () => {
      const place = accountStore.read<string>('place')?.value;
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
    store: rootStore,
    open: (url) => void shell.openExternal(url),
    onUpdate: (update) => window.send({ type: 'update', update }),
  });

  const engine: Engine = new Engine({
    player: youtube.player,
    catalogue: youtube.catalogue,
    timedLyrics,
    store: accountStore,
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
  const switchAccount = (id: string) => {
    if (id === accounts.active) return;
    if (!accounts.list.some((account) => account.id === id)) return;
    activateAccount(id);
  };
  const addAccount = () => {
    if (accounts.list.length === 0) {
      signIn();
      return;
    }
    const id = newAccountId(accounts.list);
    const partition = partitionFor(id);
    youtube.signInNew(
      window.get(),
      partition,
      () => {
        accounts = {
          ...accounts,
          list: [
            ...accounts.list,
            { id, name: nextAccountName(accounts.list), hash: null },
          ],
        };
        activateAccount(id);
      },
      () => {
        void youtube.clearPartition(partition);
      },
    );
  };
  const removeAccount = async (id: string) => {
    if (!accounts.list.some((account) => account.id === id)) return;
    const { state, switched, empty } = removeAccountState(accounts, id);
    const partition = partitionFor(id);
    if (switched) {
      clearTimeout(tidy);
      used = false;
      engine.pause();
      youtube.stop();
    }
    rootStore.removePrefix(accountPrefix(id));
    await youtube.clearPartition(partition);
    accounts = state;
    saveAccounts();
    if (!switched) {
      window.send({ type: 'accounts', accounts });
      return;
    }
    if (empty) {
      accountStore = scopeStore(rootStore, DEFAULT_ACCOUNT);
      engine.switchStore(accountStore, 'signed-out', false);
      syncAfterSwitch();
      youtube.switchPartition(partitionFor(DEFAULT_ACCOUNT));
      return;
    }
    activateAccount(accounts.active, { save: false });
  };
  const signOut = () => {
    if (accounts.list.some((account) => account.id === accounts.active)) {
      void removeAccount(accounts.active);
      return;
    }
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
    snapshot: buildSnapshot,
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
    place: (id) => accountStore.write('place', id),
    panel: (panel) => accountStore.write('panel', panel),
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
    switchAccount,
    addAccount,
    removeAccount,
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
    addAccount,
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
    if (opened) rootStore.write('window', opened.getNormalBounds());
    youtube.close();
    updater.close();
    menuBar.turn(false);
  });
  app.on('will-quit', () => {
    discord.close();
    rootStore.close();
  });

  // Our own page first, so that it never waits for YouTube's.
  window.open();
  youtube.open();
}
