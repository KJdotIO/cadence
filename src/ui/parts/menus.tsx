import * as Menu from '@kobalte/core/dropdown-menu';
import {
  createComputed,
  createSignal,
  For,
  type JSX,
  on,
  onCleanup,
  Show,
  untrack,
} from 'solid-js';

import { matchesArtist } from '@/engine/blocked';
import { isLocal } from '@/engine/local';

import { setAdding } from './add-songs';
import { Art } from './art';
import { editDetails } from './details';
import { Icon, type IconName } from './icons';
import { setDeleting as deleteMac, setFolders, setNaming } from './mac-dialogs';
import { setDeleting, setForming } from './playlist-form';

import {
  arrange,
  blocked,
  downloads,
  isLiked,
  isOwn,
  isSaved,
  library,
  local,
  move,
  offline,
  place,
  player,
  position,
  queue,
  say,
  searchCalls,
  send,
  session,
  setEditing,
  show,
  side,
  sleep,
  views,
} from '../client';
import { time } from '../words';

import type { SidePage } from '@/engine/sidebar';
import type { Card, MacPlaylist, Row, Song } from '@/engine/types';

/** The menus of songs and covers. One at a time, so one place draws them. */

type Item =
  | { icon: IconName; art?: string; name: string; run: () => void }
  | { icon: IconName; name: string; items: Item[] }
  | 'line';

type Asked = {
  items: Item[];
  /** Under a button, or at the pointer. */
  at: { x: number; y: number; width?: number; height?: number };
  /** What it is about stays marked while the menu is open. */
  of: Element | null;
  /** Now Playing is dark whatever the rest is. */
  dark: boolean;
  focus: Element | null;
  /** Asked for with the keyboard, which then starts on the first item. */
  keys: boolean;
};

const [asked, setAsked] = createSignal<Asked | null>(null);
/** What takes the keyboard next. A menu holds on to it until it has gone. */
let after: (() => void) | null = null;

const ask = (event: MouseEvent, items: Item[]): void => {
  event.preventDefault();
  event.stopPropagation();
  const from = event.currentTarget as Element;
  const box = from.getBoundingClientRect();
  const pointer = event.type === 'contextmenu';
  const keys = pointer ? !event.isTrusted : event.detail === 0;
  setAsked({
    items,
    at: pointer ? { x: event.clientX, y: event.clientY } : box,
    of: from.closest('[data-menu-of]'),
    dark: from.closest('.room') !== null,
    // A button that was clicked does not keep the keyboard: space must pause.
    focus: pointer || keys ? document.activeElement : null,
    keys,
  });
};

/** Opens the menu of a row or a cover when the keys ask for it, as a right click
 *  does. False when it has none. */
export const menuKeys = (
  event: KeyboardEvent,
  found: Element | null,
): boolean => {
  const asks =
    event.key === 'ContextMenu' ||
    (event.key === 'F10' && event.shiftKey) ||
    (event.key === 'Enter' && event.ctrlKey);
  if (!asks || !found) return false;
  const { left, bottom } = found.getBoundingClientRect();
  const none = found.dispatchEvent(
    new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      clientX: left + 48,
      clientY: bottom - 8,
    }),
  );
  if (none) return false;
  event.preventDefault();
  event.stopPropagation();
  return true;
};

const goTo = (song: Song, onGo?: () => void): Item[] => {
  const go = (id: string) => {
    onGo?.();
    show(id);
  };
  const artists = song.artists.flatMap((name, i) => {
    const id = song.artistIds?.[i];
    return id ? [{ icon: 'person', name, run: () => go(id) } as const] : [];
  });
  return [
    ...(artists.length === 1
      ? [{ ...artists[0], name: 'Go to artist' }]
      : artists.length > 1
        ? [{ icon: 'person', name: 'Go to artist', items: artists } as const]
        : []),
    ...(song.albumId
      ? [
          {
            icon: 'disc',
            name: 'Go to album',
            run: () => go(song.albumId!),
          } as const,
        ]
      : []),
  ];
};

