import { expect, test } from '@playwright/test';

import { readPlace } from '@/engine/places';

import {
  parseAccount,
  parseAdded,
  parseChanged,
  parseAlbum,
  parseArtist,
  parseDone,
  parseGrid,
  parseExplore,
  parseHome,
  parseLibrary,
  parseLyrics,
  parseLyricsPlace,
  parseMood,
  parseMore,
  parsePlaylist,
  parseShow,
  parseChapters,
  parseNewEpisodes,
  parsePodcastDiscover,
  parseRadio,
  parseSearch,
  parseSuggestions,
  SignInNeeded,
} from './parse';

/** Invented songs, in the shapes that YouTube really sends. */
const runs = (...parts: string[]) => ({
  runs: parts.map((text) => ({ text })),
});
const thumbnail = (url: string) => ({
  musicThumbnailRenderer: {
    thumbnail: { thumbnails: [{ url: 'small' }, { url }] },
  },
});
const link = { browseEndpoint: { browseId: 'UC1' } };
const item = (id: string, extra: object = {}) => ({
  musicResponsiveListItemRenderer: {
    playlistItemData: { videoId: id, playlistSetVideoId: `set-${id}` },
    thumbnail: thumbnail('https://yt3.googleusercontent.com/cover=w120-h120'),
    flexColumns: [
      runs(`Song ${id}`),
      {
        runs: [
          { text: 'Oda Finch', navigationEndpoint: link },
          { text: ' & ' },
          {
            text: 'Maren Vale',
            navigationEndpoint: { browseEndpoint: { browseId: 'UC2' } },
          },
        ],
      },
      runs('Slow Tide'),
    ].map((text) => ({
      musicResponsiveListItemFlexColumnRenderer: { text },
    })),
    fixedColumns: [
      {
        musicResponsiveListItemFixedColumnRenderer: { text: runs('1:02:05') },
      },
    ],
    menu: { menuRenderer: { items: [{ likeStatus: 'LIKE' }] } },
    ...extra,
  },
});
const next = (token: string) => ({
  continuationItemRenderer: {
    continuationEndpoint: { continuationCommand: { token } },
  },
});
const playlist = (contents: object[]) => ({
  contents: {
    twoColumnBrowseResultsRenderer: {
      tabs: [
        {
          musicResponsiveHeaderRenderer: {
            title: runs('Evening'),
            subtitle: runs('Playlist', ' • ', 'Private', ' • ', '2026'),
            secondSubtitle: runs('2 songs', ' • ', '7 minutes'),
          },
        },
      ],
      secondaryContents: { musicPlaylistShelfRenderer: { contents } },
    },
  },
});

test('reads a playlist and asks for the rest of a long one', () => {
  const page = parsePlaylist('PL1', playlist([item('a'), next('token')]));
  expect(page.more).toBe('token');
  expect(page.playlist).toMatchObject({
    id: 'PL1',
    title: 'Evening',
    about: 'Private, 2026',
    size: '2 songs, 7 minutes',
    partial: true,
  });
  expect(page.playlist.rows).toEqual([
    {
      id: 'a',
      key: 'set-a',
      title: 'Song a',
      artists: ['Oda Finch', 'Maren Vale'],
      artistIds: ['UC1', 'UC2'],
      album: 'Slow Tide',
      duration: 3725,
      art: 'https://yt3.googleusercontent.com/cover=w{size}-h{size}-l90-rj',
      explicit: false,
      liked: true,
      playable: true,
    },
  ]);
});

test('offers a sharper picture for a video', () => {
  const video = item('v', {
    thumbnail: thumbnail('https://i.ytimg.com/vi/abc-123/sddefault.jpg?s=1'),
  });
  const [read] = parsePlaylist('PL1', playlist([video])).playlist.rows;
  expect(read.art).toBe('https://i.ytimg.com/vi/abc-123/sddefault.jpg?s=1');
  expect(read.sharp).toBe('https://i.ytimg.com/vi/abc-123/maxresdefault.jpg');
});

test('leaves out what it cannot read and keeps the rest', () => {
  const { playlist: read } = parsePlaylist(
    'PL1',
    playlist([
      { somethingNew: {} },
      { musicResponsiveListItemRenderer: { flexColumns: 'moved' } },
      item('b'),
    ]),
  );
  expect(read.rows.map((row) => row.id)).toEqual(['b']);
  expect(read.partial).toBe(false);
});

test('marks songs that YouTube has greyed out', () => {
  const grey = item('c', {
    musicItemRendererDisplayPolicy:
      'MUSIC_ITEM_RENDERER_DISPLAY_POLICY_GREY_OUT',
  });
  expect(parsePlaylist('PL1', playlist([grey])).playlist.rows[0].playable).toBe(
    false,
  );
});

test('takes suggestions for what they are, not for more of the list', () => {
  const reply = {
    ...playlist([item('a')]),
    nextContinuationData: { continuation: 'suggestions' },
  };
  expect(parsePlaylist('PL1', reply).more).toBeUndefined();
});

test('reads the next part of a long playlist, wherever YouTube puts it', () => {
  const reply = {
    onResponseReceivedActions: [
      { clickTrackingParams: 'x' },
      {
        appendContinuationItemsAction: {
          continuationItems: [item('d'), item('e'), next('last'), {}],
        },
      },
    ],
  };
  const { rows, more } = parseMore(reply);
  expect(rows.map((row) => row.id)).toEqual(['d', 'e']);
  expect(more).toBe('last');
});

