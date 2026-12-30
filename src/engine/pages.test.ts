import { expect, test } from '@playwright/test';

import { readSide } from './sidebar';
import {
  albumCard,
  list,
  pass,
  playing,
  row,
  settle,
  setUp,
  song,
  useClock,
} from './test-kit';

import type { Engine } from './engine';
import type { Card, Catalogue, Home } from './types';

useClock();

const albums = (engine: Engine) =>
  engine.snapshot().library.albums.map(({ id }) => id);
const songs = (engine: Engine, id: string) =>
  engine.pages
    .openPlaylist(id)
    .playlist?.rows.map((one) => one.id)
    .join('');

test('shows saved playlists offline, and the new songs once it is back', async () => {
  const { store } = await playing();
  let online = false;
  const { engine } = setUp({
    store,
    catalogue: {
      playlist: async (id) => {
        if (!online) throw new Error('offline');
        return list(id, 'xabcd');
      },
    },
  });
  engine.setSession('offline');
  expect(songs(engine, 'p')).toBe('abcd');
  await engine.pages.refreshPlaylist('p');
  expect(songs(engine, 'p')).toBe('abcd');
  online = true;
  engine.setSession('ready');
  engine.pages.openPlaylist('p');
  await settle();
  expect(songs(engine, 'p')).toBe('xabcd');
});

// The library

test('one part of the library can fail without the others', async () => {
  let works = false;
  const { engine } = setUp({
    catalogue: {
      library: async (part) => {
        if (part === 'artists' && !works) throw new Error('no');
        return part === 'albums' ? [albumCard('1')] : [];
      },
    },
  });
  engine.setSession('ready');
  await engine.pages.loadLibrary();
  const status = () => engine.snapshot().library.status;
  expect(status()).toEqual({
    albums: 'ready',
    artists: 'error',
    playlists: 'ready',
  });
  works = true;
  await engine.pages.loadLibrary();
  expect(status().artists).toBe('ready');
  // Nothing saved is an answer too, and it stays when the next one fails.
  works = false;
  await engine.pages.loadLibrary();
  expect(status().artists).toBe('saved');
});

test('saves an album at once, and keeps it while YouTube catches up', async () => {
  const asked: string[] = [];
  const page = { id: 'MPRE2', title: 'New', partial: false, rows: [] };
  const { engine } = setUp({
    catalogue: {
      library: async (part) => (part === 'albums' ? [albumCard('MPRE1')] : []),
      playlist: async (id) => ({
        playlist: { ...page, id, saved: false, playlistId: 'OLAK-found' },
      }),
      save: async (card, on) => void asked.push(`${card.playlistId} ${on}`),
    },
  });
  engine.setSession('ready');
  await engine.pages.loadLibrary();
  await engine.pages.refreshPlaylist('MPRE2');
  // This card came from a page, and does not say what YouTube calls it.
  const work = engine.pages.save(
    { kind: 'album', id: 'MPRE2', title: 'New' },
    true,
  );
  expect(albums(engine)).toEqual(['MPRE2', 'MPRE1']);
  await work;
  expect(asked).toEqual(['OLAK-found true']);
  expect(engine.pages.openPlaylist('MPRE2').playlist?.saved).toBe(true);
  // The replies are still the old ones.
  await engine.pages.loadLibrary();
  await engine.pages.refreshPlaylist('MPRE2');
  expect(albums(engine)).toEqual(['MPRE2', 'MPRE1']);
  expect(engine.pages.openPlaylist('MPRE2').playlist?.saved).toBe(true);
  // After a while YouTube is right, for example because of a phone.
  pass(61);
  await engine.pages.loadLibrary();
  await engine.pages.refreshPlaylist('MPRE2');
  expect(albums(engine)).toEqual(['MPRE1']);
  expect(engine.pages.openPlaylist('MPRE2').playlist?.saved).toBe(false);
});

