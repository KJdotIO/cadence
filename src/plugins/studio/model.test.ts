import { expect, test } from '@playwright/test';

import {
  buildCleanShareUrl,
  computeQueueMove,
  findActiveLyricIndex,
  formatCount,
  formatDate,
  formatSongCount,
  formatTime,
  getCurrentQueueEntry,
  getPreviousEntries,
  getUpNextEntries,
  normalizeMediaType,
  normalizeSyncedLines,
  parseDurationText,
  parseQueueItems,
  reconcileTrack,
  resolveLyricsView,
  trackFromSongInfo,
} from './model';

import type { ProviderName, ProviderState } from '../synced-lyrics/providers';
import type { SongInfo } from '@/providers/song-info';
import type { QueueItem } from '@/types/datahost-get-state';
import type { GetPlayerResponse } from '@/types/get-player-response';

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

test('counts, pluralised song counts, and dates are formatted cleanly', () => {
  expect(formatCount(3_991_066)).toBe('4M');
  expect(formatCount(undefined)).toBeNull();
  expect(formatDate('2025-01-08T17:09:28-08:00')).toBe('Jan 9, 2025');
  expect(formatDate('not a date')).toBeNull();
  expect(formatSongCount(0)).toBe('0 songs');
  expect(formatSongCount(1)).toBe('1 song');
  expect(formatSongCount(14)).toBe('14 songs');
  expect(parseDurationText('3:21')).toBe(201);
  expect(parseDurationText('1:02:03')).toBe(3723);
  expect(parseDurationText('invalid')).toBe(0);
  expect(normalizeMediaType('MUSIC_VIDEO_TYPE_ATV')).toBe('AUDIO');
  expect(normalizeMediaType('MUSIC_VIDEO_TYPE_OMV')).toBe(
    'ORIGINAL_MUSIC_VIDEO',
  );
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
    alternativeTitle: undefined,
  });
});

test('reconcileTrack ignores stale playerResponse and songInfo from a previous track', () => {
  const staleResponse = {
    videoDetails: {
      videoId: 'old-track',
      title: 'Old Song',
      author: 'Old Artist',
      album: 'Old Album',
      lengthSeconds: '999',
      viewCount: '1234',
      musicVideoType: 'MUSIC_VIDEO_TYPE_ATV',
      thumbnail: { thumbnails: [{ url: 'https://example.com/old.jpg' }] },
    },
  } as unknown as GetPlayerResponse;

  const track = reconcileTrack({
    videoData: {
      video_id: 'new-track',
      title: 'New Song',
      author: 'New Artist - Topic',
    },
    playerResponse: staleResponse,
    songInfo: {
      videoId: 'old-track',
      title: 'Old Song',
      artist: 'Old Artist',
      album: 'Old Album',
      songDuration: 999,
      imageSrc: 'https://example.com/old.jpg',
    },
    selectedQueueItem: {
      index: 2,
      videoId: 'new-track',
      title: 'New Song (Queue)',
      artist: 'New Artist',
      duration: '3:45',
      thumbnail: 'https://example.com/new.jpg',
      selected: true,
    },
    videoDuration: 225.4,
  });

  expect(track).not.toBeNull();
  expect(track?.videoId).toBe('new-track');
  expect(track?.title).toBe('New Song (Queue)');
  expect(track?.artist).toBe('New Artist');
  expect(track?.album).toBeNull();
  expect(track?.artwork).toBe('https://example.com/new.jpg');
  expect(track?.durationSeconds).toBe(225.4);
});

test('reconcileTrack prefers SongInfo when videoId matches and strips - Topic suffix', () => {
  const track = reconcileTrack({
    videoData: {
      video_id: 'track-1',
      title: 'Raw Title',
      author: 'Radiohead - Topic',
    },
    songInfo: {
      videoId: 'track-1',
      title: 'Reckoner',
      artist: 'Radiohead',
      album: 'In Rainbows',
      songDuration: 290,
      imageSrc: 'https://example.com/in-rainbows.jpg',
    },
    videoDuration: Number.NaN,
    apiDuration: 290,
  });

  expect(track?.title).toBe('Reckoner');
  expect(track?.artist).toBe('Radiohead');
  expect(track?.album).toBe('In Rainbows');
  expect(track?.durationSeconds).toBe(290);
});

