import { expect, test } from '@playwright/test';

import { pickOffers } from './offers';
import { song } from './test-kit';

const by = (artist: string, title: string, id = title) => ({
  ...song(id),
  title,
  artists: [artist],
});
const ids = (songs: { id: string }[]) => songs.map(({ id }) => id);

test('the same music is offered once, whatever its video is called', () => {
  const have = [by('Alfa', 'Cafe')];
  const found = [
    by('Uploader', 'Alfa - "Cafe" [Visualiser]', 'video'),
    by('Alfa', 'Cafe (feat. Kaya)', 'again'),
    by('Moods', 'Cafe', 'other'),
    by('Moods', 'Gotham'),
    by('Moods', 'Gotham', 'twin'),
  ];
  expect(ids(pickOffers(have, found, new Set(), 9))).toEqual([
    'other',
    'Gotham',
  ]);
});

test('no artist fills the offers, and those seen before come last', () => {
  const found = [
    by('Alfa', 'a1'),
    by('Alfa', 'a2'),
    by('Alfa', 'a3'),
    by('Moods', 'm1'),
    by('Moods', 'm2'),
  ];
  expect(ids(pickOffers([], found, new Set(['m1']), 4))).toEqual([
    'a1',
    'a2',
    'm2',
    'a3',
  ]);
});