test('undo puts a removed album back where it was', async () => {
  const asked: string[] = [];
  const first = Promise.withResolvers<void>();
  const { engine, events } = setUp({
    catalogue: {
      library: async (part) =>
        part === 'albums' ? ['1', '2', '3'].map(albumCard) : [],
      save: async (card, on) => {
        if (!on) await first.promise;
        asked.push(`${card.id} ${on}`);
      },
    },
  });
  engine.setSession('ready');
  await engine.pages.loadLibrary();
  void engine.pages.save(albumCard('2'), false);
  expect(albums(engine)).toEqual(['1', '3']);
  expect(events.at(-1)).toMatchObject({ type: 'notice', undo: true });
  engine.undo();
  expect(albums(engine)).toEqual(['1', '2', '3']);
  // The slow request is still the first to be done.
  await settle();
  first.resolve();
  await settle();
  expect(asked).toEqual(['2 false', '2 true']);
  expect(albums(engine)).toEqual(['1', '2', '3']);
});

test('takes back what YouTube refuses to save or follow', async () => {
  const artist: Card = { kind: 'artist', id: 'UC1', title: 'Oda Finch' };
  const { engine, events } = setUp({
    catalogue: {
      library: async (part) =>
        part === 'albums' ? ['1', '2', '3'].map(albumCard) : [],
      artist: async () => ({
        kind: 'artist',
        title: 'Oda Finch',
        followed: false,
        songs: [],
        shelves: [],
      }),
      save: async () => {
        throw new Error('no');
      },
    },
  });
  engine.setSession('ready');
  await engine.pages.loadLibrary();
  await engine.pages.refreshDetail('UC1');
  const work = engine.pages.save(artist, true);
  expect(engine.pages.openDetail('UC1').detail).toMatchObject({
    followed: true,
  });
  await work;
  expect(engine.pages.openDetail('UC1').detail).toMatchObject({
    followed: false,
  });
  expect(engine.snapshot().library.artists).toEqual([]);
  await engine.pages.save(albumCard('2'), false);
  expect(albums(engine)).toEqual(['1', '2', '3']);
  expect(events.at(-1)).toMatchObject({ type: 'notice', undo: false });
});

test('goes back to what YouTube has when saving and removing both fail', async () => {
  const asked: boolean[] = [];
  const { engine } = setUp({
    catalogue: {
      save: async (_, on) => {
        asked.push(on);
        throw new Error('no');
      },
    },
  });
  engine.setSession('ready');
  await engine.pages.loadLibrary();
  const saving = engine.pages.save(albumCard('x'), true);
  expect(albums(engine)).toEqual(['x']);
  await Promise.all([saving, engine.pages.save(albumCard('x'), false)]);
  expect(asked).toEqual([true, false]);
  expect(albums(engine)).toEqual([]);
});

test('never saves for the next account what this one asked for', async () => {
  const asked: string[] = [];
  const lookup = Promise.withResolvers<void>();
  const { engine } = setUp({
    catalogue: {
      playlist: async (id) => {
        await lookup.promise;
        const { playlist } = list(id, '');
        return { playlist: { ...playlist, playlistId: 'OLAK-found' } };
      },
      save: async ({ id }) => void asked.push(id),
    },
  });
  engine.setSession('ready');
  // YouTube's name for this album has to be looked up first.
  const card: Card = { kind: 'album', id: 'MPRE2', title: 'New' };
  const work = engine.pages.save(card, true);
  await settle();
  engine.forget();
  lookup.resolve();
  await work;
  expect(asked).toEqual([]);
  expect(albums(engine)).toEqual([]);
});

// Hearts and Liked Music

/** Liked Music as YouTube has it, in parts of two songs. */
const likedMusic = (ids: string, like: Catalogue['like']) => {
  const youtube = { ids: [...ids], asked: 0 };
  const part = (from: number) => ({
    rows: youtube.ids.slice(from, from + 2).map(row),
    ...(from + 2 < youtube.ids.length && { more: String(from + 2) }),
  });
  const catalogue: Partial<Catalogue> = {
    like,
    playlist: async (id) => {
      youtube.asked++;
      const { rows, more } = part(0);
      const { playlist } = list(id, '');
      return { playlist: { ...playlist, rows, partial: !!more }, more };
    },
    more: async (from) => {
      youtube.asked++;
      return part(Number(from));
    },
  };
  return { youtube, catalogue };
};