const copy = (path: string): Item => ({
  icon: 'link',
  name: 'Copy link',
  run: () => {
    void send('copy', `https://music.youtube.com/${path}`);
    say('Link copied');
  },
});

/** A link that starts part-way in. It goes to YouTube, which takes a time. */
const copyAt = (songId: string, seconds: number): Item => {
  const at = Math.floor(seconds);
  return {
    icon: 'link',
    name: `Copy link at ${time(at)}`,
    run: () => {
      void send('copy', `https://youtu.be/${songId}?t=${at}`);
      say('Link copied');
    },
  };
};

/** Before this, a link to the start says the same. */
const WORTH = 5;

/** The time link of the song that plays, once it is some way in. */
const copyHere = (songId: string): Item[] =>
  player().song?.id === songId && position() >= WORTH
    ? [copyAt(songId, position())]
    : [];

const MINUTES = [15, 30, 45, 60];

/** Stopping the music later, offered on the song that plays. */
const sleeping = (songId: string): Item[] => {
  if (player().song?.id !== songId) return [];
  const choose = (minutes: number, said: string) => () => {
    void send('sleep', minutes);
    say(said);
  };
  return [
    'line',
    {
      icon: 'moon',
      name: 'Sleep timer',
      items: [
        ...MINUTES.map((minutes) => ({
          icon: 'moon' as const,
          name: `${minutes} minutes`,
          run: choose(minutes, `Music stops in ${minutes} minutes`),
        })),
        {
          icon: 'moon',
          name: 'After this song',
          run: choose(-1, 'Music stops after this song'),
        },
        ...(sleep() === null
          ? []
          : ([
              'line',
              {
                icon: 'close',
                name: 'Turn off',
                run: choose(0, 'Sleep timer off'),
              },
            ] as const)),
      ],
    },
  ];
};

/** The menu of a line of lyrics. */
export const lineMenu = (
  event: MouseEvent,
  songId: string,
  seconds: number,
): void => {
  if (!isLocal(songId)) ask(event, [copyAt(songId, seconds)]);
};

const waiting = (add: (last: boolean) => void): Item[] => [
  { icon: 'playNext', name: 'Play next', run: () => add(false) },
  { icon: 'queue', name: 'Add to queue', run: () => add(true) },
];

const adding = (song: Song): Item => ({
  icon: 'plus',
  name: 'Add to playlist',
  items: [
    {
      icon: 'plus',
      name: 'New playlist…',
      run: () => {
        const { dark, focus } = asked()!;
        after = () => setForming({ song: { ...song }, dark, focus });
      },
    },
    'line',
    ...library()
      .playlists.filter(({ own }) => own)
      .map(({ id, title, art }) => ({
        icon: 'note' as const,
        art,
        name: title,
        run: () => void send('addTo', id, { ...song }, false),
      })),
  ],
});

/** For somebody who cannot drag. */
const moving = (uid: number): Item[] => {
  const { entries, index } = queue();
  const at = entries.findIndex((entry) => entry.uid === uid);
  return [
    ...(at > index + 1
      ? [{ icon: 'up', name: 'Move up', run: () => move(uid, at - 1) } as const]
      : []),
    ...(at < entries.length - 1
      ? [
          {
            icon: 'down',
            name: 'Move down',
            run: () => move(uid, at + 1),
          } as const,
        ]
      : []),
  ];
};

/** Lines only between things, never first, last or twice. */
const tidy = (items: Item[]): Item[] =>
  items.filter(
    (item, i) =>
      item !== 'line' ||
      (i > 0 && i < items.length - 1 && items[i - 1] !== item),
  );

/** Where the menu of a song was asked for. */
type From = {
  /** Its entry in the queue, unless it has been played. */
  uid?: number;
  /** The playlist whose row it is. */
  list?: string;
  /** Gets out of the way of the page that the menu goes to. */
  onGo?: () => void;
};

const blockItem = (id: string | null, name: string, multiple = false): Item => {
  const on = blocked().some((block) => matchesArtist(block, id, name));
  const action = on ? 'Unblock artist' : 'Don’t play this artist';
  return {
    icon: on ? 'plus' : 'minus',
    name: multiple ? (on ? `Unblock ${name}` : name) : action,
    run: () => void send('blockArtist', id, name, !on),
  };
};

