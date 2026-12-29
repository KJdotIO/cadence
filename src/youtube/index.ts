import { createHash } from 'node:crypto';

import { BrowserWindow, ipcMain, session as sessions, shell } from 'electron';

import { type Only, readPlace } from '@/engine/places';

import { createGate } from './gate';
import { install, type PageMessage } from './page';
import {
  parseAlbum,
  parseArtist,
  parseAdded,
  parseChanged,
  parseCreated,
  parseDone,
  parseEdited,
  parseGrid,
  parseExplore,
  parseHome,
  parseLibrary,
  parseLyrics,
  parseLyricsPlace,
  parseMood,
  parseMore,
  parsePlaylist,
  parseRadio,
  parseSearch,
  parseSuggestions,
  SignInNeeded,
} from './parse';
import { type Call, createPlayer } from './player';

import type { Card, Catalogue, LibraryPart, Report } from '@/engine/types';

const ORIGIN = 'https://music.youtube.com';
const HOME = `${ORIGIN}/`;
const SIGN_IN = `https://accounts.google.com/ServiceLogin?service=youtube&continue=${encodeURIComponent(HOME)}`;
const PARTITION = 'persist:youtube';

/** YouTube's own codes for a search of one kind. */
const FILTERS: Record<Only, string | undefined> = {
  all: undefined,
  songs: 'EgWKAQIIAWoMEA4QChADEAQQCRAF',
  artists: 'EgWKAQIgAWoMEA4QChADEAQQCRAF',
  albums: 'EgWKAQIYAWoMEA4QChADEAQQCRAF',
  playlists: 'EgeKAQQoAEABagwQDhAKEAMQBBAJEAU%3D',
  episodes: 'EgWKAQJIAWoMEA4QChADEAQQCRAF',
};

const LIBRARY: Record<LibraryPart, string> = {
  albums: 'FEmusic_liked_albums',
  artists: 'FEmusic_library_corpus_artists',
  playlists: 'FEmusic_liked_playlists',
};

/** How long the page may take to answer a command, and to fetch something. A
 *  page that hangs would hold up everything behind it. */
const ANSWER = 10_000;
const FETCH = 30_000;

const within = async <T>(ms: number, work: Promise<T>): Promise<T> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, fail) => {
    timer = setTimeout(() => fail(new Error('YouTube did not answer')), ms);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
};

const amount = (value: unknown): number =>
  Number.isFinite(value) ? (value as number) : 0;

type Events = {
  report: (report: Report) => void;
  ended: () => void;
  media: (action: string, time?: number) => void;
  /** `account` is a one-way code that changes with the account, or `null`
   *  when YouTube does not say whose it is. */
  signedIn: (account: string | null) => void;
  signedOut: () => void;
  starting: () => void;
  offline: () => void;
  lost: () => void;
};

type Options = {
  preload: string;
  /** For the sign-in window. */
  signInPreload: string;
  /** Protects a real account in tests: silent, and nothing is recorded. */
  rehearse: boolean;
};

/**
 * YouTube Music's page, never shown. It makes the sound, keeps the sign-in and
 * answers requests. Nothing outside this folder knows how it works.
 */