test('puts a liked song on top of Liked Music, and takes it out again', async () => {
  const { catalogue } = likedMusic('xyz', async () => undefined);
  const { engine } = await playing({ catalogue });
  await engine.playSong(song('n'));
  await engine.pages.refreshPlaylist('LM');
  expect(songs(engine, 'LM')).toBe('xyz');
  await engine.pages.like('n', true);
  expect(songs(engine, 'LM')).toBe('nxyz');
  // YouTube's own list does not have it yet.
  await engine.pages.refreshPlaylist('LM');
  expect(songs(engine, 'LM')).toBe('nxyz');
  await engine.pages.like('n', false);
  await engine.pages.like('y', false);
  await engine.pages.refreshPlaylist('LM');
  expect(songs(engine, 'LM')).toBe('xz');
});

test('takes a heart back, in the list too, when YouTube refuses it', async () => {
  const answer = Promise.withResolvers<void>();
  const { catalogue } = likedMusic('xay', () => answer.promise);
  const { engine, events } = await playing({ catalogue });
  await engine.pages.refreshPlaylist('LM');
  await engine.playList('LM', 'key-a', false);
  const work = engine.pages.like('a', false);
  expect(engine.snapshot().player.song?.liked).toBe(false);
  expect(songs(engine, 'LM')).toBe('xy');
  answer.reject(new Error('no'));
  await work;
  expect(engine.snapshot().player.song?.liked).toBe(true);
  expect(songs(engine, 'LM')).toBe('xay');
  expect(events.at(-1)).toMatchObject({ type: 'notice' });
});

test('an old refusal does not take back a newer like', async () => {
  const first = Promise.withResolvers<void>();
  let asked = 0;
  const { engine } = await playing({
    catalogue: {
      like: async () => (++asked === 1 ? first.promise : undefined),
    },
  });
  const all = [
    engine.pages.like('a', true),
    engine.pages.like('a', false),
    engine.pages.like('a', true),
  ];
  first.reject(new Error('too late'));
  await Promise.all(all);
  expect(engine.snapshot().player.song?.liked).toBe(true);
});

test('a heart is still there after a restart', async () => {
  const { engine, store } = await playing();
  await engine.pages.like('a', true);
  const { engine: second } = setUp({ store });
  expect(second.pages.openPlaylist('p').playlist?.rows[0].liked).toBe(true);
});

test('looks at the start of a long list, and at all of it once an hour', async () => {
  const { youtube, catalogue } = likedMusic('vwxyz', async () => undefined);
  const { engine } = await playing({ catalogue });
  const refresh = async () => {
    youtube.asked = 0;
    await engine.pages.refreshPlaylist('LM');
    return youtube.asked;
  };
  expect(await refresh()).toBe(3);
  expect(await refresh()).toBe(1);
  // A like from another device is at the top.
  youtube.ids.unshift('u');
  await refresh();
  expect(songs(engine, 'LM')).toBe('uvwxyz');
  // What changed further down is found within the hour.
  youtube.ids[4] = 'q';
  expect(await refresh()).toBe(1);
  pass(61 * 60);
  await refresh();
  expect(songs(engine, 'LM')).toBe('uvwxqz');
});

// Home

const cards = (...ids: string[]): Card[] =>
  ids.map((id) => ({ kind: 'album', id, title: id }));

/** Home in two parts, each of which arrives when the test says so. */
const home = () => {
  const parts = {
    first: Promise.withResolvers<Omit<Home, 'kind'> & { more?: string }>(),
    second: Promise.withResolvers<Omit<Home, 'kind'>>(),
  };
  const kit = setUp({
    catalogue: {
      home: (more) => (more ? parts.second : parts.first).promise,
    },
  });
  /** What is on the screen: each shelf with its cards. */
  const seen = () => {
    const last = kit.events.findLast((event) => event.type === 'detail');
    const detail = last?.type === 'detail' ? last.view.detail : null;
    return detail?.kind === 'home'
      ? detail.shelves.map(({ title, cards: all }) =>
          [title, ...all.map(({ id }) => id)].join(' '),
        )
      : [];
  };
  kit.engine.setSession('ready');
  kit.engine.pages.openDetail('home');
  return { ...kit, parts, seen };
};

