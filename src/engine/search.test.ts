import { expect, test } from '@playwright/test';

import { list, playing, row, settle, setUp, useClock } from './test-kit';

useClock();

test('finds songs in the library, with a mistake or without the accents', async () => {
  const { engine } = await playing({
    catalogue: {
      playlist: async (id) => {
        const { playlist } = list(id, '');
        const rows = [{ ...row('a'), title: 'Déjà Vu', artists: ['Beyoncé'] }];
        return { playlist: { ...playlist, rows } };
      },
    },
  });
  const find = (typed: string) => {
    const { songs, playlists } = engine.search.find(typed);
    return [...songs, ...playlists].map(({ id }) => id);
  };
  expect(find('deja vu')).toEqual(['a']);
  expect(find('beyonce')).toEqual(['a']);
  expect(find('beyonnce')).toEqual(['a']);
  expect(find('lisst')).toEqual(['p']);
  expect(find('nothing at all')).toEqual([]);
});

test('has the results of an earlier search when you go back to it', async () => {
  const asked: string[] = [];
  const { engine } = setUp({
    catalogue: {
      search: async (query, only) => {
        asked.push(query);
        return {
          kind: 'results',
          only,
          top: null,
          songs: [row(query)],
          cards: {
            artists: [],
            albums: [],
            playlists: [],
            videos: [],
            episodes: [],
            podcasts: [],
          },
        };
      },
    },
  });
  engine.setSession('ready');
  for (const query of ['AC/DC', 'slow tide']) {
    engine.pages.openDetail(`search/all/${query}`);
    await settle();
  }
  expect(engine.pages.openDetail('search/all/AC/DC')).toMatchObject({
    status: 'ready',
    detail: { songs: [{ id: 'AC/DC' }] },
  });
  expect(asked).toEqual(['AC/DC', 'slow tide']);
});

test('remembers searches and what was opened, the last one first', () => {
  const { search } = setUp().engine;
  for (const words of ['AC/DC', 'slow tide', 'ac/dc']) search.noteSearch(words);
  const words = () => search.searches().map((one) => one.words);
  expect(words()).toEqual(['ac/dc', 'slow tide']);
  const album = { kind: 'album' as const, id: 'MPREb_1', title: 'Tide' };
  search.noteChoice({ ...album, art: 'a' });
  // The picture stays, also when the card came without one.
  search.noteChoice(album);
  expect(words()).toEqual(['Tide', 'ac/dc', 'slow tide']);
  expect(search.searches()[0].art).toBe('a');
  search.forgetSearches();
  expect(words()).toEqual([]);
});

test('takes the best match from a search when YouTube suggests only words', async () => {
  const top = { kind: 'artist' as const, id: 'UC1', title: 'Oda Finch' };
  const song = {
    id: 's',
    key: 's',
    title: 'Song',
    artists: ['Oda Finch', 'Null'],
    duration: 100,
    playable: true,
  };
  const { engine } = await playing({
    catalogue: {
      search: async (_, only) => ({
        kind: 'results',
        only,
        top,
        songs: [song],
        cards: {
          artists: [],
          albums: [],
          playlists: [],
          videos: [],
          episodes: [],
          podcasts: [],
        },
      }),
    },
  });
  expect(await engine.search.match('oda finch')).toEqual([
    top,
    expect.objectContaining({ id: 's', about: 'Oda Finch, Null' }),
  ]);
  expect(engine.search.searches()).toEqual([]);
});