export const createYouTube = (events: Events, options: Options) => {
  const session = sessions.fromPartition(PARTITION);
  // The page expects a browser. Sign-in uses Electron's own name instead,
  // because Google refuses a browser that is not what it says it is.
  const honest = session.getUserAgent();
  const browser = honest.replace(/ (?:Electron|cadence)\/\S+/gi, '');
  session.setUserAgent(browser);
  session.setPermissionRequestHandler((_, __, answer) => answer(false));

  if (options.rehearse) {
    const urls = [
      '*://accounts.google.com/RotateCookies*',
      '*://accounts.youtube.com/RotateCookies*',
      '*://*.youtube.com/api/stats/*',
    ];
    session.webRequest.onBeforeRequest({ urls }, (_, answer) =>
      answer({ cancel: true }),
    );
  }

  // Its own window, so that staying awake in the background does not spread to
  // the interface.
  const window = new BrowserWindow({
    show: false,
    width: 400,
    height: 300,
    webPreferences: {
      session,
      preload: options.preload,
      backgroundThrottling: false,
    },
  });
  const page = window.webContents;
  page.setAudioMuted(options.rehearse);
  page.setWindowOpenHandler(() => ({ action: 'deny' }));

  // Whoever needs the page waits here, across retries, until it can answer.
  const gate = createGate();
  let attempt = 0;
  let retry: ReturnType<typeof setTimeout> | undefined;
  /** Counts pages, so that the one before cannot answer for this one. */
  let load = 0;

  const call: Call = (name, ...args) =>
    within(
      ['request', 'prepare', 'upload'].includes(name) ? FETCH : ANSWER,
      page.executeJavaScript(
        `window.cadence.${name}(...${JSON.stringify(args)})`,
        true,
      ),
    );

  const stopRetrying = () => {
    clearTimeout(retry);
    retry = undefined;
  };

  const open = () => {
    load++;
    gate.close();
    stopRetrying();
    // Failures arrive as events.
    page.loadURL(HOME).catch(() => undefined);
  };

  const fail = () => {
    events.offline();
    clearTimeout(retry);
    retry = setTimeout(open, Math.min(60_000, 2000 * 2 ** attempt++));
  };

  const watch = async (mine: number) => {
    const { origin, protocol } = new URL(page.getURL());
    // Chromium's own error page.
    if (protocol !== 'https:') return;
    if (origin !== ORIGIN) {
      // YouTube sends people without an account to a consent page.
      events.signedOut();
      return;
    }
    // Nobody sees this page, so it is not drawn. That halves what it costs.
    await page.insertCSS('ytmusic-app { display: none !important }');
    await page.executeJavaScript(`(${install.toString()})()`);
    for (let i = 0; i < 300; i++) {
      const state = await call('ready');
      if (mine !== load) return;
      if (state.ready) {
        stopRetrying();
        if (!state.signedIn) {
          events.signedOut();
          return;
        }
        attempt = 0;
        // First whose account it is, and only then what waits for it.
        events.signedIn(
          state.account
            ? createHash('sha256').update(state.account).digest('hex')
            : null,
        );
        gate.open();
        return;
      }
      await new Promise((done) => setTimeout(done, 50));
      if (mine !== load) return;
    }
    fail();
  };

  page.on('dom-ready', () => {
    const mine = ++load;
    void watch(mine).catch(() => mine === load && fail());
  });
  page.on('did-fail-load', (_, code, __, ___, main) => {
    // -3 means that a newer page replaced this one.
    if (main && code !== -3) fail();
  });
  page.on('render-process-gone', () => {
    // One that crashes before it is ready waits longer every time.
    if (gate.isOpen()) open();
    else fail();
    events.lost();
  });

  const hear = (event: Electron.IpcMainEvent, message: PageMessage) => {
    // Only YouTube Music's own page, and not one that it sent us to.
    if (event.sender !== page || event.senderFrame?.origin !== ORIGIN) return;
    if (message.type === 'reading') {
      const { reading } = message;
      if (typeof reading?.id !== 'string') return;
      events.report({
        id: reading.id,
        playing: reading.playing === true,
        position: amount(reading.position),
        duration: amount(reading.duration),
      });
    } else if (message.type === 'ended') events.ended();
    else if (message.type === 'media') {
      events.media(String(message.action), amount(message.time));
    }
  };
  ipcMain.on('youtube', hear);

  /** Asks YouTube, and notices when the sign-in has run out. */
  const ask = async <T>(
    path:
      | '/browse'
      | '/next'
      | '/search'
      | '/music/get_search_suggestions'
      | '/like/like'
      | '/like/removelike'
      | '/subscription/subscribe'
      | '/subscription/unsubscribe'
      | '/browse/edit_playlist'
      | '/playlist/create'
      | '/playlist/delete',
    body: object,
    read: (reply: unknown) => T,
  ): Promise<T> => {
    if (
      options.rehearse &&
      /^\/(like|subscription|playlist|browse)\//.test(path)
    ) {
      throw new Error('Nothing is changed while rehearsing');
    }
    await gate.ready();
    try {
      return read(await call('request', path, body));
    } catch (error) {
      if (error instanceof SignInNeeded) events.signedOut();
      throw error;
    }
  };

  const catalogue: Catalogue = {
    library: async (part) => {
      const all: Card[] = [];
      const asked = new Set<string>();
      let body: object = { browseId: LIBRARY[part] };
      for (;;) {
        const { cards, more } = await ask('/browse', body, (reply) =>
          parseLibrary(part, reply),
        );
        all.push(...cards);
        // The same part twice would go round for ever.
        if (!more || asked.has(more)) return all;
        asked.add(more);
        body = { continuation: more };
      }
    },
    save: async ({ kind, id, playlistId = id }, on) => {
      if (kind === 'artist') {
        const path = on ? 'subscribe' : 'unsubscribe';
        const body = { channelIds: [id] };
        await ask(`/subscription/${path}`, body, parseDone);
      } else {
        const path = on ? '/like/like' : '/like/removelike';
        await ask(path, { target: { playlistId } }, parseDone);
      }
    },
    playlist: (id) =>
      readPlace(id).kind === 'album'
        ? ask('/browse', { browseId: id }, (reply) => parseAlbum(id, reply))
        : ask('/browse', { browseId: `VL${id}` }, (reply) =>
            parsePlaylist(id, reply),
          ),
    newPlaylist: ({ title, description, visibility }, videoIds) =>
      ask(
        '/playlist/create',
        {
          title,
          description,
          privacyStatus: visibility.toUpperCase(),
          videoIds,
        },
        parseCreated,
      ),
    editPlaylist: (playlistId, { title, description, visibility }) => {
      const actions = [
        { action: 'ACTION_SET_PLAYLIST_NAME', playlistName: title },
        {
          action: 'ACTION_SET_PLAYLIST_DESCRIPTION',
          playlistDescription: description,
        },
        {
          action: 'ACTION_SET_PLAYLIST_PRIVACY',
          playlistPrivacy: visibility.toUpperCase(),
        },
      ];
      return ask(
        '/browse/edit_playlist',
        { playlistId, actions },
        parseChanged,
      );
    },
    setCover: async (playlistId, jpeg) => {
      if (options.rehearse) {
        throw new Error('Nothing is changed while rehearsing');
      }
      await gate.ready();
      const action = {
        action: 'ACTION_SET_CUSTOM_THUMBNAIL',
        addedCustomThumbnail: {
          imageKey: {
            type: 'PLAYLIST_IMAGE_TYPE_CUSTOM_THUMBNAIL',
            name: 'studio_square_thumbnail',
          },
          playlistScottyEncryptedBlobId: await call('upload', jpeg),
        },
      };
      return ask(
        '/browse/edit_playlist',
        { playlistId, actions: [action] },
        parseChanged,
      );
    },
    deletePlaylist: (playlistId) =>
      ask('/playlist/delete', { playlistId }, parseDone),
    addTo: async (playlistId, addedVideoId, before) => {
      const edit = <T>(action: object, read: (reply: unknown) => T) =>
        ask('/browse/edit_playlist', { playlistId, actions: [action] }, read);
      const key = await edit(
        { action: 'ACTION_ADD_VIDEO', addedVideoId },
        parseAdded,
      );
      if (key && before) {
        // YouTube only adds at the end. In the wrong place is still in there.
        const move = {
          action: 'ACTION_MOVE_VIDEO_BEFORE',
          setVideoId: key,
          movedSetVideoIdSuccessor: before,
        };
        await edit(move, parseEdited).catch(() => undefined);
      }
      return key;
    },
    removeFrom: async (playlistId, { id, key }) => {
      const action = {
        action: 'ACTION_REMOVE_VIDEO',
        setVideoId: key,
        removedVideoId: id,
      };
      await ask(
        '/browse/edit_playlist',
        { playlistId, actions: [action] },
        parseEdited,
      );
    },
    more: (token) => ask('/browse', { continuation: token }, parseMore),
    like: async (songId, liked) => {
      const path = liked ? '/like/like' : '/like/removelike';
      await ask(path, { target: { videoId: songId } }, parseDone);
    },
    lyrics: async (songId) => {
      const place = await ask('/next', { videoId: songId }, parseLyricsPlace);
      return place ? ask('/browse', { browseId: place }, parseLyrics) : null;
    },
    artist: (id) => ask('/browse', { browseId: id }, parseArtist),
    grid: (id, params) =>
      ask('/browse', { browseId: id, ...(params && { params }) }, parseGrid),
    home: (more) =>
      ask(
        '/browse',
        more ? { continuation: more } : { browseId: 'FEmusic_home' },
        parseHome,
      ),
    explore: async () => {
      const read = (browseId: string) =>
        ask('/browse', { browseId }, (reply) => reply);
      const [first, ...rest] = await Promise.all([
        read('FEmusic_explore'),
        ...[
          'FEmusic_new_releases',
          'FEmusic_charts',
          'FEmusic_moods_and_genres',
        ].map((id) => read(id).catch(() => undefined)),
      ]);
      return parseExplore(first, ...rest);
    },
    mood: (params, hue) =>
      ask(
        '/browse',
        { browseId: 'FEmusic_moods_and_genres_category', params },
        (reply) => parseMood(reply, hue),
      ),
    search: async (query, only) => {
      const find = (filter: Only) =>
        ask(
          '/search',
          { query, ...(FILTERS[filter] && { params: FILTERS[filter] }) },
          (reply) => reply,
        );
      const [reply, songs] = await Promise.all([
        find(only),
        only === 'all' ? find('songs').catch(() => null) : undefined,
      ]);
      return parseSearch(only, reply, songs);
    },
    suggest: (input) =>
      ask('/music/get_search_suggestions', { input }, parseSuggestions),
    radio: (videoId) =>
      ask(
        '/next',
        { videoId, playlistId: `RDAMVM${videoId}`, isAudioOnly: true },
        (reply) => parseRadio(videoId, reply),
      ),
    playlistRadio: (id) =>
      ask(
        '/next',
        { playlistId: `RDAMPL${id}`, params: 'wAEB', isAudioOnly: true },
        (reply) => parseRadio(null, reply),
      ),
  };

  let signInWindow: BrowserWindow | null = null;
  const signIn = (parent: BrowserWindow | null) => {
    if (signInWindow) {
      signInWindow.focus();
      return;
    }
    signInWindow = new BrowserWindow({
      width: 480,
      height: 680,
      title: 'Sign in',
      ...(parent && { parent }),
      webPreferences: { session, preload: options.signInPreload },
    });
    signInWindow.setMenuBarVisibility(false);
    signInWindow.webContents.setUserAgent(honest);
    // Help and terms open in the browser.
    signInWindow.webContents.setWindowOpenHandler(({ url }) => {
      if (url.startsWith('https://')) void shell.openExternal(url);
      return { action: 'deny' };
    });
    signInWindow.webContents.on('did-navigate', (_, address) => {
      if (new URL(address).origin !== ORIGIN) return;
      signInWindow?.close();
      events.starting();
      open();
    });
    signInWindow.on('closed', () => {
      signInWindow = null;
    });
    signInWindow.loadURL(SIGN_IN).catch(() => undefined);
  };

  return {
    catalogue,
    player: createPlayer({
      call,
      ready: gate.ready,
      reload: open,
    }),
    open,
    signIn,
    /** Forgets what still waits, before another account answers. */
    drop: gate.drop,
    signOut: async () => {
      gate.drop();
      load++;
      signInWindow?.close();
      await session.clearStorageData();
      open();
    },
    /** For the sleep and network events that Electron reports. */
    wake: () => {
      // The network can take a moment to come back, so the waits start short.
      attempt = 0;
      if (retry) open();
    },
    close: () => {
      clearTimeout(retry);
      ipcMain.off('youtube', hear);
      signInWindow?.destroy();
      window.destroy();
    },
  };
};
