import { gridPlace, moodPlace, type Only } from '@/engine/places';

import type {
  Artist,
  Card,
  Chapter,
  Explore,
  Grid,
  Home,
  LibraryPart,
  Page,
  Playlist,
  PlaylistHead,
  Results,
  Podcasts,
  Row,
  Shelf,
  Song,
  Suggestions,
  Visibility,
} from '@/engine/types';

/**
 * Turns YouTube's replies into Cadence's own data. Replies are not documented
 * and change, so nothing here assumes that a field exists: an item it cannot
 * read is left out, and the rest carries on.
 */

type Json = unknown;

const get = (from: Json, path: string): Json =>
  path
    .split('.')
    .reduce<Json>(
      (value, key) =>
        value !== null && typeof value === 'object'
          ? (value as Record<string, Json>)[key]
          : undefined,
      from,
    );

const list = (value: Json): Json[] => (Array.isArray(value) ? value : []);

const string = (value: Json): string | undefined =>
  typeof value === 'string' && value !== '' ? value : undefined;

const text = (value: Json): string =>
  list(get(value, 'runs'))
    .map((run) => string(get(run, 'text')) ?? '')
    .join('');

/** Every value stored under a name, however deep. */
const findAll = (from: Json, name: string): Json[] => {
  const found: Json[] = [];
  const look = (value: Json) => {
    if (value === null || typeof value !== 'object') return;
    for (const [key, inner] of Object.entries(value)) {
      if (key === name) found.push(inner);
      look(inner);
    }
  };
  look(from);
  return found;
};

const seconds = (clock: string): number =>
  clock.split(':').reduce((total, part) => total * 60 + (Number(part) || 0), 0);

/** The address of the largest image, with a gap where the size goes. */
const image = (from: Json): string | undefined => {
  const largest = list(
    get(from, 'musicThumbnailRenderer.thumbnail.thumbnails'),
  ).at(-1);
  const address = string(get(largest, 'url'));
  // These are YouTube's own drawings for lists without a cover.
  if (!address || /gstatic\.com.*(empty|liked)/.test(address)) return undefined;
  if (!/googleusercontent\.com|ggpht\.com/.test(address)) return address;
  return `${address.replace(/=[^/=]*$/, '')}=w{size}-h{size}-l90-rj`;
};

/**
 * Videos come with a small picture. Most have a larger one that YouTube does
 * not mention, so the interface has to try it.
 */