test('reads the library without the "New playlist" card', () => {
  const card = (browseId: string | undefined, title: string) => ({
    musicTwoRowItemRenderer: {
      title: runs(title),
      subtitle: runs('Oda Finch', ' • ', '24 songs'),
      navigationEndpoint: { browseEndpoint: { browseId } },
      thumbnailRenderer: thumbnail('https://www.gstatic.com/liked.png'),
      subtitleBadges: [{ icon: { iconType: 'KEEP' } }],
    },
  });
  const items = [
    card(undefined, 'New playlist'),
    card('VLLM', 'Liked Music'),
    card('MPSP1', 'A podcast'),
  ];
  const reply = { contents: { gridRenderer: { items } } };
  const about = 'Oda Finch · 24 songs';
  expect(parseLibrary('playlists', reply).cards).toEqual([
    { kind: 'playlist', id: 'LM', title: 'Liked Music', about },
  ]);
});

test('knows which playlists can be edited', () => {
  const card = (browseId: string, menu: object) => ({
    musicTwoRowItemRenderer: {
      title: runs(browseId),
      navigationEndpoint: { browseEndpoint: { browseId } },
      menu: { menuRenderer: { items: [menu] } },
    },
  });
  const edit = { playlistEditorEndpoint: { playlistId: 'PL1' } };
  const items = [
    card('VLPL1', { menuNavigationItemRenderer: { navigationEndpoint: edit } }),
    card('VLPL2', { menuServiceItemRenderer: {} }),
  ];
  const reply = { contents: { gridRenderer: { items } } };
  const { cards } = parseLibrary('playlists', reply);
  expect(cards.map(({ own }) => own)).toEqual([true, undefined]);
});

test('reads what a playlist of your own says about itself', () => {
  const page = playlist([]);
  const [tab] = page.contents.twoColumnBrowseResultsRenderer.tabs;
  tab.musicResponsiveHeaderRenderer.secondSubtitle = runs('1 track');
  const form = { musicPlaylistEditHeaderRenderer: { privacy: 'UNLISTED' } };
  expect(parsePlaylist('PL1', { ...page, form }).playlist).toMatchObject({
    visibility: 'unlisted',
    // YouTube says tracks here and songs elsewhere.
    size: '1 song',
  });
  // It sends the same after a change.
  const reply = { status: 'STATUS_SUCCEEDED', newHeader: { ...page, form } };
  expect(parseChanged(reply)).toMatchObject({ title: 'Evening' });
  expect(() => parseChanged({ status: 'STATUS_FAILED' })).toThrow();
});

test('tells a song that was added from one that was there already', () => {
  const setVideoId = 'set-1';
  const added = [{ playlistEditVideoAddedResultData: { setVideoId } }];
  expect(
    parseAdded({ status: 'STATUS_SUCCEEDED', playlistEditResults: added }),
  ).toBe('set-1');
  const asks = [{ confirmDialogEndpoint: {} }];
  expect(parseAdded({ status: 'STATUS_FAILED', actions: asks })).toBe(null);
  expect(() => parseAdded({ status: 'STATUS_FAILED' })).toThrow('not added');
  expect(() => parseAdded({ actions: [{ signInEndpoint: {} }] })).toThrow(
    SignInNeeded,
  );
});

test('reads saved albums, with the name that YouTube saves them under', () => {
  const album = {
    musicTwoRowItemRenderer: {
      title: runs('Harbour Lights'),
      subtitle: runs('Album', ' • ', 'Maren Vale', ' • ', '2024'),
      navigationEndpoint: { browseEndpoint: { browseId: 'MPREb_1' } },
      thumbnailOverlay: { watchPlaylistEndpoint: { playlistId: 'OLAK5uy_1' } },
    },
  };
  const reply = { contents: { gridRenderer: { items: [album] } } };
  expect(parseLibrary('albums', reply).cards).toEqual([
    {
      kind: 'album',
      id: 'MPREb_1',
      title: 'Harbour Lights',
      label: 'Album',
      about: 'Maren Vale · 2024',
      playlistId: 'OLAK5uy_1',
    },
  ]);
});

test('reads followed artists piece by piece', () => {
  const person = (id: string) => ({
    musicResponsiveListItemRenderer: {
      flexColumns: [runs(`Artist ${id}`), runs('1.2m subscribers')].map(
        (text) => ({ musicResponsiveListItemFlexColumnRenderer: { text } }),
      ),
      navigationEndpoint: {
        browseEndpoint: { browseId: id, pageType: 'MUSIC_PAGE_TYPE_ARTIST' },
      },
    },
  });
  const continuations = [{ nextContinuationData: { continuation: 'next' } }];
  const first = parseLibrary('artists', {
    contents: {
      musicShelfRenderer: { contents: [person('UC1')], continuations },
    },
  });
  expect(first.cards).toEqual([
    {
      kind: 'artist',
      id: 'UC1',
      title: 'Artist UC1',
      about: '1.2m subscribers',
    },
  ]);
  expect(first.more).toBe('next');
  const last = parseLibrary('artists', {
    continuationContents: {
      musicShelfContinuation: { contents: [person('UC2')] },
    },
  });
  expect(last.cards.map(({ id }) => id)).toEqual(['UC2']);
  expect(last.more).toBeUndefined();
});

