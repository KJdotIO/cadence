import {
  createEffect,
  createMemo,
  createSignal,
  type JSX,
  on,
  Show,
} from 'solid-js';

import { isLocal } from '@/engine/local';

import { Art } from './art';
import { Bars } from './bars';
import { Icon, Swap } from './icons';
import { setNaming } from './mac-dialogs';
import { menuKeys, songMenu } from './menus';
import { createReorder } from './reorder';
import { ROW, Rows, type RowsHandle } from './rows';

import { isLiked, move, moved, player, queue, send } from '../client';
import { calm } from '../motion';
import { names, time } from '../words';

/** How much of the last played song shows, as a sign that there is more. */
const PEEK = 20;

/**
 * The queue, with the current song at the top. Played songs are above it, and
 * those to come can be dragged and removed.
 */
export function Queue(props: { onGo?: () => void }): JSX.Element {
  let scroller!: HTMLDivElement;
  let handle: RowsHandle | undefined;
  const entries = () => queue().entries;
  const now = () => queue().index;
  const waits = () => entries().length - 1 > now();
  /** Every song of the queue once, to keep as a playlist. */
  const queued = () => [
    ...new Map(entries().map(({ song }) => [song.id, { ...song }])).values(),
  ];
  /** The row that the keyboard is on. It belongs to the song, not the place. */
  const [chosen, setChosen] = createSignal<number | null>(null);
  const active = createMemo(() => {
    const at = entries().findIndex(({ uid }) => uid === chosen());
    return at < 0 ? now() : at;
  });

  // The list follows the music, unless somebody is looking elsewhere in it.
  createEffect(
    on(
      () => [now(), entries()[now()]?.uid] as const,
      ([index, uid], before) => {
        if (index === before?.[0]) return;
        const from = before && Math.max(0, before[0] * ROW - PEEK);
        const away =
          from !== undefined && Math.abs(scroller.scrollTop - from) > ROW * 1.5;
        // The same song in another place is a new order, not a step.
        const step = before !== undefined && uid !== before[1];
        if (away && step) return;
        queueMicrotask(() => handle?.scrollTo(index, 'start', step && !calm()));
      },
    ),
  );

  const reorder = createReorder({
    step: ROW,
    first: () => now() + 1,
    last: () => entries().length - 1,
    scroller: () => scroller,
    drop: (from, to) => move(entries()[from].uid, to),
  });
  // The new order has arrived, so the rows are where they were drawn.
  createEffect(on(queue, reorder.letGo));

  const choose = (uid: number) =>
    void (uid === entries()[now()]?.uid ? send('toggle') : send('jump', uid));

  const keys = (event: KeyboardEvent) => {
    const at = active();
    const entry = entries()[at];
    const by = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (menuKeys(event, document.querySelector(`#queue-${entry?.uid}`))) return;
    if (!entry || event.metaKey) return;
    const to = Math.min(entries().length - 1, Math.max(0, at + (by ?? 0)));
    if (by && event.altKey) {
      if (at > now() && to > now()) move(entry.uid, to);
      setChosen(entry.uid);
    } else if (by) {
      setChosen(entries()[to].uid);
    } else if (event.key === 'Enter') choose(entry.uid);
    else if (event.key === 'Backspace' || event.key === 'Delete') {
      if (at > now()) {
        // The next row takes its place, or the one before at the end.
        setChosen((entries()[at + 1] ?? entries()[at - 1]).uid);
        void send('remove', entry.uid);
      }
    } else return;
    event.preventDefault();
    event.stopPropagation();
    // A row that moves is not there yet.
    handle?.scrollTo(by ? to : active(), 'nearest');
  };

  return (
    <div class="queue">
      <div class="queue-head">
        <div>
          <h2>Queue</h2>
          <p class="clip">
            {waits()
              ? queue().source && `From ${queue().source!.title}`
              : 'Nothing plays after this song'}
          </p>
        </div>
        <div class="queue-actions">
          <Show when={entries().length > 1}>
            <button
              class="button"
              data-plain
              onClick={() => setNaming({ songs: queued(), queue: true })}
              type="button"
            >
              Save
            </button>
          </Show>
          <Show when={waits()}>
            <button
              class="button"
              data-plain
              onClick={() => void send('clearWaiting')}
              type="button"
            >
              Clear
            </button>
          </Show>
        </div>
      </div>
      <p class="unseen" role="status">
        {moved()}
      </p>
      <div
        aria-activedescendant={`queue-${entries()[active()]?.uid}`}
        aria-label="Queue"
        class="queue-list scroll"
        data-played={now() > 0 ? '' : undefined}
        onKeyDown={keys}
        ref={scroller}
        role="listbox"
        style={{ 'scroll-padding-top': `${PEEK}px` }}
        tabindex="0"
      >
        <Rows
          handle={(ready) => (handle = ready)}
          items={entries()}
          keep={reorder.lift()?.from ?? active()}
          key={(entry) => entry.uid}
          reach={now()}
          scroller={() => scroller}
        >
          {(entry, index) => {
            const song = () => entry().song;
            const current = () => index() === now();
            const played = () => index() < now();
            const menu = (event: MouseEvent) =>
              songMenu(event, song(), {
                uid: index() > now() ? entry().uid : undefined,
                onGo: props.onGo,
              });
            return (
              <div
                aria-current={current() ? 'true' : undefined}
                aria-label={`${song().title}, ${names(song().artists)}${isLiked(song()) ? ', liked' : ''}${played() ? ', played' : ''}`}
                aria-selected={index() === active()}
                class="queue-row"
                data-lifted={reorder.state(index())}
                data-menu-of
                data-moving={reorder.lift() ? '' : undefined}
                data-played={played() ? '' : undefined}
                id={`queue-${entry().uid}`}
                onClick={() => !reorder.dragged() && choose(entry().uid)}
                onContextMenu={menu}
                onPointerDown={(event) => reorder.press(event, index())}
                role="option"
                style={{ transform: `translateY(${reorder.shift(index())}px)` }}
              >
                {/* The whole row can be dragged. This shows that it can. */}
                <Show when={index() > now()}>
                  <span aria-hidden="true" class="queue-grip">
                    <Icon name="grip" size={16} />
                  </span>
                </Show>
                <span class="row-art">
                  <Art art={song().art} size={40} />
                  <Show when={current()}>
                    <span class="row-mark" data-shown>
                      <Bars moving={player().status === 'playing'} />
                    </span>
                  </Show>
                </span>
                <span class="queue-text">
                  <span class="clip" title={song().title}>
                    {song().title}
                  </span>
                  <span class="clip">
                    {names(song().artists)}
                    <Show when={entry().added}> · Added by you</Show>
                  </span>
                </span>
                {/* These three are only for the pointer, so they are not
                    buttons: a row is one thing to press, and the keyboard has
                    ⌃↩ for the menu and Delete. */}
                <span
                  aria-hidden="true"
                  class="queue-heart icon-button"
                  data-liked={isLiked(song()) ? '' : undefined}
                  onClick={(event) => {
                    event.stopPropagation();
                    void send('like', song().id, !isLiked(song()));
                  }}
                  onPointerDown={(event) => event.stopPropagation()}
                  // A file has no heart, and keeps its place empty.
                  style={{
                    visibility: isLocal(song().id) ? 'hidden' : undefined,
                  }}
                  title={isLiked(song()) ? 'Remove like' : 'Like'}
                >
                  <Swap
                    first="heart"
                    second="heartFull"
                    showSecond={isLiked(song())}
                    size={16}
                  />
                </span>
                <span class="queue-end">
                  <span class="queue-time">
                    {song().duration > 0 && time(song().duration)}
                  </span>
                  <span
                    aria-hidden="true"
                    class="queue-more icon-button"
                    onClick={menu}
                    onPointerDown={(event) => event.stopPropagation()}
                    title="More"
                  >
                    <Icon name="moreTall" size={18} />
                  </span>
                </span>
                <Show
                  fallback={<span class="queue-remove" />}
                  when={index() > now()}
                >
                  <span
                    aria-hidden="true"
                    class="queue-remove icon-button"
                    onClick={(event) => {
                      event.stopPropagation();
                      void send('remove', entry().uid);
                    }}
                    onPointerDown={(event) => event.stopPropagation()}
                    title="Remove"
                  >
                    <Icon name="close" size={16} />
                  </span>
                </Show>
              </div>
            );
          }}
        </Rows>
      </div>
    </div>
  );
}
