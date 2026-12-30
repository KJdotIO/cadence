import { songCard } from '@/engine/cards';

import { covers } from './covers';

import type { Only } from '@/engine/places';
import type {
  Artist,
  Card,
  Catalogue,
  Playlist,
  Row,
  Shelf,
} from '@/engine/types';

/** Invented artists and albums, in every state that real ones come in. */

const art = Object.values(covers);
const words = [
  'Harbour Lights',
  'Evening, Mostly',
  'Things That Grow',
  'Interference',
  'Red Circle Line',
  'After Closing',
  'Letters We Never Sent and Other Unfinished Things',
  'ö',
  'North Window',
  'A Small Weather',
  'Nine Streets',
];

export const artistId = (name: string) => `UC-${name}`;
export const albumId = (name: string) => `MPREb_${name}`;

const album = (title: string, i: number, about: string): Card => ({
  kind: 'album',
  id: albumId(title),
  title,
  label: 'Album',
  about,
  art: art[i % art.length],
  explicit: i % 4 === 3,
  playlistId: `OLAK-${title}`,
});
const people = [
  'Maren Vale',
  'Oda Finch',
  'The Allotments',
  'Null Hypothesis',
  'Kasper & June',
  'Ines Okoro',
  'The Midnight Correspondence Society',
  '青い窓',
];
const person = (title: string, i: number): Card => ({
  kind: 'artist',
  id: artistId(title),
  title,
  label: 'Artist',
  about: `${i + 1}.${i}m monthly audience`,
  art: art[(i + 2) % art.length],
});
const list = (title: string, i: number): Card => ({
  kind: 'playlist',
  id: ['evening', 'work', 'green'][i % 3],
  title,
  label: 'Playlist',
  about: 'YouTube Music · 24 songs',
  art: art[(i + 3) % art.length],
});
const shelf = (title: string, cards: Card[], more = false): Shelf => ({
  title,
  cards,
  ...(more && { more: `grid/${title}//${title}` }),
});
const about =
  'Maren Vale is a songwriter from a town with one harbour and two weather forecasts. She recorded her first album in the back room of a ferry office, with the door open, and the horn is still audible on the fourth song.\nHer second record took six years. She has said that five of them were spent looking for a piano that was out of tune in the right way. It went on to be played in kitchens all over the world, mostly late, and mostly by people who had meant to go to bed.\nShe does not like to talk about the third one.';

export const episode: Row = {
  kind: 'episode',
  id: 'episode-7',
  key: 'episode-7',
  title: 'On touring by ferry',
  artists: ['The Slow Talk'],
  duration: 512,
  art: art[3],
  playable: true,
};

const shows: Card[] = [
  'The Slow Talk',
  'Sound & Place',
  'After the Last Train',
  'Sleeve Notes',
  'The Field Guide',
  'Radio North',
].map((title, i) => ({
  id: 'MPSP' + i,
  title,
  kind: 'podcast',
  art: art[(i + 3) % art.length],
}));
export const podcastShow = (id: string): Playlist => {
  const show = shows.find((s) => s.id === id) ?? shows[0];
  return {
    id,
    title: show.title,
    art: show.art,
    about: 'Podcast',
    partial: false,
    rows: [
      'On touring by ferry',
      'Making a record at home',
      'A summer of field recordings',
      'What the harbour heard',
      'The first rehearsal',
      'Songs for the road',
    ].map((title, i) => ({
      ...episode,
      artists: [show.title],
      art: show.art,
      id: 'episode-' + (shows.indexOf(show) * 10 + i + 7),
      key: 'episode-' + (shows.indexOf(show) * 10 + i + 7),
      title,
      when: `${i + 2} days ago`,
      about: `A long conversation about ${title.toLowerCase()}, and what came after it.`,
    })),
  };
};
export const createCatalogue = (
  songs: Row[],
  wait: (ms: number) => Promise<unknown>,
): Pick<
  Catalogue,
  | 'artist'
  | 'podcasts'
  | 'explore'
  | 'grid'
  | 'home'
  | 'mood'
  | 'search'
  | 'suggest'
  | 'playlistRadio'
  | 'radio'