const blocking = (song: Song): Item[] => {
  const items = song.artists.flatMap((name, i) =>
    name.trim()
      ? [blockItem(song.artistIds?.[i] ?? null, name, song.artists.length > 1)]
      : [],
  );
  return items.length > 1
    ? [{ icon: 'minus', name: 'Don’t play this artist', items }]
    : items;
};

const episodeItems = (song: Song): Item[] =>
  song.kind !== 'episode'
    ? []
    : [
        {
          icon: 'previous',
          name: 'Start again',
          run: () => void send('startAgain', { ...song }),
        },
        {
          icon: 'check',
          name: 'Mark as played',
          run: () => void send('markPlayed', song.id),
        },
        'line',
      ];

export const songMenu = (
  event: MouseEvent,
  song: Song & Partial<Pick<Row, 'key' | 'playable'>>,
  { uid, list, onGo }: From = {},
): void => {
  /** The Mac playlist that this row is in, if it is in one. */
  const mac = list?.startsWith('mac:') ? list : null;
  // YouTube knows nothing of a file.
  if (isLocal(song.id)) {
    ask(
      event,
      tidy([
        ...episodeItems(song),
        ...localItems(song, mac),
        ...blocking(song),
        ...sleeping(song.id),
        ...(uid !== undefined && uid !== player().uid
          ? ([
              'line',
              ...moving(uid),
              {
                icon: 'close',
                name: 'Remove from queue',
                run: () => void send('remove', uid),
              },
            ] as const)
          : []),
      ]),
    );
    return;
  }
  if (offline()) {
    const file = downloads().saved[song.id];
    ask(
      event,
      tidy([
        ...episodeItems(song),
        ...(file
          ? waiting((last) => void send('add', [{ ...song }], last))
          : []),
        'line',
        addingToMac(song),
        ...(mac ? [removingFromMac(mac, song)] : []),
        ...(file ? downloading(song) : []),
        ...blocking(song),
        'line',
        copy(`watch?v=${song.id}`),
        ...copyHere(song.id),
        ...sleeping(song.id),
      ]),
    );
    return;
  }
  const liked = isLiked(song);
  ask(
    event,
    tidy([
      ...episodeItems(song),
      ...(song.playable === false
        ? []
        : ([
            ...waiting((last) => void send('add', [{ ...song }], last)),
            ...(song.kind === 'episode'
              ? []
              : [
                  {
                    icon: 'radio',
                    name: 'Start radio',
                    run: () => void send('startRadio', { ...song }),
                  } as const,
                ]),
          ] as const)),
      'line',
      adding(song),
      addingToMac(song),
      ...(mac ? [removingFromMac(mac, song)] : []),
      ...(list && song.key && isOwn(list)
        ? [
            {
              icon: 'minus',
              name: 'Remove from playlist',
              run: () => void send('removeFrom', list, song.key!, false),
            } as const,
          ]
        : []),
      'line',
      ...(song.playable === false ? [] : downloading(song)),
      'line',
      ...goTo(song, onGo),
      ...blocking(song),
      'line',
      {
        icon: liked ? 'heartFull' : 'heart',
        name: liked ? 'Remove like' : 'Like',
        run: () => void send('like', song.id, !liked),
      },
      copy(`watch?v=${song.id}`),
      ...copyHere(song.id),
      ...sleeping(song.id),
      ...(uid !== undefined && uid !== player().uid
        ? ([
            'line',
            ...moving(uid),
            {
              icon: 'close',
              name: 'Remove from queue',
              run: () => void send('remove', uid),
            },
          ] as const)
        : []),
    ]),
  );
};

/** Putting any song in a playlist kept on this computer. */
const addingToMac = (song: Song): Item => ({
  icon: 'mac',
  name: 'Add to Mac playlist',
  items: [
    {
      icon: 'plus',
      name: 'New playlist',
      run: () => setNaming({ songs: [{ ...song }] }),
    },
    ...(local().playlists.length > 0 ? (['line'] as const) : []),
    ...local().playlists.map(({ id, title }) => ({
      icon: 'mac' as const,
      name: title,
      run: () => {
        void send('addToMacPlaylist', id, [{ ...song }]).then((added) =>
          say(added === 0 ? `Already in ${title}` : `Added to ${title}`),
        );
      },
    })),
  ],
});

