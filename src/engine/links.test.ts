import { expect, test } from '@playwright/test';

import { readLink } from './links';

test('reads links to songs, with where they start', () => {
  const id = 'dQw4w9WgXcQ';
  expect(readLink(`https://youtu.be/${id}?t=102`)).toEqual({
    kind: 'song',
    id,
    at: 102,
  });
  expect(
    readLink(` https://music.youtube.com/watch?v=${id}&si=x `),
  ).toMatchObject({ kind: 'song', id, at: 0 });
  expect(
    readLink(`https://www.youtube.com/watch?v=${id}&t=1m30s`),
  ).toMatchObject({ at: 90 });
});

test('reads links to playlists, albums and artists', () => {
  expect(readLink('https://music.youtube.com/playlist?list=PLabc')).toEqual({
    kind: 'place',
    id: 'PLabc',
  });
  expect(readLink('https://music.youtube.com/channel/UCabc')).toEqual({
    kind: 'place',
    id: 'UCabc',
  });
});

test('reads links from other services', () => {
  const id = '4uLU6hMCjMI75M1A2tKUQC';
  expect(readLink(`https://open.spotify.com/intl-de/track/${id}?si=x`)).toEqual(
    { kind: 'spotify', type: 'track', id },
  );
  expect(readLink('https://music.apple.com/gb/album/a-name/12?i=34')).toEqual({
    kind: 'apple',
    id: '34',
    storefront: 'gb',
  });
  expect(readLink('https://soundcloud.com/forss/flickermood')).toEqual({
    kind: 'soundcloud',
    path: 'forss/flickermood',
  });
});

test('leaves everything else alone', () => {
  for (const text of [
    'blue in green',
    'file:///etc/passwd',
    'https://example.com/watch?v=dQw4w9WgXcQ',
    'https://youtube.com.example.com/watch?v=dQw4w9WgXcQ',
    'https://youtu.be/short',
    'https://open.spotify.com/playlist/4uLU6hMCjMI75M1A2tKUQC',
  ]) {
    expect(readLink(text)).toBeNull();
  }
});