test('shows Home as it arrives, without what is in the library', async () => {
  const { engine, parts, seen } = home();
  parts.first.resolve({
    shelves: [
      { title: 'One', cards: cards('a', 'p', 'b', 'c') },
      { title: 'Too short', cards: cards('p', 'd', 'e') },
    ],
    more: 'next',
  });
  await settle();
  expect(seen()).toEqual(['One a b c']);
  parts.second.resolve({
    shelves: [
      { title: 'One', cards: cards('x', 'y', 'z') },
      { title: 'Two', cards: cards('f', 'g', 'h') },
    ],
  });
  await settle();
  expect(seen()).toEqual(['One a b c', 'Two f g h']);
  // The same for a while, so that something can be found again.
  pass(30 * 60);
  expect(engine.pages.openDetail('home').status).toBe('ready');
});

test('replaces an old Home only once the new one is complete', async () => {
  const { engine, store, parts } = home();
  const shelves = [{ title: 'Old', cards: cards('a', 'b', 'c') }];
  parts.first.resolve({ shelves });
  await settle();
  pass(61 * 60);
  const later = Promise.withResolvers<Omit<Home, 'kind'>>();
  const { engine: again, events } = setUp({
    store,
    catalogue: {
      home: async (more) =>
        more
          ? later.promise
          : {
              shelves: [{ title: 'New', cards: cards('d', 'e', 'f') }],
              more: 'x',
            },
    },
  });
  expect(engine.pages.openDetail('home').detail).toMatchObject({ shelves });
  again.setSession('ready');
  expect(again.pages.openDetail('home').detail).toMatchObject({ shelves });
  await settle();
  expect(events.filter(({ type }) => type === 'detail')).toEqual([]);
  later.resolve({ shelves: [] });
  await settle();
  expect(again.pages.openDetail('home').detail).toMatchObject({
    shelves: [{ title: 'New' }],
  });
});

test('keeps the parts of Home that did load', async () => {
  const { parts, seen } = home();
  parts.first.resolve({
    shelves: [{ title: 'One', cards: cards('a', 'b', 'c') }],
    more: 'next',
  });
  parts.second.reject(new Error('no'));
  await settle();
  expect(seen()).toEqual(['One a b c']);
});

// Your own playlists

const mine = (extra: Partial<Catalogue> = {}) => ({
  catalogue: {
    library: async (part: string): Promise<Card[]> =>
      part === 'playlists'
        ? [{ kind: 'playlist', id: 'p', title: 'Mine', own: true }]
        : [],
    ...extra,
  },
});
const opened = async (extra: Partial<Catalogue> = {}) => {
  const all = setUp(mine(extra));
  all.engine.setSession('ready');
  await all.engine.pages.loadLibrary();
  await all.engine.pages.refreshPlaylist('p');
  return all;
};

test('adds a song to a playlist, says so once it is there, and can undo it', async () => {
  const asked: string[] = [];
  const { engine, events } = await opened({
    addTo: async (id, songId) => {
      asked.push(`add ${id} ${songId}`);
      return 'fresh';
    },
    removeFrom: async (id, { key }) => void asked.push(`remove ${id} ${key}`),
  });
  await engine.pages.addTo('p', song('x'));
  expect(songs(engine, 'p')).toBe('abcdx');
  expect(events.at(-1)).toMatchObject({ text: 'x added to Mine', undo: true });
  engine.undo();
  expect(songs(engine, 'p')).toBe('abcd');
  await settle();
  expect(asked).toEqual(['add p x', 'remove p fresh']);
});

test('does not add a song twice', async () => {
  const asked: string[] = [];
  const { engine, events } = await opened({
    addTo: async (_, songId) => {
      asked.push(songId);
      return null;
    },
  });
  await engine.pages.addTo('p', song('a'));
  expect(asked).toEqual([]);
  expect(events.at(-1)).toMatchObject({ text: 'a is already in Mine' });
  // YouTube knows of one that was added on a phone.
  await engine.pages.addTo('p', song('x'));
  expect(songs(engine, 'p')).toBe('abcd');
  expect(events.at(-1)).toMatchObject({ text: 'x is already in Mine' });
});