test('findActiveLyricIndex tracks timestamps cleanly and ignores empty lines', () => {
  const lines = normalizeSyncedLines([
    {
      time: '00:00.00',
      timeInMs: 0,
      duration: 5000,
      text: '',
      status: 'upcoming',
    },
    {
      time: '00:05.00',
      timeInMs: 5000,
      duration: 4000,
      text: 'First line',
      status: 'upcoming',
    },
    {
      time: '00:09.00',
      timeInMs: 9000,
      duration: 4000,
      text: '  ',
      status: 'upcoming',
    },
    {
      time: '00:13.00',
      timeInMs: 13000,
      duration: 5000,
      text: 'Second line',
      status: 'upcoming',
    },
  ]);

  expect(lines.map((l) => l.text)).toEqual(['First line', 'Second line']);
  expect(findActiveLyricIndex(lines, 1200)).toBe(-1);
  expect(findActiveLyricIndex(lines, 5000)).toBe(0);
  expect(findActiveLyricIndex(lines, 11500)).toBe(0);
  expect(findActiveLyricIndex(lines, 13000)).toBe(1);
  expect(findActiveLyricIndex(lines, 45000)).toBe(1);
});

test('resolveLyricsView prefers synced lines, falls back to plain, and respects manual choice', () => {
  const order: ProviderName[] = [
    'YTMusic',
    'LRCLib',
    'LyricsGenius',
  ] as ProviderName[];

  const loadingStates: Record<ProviderName, ProviderState> = {
    YTMusic: { state: 'fetching', data: null, error: null },
    LRCLib: { state: 'fetching', data: null, error: null },
    LyricsGenius: {
      state: 'done',
      data: {
        title: 'Song',
        artists: ['Artist'],
        lyrics: 'Plain line 1\nPlain line 2',
      },
      error: null,
    },
  };
  expect(resolveLyricsView(loadingStates, order, null).kind).toBe('loading');

  const syncedStates: Record<ProviderName, ProviderState> = {
    YTMusic: { state: 'done', data: null, error: null },
    LRCLib: {
      state: 'done',
      data: {
        title: 'Song',
        artists: ['Artist'],
        lines: [
          {
            time: '00:01.00',
            timeInMs: 1000,
            duration: 3000,
            text: 'Synced line',
            status: 'upcoming',
          },
        ],
      },
      error: null,
    },
    LyricsGenius: {
      state: 'done',
      data: {
        title: 'Song',
        artists: ['Artist'],
        lyrics: 'Plain line 1\nPlain line 2',
      },
      error: null,
    },
  };
  const autoSynced = resolveLyricsView(syncedStates, order, null);
  expect(autoSynced.kind).toBe('synced');
  expect(autoSynced.provider).toBe('LRCLib');
  expect(autoSynced.availableProviders).toEqual(['LRCLib', 'LyricsGenius']);

  const manualPlain = resolveLyricsView(
    syncedStates,
    order,
    'LyricsGenius' as ProviderName,
  );
  expect(manualPlain.kind).toBe('plain');
  expect(manualPlain.provider).toBe('LyricsGenius');

  const fallbackPlainStates: Record<ProviderName, ProviderState> = {
    YTMusic: { state: 'done', data: null, error: null },
    LRCLib: { state: 'done', data: null, error: null },
    LyricsGenius: {
      state: 'done',
      data: {
        title: 'Song',
        artists: ['Artist'],
        lyrics: 'Verse one\nVerse two',
      },
      error: null,
    },
  };
  const fallbackPlain = resolveLyricsView(fallbackPlainStates, order, null);
  expect(fallbackPlain.kind).toBe('plain');
  if (fallbackPlain.kind === 'plain') {
    expect(fallbackPlain.lines).toEqual(['Verse one', 'Verse two']);
  }
});

test('computeQueueMove keeps keyboard reorders inside Up next and preserves original indices', () => {
  const upNext = [
    {
      index: 3,
      videoId: 'a',
      title: 'A',
      artist: 'X',
      duration: '3:00',
      thumbnail: null,
      selected: false,
    },
    {
      index: 4,
      videoId: 'b',
      title: 'B',
      artist: 'Y',
      duration: '3:00',
      thumbnail: null,
      selected: false,
    },
    {
      index: 7,
      videoId: 'c',
      title: 'C',
      artist: 'Z',
      duration: '3:00',
      thumbnail: null,
      selected: false,
    },
  ];

  expect(computeQueueMove(upNext, 3, 'up')).toBeNull();
  expect(computeQueueMove(upNext, 7, 'down')).toBeNull();
  expect(computeQueueMove(upNext, 4, 'up')).toEqual({
    fromIndex: 4,
    toIndex: 3,
  });
  expect(computeQueueMove(upNext, 4, 'down')).toEqual({
    fromIndex: 4,
    toIndex: 7,
  });
});

