import { createSignal, For, type JSX, Match, Show, Switch } from 'solid-js';

import { isLocal } from '@/engine/local';

import { Art } from './art';
import { Bars } from './bars';
import { Icon, Swap } from './icons';
import { menuKeys, songMenu } from './menus';
import { Link, Names } from './names';
import { dragSong, dropSong } from './song-drag';

import { offline, say, downloads, isLiked, player, send } from '../client';
import { time } from '../words';

import type { Row, Song } from '@/engine/types';

/** What a list is about, and so what its rows need not repeat. */
type Look = 'list' | 'album' | 'artist';

/** The song whose cover is still on its way to its row. */
const [landing, setLanding] = createSignal<string | null>(null);
export { setLanding };

export function SongRow(props: {
  song: Row;
  index: number;
  /** Where the keyboard is. */
  active: boolean;
  /** This row is the one that plays. */
  current: boolean;
  look?: Look;
  /** False in a list of liked songs, where every heart says the same. Then
   *  they show only under the pointer. */
  hearts?: boolean;
  /** The playlist that it is a row of. */
  list?: string;
  /** Chosen, together with others, to be acted on. */
  picked?: boolean;
  onActive: () => void;
  onPress: () => void;
}): JSX.Element {
  const song = () => props.song;
  const look = () => props.look ?? 'list';
  const mark = () => (
    <Show fallback={<Icon name="play" size={18} />} when={props.current}>
      <Bars moving={player().status === 'playing'} />
    </Show>
  );
  return (
    <div
      aria-current={props.current ? 'true' : undefined}
      aria-rowindex={props.index + 1}
      aria-selected={props.picked ?? props.active}
      class="row"
      data-look={look()}
      data-menu-of
      data-off={song().playable && !away(song()) ? undefined : ''}
      data-picked={props.picked ? '' : undefined}
      data-playing={props.current ? '' : undefined}
      data-song={song().id}
      draggable={true}
      id={`row-${props.index}`}
      onClick={() => {
        if (away(song())) say('You’re offline.', { tone: 'error' });
        else props.onPress();
      }}
      onContextMenu={(event) => {
        props.onActive();
        songMenu(event, song(), { list: props.list });
      }}
      onDragEnd={dropSong}
      onDragStart={(event) => dragSong(event, { ...song() })}
      role="row"
    >
      <Show
        fallback={
          <span
            class="row-art"
            data-landing={landing() === song().id ? '' : undefined}
          >
            <Art art={song().art} size={40} />
            <span class="row-mark" data-shown={props.picked ? '' : undefined}>
              <Show fallback={mark()} when={props.picked}>
                <Icon name="check" size={18} />
              </Show>
            </span>
          </span>
        }
        when={look() === 'album'}
      >
        <span class="row-number">
          <span>{song().number}</span>
          <span class="row-mark">{mark()}</span>
        </span>
      </Show>
      <span class="row-name" role="gridcell">
        <span class="row-title">
          <span class="clip" title={song().title}>
            {song().title}
          </span>
          <Show when={song().explicit}>
            <abbr class="explicit" title="Explicit">
              E
            </abbr>
          </Show>
          <Kept id={song().id} />
        </span>
        <Show when={look() === 'list' || !song().playable}>
          <span class="row-artist clip">
            <Show when={look() === 'list'}>
              <Show fallback={<Names of={song()} quiet />} when={song().about}>
                {(about) => [song().when, about()].filter(Boolean).join(' · ')}
              </Show>
            </Show>
            <Show when={!song().playable}>
              {look() === 'list' && ' · '}Not available
            </Show>
          </span>
        </Show>
      </span>
      <span class="row-album clip" role="gridcell">
        <Switch>
          <Match when={look() === 'album'}>{song().plays}</Match>
          {/* A single carries its song's name, which says nothing twice. */}
          <Match when={song().album === song().title}>{null}</Match>
          <Match when={song().albumId}>
            {(id) => (
              <Link quiet to={id()}>
                {song().album}
              </Link>
            )}
          </Match>
          <Match when={true}>{song().album}</Match>
        </Switch>
      </span>
      <span class="row-cell" role="gridcell">
        <Keep song={song()} />
      </span>
      <span class="row-cell" role="gridcell">
        {/* A file has no heart, and keeps its column empty. */}
        <Show fallback={<span class="row-gap" />} when={!isLocal(song().id)}>
          <button
            aria-label={`Like ${song().title}`}
            aria-pressed={isLiked(song())}
            class="row-liked"
            data-quiet={props.hearts === false ? '' : undefined}
            onClick={(event) => {
              event.stopPropagation();
              void send('like', song().id, !isLiked(song()));
            }}
            tabindex="-1"
            title={isLiked(song()) ? 'Remove like' : 'Like'}
            type="button"
          >
            <Swap
              first="heart"
              second="heartFull"
              showSecond={isLiked(song())}
              size={16}
            />
          </button>
        </Show>
      </span>
      <span class="row-time" role="gridcell">
        {song().duration > 0 ? time(song().duration) : song().plays}
      </span>
      <span class="row-cell" role="gridcell">
        <button
          aria-haspopup="menu"
          aria-label={`More for ${song().title}`}
          class="icon-button row-more"
          onClick={(event) => songMenu(event, song(), { list: props.list })}
          tabindex="-1"
          type="button"
        >
          <Icon name="moreTall" size={18} />
        </button>
      </span>
    </div>
  );
}