test('knows a library where nothing is saved from one it cannot read', () => {
  const none = { contents: { messageRenderer: { text: runs('Nothing') } } };
  expect(parseLibrary('albums', none)).toEqual({ cards: [] });
  expect(() => parseLibrary('albums', { contents: {} })).toThrow('No library');
});

test('tells the button that saves a list from the one that shuffles it', () => {
  const toggle = (iconType: string) => ({
    toggleButtonRenderer: {
      isToggled: true,
      defaultIcon: { iconType },
      endpoint: { target: { playlistId: 'OLAK5uy_1' } },
    },
  });
  const read = (iconType: string) => {
    const reply = {
      header: {
        musicResponsiveHeaderRenderer: {
          title: runs('Harbour Lights'),
          buttons: [toggle(iconType)],
        },
      },
    };
    return [parseAlbum('MPREb_1', reply), parsePlaylist('LM', reply)].map(
      ({ playlist }) => [playlist.saved, playlist.playlistId],
    );
  };
  expect(read('BOOKMARK_BORDER')).toEqual([
    [true, 'OLAK5uy_1'],
    [true, 'OLAK5uy_1'],
  ]);
  expect(read('MUSIC_SHUFFLE')).toEqual([
    [undefined, undefined],
    [undefined, undefined],
  ]);
});

test('says when YouTube wants a sign-in', () => {
  const reply = { contents: { messageRenderer: { signInEndpoint: {} } } };
  expect(() => parseLibrary('albums', reply)).toThrow(SignInNeeded);
  expect(() => parsePlaylist('PL1', reply)).toThrow(SignInNeeded);
  expect(() => parseMore(reply)).toThrow(SignInNeeded);
});

test('fails on a reply that has changed, and shows no empty page', () => {
  const changed = { contents: { newRenderer: { items: [item('a')] } } };
  expect(() => parsePlaylist('PL1', changed)).toThrow('No playlist');
  expect(() => parsePlaylist('PL1', null)).toThrow('No playlist');
  expect(() => parseArtist(changed)).toThrow('No artist');
  expect(() => parseMore(changed)).toThrow('No songs');
});

test('finds the lyrics', () => {
  const endpoint = (browseId: string, pageType: string) => ({
    browseEndpoint: {
      browseId,
      browseEndpointContextSupportedConfigs: { config: { pageType } },
    },
  });
  expect(
    parseLyricsPlace([
      endpoint('MPTR', 'MUSIC_PAGE_TYPE_TRACK_RELATED'),
      endpoint('MPLY', 'MUSIC_PAGE_TYPE_TRACK_LYRICS'),
    ]),
  ).toBe('MPLY');
  const words = {
    musicDescriptionShelfRenderer: { description: runs('One\nTwo') },
  };
  expect(parseLyrics(words)).toBe('One\nTwo');
  expect(parseLyrics({})).toBeNull();
});

const to = (browseId: string, pageType?: string) => ({
  navigationEndpoint: { browseEndpoint: { browseId, pageType } },
});
const artistLink = { text: 'Oda Finch', ...to('UC1') };
const albumLink = { text: 'Evening', ...to('MPREb_1') };
const dot = { text: ' • ' };
const listed = (columns: object[], extra: object = {}) => ({
  musicResponsiveListItemRenderer: {
    flexColumns: columns.map((text) => ({
      musicResponsiveListItemFlexColumnRenderer: { text },
    })),
    ...extra,
  },
});
const playable = (videoId: string, kind: string) => ({
  overlay: {
    content: {
      watchEndpoint: { videoId, musicVideoType: `MUSIC_VIDEO_TYPE_${kind}` },
    },
  },
});
const shelf = (title: string, contents: object[], more?: object) => ({
  musicCarouselShelfRenderer: {
    header: {
      musicCarouselShelfBasicHeaderRenderer: {
        title: runs(title),
        ...(more && { moreContentButton: { buttonRenderer: more } }),
      },
    },
    contents,
  },
});
const tile = (title: string, id: string, pageType?: string) => ({
  musicTwoRowItemRenderer: {
    title: runs(title),
    subtitle: runs('Album', ' • ', '2021'),
    ...to(id, pageType),
  },
});

test('reads an album, whose songs share what is at the top', () => {
  const reply = {
    header: {
      musicResponsiveHeaderRenderer: {
        title: runs('Evening'),
        subtitle: runs('Album', ' • ', '2021'),
        secondSubtitle: runs('2 songs', ' • ', '7 minutes'),
        straplineTextOne: { runs: [artistLink] },
        thumbnail: thumbnail('https://yt3.googleusercontent.com/a=w1'),
      },
    },
    songs: {
      musicShelfRenderer: {
        contents: [
          listed([runs('One'), {}, runs('3m plays')], {
            playlistItemData: { videoId: 'v1' },
            index: runs('4'),
          }),
          listed(
            [runs('Two'), { runs: [{ text: 'Guest', ...to('UC2') }] }, {}],
            { playlistItemData: { videoId: 'v2' } },
          ),
        ],
      },
    },
    more: [shelf('Other versions', [tile('Evening (Live)', 'MPREb_2')])],
  };
  const { playlist: album } = parseAlbum('MPREb_1', reply);
  expect(album).toMatchObject({
    title: 'Evening',
    about: 'Album · 2021',
    size: '2 songs, 7 minutes',
    album: { artists: ['Oda Finch'], artistIds: ['UC1'] },
    shelves: [{ title: 'Other versions', cards: [{ id: 'MPREb_2' }] }],
  });
  expect(album.rows).toMatchObject([
    { artists: ['Oda Finch'], number: 4, plays: '3m plays', art: album.art },
    { artists: ['Guest'], artistIds: ['UC2'], number: 2, albumId: 'MPREb_1' },
  ]);
});