test('getUpNextEntries follows the playing videoId when queue selection disagrees', () => {
  const queue = [
    {
      index: 0,
      videoId: 'stale-selected',
      title: 'Stale',
      artist: 'A',
      duration: '3:00',
      thumbnail: null,
      selected: true,
    },
    {
      index: 1,
      videoId: 'middle',
      title: 'Middle',
      artist: 'B',
      duration: '3:00',
      thumbnail: null,
      selected: false,
    },
    {
      index: 2,
      videoId: 'actually-playing',
      title: 'Playing',
      artist: 'C',
      duration: '3:00',
      thumbnail: null,
      selected: false,
    },
    {
      index: 3,
      videoId: 'next-one',
      title: 'Next',
      artist: 'D',
      duration: '3:00',
      thumbnail: null,
      selected: false,
    },
  ];

  expect(
    getUpNextEntries(queue, 'actually-playing').map((q) => q.videoId),
  ).toEqual(['next-one']);
  expect(
    getUpNextEntries(queue, 'stale-selected').map((q) => q.videoId),
  ).toEqual(['middle', 'actually-playing', 'next-one']);
});

test('reconcileTrack drops stale watchNext album when queue selection disagrees with playing track', () => {
  const track = reconcileTrack({
    videoData: {
      video_id: 'playing-id',
      title: 'Playing Song',
      author: 'Artist',
    },
    songInfo: {
      videoId: 'playing-id',
      title: 'Playing Song',
      artist: 'Artist',
      album: 'Wrong Album From Index 0',
      songDuration: 200,
    },
    selectedQueueItem: {
      index: 0,
      videoId: 'different-index-0',
      title: 'Index 0 Song',
      artist: 'Other',
      duration: '4:00',
      thumbnail: null,
      selected: true,
    },
  });

  expect(track?.videoId).toBe('playing-id');
  expect(track?.album).toBeNull();
});

test('reconcileTrack ignores stale gapless video duration when track metadata disagrees', () => {
  const track = reconcileTrack({
    videoData: {
      video_id: 'move-like-you-do',
      title: 'Move Like You Do',
      author: 'Jungle',
    },
    selectedQueueItem: {
      index: 5,
      videoId: 'move-like-you-do',
      title: 'Move Like You Do',
      artist: 'Jungle',
      duration: '2:41',
      thumbnail: null,
      selected: true,
    },
    videoDuration: 328,
    apiDuration: 328,
  });

  expect(track?.durationSeconds).toBe(161);
});

test('getPreviousEntries and getCurrentQueueEntry split queue around playing item', () => {
  const queue = [
    {
      index: 0,
      videoId: 'prev-1',
      title: 'Prev 1',
      artist: 'A',
      duration: '3:00',
      thumbnail: null,
      selected: false,
    },
    {
      index: 1,
      videoId: 'prev-2',
      title: 'Prev 2',
      artist: 'B',
      duration: '3:10',
      thumbnail: null,
      selected: false,
    },
    {
      index: 2,
      videoId: 'now',
      title: 'Now',
      artist: 'C',
      duration: '2:41',
      thumbnail: null,
      selected: true,
    },
    {
      index: 3,
      videoId: 'next-1',
      title: 'Next 1',
      artist: 'D',
      duration: '4:00',
      thumbnail: null,
      selected: false,
    },
  ];

  expect(getPreviousEntries(queue, 'now').map((item) => item.videoId)).toEqual([
    'prev-1',
    'prev-2',
  ]);
  expect(getCurrentQueueEntry(queue, 'now')?.videoId).toBe('now');
  expect(getUpNextEntries(queue, 'now').map((item) => item.videoId)).toEqual([
    'next-1',
  ]);
});

test('buildCleanShareUrl strips playlist, index, and tracking parameters', () => {
  expect(buildCleanShareUrl('dQw4w9WgXcQ')).toBe(
    'https://music.youtube.com/watch?v=dQw4w9WgXcQ',
  );
  expect(
    buildCleanShareUrl(
      'https://music.youtube.com/watch?v=abc_123-XYZ&list=RDAMVMabc&index=4&si=trackme',
    ),
  ).toBe('https://music.youtube.com/watch?v=abc_123-XYZ');
  expect(buildCleanShareUrl('https://youtu.be/xyz987?si=foo&t=32')).toBe(
    'https://music.youtube.com/watch?v=xyz987',
  );
  expect(buildCleanShareUrl('')).toBeNull();
});
