import { Engine } from '@/engine/engine';
import { parseLrc } from '@/engine/lyrics';

import {
  albumId,
  artistId,
  createCatalogue,
  episode,
  podcastShow,
} from './catalogue';
import { covers } from './covers';

import type { Bridge } from '../client';
import type {
  Account,
  AccountsState,
  Card,
  EngineEvent,
  Playlist,
  Row,
  Store,
  Update,
} from '@/engine/types';
import type { ShellEvent } from '@/shell/commands';

type Method = (...values: unknown[]) => unknown;

/**
 * The real engine with a pretend player and an invented library. It lets the
 * interface run in any browser, in any state, with nobody's account.
 */

const art = Object.values(covers);
const tracks: [string, string, string, number, number][] = [
  ['Slow Tide', 'Maren Vale', 'Harbour Lights', 214, 4],
  ['Paper Lanterns', 'Oda Finch', 'Evening, Mostly', 187, 0],
  ['Glasshouse', 'The Allotments', 'Things That Grow', 243, 1],
  ['Interference', 'Null Hypothesis', 'Interference', 301, 2],
  ['Red Circle Line', 'Kasper & June', 'Red Circle Line', 176, 3],
  ['Violet Hour', 'Ines Okoro', 'After Closing', 228, 5],
  ['Low Water', 'Maren Vale', 'Harbour Lights', 199, 4],
  [
    'A Very Long Goodbye to a City That Never Really Knew Your Name (Extended Mix)',
    'The Midnight Correspondence Society, Oda Finch, Ines Okoro',
    'Letters We Never Sent and Other Unfinished Things',
    512,
    0,
  ],
  ['ö', 'X', 'ö', 61, 2],
  ['夜の電車', '青い窓', '夜の電車', 254, 5],
];

const row = (i: number): Row => {
  const [title, artists, album, duration, cover] = tracks[i % tracks.length];
  return {
    id: `song-${i % 40}`,
    key: `row-${i}`,
    title,
    artists: artists.split(', '),
    artistIds: artists.split(', ').map(artistId),
    album,
    albumId: albumId(album),
    duration,
    art: art[cover],
    explicit: i % 7 === 3,
    liked: i % 5 === 1,
    playable: i % 17 !== 12,
  };
};

const ABOUT = { private: 'Private', unlisted: 'Unlisted', public: 'Public' };

const playlist = (
  id: string,
  title: string,
  count: number,
  extra: Partial<Playlist> = {},
): Playlist => ({
  id,
  title,
  owner: 'You',
  about: 'Private, 2026',
  ...(id !== 'LM' && { visibility: 'private' }),
  size: `${count.toLocaleString('en-GB')} ${count === 1 ? 'song' : 'songs'}`,
  rows: Array.from({ length: count }, (_, i) => row(i)),
  partial: false,
  ...extra,
});

const lists: Playlist[] = [
  playlist('LM', 'Liked Music', 1200, { about: 'Auto playlist' }),
  playlist('evening', 'Evening, windows open', 24, {
    art: covers.dusk,
    description:
      'For the hour when the light goes orange and nobody has turned a lamp on yet.',
  }),
  playlist('work', 'Deep work', 60, { art: covers.static }),
  playlist('green', 'Things that grow', 12, { art: covers.garden }),
  playlist('plain', 'No cover of its own', 18),
  playlist('one', 'One song', 1, { art: covers.violet }),
  playlist('none', 'Nothing in here yet', 0),
  playlist(
    'long',
    'A playlist with a name that goes on for much longer than anybody would reasonably expect it to',
    30,
    { art: covers.signal },
  ),
  playlist('broken', 'One that fails to load', 5),
];