test('reads an artist, and leaves videos out', () => {
  const reply = {
    header: {
      musicImmersiveHeaderRenderer: {
        title: runs('Oda Finch'),
        monthlyListenerCount: runs('2m monthly audience'),
        thumbnail: thumbnail('https://yt3.googleusercontent.com/b=w540-h225'),
      },
    },
    contents: [
      {
        musicShelfRenderer: {
          title: { runs: [{ text: 'Top songs', ...to('VLOLAK') }] },
          contents: [
            listed(
              [
                runs('One'),
                { runs: [artistLink] },
                runs('3m plays'),
                { runs: [albumLink] },
              ],
              { playlistItemData: { videoId: 'v1' } },
            ),
          ],
        },
      },
      shelf('Albums', [tile('Evening', 'MPREb_1')], to('MPAD1')),
      shelf('Videos', [
        { musicTwoRowItemRenderer: { title: runs('Clip'), ...to('') } },
      ]),
    ],
  };
  expect(parseArtist(reply)).toMatchObject({
    title: 'Oda Finch',
    banner: 'https://yt3.googleusercontent.com/b=w2560-l90-rj',
    audience: '2m monthly audience',
    songsId: 'OLAK',
    songs: [{ album: 'Evening', albumId: 'MPREb_1', plays: '3m plays' }],
    shelves: [{ title: 'Albums', more: 'grid/MPAD1//Albums' }],
  });
  expect(parseArtist(reply).shelves).toHaveLength(1);
  expect(() => parseArtist({})).toThrow('No artist');
});

test('puts an artist’s shelves in order, without playlists that repeat albums', () => {
  const about = (tile: object, ...words: string[]) => ({
    musicTwoRowItemRenderer: {
      ...(tile as { musicTwoRowItemRenderer: object }).musicTwoRowItemRenderer,
      subtitle: runs(...words.flatMap((w, i) => (i ? [' • ', w] : [w]))),
    },
  });
  const playlist = (title: string, id: string) =>
    about(
      {
        musicTwoRowItemRenderer: {
          title: runs(title),
          ...to(id, 'MUSIC_PAGE_TYPE_PLAYLIST'),
        },
      },
      'Playlist',
      'Oda Finch',
    );
  const read = (singleYear: string) =>
    parseArtist({
      header: { musicImmersiveHeaderRenderer: { title: runs('Oda Finch') } },
      contents: [
        shelf('Von Oda Finch', [
          playlist('Oda Finch - EVENING', 'VLPL1'),
          playlist('Live at home', 'VLPL2'),
        ]),
        shelf('Singles', [
          about(tile('Lantern', 'MPREb_2'), 'Single', singleYear),
        ]),
        shelf('Alben', [about(tile('Evening', 'MPREb_1'), '2025')]),
      ],
    });
  const artist = read('2026');
  expect(artist.latest?.title).toBe('Lantern');
  expect(read('2025').latest?.title).toBe('Evening');
  expect(artist.shelves.map(({ title, large }) => [title, large])).toEqual([
    ['Alben', true],
    ['Singles', undefined],
    ['Von Oda Finch', undefined],
  ]);
  expect(artist.shelves[2].cards.map(({ id }) => id)).toEqual(['PL2']);
});

test('sorts search results by kind, without people’s profiles', () => {
  const section = (item: object) => ({
    itemSectionRenderer: { contents: [item] },
  });
  const says = (...parts: string[]) =>
    runs(...parts.flatMap((part, i) => (i ? [' • ', part] : [part])));
  const reply = {
    contents: {
      sectionListRenderer: {
        contents: [
          {
            musicCardShelfRenderer: {
              title: {
                runs: [
                  { text: 'Oda Finch', ...to('UC1', 'MUSIC_PAGE_TYPE_ARTIST') },
                ],
              },
              subtitle: says('Artist', '2m monthly audience'),
            },
          },
          section(
            listed(
              [runs('Oda Finch'), says('Artist', '2m monthly audience')],
              to('UC1', 'MUSIC_PAGE_TYPE_ARTIST'),
            ),
          ),
          section(
            listed(
              [runs('Evening'), says('Album', 'Oda Finch', '2021')],
              to('MPREb_1'),
            ),
          ),
          section(
            listed(
              [runs('odafan'), says('Profile', '@odafan')],
              to('UC9', 'MUSIC_PAGE_TYPE_USER_CHANNEL'),
            ),
          ),
          section(
            listed(
              [runs('On touring'), says('Episode', '5 Apr', 'The Talk')],
              playable('v5', 'PODCAST_EPISODE'),
            ),
          ),
        ],
      },
    },
    note: { showingResultsForRenderer: { correctedQuery: runs('oda finch') } },
  };
  const songs = {
    musicShelfRenderer: {
      contents: [
        listed(
          [
            runs('One'),
            { runs: [artistLink, dot, albumLink, dot, { text: '3:07' }] },
            runs('3m plays'),
          ],
          { playlistItemData: { videoId: 'v1' } },
        ),
      ],
    },
  };
  expect(parseSearch('all', reply, songs)).toMatchObject({
    corrected: 'oda finch',
    top: { kind: 'artist', label: 'Artist', about: '2m monthly audience' },
    songs: [{ title: 'One', artists: ['Oda Finch'], duration: 187 }],
    cards: {
      // It is the top result already.
      artists: [],
      albums: [{ id: 'MPREb_1', about: 'Oda Finch · 2021' }],
      episodes: [
        { id: 'v5', song: { kind: 'episode', artists: ['The Talk'] } },
      ],
    },
  });
  expect(() => parseSearch('all', {})).toThrow('No results');
});