const removingFromMac = (list: string, song: Song): Item => ({
  icon: 'minus',
  name: 'Remove from playlist',
  run: () => void send('removeFromMacPlaylist', list, song.id),
});

const localItems = (song: Song, list: string | null): Item[] => [
  ...waiting((last) => void send('add', [{ ...song }], last)),
  'line',
  addingToMac(song),
  ...(list ? [removingFromMac(list, song)] : []),
  'line',
  {
    icon: 'download',
    name: 'Export a copy…',
    run: () => void send('exportSong', song.id),
  },
  { icon: 'edit', name: 'Edit details', run: () => void editDetails(song) },
  {
    icon: 'folder',
    name: 'Show in Finder',
    run: () => void send('revealSong', song.id),
  },
  ...(local().loose?.includes(song.id)
    ? [
        {
          icon: 'minus' as const,
          name: 'Remove from On this Mac',
          run: () => void send('removeFile', song.id),
        },
      ]
    : []),
];

/** Keeping a song from YouTube Music, or letting its file go again. */
const downloading = (song: Song): Item[] => {
  const file = downloads().saved[song.id];
  if (file) {
    return [
      {
        icon: 'folder',
        name: 'Show download in Finder',
        run: () => void send('revealSong', file),
      },
      {
        icon: 'bin',
        name: 'Remove download',
        run: () => void send('removeDownloads', [song.id]),
      },
    ];
  }
  if (downloads().pending.some((one) => one.id === song.id)) return [];
  return [
    {
      icon: 'download',
      name: 'Download',
      run: () => void send('download', [{ ...song }]),
    },
  ];
};

/** The downloaded songs of a list, as far as it has been read. */
const saved = (listId: string): string[] =>
  views()[listId]?.playlist?.rows.flatMap((row) =>
    downloads().saved[row.id] ? [row.id] : [],
  ) ?? [];

/** A Mac playlist can be copied to the account, to share it from there. Files
 *  cannot go. */
const copying = (list: MacPlaylist): Item[] => {
  const songs = list.songs.filter((song) => !isLocal(song.id));
  if (songs.length === 0 || session() !== 'ready' || offline()) return [];
  const { title, description } = list;
  return [
    {
      icon: 'plus',
      name:
        songs.length < list.songs.length
          ? 'Save to YouTube Music (without files)…'
          : 'Save to YouTube Music…',
      run: () => {
        const { focus } = asked()!;
        after = () =>
          setForming({ focus, copy: { title, description, songs } });
      },
    },
  ];
};

/** The menu of a Mac playlist, or with `null` of the files on this Mac. */
export const pageMenu = (event: MouseEvent, id: string | null): void => {
  const list = local().playlists.find((one) => one.id === id);
  if (list) {
    ask(
      event,
      tidy([
        ...(list.songs.length > 0
          ? waiting((last) => void send('add', [...list.songs], last))
          : []),
        'line',
        {
          icon: 'edit',
          name: 'Edit details',
          run: () => setNaming({ list }),
        },
        ...copying(list),
        { icon: 'bin', name: 'Delete', run: () => deleteMac(list) },
      ]),
    );
    return;
  }
  ask(event, [
    { icon: 'plus', name: 'New Mac playlist', run: () => setNaming({}) },
    'line',
    { icon: 'plus', name: 'Add songs…', run: () => void send('addFiles') },
    { icon: 'folder', name: 'Folders', run: () => setFolders({}) },
    {
      icon: 'repeat',
      name: 'Rescan folders',
      run: () => void send('rescanFolders'),
    },
  ]);
};

/** Your own playlists cannot be taken out of the library, only deleted. When
 *  Cadence does not know whose it is, it does not offer to. */
