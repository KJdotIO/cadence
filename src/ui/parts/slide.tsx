import {
  createEffect,
  createMemo,
  createSignal,
  type JSX,
  on,
  onCleanup,
  Show,
} from 'solid-js';

import { attended, settings } from '../client';
import { calm } from '../motion';

/** Pixels each second: slow enough to read along. */
const SPEED = 32;
/** How long the start of it stays before it moves. */
const REST = 3500;
/** Between the end and the start that follows it. */
const GAP = 56;

/**
 * One line of words. When there is no room for all of them they move slowly
 * past, rest at the start, and go again. Resting the pointer on them stops
 * them. Without movement they end in "…".
 */
export function Slide(props: { words: string }): JSX.Element {
  let box!: HTMLSpanElement;
  let track!: HTMLSpanElement;
  let first!: HTMLSpanElement;
  const [long, setLong] = createSignal(0);
  const [held, setHeld] = createSignal(false);

  const moves = () => settings().slideTitles && !settings().lighter && !calm();
  /** How wide the words are, when that is too wide. */
  const measure = () => {
    const width = first.scrollWidth;
    const room =
      box.clientWidth - parseFloat(getComputedStyle(box).paddingLeft);
    setLong(width > room + 1 ? width : 0);
  };
  const watcher = new ResizeObserver(measure);
  onCleanup(() => watcher.disconnect());
  const words = createMemo(() => props.words);
  createEffect(on(words, measure));
  const slides = () => moves() && long() > 0;

  let motion: Animation | undefined;
  createEffect(
    on([slides, long, words], ([on, width]) => {
      motion?.cancel();
      motion = undefined;
      if (!on) return;
      const way = width + GAP;
      const time = REST + (way / SPEED) * 1000;
      const start = { transform: 'none' };
      motion = track.animate(
        [
          start,
          { ...start, offset: REST / time },
          { transform: `translateX(${-way}px)` },
        ],
        { duration: time, iterations: Infinity },
      );
      if (held() || !attended()) motion.pause();
    }),
  );
  createEffect(() => {
    if (held() || !attended()) motion?.pause();
    else motion?.play();
  });
  onCleanup(() => motion?.cancel());

  return (
    <span
      class="slide"
      data-slides={slides() ? '' : undefined}
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      ref={(element) => {
        box = element;
        watcher.observe(element);
      }}
      title={props.words}
    >
      <span class="slide-track" ref={track} style={{ gap: `${GAP}px` }}>
        <span class="slide-words" ref={first}>
          {props.words}
        </span>
        <Show when={slides()}>
          <span aria-hidden="true">{props.words}</span>
        </Show>
      </span>
    </span>
  );
}
