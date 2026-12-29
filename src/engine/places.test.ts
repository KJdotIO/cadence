import { expect, test } from '@playwright/test';

import {
  libraryPlace,
  gridPlace,
  readPlace,
  searchPlace,
  settingsPlace,
} from './places';

test('gives every page an address that can be read back', () => {
  expect(readPlace(searchPlace('AC/DC', 'albums'))).toEqual({
    kind: 'search',
    only: 'albums',
    query: 'AC/DC',
  });
  expect(readPlace(searchPlace())).toMatchObject({ only: 'all', query: '' });
  expect(readPlace(gridPlace('MPAD1', 'gg/M%3D', 'Singles/EPs'))).toEqual({
    kind: 'grid',
    id: 'MPAD1',
    params: 'gg/M%3D',
    title: 'Singles/EPs',
  });
  expect(readPlace(settingsPlace)).toEqual({ kind: 'settings' });
  expect(readPlace(libraryPlace())).toEqual({ kind: 'library', part: null });
  expect(readPlace(libraryPlace('albums'))).toEqual({
    kind: 'library',
    part: 'albums',
  });
  expect(readPlace('UC1').kind).toBe('artist');
  expect(readPlace('MPREb_1').kind).toBe('album');
  expect(readPlace('LM').kind).toBe('playlist');
});

test('reads an address that was damaged', () => {
  expect(readPlace('grid/id/%ZZ/Title')).toMatchObject({ params: '%ZZ' });
  expect(readPlace('mood')).toMatchObject({ kind: 'mood', params: '' });
});
