import { expect, test } from '@playwright/test';

import {
  formatCount,
  formatDate,
  formatTime,
  parseQueueItems,
  trackFromSongInfo,
} from './model';

import type { SongInfo } from '@/providers/song-info';
import type { QueueItem } from '@/types/datahost-get-state';

test('formatTime keeps compact music-player time formatting', () => {
  expect(formatTime(0)).toBe('0:00');
  expect(formatTime(59.99)).toBe('0:59');
  expect(formatTime(60)).toBe('1:00');
  expect(formatTime(160)).toBe('2:40');
  expect(formatTime(3599)).toBe('59:59');
  expect(formatTime(3600)).toBe('1:00:00');
  expect(formatTime(-4)).toBe('0:00');
  expect(formatTime(Number.NaN)).toBe('0:00');
  expect(formatTime(undefined)).toBe('0:00');
});

test('counts and dates are formatted for Details', () => {
  expect(formatCount(3_991_066)).toBe('4M');
  expect(formatCount(undefined)).toBeNull();
  expect(formatDate('2025-01-08T17:09:28-08:00')).toBe('Jan 9, 2025');
  expect(formatDate('not a date')).toBeNull();
});

test('parseQueueItems accepts both queue renderer shapes', () => {
  const items = [
    {
      playlistPanelVideoRenderer: {
        videoId: 'first',
        title: { runs: [{ text: 'First ' }, { text: 'song' }] },
        shortBylineText: { runs: [{ text: 'Artist A' }] },
        lengthText: { runs: [{ text: '3:21' }] },
        thumbnail: {
          thumbnails: [{ url: 'small.jpg' }, { url: 'large.jpg' }],
        },
        selected: true,
      },
    },
    {
      playlistPanelVideoWrapperRenderer: {
        primaryRenderer: {
          playlistPanelVideoRenderer: {
            videoId: 'second',
            title: { simpleText: 'Second song' },
            shortBylineText: { simpleText: 'Artist B' },
            lengthText: { simpleText: '4:02' },
            thumbnail: { thumbnails: [{ url: 'second.jpg' }] },
            selected: false,
          },
        },
      },
    },
    { playlistPanelVideoRenderer: { title: { runs: [{ text: 'skip me' }] } } },
  ] as unknown as QueueItem[];

  expect(parseQueueItems(items)).toEqual([
    {
      index: 0,
      videoId: 'first',
      title: 'First song',
      artist: 'Artist A',
      duration: '3:21',
      thumbnail: 'large.jpg',
      selected: true,
    },
    {
      index: 1,
      videoId: 'second',
      title: 'Second song',
      artist: 'Artist B',
      duration: '4:02',
      thumbnail: 'second.jpg',
      selected: false,
    },
  ]);
});

test('trackFromSongInfo normalises metadata', () => {
  const info = {
    videoId: 'abc',
    title: 'Title',
    artist: 'Artist',
    album: null,
    views: 12_345,
    uploadDate: '2024-05-01T10:00:00Z',
    imageSrc: 'https://example.com/art.jpg',
    songDuration: 200,
    mediaType: 'AUDIO',
    url: 'https://music.youtube.com/watch?v=abc',
    tags: ['tag one', 'tag two'],
  } as SongInfo;

  expect(trackFromSongInfo(info)).toEqual({
    videoId: 'abc',
    title: 'Title',
    artist: 'Artist',
    album: null,
    year: 2024,
    artwork: 'https://example.com/art.jpg',
    durationSeconds: 200,
    views: 12_345,
    uploadDate: '2024-05-01T10:00:00Z',
    sourceUrl: 'https://music.youtube.com/watch?v=abc',
    mediaType: 'AUDIO',
    tags: ['tag one', 'tag two'],
  });
});
