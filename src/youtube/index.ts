import { createHash } from 'node:crypto';

import { BrowserWindow, session as sessions, shell } from 'electron';

import { type Only, readPlace } from '@/engine/places';

import { createGate } from './gate';
import {
  parseAccount,
  type ParsedAccount,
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
  parseNewEpisodes,
  parsePodcastDiscover,
  parseShow,
  parsePlaylist,
  parseRadio,
  parseSearch,
  parseSuggestions,
  SignInNeeded,
} from './parse';
import { createTransport, ORIGIN } from './transport';

import type { Card, Catalogue, LibraryPart } from '@/engine/types';

const HOME = `${ORIGIN}/`;
const SIGN_IN = `https://accounts.google.com/ServiceLogin?service=youtube&continue=${encodeURIComponent(HOME)}`;
const DEFAULT_PARTITION = 'persist:youtube';

/** YouTube's own codes for a search of one kind. */
const FILTERS: Record<Only, string | undefined> = {
  all: undefined,
  songs: 'EgWKAQIIAWoMEA4QChADEAQQCRAF',
  artists: 'EgWKAQIgAWoMEA4QChADEAQQCRAF',
  albums: 'EgWKAQIYAWoMEA4QChADEAQQCRAF',
  playlists: 'EgeKAQQoAEABagwQDhAKEAMQBBAJEAU%3D',
  videos: 'EgWKAQIQAWoMEA4QChADEAQQCRAF',
  podcasts: 'EgWKAQJQAWoMEA4QChADEAQQCRAF',
  episodes: 'EgWKAQJIAWoMEA4QChADEAQQCRAF',
};

const LIBRARY: Record<LibraryPart, string> = {
  albums: 'FEmusic_liked_albums',
  artists: 'FEmusic_library_corpus_artists',
  playlists: 'FEmusic_liked_playlists',
};

type Events = {
  /** `account` is a one-way code that changes with the account, or `null`
   *  when YouTube does not say whose it is. */
  signedIn: (account: string | null, partition: string) => void;
  /** Name, handle and photo fetched after sign-in. */
  profile?: (
    account: string | null,
    profile: ParsedAccount,
    partition: string,
  ) => void;
  signedOut: (partition: string) => void;
  starting: () => void;
  offline: (partition: string) => void;
};

type Options = {
  /** Protects a real account in tests: silent, and nothing is recorded. */
  rehearse: boolean;
  /** Initial Electron session partition. Defaults to `persist:youtube`. */
  partition?: string;
};

/**
 * YouTube Music, asked directly: no page is kept open. Sign-in still uses a
 * window of its own. Nothing outside this folder knows how it works.
 */
