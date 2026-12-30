import {
  type Accessor,
  createEffect,
  createMemo,
  createSignal,
  For,
  type JSX,
  on,
  onCleanup,
  onMount,
  untrack,
} from 'solid-js';

import { calm, spring } from '../motion';

/** Every song row is this tall, in playlists and in the queue. */
export const ROW = 52;
/** Rows drawn beyond each edge, so that fast scrolling meets no gaps. */
const SPARE = 8;

export type RowsHandle = {
  scrollTo: (
    index: number,
    align: 'start' | 'center' | 'nearest',
    smooth?: boolean,
  ) => void;
};

/**
 * A long list that draws only the rows in view. All rows have one height, so
 * their places are known without measuring anything. A row belongs to its key:
 * a fresh copy of the same song changes the row and does not replace it.
 */
export function Rows<T>(props: {
  items: T[];
  key: (item: T) => string | number;
  scroller: () => HTMLElement;
  /** The height of what comes before the list, inside the scroller. */
  margin?: number;
  /** A row that stays drawn when it is out of view. */
  keep?: number | null;
  /** A row near the end that must still be able to reach the top. */
  reach?: number;
  /** Rows make room for one that is added, and close up after one that goes. */
  slides?: boolean;
  handle?: (handle: RowsHandle) => void;
  children: (item: Accessor<T>, index: Accessor<number>) => JSX.Element;
}): JSX.Element {
  const [top, setTop] = createSignal(0);
  const [height, setHeight] = createSignal(window.innerHeight);

  onMount(() => {
    const scroller = props.scroller();
    const read = () => setTop(scroller.scrollTop);
    const watcher = new ResizeObserver(() => {
      setHeight(scroller.clientHeight);
      read();
    });
    read();
    scroller.addEventListener('scroll', read, { passive: true });
    watcher.observe(scroller);
    onCleanup(() => {
      scroller.removeEventListener('scroll', read);
      watcher.disconnect();
    });
    props.handle?.({
      scrollTo: (index, align, smooth) => {
        const { scrollPaddingTop, scrollPaddingBottom } =
          getComputedStyle(scroller);
        const before = parseFloat(scrollPaddingTop) || 0;
        const after = parseFloat(scrollPaddingBottom) || 0;
        const at = (props.margin ?? 0) + index * ROW;
        const highest = at - before;
        const lowest = at + ROW + after - scroller.clientHeight;
        const to = {
          start: highest,
          center: (highest + lowest) / 2,
          nearest: Math.min(highest, Math.max(lowest, scroller.scrollTop)),
        }[align];
        scroller.scrollTo({ top: to, behavior: smooth ? 'smooth' : 'instant' });
        read();
      },
    });
  });

  /** What was in the list before its last change. */
  let known: Set<string | number> | null = null;
  createEffect(() => {
    if (!props.slides) return;
    const now = new Set(props.items.map((item) => props.key(item)));
    // Rows that are drawn in this turn still see the one before.
    queueMicrotask(() => (known = now));
  });
  const slide = (row: HTMLElement, by: number) => {
    if (calm()) return;
    row.animate(
      [{ transform: `translateY(${by * ROW}px)` }, { transform: 'none' }],
      { duration: spring.snap, easing: spring.curve },
    );
  };

  const first = createMemo(() => {
    // A list that has become shorter has not scrolled back yet.
    const end = (props.margin ?? 0) + props.items.length * ROW - height();
    const from = Math.min(top(), Math.max(0, end)) - (props.margin ?? 0);
    return Math.max(0, Math.floor(from / ROW) - SPARE);
  });
  const shown = createMemo(() => {
    const count = Math.ceil(height() / ROW) + SPARE * 2 + 1;
    const last = Math.min(props.items.length, first() + count);
    const all = Array.from(
      { length: Math.max(0, last - first()) },
      (_, i) => first() + i,
    );
    const { keep } = props;
    if (keep != null && keep >= 0 && keep < props.items.length) {
      if (keep < first()) all.unshift(keep);
      else if (keep >= last) all.push(keep);
    }
    return all;
  });

  return (
    <div
      role="presentation"
      style={{
        position: 'relative',
        height: `${props.items.length * ROW}px`,
        'min-height':
          props.reach === undefined
            ? undefined
            : `${(props.reach - 1) * ROW + height()}px`,
      }}
    >
      <For each={shown().map((index) => props.key(props.items[index]))}>
        {(_, i) => {
          const index = createMemo<number>((last) => shown()[i()] ?? last, 0);
          const item = createMemo<T>(
            (last) => props.items[index()] ?? last,
            untrack(() => props.items[index()]),
          );
          let row!: HTMLDivElement;
          onMount(() => {
            const fresh =
              known?.size &&
              known.size !== props.items.length &&
              !known.has(props.key(item()));
            if (fresh) {
              row.animate(
                { opacity: [0, 1] },
                { duration: 200, easing: 'ease' },
              );
            }
          });
          createEffect(
            on(
              index,
              (now, before) => {
                // Another order altogether is not something to follow.
                const by = (before ?? now) - now;
                if (props.slides && Math.abs(by) === 1) slide(row, by);
              },
              { defer: true },
            ),
          );
          return (
            <div
              ref={row}
              role="presentation"
              style={{
                position: 'absolute',
                inset: `${index() * ROW}px 0 auto`,
              }}
            >
              {props.children(item, index)}
            </div>
          );
        }}
      </For>
    </div>
  );
}