test('takes a song out of a playlist, and undo puts it back in its place', async () => {
  const asked: string[] = [];
  const { engine } = await opened({
    addTo: async (_, songId, before) => {
      asked.push(`${songId} before ${before}`);
      return 'fresh';
    },
  });
  await engine.pages.removeFrom('p', 'key-b');
  expect(songs(engine, 'p')).toBe('acd');
  // YouTube's reply is behind.
  await engine.pages.refreshPlaylist('p');
  expect(songs(engine, 'p')).toBe('acd');
  engine.undo();
  expect(songs(engine, 'p')).toBe('abcd');
  await settle();
  expect(asked).toEqual(['b before key-c']);
  expect(engine.pages.playlist('p')?.rows[1].key).toBe('fresh');
});

test('a song that YouTube keeps in the playlist is back, once', async () => {
  const gate = Promise.withResolvers<void>();
  const asked: string[] = [];
  const { engine, events } = await opened({
    removeFrom: async () => {
      await gate.promise;
      throw new Error('no');
    },
    addTo: async (_, songId) => {
      asked.push(songId);
      return 'fresh';
    },
  });
  const work = engine.pages.removeFrom('p', 'key-b');
  expect(songs(engine, 'p')).toBe('acd');
  // Undone before the answer: then there is nothing to add again.
  engine.undo();
  gate.resolve();
  await work;
  await settle();
  expect(songs(engine, 'p')).toBe('abcd');
  expect(asked).toEqual([]);
  await engine.pages.removeFrom('p', 'key-b');
  expect(songs(engine, 'p')).toBe('abcd');
  expect(events.at(-1)).toMatchObject({
    text: 'b wasn’t removed from Mine. Try again.',
  });
});

const words = (title: string, description = '') => ({
  title,
  description,
  visibility: 'private' as const,
});
const card = (engine: Engine, id: string) =>
  engine.snapshot().library.playlists.find((one) => one.id === id);

test('an empty playlist opens before YouTube has its page', async () => {
  const { engine } = await opened({ newPlaylist: async () => 'n' });
  const id = await engine.pages.newPlaylist(words('Fresh', 'Hm'), null, []);
  expect(id).toBe('n');
  expect(engine.pages.openPlaylist('n').playlist).toMatchObject({
    title: 'Fresh',
    description: 'Hm',
    visibility: 'private',
    rows: [],
  });
});

test('says when a playlist was not made', async () => {
  const { engine } = await opened({
    newPlaylist: () => Promise.reject(new Error('no')),
  });
  expect(await engine.pages.newPlaylist(words('Fresh'), null, [])).toBe(null);
  expect(engine.snapshot().library.playlists).toHaveLength(1);
});

test('a playlist has its new name everywhere, once YouTube has it', async () => {
  let refuse = true;
  const { engine } = await opened({
    editPlaylist: async () => {
      if (refuse) throw new Error('no');
      return { about: 'Private, 2026' };
    },
  });
  expect(await engine.pages.editPlaylist('p', words('New'), null)).toBe(false);
  expect(card(engine, 'p')?.title).toBe('Mine');
  refuse = false;
  expect(await engine.pages.editPlaylist('p', words('New'), null)).toBe(true);
  expect(card(engine, 'p')?.title).toBe('New');
  expect(engine.pages.playlist('p')?.title).toBe('New');
});

test('a new cover shows at once, and goes when YouTube refuses it', async () => {
  const gate = Promise.withResolvers<{ art: string }>();
  const { engine, events } = await opened({ setCover: () => gate.promise });
  const before = card(engine, 'p')?.art;
  await engine.pages.editPlaylist('p', words('Mine'), 'abc');
  const shown = 'data:image/jpeg;base64,abc';
  expect(card(engine, 'p')?.art).toBe(shown);
  // YouTube still sends the old one.
  await engine.pages.loadLibrary();
  await engine.pages.refreshPlaylist('p');
  expect(card(engine, 'p')?.art).toBe(shown);
  expect(engine.pages.playlist('p')?.art).toBe(shown);
  gate.reject(new Error('no'));
  await settle();
  expect(card(engine, 'p')?.art).toBe(before);
  expect(events.at(-1)).toMatchObject({
    text: 'The cover for Mine wasn’t saved. Try again.',
  });
});