const words = parseLrc(`
[00:14.00]The harbour lights are coming on
[00:18.20]One window at a time
[00:22.60]You said the sea keeps everything
[00:26.90]I left it one of mine
[00:33.00]Slow tide, slow tide
[00:37.40]Bring me back around
[00:41.80]Slow tide, slow tide
[00:46.00]I was never one for solid ground
[00:51.00]
[01:12.00]The ferry sounds its only note
[01:16.40]The gulls all disagree
[01:20.80]I practise being somebody
[01:25.00]Who doesn't watch the quay
[01:31.00]Slow tide, slow tide
[01:35.40]Bring me back around
[01:39.80]Slow tide, slow tide
[01:44.00]I was never one for solid ground
[01:49.00]
[02:24.00]And if the morning finds me here
[02:28.60]With salt along my sleeves
[02:33.00]Then tell the town I'm taking time
[02:37.20]The way the water leaves
[02:44.00]Slow tide
[02:49.00]Slow tide
[02:55.00]
`);

const secondLists: Playlist[] = [
  playlist('LM', 'Liked Music', 42, { about: 'Auto playlist' }),
  playlist('coffee', 'Morning coffee', 16, {
    art: covers.garden,
    description: 'Quiet records before nine o’clock.',
  }),
  playlist('studio', 'Studio demos', 9, { art: covers.violet }),
];

const EXTRA_ACCOUNTS: { name: string; handle: string }[] = [
  { name: 'Ines Okoro', handle: '@inesokoro' },
  { name: 'Kasper Lind', handle: '@kasperlind' },
];

const SHARED_DEMO_KEYS = new Set(['settings', 'volume']);

