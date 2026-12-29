import {
  createEffect,
  createMemo,
  createSignal,
  type JSX,
  on,
  onMount,
} from 'solid-js';

import { attended, settings } from '../client';
import { calm } from '../motion';

/** How each stands when nothing plays, as in the styles. */
const RESTS = ['scaleY(0.4)', 'scaleY(0.75)', 'scaleY(0.25)'];
/** Where each bar begins to move, as in the styles. */
const STARTS = ['scaleY(0.45)', 'scaleY(0.9)', 'scaleY(0.35)'];
const EASE = 'cubic-bezier(0.23, 1, 0.32, 1)';

/** Three bars that move while the song does. Used wherever a song plays. */
export function Bars(props: { moving: boolean }): JSX.Element {
  let bars!: HTMLSpanElement;
  const [moving, setMoving] = createSignal(false);

  const change = (to: boolean) => {
    const all = [...bars.children] as HTMLElement[];
    // From the height that each has now, which is gone once it stops.
    const from = all.map((bar) => getComputedStyle(bar).transform);
    setMoving(to);
    if (calm()) return;
    for (const [i, bar] of all.entries()) {
      bar.animate(
        { transform: [from[i], to ? STARTS[i] : RESTS[i]] },
        // They start to move 160 ms later, and settle slower than that.
        { duration: to ? 160 : 420, easing: EASE },
      );
    }
  };
  // They rest while you are in another app. See `GLANCE`.
  const lively = createMemo(
    () => props.moving && attended() && !settings().lighter,
  );
  onMount(() => lively() && change(true));
  createEffect(on(lively, change, { defer: true }));

  return (
    <span class="bars" data-moving={moving() ? '' : undefined} ref={bars}>
      <i />
      <i />
      <i />
    </span>
  );
}