> & {
  album: (id: string) => Playlist;
  saved: Record<'albums' | 'artists', Card[]>;
} => ({
  saved: {
    albums: words
      .slice(0, 9)
      .map((name, n) =>
        album(name, n, `${people[n % people.length]} · ${2024 - n}`),
      ),
    artists: people.slice(0, 7).map(person),
  },
  album: (id) => {
    const title = id.replace('MPREb_', '');
    const i = Math.max(0, words.indexOf(title));
    const by = i === 6 ? [people[6], people[1]] : [people[i % people.length]];
    return {
      id,
      title,
      about: `${i % 5 === 2 ? 'EP' : 'Album'} · ${2024 - i}`,
      size: '11 songs, 42 minutes',
      saved: i < 9,
      playlistId: `OLAK-${title}`,
      art: art[i % art.length],
      description: i % 3 === 1 ? undefined : about,
      album: { artists: by, artistIds: by.map(artistId) },
      shelves: [
        shelf('Other versions', [album(`${title} (Live)`, i, 'Album · 2025')]),
        shelf(
          'Releases for you',
          words.map((name, n) =>
            album(name, n, `Album · ${people[n % people.length]}`),
          ),
        ),
      ],
      rows: songs.slice(i, i + 11).map((song, n) => ({
        ...song,
        key: `${id}-${n}`,
        artists: n === 4 ? [by[0], 'Oda Finch'] : by,
        artistIds:
          n === 4 ? [by[0], 'Oda Finch'].map(artistId) : by.map(artistId),
        album: title,
        albumId: id,
        art: art[i % art.length],
        number: n + 1,
        plays: `${(n * 7) % 11}.${n % 10}m plays`,
      })),
      partial: false,
    };
  },
  artist: async (id): Promise<Artist> => {
    await wait(350);
    const title = id.replace('UC-', '');
    const i = Math.max(0, people.indexOf(title));
    if (title === 'Null Hypothesis') throw new Error('no');
    return {
      kind: 'artist',
      title,
      ...(i !== 5 && { banner: art[(i + 0) % art.length] }),
      art: art[(i + 2) % art.length],
      audience: '4.2m monthly audience',
      followed: i < 7,
      description: about,
      songs: songs.slice(i, i + 5).map((song, n) => ({
        ...song,
        duration: 0,
        plays: `${n + 1}.${n}m plays`,
      })),
      songsId: 'work',
      shelves: [
        shelf(
          'Albums',
          words.map((name, n) => album(name, n, `${2024 - n}`)),
          true,
        ),
        shelf(
          'Singles and EPs',
          words
            .slice(2, 6)
            .map((name, n) => album(name, n + 2, `Single · ${2025 - n}`)),
        ),
        shelf(
          'Featured on',
          ['Evening ferry', 'Soft weather', 'Late kitchen'].map(list),
        ),
        shelf('Fans might also like', people.map(person)),
      ],
    };
  },
  grid: async () => {
    await wait(300);
    return {
      kind: 'grid',
      cards: [...words, ...words].map((name, n) =>
        album(name, n, `Album · ${2024 - n}`),
      ),
    };
  },
  home: async (more) => {
    await wait(more ? 500 : 350);
    // Ids of their own, because what is in the library is left out.
    const fresh = (card: Card, i: number): Card => ({
      ...card,
      id: `${card.id}~${i}`,
    });
    if (more) {
      return {
        shelves: [
          {
            ...shelf(
              'Oda Finch',
              words
                .slice(3)
                .map((name, n) => album(name, n, 'Album'))
                .map(fresh),
            ),
            over: 'Similar to',
          },
          shelf(
            'New releases',
            words
              .toReversed()
              .map((name, n) =>
                album(name, n + 2, `Album · ${people[n % people.length]}`),
              )
              .map(fresh),
          ),
        ],
      };
    }
    return {
      shelves: [
        shelf('Listen again', [
          album(words[9], 2, 'Album · Maren Vale'),
          songCard(songs[2]),
          person(people[7], 3),
          songCard(songs[5]),
          album(words[10], 1, 'Album · Ines Okoro'),
          songCard(songs[7]),
          album(words[0], 1, 'In the library, so not shown'),
        ]),
        { title: 'Quick picks', cards: [], songs: songs.slice(0, 18) },
        shelf(
          'Mixed for you',
          [
            'My Mix 1',
            'My Mix 2',
            'My Mix 3',
            'My Mix 4',
            'Discover Mix',
            'New Release Mix',
          ]
            .map(list)
            .map(fresh),
        ),
      ],
      more: 'more',
    };
  },
  podcasts: async () => ({
    kind: 'podcasts',
    shows,
    songs: shows.map((show, i) => podcastShow(show.id).rows[(i + 1) % 6]),
    discover: [
      { title: 'Popular shows', cards: shows.toReversed(), songs: [] },
      {
        title: 'Popular episodes',
        cards: [],
        songs: shows.slice(0, 4).map((show) => podcastShow(show.id).rows[0]),
      },
    ],
  }),
  explore: async () => {
    await wait(300);
    const moods = (title: string, names: string) => ({
      title,
      moods: names.split(', ').map((name) => ({ title: name, params: name })),
    });
    return {
      kind: 'explore',
      first: [
        {
          ...list('RELEASED', 0),
          about: 'Maren Vale, Oda Finch, Kasper & June, Ines Okoro',
        },
        { ...list('New Release Mix', 1), about: 'Mix · YouTube Music' },
      ],
      albums: {
        ...shelf(
          'New albums & singles',
          [...words, ...words.map((word) => `${word} II`)].map((name, n) =>
            album(name, n * 3 + 1, `Album · ${people[n % people.length]}`),
          ),
          true,
        ),
        large: true,
      },
      charts: [
        {
          title: 'Trending',
          cards: [],
          songs: songs.slice(0, 20).map((song) => ({ ...song, duration: 0 })),
          ranked: true,
          more: 'work',
        },
      ],
      artists: {
        title: 'Top artists',
        cards: [...people, ...people].map(person),
      },
      moods: [
        moods('For you', '1950s, Latin, Folk, Focus, R&B & soul, Jazz'),
        moods(
          'Moods & moments',
          'Chill, Christmas, Commute, Energize, Feel good, Focus, Gaming, Party, Romance, Sad, Sleep, Sunshine state of mind, Winter, Workout',
        ),
        moods(
          'Genres',
          'African, Arabic, Blues, Bollywood & Indian, Christian & gospel, Classical, Country & Americana, Dance & electronic, Decades, Family, Folk & acoustic, Indie & alternative, J-Pop, Jazz, K-Pop, Latin, Mandopop & cantopop, Metal, Pop, R&B & soul, Rap & hip-hop, Reggae & caribbean, Rock, Songwriters & producers, Soundtracks & musicals, UK rap',
        ),
      ],
    };
  },
  mood: async (params, hue) => {
    await wait(300);
    if (params === 'Sad') throw new Error('no');
    return {
      kind: 'home',
      shelves: [
        { title: 'Songs', cards: [], songs: songs.slice(0, 20) },
        {
          ...shelf('Coffee shop blends', words.map(list)),
          more: `mood/Coffee/${hue}/Coffee shop blends`,
        },
        shelf('Mindfulness & meditation', words.slice(4).map(list)),
      ],
    };
  },
  search: async (query, only: Only) => {
    await wait(400);
    if (query === 'error') throw new Error('no');
    const some = query !== 'nothing';
    const pick = <T>(name: Only, all: T[]) =>
      some &&
      (only === 'all' ||
        only === name ||
        (only === 'podcasts' && name === 'episodes'))
        ? all
        : [];
    const top = {
      album: album(words[0], 4, 'Maren Vale · 2024'),
      song: {
        kind: 'song' as const,
        id: songs[0].id,
        title: songs[0].title,
        label: 'Song',
        about: 'Maren Vale · 3:34',
        art: songs[0].art,
        song: songs[0],
      },
    }[query];
    return {
      kind: 'results',
      only,
      ...(query.startsWith('mr') && { corrected: 'maren vale' }),
      top: some && only === 'all' ? (top ?? person(people[0], 0)) : null,
      songs: pick('songs', songs.slice(0, 20)),
      cards: {
        artists: pick('artists', people.slice(1, 5).map(person)),
        albums: pick(
          'albums',
          words
            .slice(0, 7)
            .map((name, n) => album(name, n, `${people[n % 8]} · ${2024 - n}`)),
        ),
        playlists: pick(
          'playlists',
          ['Evening ferry', 'Soft weather'].map(list),
        ),
        videos: pick(
          'videos',
          songs.slice(0, 6).map((row, i) => {
            const id = `video-${i}`;
            const title = `${row.title} (Live)`;
            return {
              ...songCard({ ...row, id, key: id, title }),
              kind: 'video' as const,
              label: 'Video',
            };
          }),
        ),
        podcasts: pick('podcasts', shows),
        episodes: pick('episodes', [
          {
            kind: 'episode' as const,
            id: episode.id,
            title: 'On touring by ferry',
            label: 'Episode',
            about: '5 Apr · The Slow Talk',
            art: art[3],
            song: episode,
          },
        ]),
      },
    };
  },
  suggest: async (typed) => {
    await wait(70);
    const t = typed.toLowerCase();
    return {
      texts: [`${t} live`, `${t} harbour lights`, `${t} radio`, 'maren vale'],
      cards: [person(people[0], 0), album(words[0], 4, 'Maren Vale · 2024')],
    };
  },
  radio: async () => songs.slice(3, 20),
  playlistRadio: async () => songs.slice(3, 24),
});