export const createYouTube = (events: Events, options: Options) => {
  const prepared = new WeakSet<Electron.Session>();
  const honestAgents = new WeakMap<Electron.Session, string>();

  const prepareSession = (partition: string) => {
    const part = sessions.fromPartition(partition);
    if (!prepared.has(part)) {
      prepared.add(part);
      // The page expects a browser. Sign-in uses Electron's own name instead,
      // because Google refuses a browser that is not what it says it is.
      const honest = part.getUserAgent();
      honestAgents.set(part, honest);
      const browser = honest.replace(/ (?:Electron|cadence)\/\S+/gi, '');
      part.setUserAgent(browser);
      part.setPermissionRequestHandler((_, __, answer) => answer(false));
      if (options.rehearse) {
        const urls = [
          '*://accounts.google.com/RotateCookies*',
          '*://accounts.youtube.com/RotateCookies*',
          '*://*.youtube.com/api/stats/*',
        ];
        part.webRequest.onBeforeRequest({ urls }, (_, answer) =>
          answer({ cancel: true }),
        );
      }
    }
    return {
      session: part,
      honest: honestAgents.get(part) ?? part.getUserAgent(),
    };
  };

  let currentPartition = options.partition ?? DEFAULT_PARTITION;
  let transport = createTransport(prepareSession(currentPartition).session);

  // Whoever needs YouTube waits here, across retries, until it can answer.
  const gate = createGate();
  let attempt = 0;
  let retry: ReturnType<typeof setTimeout> | undefined;
  /** Counts openings, so that the one before cannot answer for this one. */
  let load = 0;

  const stopRetrying = () => {
    clearTimeout(retry);
    retry = undefined;
  };

  const stop = () => {
    load++;
    gate.drop();
    stopRetrying();
    attempt = 0;
  };

  const mount = (partition: string) => {
    stop();
    currentPartition = partition;
    transport = createTransport(prepareSession(partition).session);
  };

  const open = () => {
    const mine = ++load;
    const partition = currentPartition;
    gate.close();
    stopRetrying();
    void watch(mine, partition).catch(() => mine === load && fail(partition));
  };

  const fail = (partition: string) => {
    events.offline(partition);
    clearTimeout(retry);
    retry = setTimeout(open, Math.min(60_000, 2000 * 2 ** attempt++));
  };

  const watch = async (mine: number, partition: string) => {
    const state = await transport.load();
    if (mine !== load) return;
    stopRetrying();
    // YouTube sends people without an account to a consent page.
    if (!state?.signedIn) {
      events.signedOut(partition);
      return;
    }
    attempt = 0;
    const hash = state.account
      ? createHash('sha256').update(state.account).digest('hex')
      : null;
    // Hand identity to the controller first; it drops any stale waiters
    // and calls `ready()` once the engine is attached to this account.
    events.signedIn(hash, partition);
    if (events.profile) {
      void transport
        .request('/account/account_menu', {})
        .then((reply) => {
          if (mine === load) {
            events.profile?.(hash, parseAccount(reply), partition);
          }
        })
        .catch(() => undefined);
    }
  };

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
    // The account can change before the answer comes.
    const partition = currentPartition;
    try {
      return read(await transport.request(path, body));
    } catch (error) {
      if (error instanceof SignInNeeded) events.signedOut(partition);
      throw error;
    }
  };

  const library = async (part: LibraryPart | 'podcasts') => {
    const all: Card[] = [];
    const asked = new Set<string>();
    let body: object = {
      browseId:
        part === 'podcasts'
          ? 'FEmusic_library_non_music_audio_list'
          : LIBRARY[part],
    };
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
  };
  const catalogue: Catalogue = {
    library,
    podcasts: async () => {
      // Your own shows must load. The rest is left out if it fails.
      const extra = <T>(browseId: string, parse: (reply: unknown) => T[]) =>
        ask('/browse', { browseId }, parse).catch((error: unknown) => {
          if (error instanceof SignInNeeded) throw error;
          return [];
        });
      const [shows, songs, discover] = await Promise.all([
        library('podcasts'),
        extra('VLRDPN', parseNewEpisodes),
        extra('FEmusic_non_music_audio', parsePodcastDiscover),
      ]);
      return { kind: 'podcasts', shows, songs, discover };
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
      id.startsWith('MPSP')
        ? ask('/browse', { browseId: id }, (reply) => parseShow(id, reply))
        : readPlace(id).kind === 'album'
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
          playlistScottyEncryptedBlobId: await transport.upload(jpeg),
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
    more: (token, title) =>
      ask('/browse', { continuation: token }, (reply) =>
        parseMore(reply, title),
      ),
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
      if (only === 'podcasts') {
        const [shows, episodes] = await Promise.all([
          find('podcasts'),
          find('episodes'),
        ]);
        const result = parseSearch('podcasts', shows);
        result.cards.episodes = parseSearch(
          'episodes',
          episodes,
        ).cards.episodes;
        return result;
      }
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
  let signInGeneration = 0;

  const closeSignIn = () => {
    signInGeneration++;
    const current = signInWindow;
    signInWindow = null;
    if (current && !current.isDestroyed()) current.destroy();
  };

  const openSignInWindow = (
    parent: BrowserWindow | null,
    partition: string,
    onDone: () => void,
    onCancel?: () => void,
  ) => {
    if (signInWindow) {
      signInWindow.focus();
      return;
    }
    const mine = ++signInGeneration;
    const { session, honest } = prepareSession(partition);
    let completed = false;
    signInWindow = new BrowserWindow({
      width: 480,
      height: 680,
      title: 'Sign in',
      ...(parent && { parent }),
      webPreferences: { session },
    });
    signInWindow.setMenuBarVisibility(false);
    signInWindow.webContents.setUserAgent(honest);
    // Help and terms open in the browser.
    signInWindow.webContents.setWindowOpenHandler(({ url }) => {
      if (url.startsWith('https://')) void shell.openExternal(url);
      return { action: 'deny' };
    });
    signInWindow.webContents.on('did-navigate', (_, address) => {
      if (mine !== signInGeneration) return;
      if (URL.parse(address)?.origin !== ORIGIN) return;
      completed = true;
      signInWindow?.close();
      onDone();
    });
    signInWindow.on('closed', () => {
      if (mine === signInGeneration) signInWindow = null;
      if (!completed) onCancel?.();
    });
    signInWindow.loadURL(SIGN_IN).catch(() => undefined);
  };

  const signIn = (parent: BrowserWindow | null) =>
    openSignInWindow(parent, currentPartition, () => {
      events.starting();
      open();
    });

  const signInNew = (
    parent: BrowserWindow | null,
    partition: string,
    onDone: () => void,
    onCancel: () => void,
  ) => openSignInWindow(parent, partition, onDone, onCancel);

  const clearPartition = async (partition: string) => {
    const part = sessions.fromPartition(partition);
    await part.clearData().catch(() => part.clearStorageData());
    await part.clearCache().catch(() => undefined);
  };

  return {
    catalogue,
    /** The sign-in that is in use now. */
    transport: () => transport,
    open,
    stop,
    switchPartition: (partition: string) => {
      mount(partition);
      open();
    },
    signIn,
    signInNew,
    closeSignIn,
    clearPartition,
    /** Forgets what still waits, before another account answers. */
    drop: gate.drop,
    /** Lets queued requests through once the active account is verified. */
    ready: gate.open,
    signOut: async () => {
      gate.drop();
      load++;
      signInWindow?.close();
      await clearPartition(currentPartition);
      open();
    },
    /** For the sleep and network events that Electron reports. */
    wake: () => {
      // The network can take a moment to come back, so the waits start short.
      attempt = 0;
      if (retry) open();
    },
    close: () => {
      stop();
      closeSignIn();
    },
  };
};