const saving = (card: Card): Item[] => {
  const { id, kind, title } = card;
  const artist = kind === 'artist';
  if (!artist && kind !== 'album' && kind !== 'playlist') return [];
  const saved = isSaved(id);
  if (kind === 'playlist') {
    const known = views()[id]?.playlist;
    const own = known && known.saved === undefined;
    if (own || (saved && !known) || library().status.playlists === 'loading') {
      return [];
    }
  }
  return [
    {
      icon: saved ? 'minus' : 'plus',
      name: artist
        ? saved
          ? 'Unfollow'
          : 'Follow'
        : saved
          ? 'Remove from Library'
          : 'Save to Library',
      run: () => {
        void send('save', { ...card }, !saved);
        if (saved) return;
        say(artist ? `Following ${title}` : `${title} added to Library`);
      },
    },
  ];
};

const pinning = (card: Card): Item[] => {
  if (!['album', 'artist', 'playlist'].includes(card.kind)) return [];
  const on = side().cards.some(({ id }) => id === card.id);
  return [
    {
      icon: 'sidebar',
      name: on ? 'Remove from sidebar' : 'Add to sidebar',
      run: () => void send('pin', { ...card }, !on, false),
    },
  ];
};

const editSidebar: Item = {
  icon: 'edit',
  name: 'Edit sidebar',
  run: () => setEditing(true),
};

/** For something that is in the sidebar, and for somebody who cannot drag. */
const placing = (id: string): Item[] => {
  const { pages, cards } = side();
  const all = pages.some((one) => one.id === id) ? pages : cards;
  const at = all.findIndex((one) => one.id === id);
  if (at < 0) return [];
  return [
    'line',
    ...(at > 0
      ? [
          {
            icon: 'up',
            name: 'Move up',
            run: () => arrange(all, at, at - 1),
          } as const,
        ]
      : []),
    ...(at < all.length - 1
      ? [
          {
            icon: 'down',
            name: 'Move down',
            run: () => arrange(all, at, at + 1),
          } as const,
        ]
      : []),
    editSidebar,
  ];
};

/** For the empty part of the sidebar. */
export const sidebarMenu = (event: MouseEvent): void =>
  ask(event, [editSidebar]);

/** For a page in the sidebar. */
export const placeMenu = (event: MouseEvent, id: SidePage): void =>
  ask(event, [
    {
      icon: 'sidebar',
      name: 'Remove from sidebar',
      run: () => void send('pinPage', id, false, false),
    },
    ...placing(id),
  ]);

/** What somebody can do with a playlist of their own. */
const owning = ({ id, title }: Card): Item[] => {
  if (!isOwn(id)) return [];
  const then = (open: (focus: Element | null) => void) => () => {
    const { focus } = asked()!;
    after = () => open(focus);
  };
  return [
    {
      icon: 'plus',
      name: 'Add songs',
      run: then(() => {
        show(id);
        setAdding(id);
      }),
    },
    {
      icon: 'edit',
      name: 'Edit playlist',
      run: then((focus) => setForming({ id, focus })),
    },
    {
      icon: 'bin',
      name: 'Delete playlist',
      run: then((focus) => setDeleting({ id, title, focus })),
    },
    'line',
  ];
};