test('a deleted playlist goes at once, and is back if YouTube keeps it', async () => {
  let refuse = true;
  const { engine } = await opened({
    deletePlaylist: async () => {
      if (refuse) throw new Error('no');
    },
  });
  const work = engine.pages.deletePlaylist('p');
  expect(card(engine, 'p')).toBeUndefined();
  await work;
  expect(card(engine, 'p')).toBeDefined();
  refuse = false;
  await engine.pages.deletePlaylist('p');
  // YouTube's list is behind.
  await engine.pages.loadLibrary();
  expect(card(engine, 'p')).toBeUndefined();
});

test('offers songs that go with a playlist, and others the next time', async () => {
  const some = Array.from({ length: 40 }, (_, i) => ({
    ...song(`s${i}`),
    artists: [`artist ${i}`],
  }));
  const { engine } = await opened({
    playlistRadio: async () => [song('a'), ...some],
  });
  const ids = async () => {
    const { from, songs: all } = await engine.pages.offers('p');
    expect(from).toBe('playlist');
    return all.map(({ id }) => id);
  };
  const first = await ids();
  expect(first).toHaveLength(25);
  expect(first).not.toContain('a');
  expect((await ids()).slice(0, 15)).toEqual(
    some.slice(25).map(({ id }) => id),
  );
});

test('a playlist that YouTube does not know yet gets songs like its last', async () => {
  const { engine } = await opened({
    playlistRadio: async () => {
      throw new Error('unknown');
    },
    radio: async (id) => [song(`${id}-like`)],
  });
  const { songs: all } = await engine.pages.offers('p');
  expect(all.map(({ id }) => id)).toEqual(['d-like']);
});

test('a new playlist is in the library before YouTube lists it', async () => {
  const { engine, events } = await opened({ newPlaylist: async () => 'n' });
  await engine.pages.newPlaylist(words('Fresh'), null, [song('x')]);
  const ids = () => engine.snapshot().library.playlists.map(({ id }) => id);
  expect(ids()).toEqual(['n', 'p']);
  await engine.pages.loadLibrary();
  expect(ids()).toEqual(['n', 'p']);
  expect(events).toContainEqual(
    expect.objectContaining({ text: 'x added to Fresh' }),
  );
});

test('the sidebar has what was chosen, in its order, also the next time', async () => {
  const { engine, store } = await opened({ newPlaylist: async () => 'n' });
  const ids = (from = engine) => {
    const { pages, cards } = readSide(from.snapshot().library);
    return [...pages, ...cards].map(({ id }) => id).join(' ');
  };
  const album = (n: string) => albumCard(n).id;
  engine.pages.pin(albumCard('1'), true, true);
  engine.pages.pin(albumCard('2'), true, true);
  expect(ids()).toBe(
    `home explore podcasts library ${album('2')} ${album('1')} p`,
  );
  engine.pages.arrange(['p', album('2'), album('1')]);
  engine.pages.arrange(['library', 'home', 'explore']);
  engine.pages.pinPage('home', false, true);
  engine.pages.pin(albumCard('2'), false, false);
  expect(ids()).toBe(`podcasts library explore p ${album('1')}`);
  // Something new is easy to find.
  await engine.pages.newPlaylist(words('Fresh'), null, []);
  expect(ids()).toBe(`podcasts library explore n p ${album('1')}`);
  engine.pages.pin(card(engine, 'p')!, false, false);
  engine.undo();
  expect(ids()).toBe(`podcasts library explore n p ${album('1')}`);
  expect(ids(setUp({ store }).engine)).toBe(ids());
});

test('a sidebar from before it had an order is read', () => {
  const { store } = setUp();
  store.write('sidebar', { added: [albumCard('1')], hidden: [] });
  const { library } = setUp({ store }).engine.snapshot();
  expect(readSide(library).cards).toEqual([albumCard('1')]);
});

test('the time of a playlist follows its songs', async () => {
  const { engine } = await opened({
    playlist: async (id) => {
      const { playlist } = list(id, 'ab');
      return { playlist: { ...playlist, size: '2 songs, 5 minutes' } };
    },
  });
  await engine.pages.refreshPlaylist('p');
  await engine.pages.addTo('p', { ...song('x'), duration: 7200 });
  expect(engine.pages.playlist('p')?.size).toMatch(/^3 songs, 2 hours/);
});