/** Downloads a song from its row, or moves its file to the Bin. */
function Keep(props: { song: Row }): JSX.Element {
  const saved = () => Boolean(downloads().saved[props.song.id]);
  const offered = () =>
    saved() ||
    (!isLocal(props.song.id) &&
      props.song.playable &&
      !offline() &&
      !downloads().pending.some((one) => one.id === props.song.id));
  return (
    <Show fallback={<span class="row-gap" />} when={offered()}>
      <button
        aria-label={`${saved() ? 'Remove download of' : 'Download'} ${props.song.title}`}
        class="row-keep"
        onClick={(event) => {
          event.stopPropagation();
          if (saved()) void send('removeDownloads', [props.song.id]);
          else void send('download', [{ ...props.song }]);
        }}
        tabindex="-1"
        title={saved() ? 'Remove download' : 'Download'}
        type="button"
      >
        <Icon name={saved() ? 'bin' : 'download'} size={16} />
      </button>
    </Show>
  );
}

/** A song that needs the internet, while there is none. */
const away = (song: Song): boolean =>
  offline() && !isLocal(song.id) && !downloads().saved[song.id];

/** The keys that every list of songs has. */
export const songKeys = (
  event: KeyboardEvent,
  list: {
    songs: Row[];
    /** Where the keyboard is. */
    at: number | null;
    /** How many rows Page Up and Page Down go past. */
    page?: number;
    go: (to: number) => void;
    press: (song: Row) => void;
  },
): void => {
  const at = list.at ?? -1;
  if (menuKeys(event, document.querySelector(`#row-${at}`))) return;
  if (event.metaKey || event.ctrlKey || event.altKey) return;
  const last = list.songs.length - 1;
  const to = {
    ArrowDown: at + 1,
    ArrowUp: at - 1,
    Home: 0,
    End: last,
    ...(list.page && { PageDown: at + list.page, PageUp: at - list.page }),
  }[event.key];
  if (to !== undefined) list.go(Math.min(last, Math.max(0, to)));
  else if (event.key === 'Enter' && list.songs[at]) {
    if (away(list.songs[at])) say('You’re offline.', { tone: 'error' });
    else list.press(list.songs[at]);
  } else return;
  event.preventDefault();
  event.stopPropagation();
};

/** Tab reaches a list before any row is chosen, and Enter must not be a guess. */
export const arrives = (event: KeyboardEvent, choose: () => void): void => {
  if (event.key === 'Tab' && event.target === event.currentTarget) choose();
};

/** A short list of songs. A playlist can be thousands long and has its own. */
export function SongList(props: {
  songs: Row[];
  label: string;
  look?: Look;
  /** Plays a song that is not playing yet. */
  onPlay: (song: Row) => void;
}): JSX.Element {
  let list!: HTMLDivElement;
  const [active, setActive] = createSignal<number | null>(null);
  const current = (song: Row) => player().song?.id === song.id;
  const press = (song: Row) => {
    if (!song.playable) return;
    if (current(song)) void send('toggle');
    else props.onPlay(song);
  };
  const keys = (event: KeyboardEvent) =>
    songKeys(event, {
      songs: props.songs,
      at: active(),
      go: (to) => {
        setActive(to);
        list.children[to]?.scrollIntoView({ block: 'nearest' });
      },
      press,
    });
  return (
    <div
      aria-activedescendant={active() === null ? undefined : `row-${active()}`}
      aria-label={props.label}
      aria-rowcount={props.songs.length}
      class="rows"
      onKeyDown={keys}
      onKeyUp={(event) => arrives(event, () => setActive(active() ?? 0))}
      ref={list}
      role="grid"
      tabindex="0"
    >
      <For each={props.songs}>
        {(song, index) => (
          <SongRow
            active={index() === active()}
            current={current(song)}
            index={index()}
            look={props.look}
            onActive={() => setActive(index())}
            onPress={() => press(song)}
            song={song}
          />
        )}
      </For>
    </div>
  );
}

/** Rows that are on their way. */
export function RowBones(props: { look?: Look }): JSX.Element {
  return (
    <div aria-label="Loading" class="rows bones" role="status">
      <For each={[210, 150, 260, 180, 230, 140, 200]}>
        {(width) => (
          <div class="row" data-look={props.look}>
            <Show
              fallback={
                <div class="art" style={{ width: '40px', height: '40px' }} />
              }
              when={props.look === 'album'}
            >
              <span />
            </Show>
            <span class="row-name">
              <span
                class="bone"
                style={{ width: `${width}px`, height: '12px' }}
              />
              <Show when={!props.look}>
                <span
                  class="bone"
                  style={{
                    width: `${width * 0.55}px`,
                    height: '10px',
                    'margin-top': '8px',
                  }}
                />
              </Show>
            </span>
          </div>
        )}
      </For>
    </div>
  );
}

/** Says that a song is a file here, or is on its way to being one. */
function Kept(props: { id: string }): JSX.Element {
  const coming = () => downloads().pending.find((one) => one.id === props.id);
  return (
    <Switch>
      <Match when={downloads().saved[props.id]}>
        <span
          aria-label="Downloaded"
          class="kept"
          role="img"
          title="Downloaded"
        >
          <Icon name="download" size={13} />
        </span>
      </Match>
      <Match when={coming()}>
        {(one) => (
          <span
            aria-label={
              one().progress === null ? 'Waiting to download' : 'Downloading'
            }
            class="kept-coming"
            role="img"
            style={{ '--done': `${one().progress ?? 0}%` }}
            title={
              one().progress === null
                ? 'Waiting to download'
                : `Downloading, ${one().progress}%`
            }
          />
        )}
      </Match>
    </Switch>
  );
}