test('reads suggestions', () => {
  const reply = {
    contents: [
      {
        searchSuggestionsSectionRenderer: {
          contents: [
            {
              searchSuggestionRenderer: {
                navigationEndpoint: { searchEndpoint: { query: 'slow tide' } },
              },
            },
            listed(
              [
                runs('Slow Tide'),
                { runs: [{ text: 'Song' }, dot, artistLink] },
              ],
              playable('v1', 'ATV'),
            ),
          ],
        },
      },
    ],
  };
  expect(parseSuggestions(reply)).toMatchObject({
    texts: ['slow tide'],
    cards: [{ kind: 'song', id: 'v1', song: { artistIds: ['UC1'] } }],
  });
});

// With a search history, the signed-in reply puts them on a shelf instead.
test('reads suggestions that come on a shelf, with the history', () => {
  const offer = (name: string, query: string) => ({
    [name]: { navigationEndpoint: { searchEndpoint: { query } } },
  });
  const reply = {
    contents: [
      {
        sectionListRenderer: {
          contents: [
            {
              musicShelfRenderer: {
                contents: [
                  offer('historySuggestionRenderer', 'slow tide'),
                  offer('searchSuggestionRenderer', 'slow tide live'),
                ],
              },
            },
          ],
        },
      },
    ],
  };
  expect(parseSuggestions(reply).texts).toEqual([
    'slow tide',
    'slow tide live',
  ]);
});

test('reads a radio, without the song that it started from', () => {
  /** The menu offers the opposite of what a song has. */
  const heart = (...statuses: string[]) =>
    statuses.map((status) => ({ likeEndpoint: { status } }));
  const entry = (videoId: string, liked = false) => ({
    playlistPanelVideoRenderer: {
      videoId,
      menu: liked ? heart('INDIFFERENT', 'LIKE') : heart('LIKE', 'INDIFFERENT'),
      title: runs(`Song ${videoId}`),
      longBylineText: { runs: [artistLink, dot, albumLink, dot] },
      lengthText: runs('4:09'),
    },
  });
  const radio = {
    playlistPanelRenderer: {
      contents: [
        entry('v1'),
        { playlistPanelVideoWrapperRenderer: { primaryRenderer: entry('v2') } },
        entry('v3', true),
      ],
    },
  };
  expect(parseRadio('v1', radio)).toMatchObject([
    {
      id: 'v2',
      artists: ['Oda Finch'],
      albumId: 'MPREb_1',
      duration: 249,
      liked: false,
    },
    { id: 'v3', liked: true },
  ]);
});

test('reads a full shelf', () => {
  const grid = { gridRenderer: { items: [tile('Evening', 'MPREb_1')] } };
  expect(parseGrid(grid).cards).toMatchObject([{ kind: 'album' }]);
  expect(() => parseGrid({})).toThrow('Nothing');
});

test('reads recommendations, without videos and podcasts', () => {
  const runs = (words: string, browseId?: string) => ({
    runs: [
      {
        text: words,
        ...(browseId && {
          navigationEndpoint: { browseEndpoint: { browseId } },
        }),
      },
    ],
  });
  const overlay = (videoId: string, musicVideoType: string) => ({
    play: { videoId, type: { musicVideoType } },
  });
  const cover = (title: string, browseId: string) => ({
    musicTwoRowItemRenderer: {
      title: runs(title),
      subtitle: runs('Album'),
      navigationEndpoint: { browseEndpoint: { browseId } },
    },
  });
  const tune = (title: string, type: string) => ({
    musicTwoRowItemRenderer: {
      title: runs(title),
      subtitle: runs('Song'),
      thumbnailOverlay: overlay(title, type),
    },
  });
  const line = (title: string, type: string) => ({
    musicResponsiveListItemRenderer: {
      playlistItemData: { videoId: title },
      overlay: overlay(title, type),
      flexColumns: [title, 'Somebody'].map((words) => ({
        musicResponsiveListItemFlexColumnRenderer: { text: runs(words) },
      })),
    },
  });
  const shelf = (title: object, strapline: string, contents: object[]) => ({
    musicCarouselShelfRenderer: {
      header: {
        musicCarouselShelfBasicHeaderRenderer: {
          title,
          strapline: runs(strapline),
        },
      },
      contents,
    },
  });
  const song = 'MUSIC_VIDEO_TYPE_ATV';
  const video = 'MUSIC_VIDEO_TYPE_OMV';
  const contents = [
    shelf(runs('Listen again', 'FEmusic_listen_again'), 'SOMEBODY', [
      cover('An album', 'MPREb_1'),
      tune('a-song', song),
      tune('a-video', video),
      cover('A podcast', 'MPSP1'),
    ]),
    shelf(runs('Oda Finch', 'UC1'), 'SIMILAR TO', [cover('A', 'MPREb_2')]),
    shelf(runs('Quick picks'), '', [line('b', song), line('c', video)]),
    shelf(runs('Only videos'), '', [line('d', video)]),
  ];
  const { shelves, more } = parseHome({
    contents: {
      sectionListRenderer: {
        contents,
        continuations: [{ nextContinuationData: { continuation: 'next' } }],
      },
    },
  });
  expect(more).toBe('next');
  expect(
    shelves.map(({ title, over, cards, songs }) => [
      title,
      over,
      (songs ?? cards).map((one) => one.title),
    ]),
  ).toEqual([
    ['Listen again', undefined, ['An album', 'a-song']],
    ['Oda Finch', 'Similar to', ['A']],
    ['Quick picks', undefined, ['b']],
  ]);
  const rest = { continuationContents: { sectionListContinuation: {} } };
  expect(parseHome(rest)).toEqual({ shelves: [] });
  expect(() => parseHome({})).toThrow();
});