const sharpImage = (art: string | undefined): string | undefined => {
  const id = art?.match(/^https:\/\/i\.ytimg\.com\/vi\/([\w-]+)\//)?.[1];
  return id && `https://i.ytimg.com/vi/${id}/maxresdefault.jpg`;
};

/** YouTube counts the same things as songs in one place and tracks in another. */
const inSongs = (words: string): string =>
  words.replace(/^([\d,.]+) track(s?)$/, '$1 song$2');

const browseId = (from: Json): string | undefined =>
  string(get(from, 'navigationEndpoint.browseEndpoint.browseId'));

/** A line such as "Song • Oda Finch & Maren Vale • Evening • 3:07". */
const byline = (line: Json) => {
  const parts: { text: string; id?: string }[][] = [[]];
  for (const run of list(get(line, 'runs'))) {
    const words = string(get(run, 'text')) ?? '';
    if (words.trim() === '•') parts.push([]);
    else parts.at(-1)!.push({ text: words, id: browseId(run) });
  }
  const words = parts
    .map((part) =>
      part
        .map((run) => run.text)
        .join('')
        .trim(),
    )
    .filter(Boolean);
  const runs = parts.flat();
  // Artists alternate with separators: "A", " & ", "B".
  const artists = runs.filter((run) => /^(MPLA)?UC/.test(run.id ?? ''));
  return {
    words,
    artists: artists.map((run) => run.text),
    artistIds: artists.map((run) => run.id!.replace(/^MPLA/, '')),
    album: runs.find((run) => run.id?.startsWith('MPRE')),
    // Not a link: there are albums with a name like "4:44".
    clock: parts
      .filter((part) => part.every((run) => !run.id))
      .map((part) =>
        part
          .map((run) => run.text)
          .join('')
          .trim(),
      )
      .find((word) => /^\d+(:\d\d)+$/.test(word)),
  };
};

type Reading = {
  /** The third column says how often it was played, not the album. */
  plays?: boolean;
};

/** Rows of a list say so. Everywhere else there is only the menu, where what
 *  the heart would do next tells what it is now. */
const hasHeart = (menu: Json): boolean => {
  const status = findAll(menu, 'likeStatus')[0];
  if (status) return status === 'LIKE';
  return get(findAll(menu, 'likeEndpoint')[0], 'status') === 'INDIFFERENT';
};

const itemKind = (item: Json): Song['kind'] => {
  const type = findAll(item, 'musicVideoType')[0];
  if (type === 'MUSIC_VIDEO_TYPE_PODCAST_EPISODE') return 'episode';
  if (type === 'MUSIC_VIDEO_TYPE_OMV' || type === 'MUSIC_VIDEO_TYPE_UGC')
    return 'video';
  return undefined;
};

const row = (item: Json, reading: Reading = {}): Row | null => {
  const id =
    string(get(item, 'playlistItemData.videoId')) ??
    string(findAll(get(item, 'overlay'), 'videoId')[0]);
  const columns = list(get(item, 'flexColumns')).map((column) =>
    get(column, 'musicResponsiveListItemFlexColumnRenderer.text'),
  );
  const title = text(columns[0]);
  if (!id || !title) return null;

  const line = byline(columns[1]);
  const artists =
    line.artists.length > 0 ? line.artists : [line.words[0] ?? ''];
  const linked = columns.map((column) => byline(column).album).find(Boolean);
  const album = linked?.text ?? (reading.plays ? '' : text(columns[2]));
  const plays = reading.plays ? text(columns[2]) : '';
  const art = image(get(item, 'thumbnail'));
  const sharp = sharpImage(art);
  const clock = text(
    get(item, 'fixedColumns.0.musicResponsiveListItemFixedColumnRenderer.text'),
  );

  const kind = itemKind(item);
  return {
    id,
    ...(kind && { kind }),
    key: string(get(item, 'playlistItemData.playlistSetVideoId')) ?? id,
    title,
    artists: artists.filter((name) => name !== ''),
    ...(line.artistIds.length > 0 && { artistIds: line.artistIds }),
    ...(album && { album }),
    ...(linked && { albumId: linked.id }),
    ...(plays && { plays }),
    duration: seconds(clock || (line.clock ?? '')),
    art,
    ...(sharp && { sharp }),
    explicit: findAll(get(item, 'badges'), 'iconType').includes(
      'MUSIC_EXPLICIT_BADGE',
    ),
    liked: hasHeart(get(item, 'menu')),
    playable:
      get(item, 'musicItemRendererDisplayPolicy') !==
      'MUSIC_ITEM_RENDERER_DISPLAY_POLICY_GREY_OUT',
  };
};

const pageKinds: [string, Card['kind']][] = [
  ['MPRE', 'album'],
  ['VL', 'playlist'],
  ['MPSP', 'podcast'],
];

/** `null` for people's profiles, and for anything new. */
const pageKind = (item: Json, id: string): Card['kind'] | null => {
  const type = findAll(get(item, 'navigationEndpoint'), 'pageType')[0];
  if (type === 'MUSIC_PAGE_TYPE_PODCAST_SHOW_DETAIL_PAGE') return 'podcast';
  if (type === 'MUSIC_PAGE_TYPE_ARTIST') return 'artist';
  return pageKinds.find(([start]) => id.startsWith(start))?.[1] ?? null;
};

const playKind = (type: Json): Card['kind'] =>
  type === 'MUSIC_VIDEO_TYPE_ATV'
    ? 'song'
    : type === 'MUSIC_VIDEO_TYPE_PODCAST_EPISODE'
      ? 'episode'
      : 'video';

/** One thing to open or play, from a list, a shelf or the top result. */
const card = (from: Json, labelled = false): Card | null => {
  const listed = get(from, 'musicResponsiveListItemRenderer');
  const top = get(from, 'musicCardShelfRenderer');
  const item = listed ?? top ?? get(from, 'musicTwoRowItemRenderer');
  const columns = list(get(listed, 'flexColumns')).map((column) =>
    get(column, 'musicResponsiveListItemFlexColumnRenderer.text'),
  );
  const heading = listed ? columns[0] : get(item, 'title');
  const line = byline(listed ? columns[1] : get(item, 'subtitle'));
  const title = text(heading);
  const link = browseId(item) ? item : get(heading, 'runs.0');
  const page = browseId(link);
  if (!title) return null;

  const says = labelled && line.words.length > 1;
  const about = (says ? line.words.slice(1) : line.words)
    .map(inSongs)
    .join(' · ');
  const art = image(get(item, 'thumbnail') ?? get(item, 'thumbnailRenderer'));
  const sharp = sharpImage(art);
  const shared = {
    title,
    ...(says && { label: line.words[0] }),
    ...(about && { about }),
    art,
    // A pinned playlist has a badge too.
    ...(findAll(
      get(item, 'badges') ?? get(item, 'subtitleBadges'),
      'iconType',
    ).includes('MUSIC_EXPLICIT_BADGE') && { explicit: true }),
  };

  const overlay = get(item, 'overlay') ?? get(item, 'thumbnailOverlay');
  const endpoint = get(heading, 'runs.0.navigationEndpoint.watchEndpoint');
  const video =
    string(get(item, 'playlistItemData.videoId')) ??
    string(get(endpoint, 'videoId')) ??
    string(findAll(overlay, 'videoId')[0]);
  if (page && !page.startsWith('MPED')) {
    const kind = pageKind(link, page);
    const playlistId =
      kind === 'album' && string(findAll(overlay, 'playlistId')[0]);
    return (
      kind && {
        kind,
        id: page.replace(/^VL/, ''),
        ...shared,
        ...(playlistId && { playlistId }),
        ...(kind === 'album' &&
          line.artists.length && {
            credits: { artists: line.artists, artistIds: line.artistIds },
          }),
        // Nobody can edit what is not theirs.
        ...(kind === 'playlist' &&
          findAll(get(item, 'menu'), 'playlistEditorEndpoint').length > 0 && {
            own: true,
          }),
      }
    );
  }
  if (!video) return null;
  const kind = playKind(
    findAll(endpoint, 'musicVideoType')[0] ??
      findAll(overlay, 'musicVideoType')[0],
  );
  const song: Row = {
    ...(kind === 'episode' || kind === 'video' ? { kind } : {}),
    id: video,
    key: video,
    title,
    artists:
      line.artists.length > 0
        ? line.artists
        : [
            (kind === 'episode'
              ? line.words.at(-1)
              : line.words[says ? 1 : 0]) ?? '',
          ],
    ...(line.artistIds.length > 0 && { artistIds: line.artistIds }),
    ...(line.album && { album: line.album.text, albumId: line.album.id }),
    duration: seconds(
      line.clock ??
        text(
          get(
            item,
            'fixedColumns.0.musicResponsiveListItemFixedColumnRenderer.text',
          ),
        ),
    ),
    art,
    ...(sharp && { sharp }),
    liked: hasHeart(get(item, 'menu')),
    playable: true,
  };
  return { kind, id: video, ...shared, song };
};

const cards = (items: Json, labelled = false): Card[] =>
  list(items)
    .map((item) => card(item, labelled))
    .filter((found) => found !== null);

/** Where the title of a shelf leads. */
const moreOf = (section: Json) => {
  const more = get(
    section,
    'musicCarouselShelfRenderer.header.musicCarouselShelfBasicHeaderRenderer.moreContentButton.buttonRenderer.navigationEndpoint.browseEndpoint',
  );
  return {
    id: string(get(more, 'browseId')),
    params: string(get(more, 'params')) ?? '',
  };
};

/** Videos wait until Cadence can show them. */
const shelves = (reply: Json): Shelf[] =>
  findAll(reply, 'musicCarouselShelfRenderer').flatMap((shelf) => {
    const title = text(
      get(shelf, 'header.musicCarouselShelfBasicHeaderRenderer.title'),
    );
    const found = cards(get(shelf, 'contents')).filter(({ kind }) =>
      ['album', 'artist', 'playlist'].includes(kind),
    );
    if (!title || found.length === 0) return [];
    const { id, params } = moreOf({ musicCarouselShelfRenderer: shelf });
    return [
      {
        title,
        cards: found,
        ...(id && { more: gridPlace(id, params, title) }),
      },
    ];
  });

const rows = (
  items: Json,
  reading?: Reading,
): { rows: Row[]; more?: string } => {
  const all = list(items);
  return {
    rows: all
      .map((item) => row(get(item, 'musicResponsiveListItemRenderer'), reading))
      .filter((found) => found !== null),
    more: string(
      get(
        all.map((item) => get(item, 'continuationItemRenderer')).find(Boolean),
        'continuationEndpoint.continuationCommand.token',
      ),
    ),
  };
};

export class SignInNeeded extends Error {}

/** YouTube can answer "please sign in" as if nothing were wrong. */
const checkSignedIn = (reply: Json): void => {
  if (
    findAll(get(reply, 'contents'), 'signInEndpoint').length > 0 &&
    findAll(reply, 'musicResponsiveHeaderRenderer').length === 0
  ) {
    throw new SignInNeeded('YouTube asked for a sign-in');
  }
};

/** The answer to a heart or a save. Nothing in it matters but this. */
export const parseDone = (reply: Json): void => {
  if (findAll(reply, 'signInEndpoint').length > 0) {
    throw new SignInNeeded('YouTube asked for a sign-in');
  }
};

const checkDone = (reply: Json): boolean => {
  parseDone(reply);
  return get(reply, 'status') === 'STATUS_SUCCEEDED';
};

/** The key of a song that was put in a playlist. `null` when YouTube asks
 *  whether it really has to be in there twice. */
export const parseAdded = (reply: Json): string | null => {
  if (checkDone(reply)) {
    const key = string(findAll(reply, 'setVideoId')[0]);
    if (key) return key;
  } else if (findAll(reply, 'confirmDialogEndpoint').length > 0) return null;
  throw new Error('The song was not added');
};

/** The answer to any other change of a playlist. */
export const parseEdited = (reply: Json): void => {
  if (!checkDone(reply)) throw new Error('The playlist was not changed');
};

/** After a change, YouTube sends the top of the page again. */
export const parseChanged = (reply: Json): PlaylistHead => {
  parseEdited(reply);
  return head(reply) ?? {};
};

export const parseCreated = (reply: Json): string => {
  parseDone(reply);
  const id = string(get(reply, 'playlistId'));
  if (!id) throw new Error('No playlist was made');
  return id;
};

/** A part of the library, or the next piece of a long one. Somebody who has
 *  saved nothing gets a message in place of a list. */
export const parseLibrary = (
  part: LibraryPart | 'podcasts',
  reply: Json,
): { cards: Card[]; more?: string } => {
  checkSignedIn(reply);
  const box = ['grid', 'musicShelf']
    .flatMap((name) => [`${name}Renderer`, `${name}Continuation`])
    .map((name) => findAll(reply, name)[0])
    .find(Boolean);
  if (!box && findAll(reply, 'messageRenderer').length === 0) {
    throw new Error('No library in the reply');
  }
  const kind = part.slice(0, -1);
  return {
    // "New playlist" is among them, and so are podcasts.
    cards: cards(
      get(box, 'items') ?? get(box, 'contents'),
      part === 'albums',
    ).filter((one) => one.kind === kind),
    more: string(get(box, 'continuations.0.nextContinuationData.continuation')),
  };
};

/** The button that saves an album or a playlist. The one for shuffle looks
 *  the same, apart from its icon. */
const saving = (header: Json): Pick<Playlist, 'saved' | 'playlistId'> => {
  const button = list(get(header, 'buttons'))
    .map((one) => get(one, 'toggleButtonRenderer'))
    .find((one) => /^BOOKMARK/.test(String(get(one, 'defaultIcon.iconType'))));
  if (!button) return {};
  const playlistId = string(findAll(button, 'playlistId')[0]);
  return {
    saved: get(button, 'isToggled') === true,
    ...(playlistId && { playlistId }),
  };
};

const VISIBLE: Record<string, Visibility> = {
  PRIVATE: 'private',
  UNLISTED: 'unlisted',
  PUBLIC: 'public',
};

const head = (reply: Json): (PlaylistHead & { title: string }) | null => {
  const header = findAll(reply, 'musicResponsiveHeaderRenderer')[0];
  const title = text(get(header, 'title'));
  if (!title) return null;
  const about = text(get(header, 'subtitle'))
    .split(' • ')
    .filter((part) => part !== 'Playlist');
  const description = text(
    get(header, 'description.musicDescriptionShelfRenderer.description'),
  );
  const form = findAll(reply, 'musicPlaylistEditHeaderRenderer')[0];
  const visibility = VISIBLE[String(get(form, 'privacy'))];
  return {
    title,
    owner: string(get(header, 'facepile.avatarStackViewModel.text.content')),
    about: about.join(', '),
    size: text(get(header, 'secondSubtitle'))
      .split(' • ')
      .map(inSongs)
      .join(', '),
    ...(description && { description }),
    ...(visibility && { visibility }),
    art: image(get(header, 'thumbnail')),
    ...saving(header),
  };
};

// A show has a multi-row item per episode. Its title links to the
// MPED page. Only the tap action gives us the playable video ID.
const episodeRows = (shelf: Json, show: string) => {
  const items = get(shelf, 'contents');
  const found = list(items).flatMap((entry): Row[] => {
    const item = get(entry, 'musicMultiRowListItemRenderer');
    if (!item) {
      const song = row(get(entry, 'musicResponsiveListItemRenderer'));
      return song ? [{ ...song, kind: 'episode' }] : [];
    }
    const id = string(get(item, 'onTap.watchEndpoint.videoId'));
    const title = text(get(item, 'title'));
    if (!id || !title) return [];
    const artist = show || text(get(item, 'secondTitle'));
    const duration = text(
      get(item, 'playbackProgress.musicPlaybackProgressRenderer.durationText'),
    );
    const clock = duration.match(/\d+(?::\d+)+/)?.[0];
    // "439K views • 1d ago", or the date alone.
    const when = text(get(item, 'subtitle')).split('•').at(-1)?.trim();
    const about = text(get(item, 'description')).slice(0, 240);
    return [
      {
        kind: 'episode',
        id,
        key: id,
        title,
        artists: artist ? [artist] : [],
        playable: true,
        art: image(get(item, 'thumbnail')),
        ...(when && { when }),
        ...(about && { about }),
        duration: clock
          ? seconds(clock)
          : Number(duration.match(/(\d+)\s*hr/)?.[1] ?? 0) * 3600 +
            Number(duration.match(/(\d+)\s*min/)?.[1] ?? 0) * 60 +
            Number(duration.match(/(\d+)\s*sec/)?.[1] ?? 0),
      },
    ];
  });
  return {
    rows: found,
    more: string(
      get(shelf, 'continuations.0.nextContinuationData.continuation'),
    ),
  };
};

export const parseShow = (id: string, reply: Json): Page => {
  checkSignedIn(reply);
  const header = findAll(reply, 'musicResponsiveHeaderRenderer')[0];
  const title = text(get(header, 'title'));
  const shelf = findAll(reply, 'musicShelfRenderer')[0];
  if (!title || !shelf) throw new Error('No podcast in the reply');
  const part = episodeRows(shelf, title);
  return {
    playlist: {
      id,
      title,
      owner: text(get(header, 'straplineTextOne')),
      about: 'Podcast',
      art: image(get(header, 'thumbnail')),
      rows: part.rows,
      partial: !!part.more,
    },
    more: part.more,
  };
};

export const parseNewEpisodes = (reply: Json): Row[] => {
  checkSignedIn(reply);
  const shelf =
    findAll(reply, 'musicPlaylistShelfRenderer')[0] ??
    findAll(reply, 'musicShelfRenderer')[0];
  return episodeRows(shelf, '').rows;
};

/** Recommended podcasts. A part holds shows or episodes. */
export const parsePodcastDiscover = (reply: Json): Podcasts['discover'] =>
  findAll(reply, 'musicCarouselShelfRenderer')
    .flatMap((shelf) => {
      const title = text(
        get(shelf, 'header.musicCarouselShelfBasicHeaderRenderer.title'),
      );
      const contents = get(shelf, 'contents');
      const found = cards(contents)
        .filter(({ kind }) => kind === 'podcast')
        .slice(0, 20);
      const episodes = list(contents).filter((entry) =>
        get(entry, 'musicMultiRowListItemRenderer'),
      );
      const songs = episodeRows({ contents: episodes }, '').rows.slice(0, 6);
      if (!title || found.length + songs.length === 0) return [];
      return [{ title, cards: found, songs }];
    })
    .slice(0, 6);

/** The chapters of a video, from the player's "next" reply. */
export const parseChapters = (reply: Json): Chapter[] => {
  // The same list stands in two panels.
  const panel = findAll(reply, 'engagementPanelSectionListRenderer').find(
    (one) => findAll(one, 'macroMarkersListItemRenderer').length > 0,
  );
  const chapters = findAll(panel, 'macroMarkersListItemRenderer').flatMap(
    (item) => {
      const title = string(get(item, 'title.simpleText'));
      const time = Number(
        get(item, 'onTap.watchEndpoint.startTimeSeconds') ?? 0,
      );
      return title && Number.isFinite(time) ? [{ time, title }] : [];
    },
  );
  return chapters.length > 1
    ? chapters.toSorted((a, b) => a.time - b.time)
    : [];
};

export const parsePlaylist = (id: string, reply: Json): Page => {
  checkSignedIn(reply);
  const top = head(reply);
  if (!top) throw new Error('No playlist in the reply');
  const shelf = findAll(reply, 'musicPlaylistShelfRenderer')[0];
  const { rows: songs, more } = rows(get(shelf, 'contents'));
  return {
    playlist: { id, ...top, rows: songs, partial: more !== undefined },
    more,
  };
};

/** An album is a playlist that says less: its songs share what is at the top. */
export const parseAlbum = (id: string, reply: Json): Page => {
  checkSignedIn(reply);
  const header = findAll(reply, 'musicResponsiveHeaderRenderer')[0];
  const title = text(get(header, 'title'));
  if (!header || !title) throw new Error('No album in the reply');

  const line = byline(get(header, 'straplineTextOne'));
  const artists = line.artists.length > 0 ? line.artists : line.words;
  const artistIds =
    line.artistIds.length > 0 ? line.artistIds : artists.map(() => null);
  const art = image(get(header, 'thumbnail'));
  const words = get(header, 'description.musicDescriptionShelfRenderer');
  const description = text(get(words, 'description'));
  const songs = get(findAll(reply, 'musicShelfRenderer')[0], 'contents');
  return {
    playlist: {
      id,
      title,
      about: byline(get(header, 'subtitle')).words.join(' · '),
      size: byline(get(header, 'secondSubtitle')).words.join(', '),
      ...(description && { description }),
      art,
      album: { artists, artistIds },
      ...saving(header),
      shelves: shelves(reply),
      rows: list(songs).flatMap((item, i) => {
        const listed = get(item, 'musicResponsiveListItemRenderer');
        const song = row(listed, { plays: true });
        if (!song) return [];
        return [
          {
            ...song,
            ...(song.artists.length === 0 && { artists, artistIds }),
            album: title,
            albumId: id,
            art: song.art ?? art,
            number: Number(text(get(listed, 'index'))) || i + 1,
          },
        ];
      }),
      partial: false,
    },
  };
};

const plain = (title: string) => title.trim().toLowerCase();
const year = (card: Card | undefined) =>
  Number(card?.about?.match(/\b(19|20)\d\d\b/)?.[0] ?? 0);

/**
 * Albums, singles, similar artists and then playlists, with the newest release
 * taken out to stand on its own. The headings are in the language of the
 * account, so this looks at what is on each shelf.
 */
const arrange = (
  artist: string,
  all: Shelf[],
): Pick<Artist, 'latest' | 'shelves'> => {
  const of = (kind: Card['kind']) =>
    all.filter(({ cards }) => cards[0].kind === kind);
  // Singles say what they are, "Single · 2026". Albums say only the year.
  const isAlbums = ({ cards }: Shelf) => /^\d*$/.test(cards[0].about ?? '');
  const albums = of('album').filter(isAlbums);
  const singles = of('album').filter((shelf) => !isAlbums(shelf));
  // The newest come first. In the same year an album says more than a single.
  const [album, single] = [albums, singles].map((one) => one[0]?.cards[0]);
  const latest = year(single) > year(album) ? single : (album ?? single);

  // Artists upload their albums as playlists too.
  const have = new Set(
    albums.flatMap(({ cards }) => cards.map((card) => plain(card.title))),
  );
  const repeats = ({ title }: Card) => {
    const name = plain(title);
    const start = `${plain(artist)} - `;
    return have.has(name.startsWith(start) ? name.slice(start.length) : name);
  };
  const playlists = of('playlist')
    .map((shelf) => ({
      ...shelf,
      cards: shelf.cards.filter((card) => !repeats(card)),
    }))
    .filter(({ cards }) => cards.length > 0);
  return {
    ...(latest && { latest }),
    shelves: [
      ...albums.map((shelf) => ({ ...shelf, large: true })),
      ...singles,
      ...of('artist'),
      ...playlists,
    ],
  };
};

export const parseArtist = (reply: Json): Artist => {
  const header =
    findAll(reply, 'musicImmersiveHeaderRenderer')[0] ??
    findAll(reply, 'musicVisualHeaderRenderer')[0];
  const title = text(get(header, 'title'));
  if (!header || !title) {
    checkSignedIn(reply);
    throw new Error('No artist in the reply');
  }
  const shelf = findAll(reply, 'musicShelfRenderer')[0];
  const songsId = browseId(get(shelf, 'title.runs.0'));
  const banner = image(get(header, 'thumbnail'));
  const audience = text(get(header, 'monthlyListenerCount'));
  const subscribed = findAll(
    get(header, 'subscriptionButton'),
    'subscribed',
  )[0];
  const description = text(get(header, 'description'));
  return {
    kind: 'artist',
    title,
    // The whole photo. With a height, YouTube cuts it, often through a head.
    ...(banner && {
      banner: banner.replace(/=w\{size\}.*$/, '=w2560-l90-rj'),
    }),
    art: image(get(header, 'foregroundThumbnail')) ?? banner,
    ...(audience && { audience }),
    ...(typeof subscribed === 'boolean' && { followed: subscribed }),
    ...(description && { description }),
    songs: rows(get(shelf, 'contents'), { plays: true }).rows,
    ...(songsId?.startsWith('VL') && { songsId: songsId.slice(2) }),
    ...arrange(title, shelves(reply)),
  };
};

export const parseGrid = (reply: Json): Grid => {
  const grid = findAll(reply, 'gridRenderer')[0];
  if (!grid) {
    checkSignedIn(reply);
    throw new Error('Nothing in the reply');
  }
  return { kind: 'grid', cards: cards(get(grid, 'items')) };
};

/** "SIMILAR TO" says it louder than the name under it. */
const sentenceCase = (words: string) =>
  words === words.toUpperCase()
    ? words.charAt(0) + words.slice(1).toLowerCase()
    : words;

/** What holds the parts of a page. */
const sectionList = (reply: Json): Json =>
  findAll(reply, 'sectionListRenderer')[0] ??
  findAll(reply, 'sectionListContinuation')[0];
const sections = (reply: Json): Json[] =>
  list(get(sectionList(reply), 'contents'));

/** Covers or songs, from one part of a page. Without podcasts, which have no
 *  pages yet. */
const shelfFrom = (section: Json, videos = false): Shelf | null => {
  const shelf =
    get(section, 'musicCarouselShelfRenderer') ?? get(section, 'gridRenderer');
  const header =
    get(shelf, 'header.musicCarouselShelfBasicHeaderRenderer') ??
    get(shelf, 'header.gridHeaderRenderer');
  const title = text(get(header, 'title'));
  // Above other titles it says your name, or a slogan.
  const about = browseId(get(header, 'title.runs.0')) ?? '';
  const over = /^(UC|MPRE|VL)/.test(about) && text(get(header, 'strapline'));
  const items = list(get(shelf, 'contents') ?? get(shelf, 'items'));
  const wanted = videos ? ['song', 'video'] : ['song'];
  const songs = items
    .map((item) => get(item, 'musicResponsiveListItemRenderer'))
    .filter((item) =>
      wanted.includes(playKind(findAll(item, 'musicVideoType')[0])),
    )
    .flatMap((item) => row(item) ?? [])
    .filter((song) => song.playable);
  const found = cards(
    items.filter((item) => get(item, 'musicTwoRowItemRenderer')),
  ).filter(({ kind }) =>
    ['album', 'artist', 'playlist', 'song'].includes(kind),
  );
  if (!title || (found.length === 0 && songs.length === 0)) return null;
  return {
    title,
    ...(over && { over: sentenceCase(over) }),
    cards: found,
    ...(found.length === 0 && { songs }),
  };
};

/** Recommendations, a part at a time. */
export const parseHome = (reply: Json): { shelves: Shelf[]; more?: string } => {
  const box = sectionList(reply);
  if (!box) throw new Error('No recommendations in the reply');
  const shelves = list(get(box, 'contents')).flatMap(
    (section) => shelfFrom(section) ?? [],
  );
  if (shelves.length === 0) checkSignedIn(reply);
  return {
    shelves,
    more: string(get(box, 'continuations.0.nextContinuationData.continuation')),
  };
};

const NEW_ALBUMS = 'FEmusic_new_releases_albums';

/**
 * What is new and popular. It comes in four replies, and only the first one
 * must be there. Titles are in the language of the account, so a shelf is known
 * by what is on it or by where it leads.
 */
export const parseExplore = (
  reply: Json,
  releases?: Json,
  charts?: Json,
  moods?: Json,
): Explore => {
  const all = sections(reply);
  const albums = all.find((section) => moreOf(section).id === NEW_ALBUMS);
  const fresh = shelfFrom(albums);
  const artists = sections(charts)
    .map((section) => {
      const shelf = get(section, 'musicCarouselShelfRenderer');
      const title = text(
        get(shelf, 'header.musicCarouselShelfBasicHeaderRenderer.title'),
      );
      const found = cards(get(shelf, 'contents'));
      return { title, cards: found };
    })
    .find(
      ({ title, cards: found }) =>
        title &&
        found.length > 0 &&
        found.every((one) => one.kind === 'artist'),
    );
  const explore: Explore = {
    kind: 'explore',
    first: cards(get(findAll(releases, 'gridRenderer')[0], 'items')).filter(
      ({ kind }) => kind === 'playlist',
    ),
    ...(fresh && {
      albums: {
        ...fresh,
        large: true,
        more: gridPlace(NEW_ALBUMS, '', fresh.title),
      },
    }),
    charts: all.flatMap((section) => {
      const shelf = shelfFrom(section, true);
      if (!shelf?.songs) return [];
      const more = moreOf(section).id;
      const id = more?.startsWith('VL') && more.slice(2);
      return [{ ...shelf, ranked: true, ...(id && { more: id }) }];
    }),
    ...(artists && { artists }),
    moods: findAll(moods, 'gridRenderer').flatMap((grid) => {
      const found = list(get(grid, 'items')).flatMap((item) => {
        const button = get(item, 'musicNavigationButtonRenderer');
        const title = text(get(button, 'buttonText'));
        const params = string(
          get(button, 'clickCommand.browseEndpoint.params'),
        );
        return title && params ? [{ title, params }] : [];
      });
      const title = text(get(grid, 'header.gridHeaderRenderer.title'));
      return title && found.length > 0 ? [{ title, moods: found }] : [];
    }),
  };
  if (!fresh && explore.charts.length === 0 && explore.moods.length === 0) {
    checkSignedIn(reply);
    throw new Error('Nothing to explore in the reply');
  }
  return explore;
};

/** How many covers stand beside each other, with and without a page that has
 *  all of them. */
const MOST = { linked: 20, alone: 60 };

/** The page of a mood or a genre, and of one shelf on such a page. */
export const parseMood = (reply: Json, hue: number): Home => {
  const shelves = sections(reply).flatMap((section): Shelf[] => {
    const shelf = shelfFrom(section);
    if (!shelf) return [];
    const { params } = moreOf(section);
    const most = params ? MOST.linked : MOST.alone;
    const some = { ...shelf, cards: shelf.cards.slice(0, most) };
    if (!params) return [some];
    return [{ ...some, more: moodPlace(params, hue, shelf.title) }];
  });
  if (shelves.length === 0) {
    checkSignedIn(reply);
    throw new Error('Nothing in the reply');
  }
  return { kind: 'home', shelves };
};

const kinds = {
  artists: 'artist',
  albums: 'album',
  playlists: 'playlist',
  videos: 'video',
  podcasts: 'podcast',
  episodes: 'episode',
} as const;

/**
 * Search without a filter mixes everything, and says little about songs. So
 * they come from a second reply, which has their albums and lengths.
 */
export const parseSearch = (
  only: Only,
  reply: Json,
  songs: Json = reply,
): Results => {
  if (!get(reply, 'contents')) throw new Error('No results in the reply');
  const header = findAll(reply, 'musicCardShelfRenderer')[0];
  const top = header ? card({ musicCardShelfRenderer: header }, true) : null;
  const all =
    only === 'songs'
      ? []
      : list(get(findAll(reply, 'sectionListRenderer')[0], 'contents')).flatMap(
          (section) =>
            cards(
              get(section, 'itemSectionRenderer.contents') ??
                get(section, 'musicShelfRenderer.contents'),
              only === 'all' || only === 'albums' || only === 'artists',
            ),
        );
  const pick = (name: keyof typeof kinds) =>
    all.filter((one) => one.kind === kinds[name] && one.id !== top?.id);
  const corrected = text(
    get(findAll(reply, 'showingResultsForRenderer')[0], 'correctedQuery'),
  );
  const shelf = findAll(songs, 'musicShelfRenderer')[0];
  return {
    kind: 'results',
    only,
    ...(corrected && { corrected }),
    top,
    songs:
      only === 'all' || only === 'songs'
        ? rows(get(shelf, 'contents'), { plays: true }).rows
        : [],
    cards: {
      artists: pick('artists'),
      albums: pick('albums'),
      playlists: pick('playlists'),
      videos: pick('videos'),
      podcasts: pick('podcasts'),
      episodes: pick('episodes'),
    },
  };
};

export const parseSuggestions = (reply: Json): Suggestions => {
  // Signed out they come in sections of their own, and signed in on shelves.
  const items = [
    ...findAll(reply, 'searchSuggestionsSectionRenderer'),
    ...findAll(reply, 'musicShelfRenderer'),
  ].flatMap((section) => list(get(section, 'contents')));
  return {
    texts: items.flatMap((item) => {
      const one =
        get(item, 'searchSuggestionRenderer') ??
        get(item, 'historySuggestionRenderer');
      return string(get(one, 'navigationEndpoint.searchEndpoint.query')) ?? [];
    }),
    cards: cards(items, true),
  };
};

/** The first song is the one the radio was started from, if it was a song. */
export const parseRadio = (songId: string | null, reply: Json): Song[] =>
  list(get(findAll(reply, 'playlistPanelRenderer')[0], 'contents')).flatMap(
    (entry) => {
      const item =
        get(entry, 'playlistPanelVideoRenderer') ??
        get(
          entry,
          'playlistPanelVideoWrapperRenderer.primaryRenderer.playlistPanelVideoRenderer',
        );
      const id = string(get(item, 'videoId'));
      const title = text(get(item, 'title'));
      if (!id || !title || id === songId) return [];
      const line = byline(get(item, 'longBylineText'));
      const art = image({
        musicThumbnailRenderer: { thumbnail: get(item, 'thumbnail') },
      });
      const kind = itemKind(item);
      return [
        {
          id,
          ...(kind && { kind }),
          title,
          artists:
            line.artists.length > 0 ? line.artists : line.words.slice(0, 1),
          ...(line.artistIds.length > 0 && { artistIds: line.artistIds }),
          ...(line.album && { album: line.album.text, albumId: line.album.id }),
          duration: seconds(text(get(item, 'lengthText'))),
          art,
          liked: hasHeart(get(item, 'menu')),
        },
      ];
    },
  );

export const parseMore = (
  reply: Json,
  title = '',
): { rows: Row[]; more?: string } => {
  checkSignedIn(reply);
  const next = get(reply, 'continuationContents.musicShelfContinuation');
  if (next) return episodeRows(next, title);
  const [added] = findAll(reply, 'appendContinuationItemsAction');
  // Taken for the end, it would cut the list short.
  if (!added) throw new Error('No songs in the reply');
  return rows(get(added, 'continuationItems'));
};

/** Where a song's words are, taken from its "up next" reply. */
export const parseLyricsPlace = (reply: Json): string | undefined =>
  findAll(reply, 'browseEndpoint')
    .filter(
      (endpoint) =>
        findAll(endpoint, 'pageType')[0] === 'MUSIC_PAGE_TYPE_TRACK_LYRICS',
    )
    .map((endpoint) => string(get(endpoint, 'browseId')))[0];

export const parseLyrics = (reply: Json): string | null =>
  text(
    get(findAll(reply, 'musicDescriptionShelfRenderer')[0], 'description'),
  ) || null;

export type ParsedAccount = {
  name?: string;
  handle?: string;
  avatar?: string;
};

/** Name, handle and photo from YouTube Music's account menu reply. */
export const parseAccount = (reply: Json): ParsedAccount => {
  const [header] = findAll(reply, 'activeAccountHeaderRenderer');
  if (!header) return {};
  const name = text(get(header, 'accountName')) || undefined;
  const handle =
    text(get(header, 'channelHandle')) ||
    text(get(header, 'email')) ||
    undefined;
  const thumbs = list(get(header, 'accountPhoto.thumbnails'));
  const raw = string(get(thumbs.at(-1), 'url'));
  const avatar = raw
    ? /googleusercontent\.com|ggpht\.com/.test(raw)
      ? `${raw.replace(/=[^/=]*$/, '')}=w{size}-h{size}-l90-rj`
      : raw
    : undefined;
  return {
    ...(name && { name }),
    ...(handle && { handle }),
    ...(avatar && { avatar }),
  };
};
