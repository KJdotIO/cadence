import { expect, test } from '@playwright/test';

import { sorted, sortedCards } from './sort';

import type { Card, Row, Sort } from './types';

const row = (title: string, album?: string, duration = 1): Row => ({
  id: title,
  key: title,
  title,
  artists: [],
  album,
  duration,
  playable: true,
});
const rows = [row('b', 'Two', 3), row('É'), row('a10', 'One', 9), row('a9')];
const titles = (list: Row[]) => list.map(({ title }) => title).join(' ');

test('sorts names as people read them, both ways', () => {
  expect(titles(sorted(rows, { by: 'title', down: false }))).toBe('a9 a10 b É');
  expect(titles(sorted(rows, { by: 'title', down: true }))).toBe('É b a10 a9');
});

test('songs without an album come last both ways', () => {
  expect(titles(sorted(rows, { by: 'album', down: false }))).toBe('a10 b É a9');
  expect(titles(sorted(rows, { by: 'album', down: true }))).toBe('b a10 É a9');
});

test('the playlist order can be turned round', () => {
  expect(titles(sorted(rows, undefined))).toBe('b É a10 a9');
  expect(titles(sorted(rows, { by: 'order', down: true }))).toBe('a9 a10 É b');
});

test('orders albums by their artist, and keeps the latest first otherwise', () => {
  const cards = ['b', 'a', 'c'].map((title, i): Card => ({
    kind: 'album',
    id: title,
    title,
    about: ['Oda Finch', 'Élan', 'Maren Vale'][i],
  }));
  const ids = (by: Sort['by'], down = false) =>
    sortedCards(cards, { by, down })
      .map(({ id }) => id)
      .join('');
  expect(ids('order')).toBe('bac');
  expect(ids('order', true)).toBe('cab');
  expect(ids('title')).toBe('abc');
  expect(ids('artist')).toBe('acb');
  expect(ids('artist', true)).toBe('bca');
});