test('puts Explore together, whatever is missing from it', () => {
  const words = (value: string) => ({ runs: [{ text: value }] });
  const go = (browseId: string, params?: string) => ({
    browseEndpoint: { browseId, ...(params && { params }) },
  });
  const cover = (title: string, browseId: string, pageType = '') => ({
    musicTwoRowItemRenderer: {
      title: words(title),
      subtitle: words('About it'),
      navigationEndpoint: { ...go(browseId), pageType },
    },
  });
  const shelf = (title: string, more: object | null, contents: object[]) => ({
    musicCarouselShelfRenderer: {
      header: {
        musicCarouselShelfBasicHeaderRenderer: {
          title: words(title),
          ...(more && {
            moreContentButton: { buttonRenderer: { navigationEndpoint: more } },
          }),
        },
      },
      contents,
    },
  });
  const page = (...contents: object[]) => ({
    contents: { sectionListRenderer: { contents } },
  });
  const song = {
    musicResponsiveListItemRenderer: {
      playlistItemData: { videoId: 'v' },
      overlay: { videoId: 'v', musicVideoType: 'MUSIC_VIDEO_TYPE_OMV' },
      flexColumns: ['A hit', 'Somebody'].map((title) => ({
        musicResponsiveListItemFlexColumnRenderer: { text: words(title) },
      })),
    },
  };
  const first = page(
    { gridRenderer: { items: [] } },
    shelf('New', go('FEmusic_new_releases_albums'), [cover('A', 'MPREb_1')]),
    shelf('Trending', go('VLchart'), [song]),
    shelf('Videos', go('FEmusic_new_releases_videos'), []),
  );
  const alone = parseExplore(first);
  expect(alone).toMatchObject({
    first: [],
    albums: { title: 'New', cards: [{ id: 'MPREb_1' }], large: true },
    charts: [{ title: 'Trending', songs: [{ id: 'v' }], more: 'chart' }],
    moods: [],
  });
  expect(alone.artists).toBeUndefined();

  const button = (title: string, params?: string) => ({
    musicNavigationButtonRenderer: {
      buttonText: words(title),
      clickCommand: go('FEmusic_moods_and_genres_category', params),
    },
  });
  const all = parseExplore(
    first,
    page({ gridRenderer: { items: [cover('Released', 'VLnew')] } }),
    page(
      shelf('Video charts', null, [cover('Top 100', 'VLtop')]),
      shelf('Top artists', null, [
        cover('Oda Finch', 'UC1', 'MUSIC_PAGE_TYPE_ARTIST'),
      ]),
    ),
    page({
      gridRenderer: {
        header: { gridHeaderRenderer: { title: words('Moods') } },
        items: [button('Chill', 'abc'), button('Broken')],
      },
    }),
  );
  expect(all.first).toMatchObject([{ kind: 'playlist', id: 'new' }]);
  expect(all.artists).toMatchObject({
    title: 'Top artists',
    cards: [{ id: 'UC1' }],
  });
  expect(all.moods).toEqual([
    { title: 'Moods', moods: [{ title: 'Chill', params: 'abc' }] },
  ]);
  expect(() => parseExplore(page())).toThrow();

  const many = Array.from({ length: 30 }, (_, i) => cover(`${i}`, `VL${i}`));
  const mood = parseMood(
    page(
      shelf('Coffee', go('FEmusic_moods_and_genres_category', 'x/y='), many),
      shelf('Playlists', null, many),
    ),
    210,
  );
  expect(mood.shelves.map(({ cards }) => cards.length)).toEqual([20, 30]);
  expect(readPlace(mood.shelves[0].more!)).toEqual({
    kind: 'mood',
    params: 'x/y=',
    hue: 210,
    title: 'Coffee',
  });
});

test('says when YouTube wants a sign-in before it saves something', () => {
  expect(() => parseDone({ actions: [{ signInEndpoint: {} }] })).toThrow(
    SignInNeeded,
  );
  expect(() => parseDone({ actions: [] })).not.toThrow();
});