/** `placed` is for a card in the sidebar. */
export const cardMenu = (
  event: MouseEvent,
  card: Card,
  placed = false,
): void => {
  const { song, id, kind } = card;
  const last = placed ? placing(id) : [];
  if (kind === 'artist') {
    ask(event, [
      { icon: 'person', name: 'Go to artist', run: () => show(id) },
      ...saving(card),
      blockItem(id, card.title),
      ...pinning(card),
      copy(`channel/${id}`),
      ...last,
    ]);
    return;
  }
  const path = song
    ? `watch?v=${id}`
    : kind === 'playlist'
      ? `playlist?list=${id}`
      : `browse/${id}`;
  const play = (shuffle: boolean) => () =>
    void send('playCard', { ...card }, shuffle);
  ask(
    event,
    tidy([
      { icon: 'play', name: 'Play', run: play(false) },
      ...(song ? episodeItems(song) : []),
      ...(song
        ? []
        : [{ icon: 'shuffle', name: 'Shuffle', run: play(true) } as const]),
      'line',
      ...waiting((last) =>
        song
          ? void send('add', [{ ...song }], last)
          : void send('addList', id, last),
      ),
      'line',
      ...(song
        ? downloading(song)
        : kind === 'playlist' || kind === 'album'
          ? [
              {
                icon: 'download',
                name: 'Download all',
                run: () => void send('downloadList', id),
              } as const,
            ]
          : []),
      ...(!song && saved(id).length > 0
        ? [
            {
              icon: 'play',
              name: 'Play downloaded songs',
              run: () => void send('playDownloaded', id),
            } as const,
          ]
        : []),
      ...(!song && saved(id).length > 0
        ? [
            {
              icon: 'bin',
              name: 'Remove downloads',
              run: () => void send('removeDownloads', saved(id)),
            } as const,
          ]
        : []),
      'line',
      ...(song
        ? [adding(song), 'line' as const, ...goTo(song), ...blocking(song)]
        : []),
      ...owning(card),
      ...saving(card),
      ...pinning(card),
      copy(path),
      ...last,
    ]),
  );
};

function Items(props: { items: Item[]; dark: boolean }): JSX.Element {
  return (
    <For each={props.items}>
      {(item) =>
        item === 'line' ? (
          <Menu.Separator class="menu-line" />
        ) : 'items' in item ? (
          <Menu.Sub gutter={2} shift={-6}>
            <Menu.SubTrigger class="menu-item">
              <Icon name={item.icon} size={16} />
              <span class="clip">{item.name}</span>
              <Icon name="forward" size={14} />
            </Menu.SubTrigger>
            <Menu.Portal>
              <Menu.SubContent
                class="menu scroll"
                data-dark={props.dark ? '' : undefined}
              >
                <Items dark={props.dark} items={item.items} />
              </Menu.SubContent>
            </Menu.Portal>
          </Menu.Sub>
        ) : (
          <Menu.Item class="menu-item" onSelect={item.run}>
            {'art' in item ? (
              <Art art={item.art} lazy size={20} />
            ) : (
              <Icon name={item.icon} size={16} />
            )}
            <span class="clip">{item.name}</span>
          </Menu.Item>
        )
      }
    </For>
  );
}

function Open(props: { asked: Asked }): JSX.Element {
  const { items, at, of, dark, focus, keys } = untrack(() => props.asked);
  /** The menu takes the keyboard itself, and passes it on. */
  const start = (content: HTMLElement) => {
    if (!keys) return;
    const first = () =>
      content.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    content.addEventListener('focus', first, { once: true });
  };
  const [open, setOpen] = createSignal(true);
  /** Closed by whoever opened it, and not by a page that took its place. */
  let done = false;
  of?.setAttribute('data-menu', '');
  onCleanup(() => of?.removeAttribute('data-menu'));
  return (
    <Menu.Root
      getAnchorRect={() => at}
      gutter={at.width === undefined ? 2 : 6}
      onOpenChange={(is) => {
        setOpen(is);
        if (is) return;
        done = true;
        of?.removeAttribute('data-menu');
        // Once it has faded. Otherwise it would hold on to a page you left.
        setTimeout(() => asked() === props.asked && setAsked(null), 200);
      }}
      open={open()}
      placement="bottom-start"
    >
      <Menu.Portal>
        <Menu.Content
          aria-label="Actions"
          class="menu"
          data-dark={dark ? '' : undefined}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            // Another page or another menu has the keyboard now. On a slow
            // computer this one can be gone before it gets here.
            if (after) {
              after();
              after = null;
              return;
            }
            if (!done || (asked() && asked() !== props.asked)) return;
            if (focus instanceof HTMLElement && focus.isConnected) {
              focus.focus({ preventScroll: true });
            }
          }}
          ref={start}
        >
          <Items dark={dark} items={items} />
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}

export function Menus(): JSX.Element {
  // Before the next page is drawn, which may want the keyboard.
  createComputed(on([place, searchCalls], () => setAsked(null)));
  return (
    <Show keyed when={asked()}>
      {(now) => <Open asked={now} />}
    </Show>
  );
}