export const createDemo = (state: string | null): Bridge => {
  let hear: (event: EngineEvent | ShellEvent) => void = () => undefined;
  let update: Update | null =
    state === 'update'
      ? {
          version: '1.3.0',
          url: 'https://github.com/KJdotIO/cadence/releases/tag/v1.3.0',
          dismissed: false,
          install: { step: 'ready' },
        }
      : state === 'update-manual'
        ? {
            version: '1.3.0',
            url: 'https://github.com/KJdotIO/cadence/releases/tag/v1.3.0',
            dismissed: false,
            install: { step: 'manual', why: null },
          }
        : null;

  const shared = new Map<string, { value: unknown; at: number }>();
  const accountStores = new Map<
    string,
    Map<string, { value: unknown; at: number }>
  >();
  const accountLists = new Map<string, Playlist[]>();

  const mapFor = (id: string) => {
    let map = accountStores.get(id);
    if (!map) {
      map = new Map();
      accountStores.set(id, map);
    }
    return map;
  };

  const storeFor = (id: string): Store => ({
    read: <T>(key: string) =>
      ((SHARED_DEMO_KEYS.has(key) ? shared : mapFor(id)).get(key) as
        | { value: T; at: number }
        | undefined) ?? null,
    write: (key, value) =>
      void (SHARED_DEMO_KEYS.has(key) ? shared : mapFor(id)).set(key, {
        value,
        at: Date.now(),
      }),
    clear: () => mapFor(id).clear(),
  });

  const initialAccounts: Account[] =
    state === 'signed-out'
      ? []
      : [
          { id: 'default', name: 'Maren Vale', handle: '@marenvale' },
          { id: 'second', name: 'Oda Finch', handle: '@odafinch' },
        ];
  let accounts: AccountsState = { active: 'default', list: initialAccounts };
  let extraIndex = 0;

  accountLists.set(
    'default',
    lists.map((one) => ({ ...one, rows: [...one.rows] })),
  );
  accountLists.set(
    'second',
    secondLists.map((one) => ({ ...one, rows: [...one.rows] })),
  );

  const currentLists = (): Playlist[] => {
    let mine = accountLists.get(accounts.active);
    if (!mine) {
      mine = [
        playlist('LM', 'Liked Music', 12, { about: 'Auto playlist' }),
        playlist(`mix-${accounts.active}`, 'Saved for later', 8, {
          art: covers.signal,
        }),
      ];
      accountLists.set(accounts.active, mine);
    }
    return mine;
  };

  if (state !== 'empty' && state !== 'expired') {
    const played: Card[] = [
      {
        kind: 'playlist',
        id: 'evening',
        title: 'Evening, windows open',
        about: 'You',
        art: covers.dusk,
      },
      {
        kind: 'album',
        id: albumId('Harbour Lights'),
        title: 'Harbour Lights',
        about: 'Maren Vale',
        art: art[4],
      },
      {
        kind: 'song',
        id: 'song-2',
        title: 'Glasshouse',
        about: 'The Allotments',
        art: art[1],
        song: row(2),
      },
      { kind: 'playlist', id: 'LM', title: 'Liked Music' },
      {
        kind: 'playlist',
        id: 'long',
        title: lists[7].title,
        about: 'You',
        art: covers.signal,
      },
      {
        kind: 'album',
        id: albumId('After Closing'),
        title: 'After Closing',
        about: 'Ines Okoro',
        art: art[5],
      },
      {
        kind: 'playlist',
        id: 'work',
        title: 'Deep work',
        about: 'You',
        art: covers.static,
      },
      {
        kind: 'song',
        id: 'song-9',
        title: '夜の電車',
        about: '青い窓',
        art: art[5],
        song: row(9),
      },
    ];
    mapFor('default').set('played', { value: played, at: Date.now() });
    mapFor('second').set('played', {
      value: [
        {
          kind: 'playlist',
          id: 'coffee',
          title: 'Morning coffee',
          about: 'You',
          art: covers.garden,
        },
      ],
      at: Date.now(),
    });
    mapFor('second').set('searches', {
      value: [{ words: 'Studio demos', art: covers.violet }],
      at: Date.now(),
    });
  }

  if (state === 'blocked')
    storeFor('default').write('blocked', [
      ...[
        'Oda Finch',
        'Maren Vale',
        'Sea Glass',
        'North Parade',
        'Pearl Fields',
        'October House',
        'Juno Hill',
        'The Cairns',
        'Blue Hours',
        'Ben Noble',
        'Lydia West',
        'Night Swim',
        'South Pier',
      ].map((name) => ({ id: artistId(name), name })),
    ]);

  if (state === 'timing')
    storeFor('default').write('settings', { lyricsDelay: -300 });
  if (state === 'podcast')
    storeFor('default').write('episodes', [{ song: episode, position: 125 }]);

  let song = { speed: 1, id: '', from: 0, at: 0, playing: false, length: 200 };
  let next: string | null = null;
  const length = (id: string) =>
    id.startsWith('episode-')
      ? episode.duration
      : tracks[Number(id.split('-')[1]) % tracks.length][3];
  const now = () =>
    song.from +
    (song.playing ? ((Date.now() - song.at) * song.speed) / 1000 : 0);
  const set = (change: Partial<typeof song>) => {
    song = { ...song, from: now(), at: Date.now(), ...change };
  };
  const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
  let stall = state === 'stalled';
  let refuseRetry = false;
  const start = async (id: string, from = 0) => {
    set({ playing: false });
    await wait(state === 'slow' ? 4000 : 220);
    if (refuseRetry || state === 'refused') {
      refuseRetry = false;
      throw new Error('refused');
    }
    set({ id, from, speed: 1, playing: true, length: length(id) });
    next = null;
  };

  const {
    album,
    saved: library,
    ...pages
  } = createCatalogue(
    Array.from({ length: 24 }, (_, i) => row(i)),
    wait,
  );
  const engine = new Engine({
    player: {
      play: start,
      skip: (id) => start(id),
      prepare: async (id) => void (next = id),
      resume: () => set({ playing: true }),
      pause: () => set({ playing: false }),
      seek: (from) => set({ from }),
      speed: (speed) => set({ speed }),
      volume: () => undefined,
      loop: () => undefined,
    },
    catalogue: {
      library: async (part) => {
        await wait(state === 'loading' ? 1e9 : 60);
        if (state === 'error') throw new Error('no');
        if (state === 'partly' && part === 'artists') throw new Error('no');
        if (state === 'expired') return [];
        if (part !== 'playlists') {
          if (state === 'empty') return [];
          const all = library[part];
          if (state !== 'many') return all;
          return Array.from({ length: 2000 }, (_, i) => ({
            ...all[i % all.length],
            id: `${all[i % all.length].id}~${i}`,
            title: `${i + 1} ${all[i % all.length].title}`,
          }));
        }
        return currentLists().map(({ id, title, art, rows }): Card => ({
          kind: 'playlist',
          id,
          title,
          about:
            id === 'LM'
              ? 'Auto playlist'
              : `You · ${rows.length} ${rows.length === 1 ? 'song' : 'songs'}`,
          own: id !== 'LM',
          ...(art && { art }),
        }));
      },
      save: async () => {
        await wait(200);
        if (state === 'refused') throw new Error('no');
      },
      newPlaylist: async ({ title, description, visibility }, songIds) => {
        await wait(300);
        if (state === 'refused') throw new Error('no');
        const id = `made-${Date.now()}`;
        const about = `${ABOUT[visibility]}, 2026`;
        const made = playlist(id, title, 0, { description, visibility, about });
        const all = Array.from({ length: 1200 }, (_, i) => row(i));
        made.rows = all.filter((one) => songIds.includes(one.id));
        currentLists().splice(1, 0, made);
        return id;
      },
      editPlaylist: async (id, words) => {
        await wait(300);
        if (state === 'refused') throw new Error('no');
        const about = `${ABOUT[words.visibility]}, 2026`;
        const list = currentLists().find((one) => one.id === id)!;
        return Object.assign(list, words, { about });
      },
      setCover: async (id, jpeg) => {
        await wait(900);
        if (state === 'refused') throw new Error('no');
        const list = currentLists().find((one) => one.id === id)!;
        return Object.assign(list, { art: `data:image/jpeg;base64,${jpeg}` });
      },
      deletePlaylist: async (id) => {
        await wait(200);
        if (state === 'refused') throw new Error('no');
        const activeLists = currentLists();
        const at = activeLists.findIndex((one) => one.id === id);
        activeLists.splice(at, 1);
      },
      addTo: async (id, songId) => {
        await wait(200);
        if (state === 'refused') throw new Error('no');
        const list = currentLists().find((one) => one.id === id);
        if (list?.rows.some((one) => one.id === songId)) return null;
        return `added-${Date.now()}`;
      },
      removeFrom: async () => {
        await wait(200);
        if (state === 'refused') throw new Error('no');
      },
      playlist: async (id) => {
        await wait(state === 'loading' ? 1e9 : 120);
        if (id.startsWith('MPSP')) return { playlist: podcastShow(id) };
        if (id.startsWith('MPRE')) {
          await wait(200);
          return { playlist: album(id) };
        }
        const found = currentLists().find((list) => list.id === id);
        if (!found || id === 'broken') throw new Error('no');
        return { playlist: found };
      },
      more: async () => ({ rows: [] }),
      like: () => wait(200).then(() => undefined),
      lyrics: async () => null,
      ...pages,
      home: async (more) => {
        await wait(state === 'loading' ? 1e9 : 60);
        if (state === 'error') throw new Error('no');
        return pages.home(more);
      },
    },
    transcript: async () => {
      await wait(300);
      return words.map((line) => ({ ...line }));
    },
    timedLyrics: {
      find: async ({ title }) => {
        await wait(300);
        if (state === 'no-lyrics') return null;
        if (title === 'Glasshouse') throw new Error('no');
        if (title === 'Interference') return null;
        return {
          synced: title !== 'Violet Hour',
          lines:
            state === 'held'
              ? [
                  {
                    ...words[0],
                    end: 18,
                    words: [
                      { text: 'The ', time: 14, end: 14.3 },
                      { text: 'harbour ', time: 14.3, end: 14.8 },
                      { text: 'lights ', time: 14.8, end: 15.2 },
                      { text: 'are ', time: 15.2, end: 15.4 },
                      { text: 'coming ', time: 15.4, end: 15.9 },
                      { text: 'on', time: 15.9, end: 18 },
                    ],
                  },
                  {
                    ...words[1],
                    end: 22.3,
                    words: [
                      { text: 'One ', time: 18.2, end: 20.4 },
                      { text: 'window ', time: 20.4, end: 20.9 },
                      { text: 'at ', time: 20.9, end: 21.1 },
                      { text: 'a ', time: 21.1, end: 21.3 },
                      { text: 'time', time: 21.3, end: 22.3 },
                    ],
                  },
                  ...words.slice(2),
                ]
              : words,
          source: 'nobody',
        };
      },
    },
    store: storeFor(accounts.active),
    emit: (event) => {
      if (event.type === 'settings') {
        // In the app, Electron does this for every window.
        const { look } = event.settings;
        document.documentElement.style.colorScheme =
          look === 'system' ? '' : look;
        if (!event.settings.checkUpdates && update) {
          update = null;
          hear({ type: 'update', update: null });
        }
      }
      hear(event);
    },
  });

  setInterval(() => {
    if (!song.id) return;
    if (song.playing && now() >= song.length) {
      if (next) {
        set({ id: next, from: 0, length: length(next) });
        next = null;
      } else {
        set({ playing: false, from: song.length });
        engine.ended();
        return;
      }
    }
    const stalled = stall && song.playing && now() > 1;
    if (stalled) {
      stall = false;
      refuseRetry = true;
    }
    engine.report({
      stalled,
      id: song.id,
      playing: song.playing,
      position: now(),
      duration: song.length,
    });
  }, 200);

  engine.setSession(
    state === 'signed-out' || state === 'expired'
      ? 'signed-out'
      : state === 'offline'
        ? 'offline'
        : 'ready',
  );

  const buildSnapshot = () => ({
    ...engine.snapshot(),
    place: mapFor(accounts.active).get('place')?.value as string | undefined,
    panel: mapFor(accounts.active).get('panel')?.value as
      | 'lyrics'
      | 'queue'
      | null
      | undefined,
    version: '1.2.3',
    update,
    accounts,
  });

  const switchTo = (id: string, save = true) => {
    set({ playing: false, id: '' });
    next = null;
    accounts = { ...accounts, active: id };
    engine.switchStore(storeFor(id), 'starting', save);
    hear({ type: 'switched', snapshot: buildSnapshot() });
    engine.setSession(state === 'offline' ? 'offline' : 'ready');
  };

  return {
    platform: 'darwin',
    listen: (listener) => {
      hear = listener;
      // There are no menus here, so tests speak for them.
      window.addEventListener('shell', (event) =>
        listener((event as CustomEvent<ShellEvent>).detail),
      );
    },
    send: async (name, args) => {
      const run = {
        snapshot: buildSnapshot,
        place: () =>
          void mapFor(accounts.active).set('place', {
            value: args[0],
            at: Date.now(),
          }),
        panel: () =>
          void mapFor(accounts.active).set('panel', {
            value: args[0],
            at: Date.now(),
          }),
        copy: () => undefined,
        project: () => undefined,
        openUpdate: () => undefined,
        addFolder: () => undefined,
        addFiles: () => undefined,
        removeFile: () => undefined,
        removeFolder: () => undefined,
        rescanFolders: () => undefined,
        playLocal: () => undefined,
        songDetails: () => ({
          title: 'Slow Tide',
          artists: ['Maren Vale'],
          album: '',
          albumArtist: '',
          genre: '',
          year: 0,
          track: 0,
        }),
        editDetails: () => undefined,
        revealSong: () => undefined,
        download: () => undefined,
        downloadList: () => undefined,
        stopDownloads: () => undefined,
        reconnect: () => undefined,
        removeDownloads: () => undefined,
        cancelDownloads: () => undefined,
        retryDownloads: () => undefined,
        forgetFailedDownloads: () => undefined,
        downloadedSongs: () => [],
        playDownloads: () => undefined,
        sleep: () => engine.setSleep(args[0] as number),
        openLink: () => ({ problem: 'Links open in the app.' }),
        playDownloaded: () => undefined,
        chooseDownloadFolder: () => undefined,
        showDownloads: () => undefined,
        exportSong: () => undefined,
        newMacPlaylist: () => undefined,
        editMacPlaylist: () => undefined,
        deleteMacPlaylist: () => undefined,
        addToMacPlaylist: () => undefined,
        removeFromMacPlaylist: () => undefined,
        installUpdate: () => {
          if (!update) return;
          update = { ...update, install: { step: 'ready' } };
          hear({ type: 'update', update });
        },
        restartToUpdate: () => undefined,
        dismissUpdate: () => {
          if (!update || update.dismissed) return;
          update = { ...update, dismissed: true };
          hear({ type: 'update', update });
        },
        switchAccount: () => {
          const id = args[0] as string;
          if (id === accounts.active) return;
          if (!accounts.list.some((account) => account.id === id)) return;
          switchTo(id);
        },
        addAccount: () => {
          const extra = EXTRA_ACCOUNTS[extraIndex++];
          const id = `added-${accounts.list.length + 1}`;
          const added: Account = extra
            ? { id, ...extra }
            : { id, name: `Account ${accounts.list.length + 1}` };
          accounts = { ...accounts, list: [...accounts.list, added] };
          switchTo(id);
        },
        removeAccount: () => {
          const id = args[0] as string;
          if (!accounts.list.some((account) => account.id === id)) return;
          const wasActive = accounts.active === id;
          accountStores.delete(id);
          accountLists.delete(id);
          const list = accounts.list.filter((account) => account.id !== id);
          if (!wasActive) {
            accounts = { ...accounts, list };
            hear({ type: 'accounts', accounts });
            return;
          }
          if (list.length === 0) {
            set({ playing: false, id: '' });
            next = null;
            accounts = { active: 'default', list: [] };
            engine.switchStore(storeFor('default'), 'signed-out', false);
            hear({ type: 'switched', snapshot: buildSnapshot() });
            if (state === 'cleanup-fail') {
              hear({
                type: 'notice',
                text: 'Couldn’t finish clearing sign-in data. Cadence will retry next time it opens.',
              });
            }
            return;
          }
          accounts = { active: list[0].id, list };
          switchTo(list[0].id, false);
        },
        signOut: () => {
          if (accounts.list.some((account) => account.id === accounts.active)) {
            accountStores.delete(accounts.active);
            const list = accounts.list.filter(
              (account) => account.id !== accounts.active,
            );
            if (list.length > 0) {
              accounts = { active: list[0].id, list };
              switchTo(list[0].id, false);
              return;
            }
          }
          accounts = { active: 'default', list: [] };
          engine.setSession('signed-out');
          engine.forget();
          hear({ type: 'accounts', accounts });
        },
        showWindow: () => undefined,
        signIn: () => {
          if (accounts.list.length === 0) {
            accounts = {
              active: 'default',
              list: [
                { id: 'default', name: 'Maren Vale', handle: '@marenvale' },
              ],
            };
            hear({ type: 'accounts', accounts });
          }
          engine.setSession('ready');
        },
        chapters: () =>
          Promise.resolve([
            { time: 0, title: 'Intro' },
            { time: 90, title: 'Life on the ferry' },
            { time: 240, title: 'What the crew sang' },
            { time: 400, title: 'Goodbyes' },
          ]),
        retryLyrics: () => {
          const { song: playing } = engine.snapshot().player;
          if (playing) void engine.loadLyrics(playing);
        },
      }[name];
      if (run) return run();
      for (const part of [engine, engine.pages, engine.search]) {
        const method = (part as unknown as Record<string, Method>)[name];
        if (method) return method.apply(part, args);
      }
      return undefined;
    },
  };
};