test('reads account name, handle and photo from the account menu', () => {
  const profile = parseAccount({
    actions: [
      {
        openPopupAction: {
          popup: {
            multiPageMenuRenderer: {
              header: {
                activeAccountHeaderRenderer: {
                  accountName: { runs: [{ text: 'Maren Vale' }] },
                  channelHandle: { runs: [{ text: '@marenvale' }] },
                  accountPhoto: {
                    thumbnails: [
                      { url: 'https://lh3.googleusercontent.com/a/photo=s88' },
                    ],
                  },
                },
              },
            },
          },
        },
      },
    ],
  });
  expect(profile).toEqual({
    name: 'Maren Vale',
    handle: '@marenvale',
    avatar: 'https://lh3.googleusercontent.com/a/photo=w{size}-h{size}-l90-rj',
  });
  expect(parseAccount({})).toEqual({});
});

test('keeps video IDs in mixed and filtered search, including two performances of one title', () => {
  const live = listed(
    [runs('One'), runs('Video', ' • ', 'Oda Finch', ' • ', '3:11')],
    playable('live', 'OMV'),
  );
  const session = listed(
    [
      {
        runs: [
          {
            text: 'One',
            navigationEndpoint: {
              watchEndpoint: {
                videoId: 'session',
                musicVideoType: 'MUSIC_VIDEO_TYPE_UGC',
              },
            },
          },
        ],
      },
      runs('Oda Finch'),
    ],
    {
      fixedColumns: [
        { musicResponsiveListItemFixedColumnRenderer: { text: runs('4:02') } },
      ],
    },
  );
  const reply = (items: object[]) => ({
    contents: {
      sectionListRenderer: {
        contents: [{ musicShelfRenderer: { contents: items } }],
      },
    },
  });
  const mixed = parseSearch(
    'all',
    reply([
      live,
      listed([runs('One'), runs('Song')], playable('studio', 'ATV')),
    ]),
    reply([item('studio')]),
  );
  expect(mixed.cards.videos).toMatchObject([
    {
      kind: 'video',
      id: 'live',
      song: { id: 'live', duration: 191, artists: ['Oda Finch'] },
    },
  ]);
  expect(mixed.songs[0].id).toBe('studio');
  const filtered = parseSearch('videos', reply([live, session]));
  expect(filtered.songs).toEqual([]);
  expect(filtered.cards.videos.map((one) => one.song?.id)).toEqual([
    'live',
    'session',
  ]);
  expect(filtered.cards.videos[1].song).toMatchObject({
    title: 'One',
    artists: ['Oda Finch'],
    duration: 242,
  });
});

test('shows open by browse ID and play episodes by video ID across pages', () => {
  const show = {
    musicTwoRowItemRenderer: {
      title: runs('Weather'),
      navigationEndpoint: { browseEndpoint: { browseId: 'MPSPcloud' } },
    },
  };
  expect(
    parseLibrary('podcasts', { gridRenderer: { items: [show] } }).cards[0],
  ).toMatchObject({ kind: 'podcast', id: 'MPSPcloud' });
  expect(
    parseSearch('all', {
      contents: {
        sectionListRenderer: {
          contents: [{ musicShelfRenderer: { contents: [show] } }],
        },
      },
    }).cards.podcasts,
  ).toHaveLength(1);
  const shelf = {
    contents: [
      {
        musicMultiRowListItemRenderer: {
          title: runs('Rain'),
          onTap: { watchEndpoint: { videoId: 'rain' } },
          playbackProgress: {
            musicPlaybackProgressRenderer: {
              durationText: runs(' • ', '1 hr 2 min'),
            },
          },
        },
      },
    ],
    continuations: [{ nextContinuationData: { continuation: 'next' } }],
  };
  const page = parseShow('MPSPcloud', {
    musicResponsiveHeaderRenderer: { title: runs('Weather') },
    musicShelfRenderer: shelf,
  });
  expect(page.more).toBe('next');
  expect(page.playlist.rows[0]).toMatchObject({
    kind: 'episode',
    id: 'rain',
    artists: ['Weather'],
    duration: 3720,
  });
  expect(
    parseMore(
      { continuationContents: { musicShelfContinuation: shelf } },
      'Weather',
    ).rows,
  ).toEqual(page.playlist.rows);
  expect(
    parseNewEpisodes({
      musicPlaylistShelfRenderer: { contents: [item('rain')] },
    })[0]?.kind,
  ).toBe('episode');
  expect(
    parseNewEpisodes({
      musicShelfRenderer: {
        contents: [
          {
            musicMultiRowListItemRenderer: {
              title: runs('Drizzle'),
              secondTitle: runs('Weather'),
              onTap: { watchEndpoint: { videoId: 'drizzle' } },
              playbackProgress: {
                musicPlaybackProgressRenderer: {
                  durationText: runs('45 sec'),
                },
              },
            },
          },
        ],
      },
    })[0],
  ).toMatchObject({
    kind: 'episode',
    id: 'drizzle',
    artists: ['Weather'],
    duration: 45,
  });
});

test('keeps recommended shows and episodes, and leaves other parts out', () => {
  const runs = (...all: string[]) => ({ runs: all.map((text) => ({ text })) });
  const part = (title: string, contents: unknown[]) => ({
    musicCarouselShelfRenderer: {
      header: {
        musicCarouselShelfBasicHeaderRenderer: { title: runs(title) },
      },
      contents,
    },
  });
  const found = parsePodcastDiscover({
    contents: [
      part('Popular shows', [
        {
          musicTwoRowItemRenderer: {
            title: runs('Weather'),
            navigationEndpoint: { browseEndpoint: { browseId: 'MPSPcloud' } },
          },
        },
      ]),
      part('Popular episodes', [
        {
          musicMultiRowListItemRenderer: {
            title: runs('Rain'),
            secondTitle: runs('Weather'),
            onTap: { watchEndpoint: { videoId: 'rain' } },
            subtitle: runs('439K views', ' • ', '1d ago'),
            description: runs('All about rain.'),
          },
        },
      ]),
      part('Nothing to show', []),
    ],
  });
  expect(found.map(({ title }) => title)).toEqual([
    'Popular shows',
    'Popular episodes',
  ]);
  expect(found[0].cards[0]).toMatchObject({ kind: 'podcast', id: 'MPSPcloud' });
  expect(found[1].songs[0]).toMatchObject({
    id: 'rain',
    artists: ['Weather'],
    when: '1d ago',
    about: 'All about rain.',
  });
});

