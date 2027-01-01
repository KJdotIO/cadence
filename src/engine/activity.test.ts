import { expect, test } from '@playwright/test';

import { activityOf } from './activity';
import { readSettings, type Settings } from './settings';

import type { PlayerState } from './types';

const player: PlayerState = {
  status: 'playing',
  uid: 1,
  song: {
    id: 'a',
    title: 'Slow Tide',
    artists: ['Maren Vale', 'Oda Finch'],
    artistIds: ['UCm', null],
    album: 'Harbour Lights',
    albumId: 'MPREh',
    duration: 200,
    art: 'https://covers/{size}',
  },
  hasVideo: false,
  position: 60,
  at: 1_000_000,
  duration: 200,
  volume: 100,
  muted: false,
};
const show = (chosen: Partial<Settings> = {}, state = {}) =>
  activityOf({ ...player, ...state }, { ...readSettings({}), ...chosen });

test('shows the song, its place and where to hear it', () => {
  expect(show()).toMatchObject({
    status_display_type: 2,
    details: 'Slow Tide',
    state: 'Maren Vale, Oda Finch',
    timestamps: { start: 940_000, end: 1_140_000 },
    assets: { large_image: 'https://covers/544', large_text: 'Harbour Lights' },
    buttons: [
      { url: 'https://music.youtube.com/watch?v=a' },
      { label: 'Get Cadence' },
    ],
  });
});

test('leaves out everything that was turned off', () => {
  const bare = show({
    discordCover: false,
    discordTime: false,
    discordListen: false,
    discordGet: false,
  });
  expect(Object.keys(bare!).toSorted()).toEqual([
    'details',
    'details_url',
    'state',
    'state_url',
    'status_display_type',
    'type',
  ]);
  const plain = show({ discordGet: false, discordAlbum: false });
  expect(plain!.assets).toEqual({ large_image: 'https://covers/544' });
  expect(JSON.stringify(plain)).not.toContain('adence');
});

test('goes away with a pause, unless it may stay', () => {
  const paused = { status: 'paused' };
  expect(show({}, paused)).toBeNull();
  const kept = show({ discordPaused: true }, paused);
  expect(kept).toMatchObject({ details: 'Slow Tide' });
  expect(kept).not.toHaveProperty('timestamps');
  // What is there stays while the next song loads.
  expect(show({}, { status: 'loading' })).toBeUndefined();
});

test('fits names that Discord would refuse', () => {
  const song = { ...player.song!, title: 'ö', artists: ['x'.repeat(200)] };
  const { details, state } = show({}, { song })!;
  expect(details).toHaveLength(2);
  expect(state).toHaveLength(128);
});

test('gives no links or cover for a file', () => {
  const file = { ...player.song!, id: 'local:1' };
  const activity = show(
    { discordListen: true, discordCover: true, discordGet: true },
    { song: file },
  );
  expect(activity?.details).toBe('Slow Tide');
  expect(activity?.assets).toBeUndefined();
  expect(activity).not.toHaveProperty('details_url');
  expect(activity?.buttons?.map((one) => one.label)).toEqual(['Get Cadence']);
});