test('reads chapters once, from the first panel that has them', () => {
  const chapter = (title: string, start?: number) => ({
    macroMarkersListItemRenderer: {
      title: { simpleText: title },
      onTap: { watchEndpoint: { startTimeSeconds: start } },
    },
  });
  const panel = {
    engagementPanelSectionListRenderer: {
      content: [chapter('Intro'), chapter('News', 90)],
    },
  };
  expect(parseChapters({ engagementPanels: [panel, panel] })).toEqual([
    { time: 0, title: 'Intro' },
    { time: 90, title: 'News' },
  ]);
  expect(parseChapters({})).toEqual([]);
});

test('marks OMV and UGC videos in playlists, shelves and radio, leaving album rows audio-only', () => {
  const words = (text: string) => ({ runs: [{ text }] });
  const rowItem = (videoId: string, musicVideoType?: string) => ({
    musicResponsiveListItemRenderer: {
      playlistItemData: { videoId },
      ...(musicVideoType && { overlay: { videoId, musicVideoType } }),
      flexColumns: [`Track ${videoId}`, 'Oda Finch'].map((title) => ({
        musicResponsiveListItemFlexColumnRenderer: { text: words(title) },
      })),
    },
  });

  const pl = parsePlaylist(
    'PL1',
    playlist([
      rowItem('omv', 'MUSIC_VIDEO_TYPE_OMV'),
      rowItem('ugc', 'MUSIC_VIDEO_TYPE_UGC'),
      rowItem('atv', 'MUSIC_VIDEO_TYPE_ATV'),
      rowItem('plain'),
    ]),
  ).playlist.rows;
  expect(pl.map(({ id, kind }) => [id, kind])).toEqual([
    ['omv', 'video'],
    ['ugc', 'video'],
    ['atv', undefined],
    ['plain', undefined],
  ]);

  const albumReply = {
    contents: {
      twoColumnBrowseResultsRenderer: {
        tabs: [
          {
            tabRenderer: {
              content: {
                sectionListRenderer: {
                  contents: [
                    {
                      musicResponsiveHeaderRenderer: {
                        title: words('Harbour Lights'),
                      },
                    },
                  ],
                },
              },
            },
          },
        ],
        secondaryContents: {
          sectionListRenderer: {
            contents: [
              {
                musicShelfRenderer: {
                  contents: [rowItem('track1')],
                },
              },
            ],
          },
        },
      },
    },
  };
  const album = parseAlbum('MPREb_1', albumReply).playlist.rows;
  expect(album).toHaveLength(1);
  expect(album[0].kind).toBeUndefined();

  const exploreReply = {
    contents: {
      sectionListRenderer: {
        contents: [
          {
            musicCarouselShelfRenderer: {
              header: {
                musicCarouselShelfBasicHeaderRenderer: {
                  title: words('Trending'),
                  moreContentButton: {
                    buttonRenderer: {
                      navigationEndpoint: {
                        browseEndpoint: { browseId: 'VLchart' },
                      },
                    },
                  },
                },
              },
              contents: [
                rowItem('chart-omv', 'MUSIC_VIDEO_TYPE_OMV'),
                rowItem('chart-ugc', 'MUSIC_VIDEO_TYPE_UGC'),
                rowItem('chart-atv', 'MUSIC_VIDEO_TYPE_ATV'),
              ],
            },
          },
        ],
      },
    },
  };
  const charts = parseExplore(exploreReply).charts;
  expect((charts[0].songs ?? []).map(({ id, kind }) => [id, kind])).toEqual([
    ['chart-omv', 'video'],
    ['chart-ugc', 'video'],
    ['chart-atv', undefined],
  ]);

  const radioEntry = (videoId: string, musicVideoType?: string) => ({
    playlistPanelVideoRenderer: {
      videoId,
      title: words(`Radio ${videoId}`),
      longBylineText: words('Oda Finch'),
      lengthText: words('3:20'),
      ...(musicVideoType && { navigationEndpoint: { musicVideoType } }),
    },
  });
  const radio = parseRadio('seed', {
    playlistPanelRenderer: {
      contents: [
        radioEntry('r-omv', 'MUSIC_VIDEO_TYPE_OMV'),
        radioEntry('r-ugc', 'MUSIC_VIDEO_TYPE_UGC'),
        radioEntry('r-atv', 'MUSIC_VIDEO_TYPE_ATV'),
        radioEntry('r-plain'),
      ],
    },
  });
  expect(radio.map(({ id, kind }) => [id, kind])).toEqual([
    ['r-omv', 'video'],
    ['r-ugc', 'video'],
    ['r-atv', undefined],
    ['r-plain', undefined],
  ]);
});
