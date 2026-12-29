import { createSignal, onCleanup } from 'solid-js';

/** How far a row moves before it is a drag, and not a press. */
const START = 5;
/** How long a row takes to its new place. */
const SETTLE = 180;

type Lift = {
  from: number;
  to: number;
  /** How far the row has moved from its place. */
  by: number;
  settling: boolean;
};

/** Rows of one height that can be dragged to another place. */
export const createReorder = (list: {
  /** From the top of a row to the top of the next one. */
  step: number;
  /** The places that a row can go to. */
  first: () => number;
  last: () => number;
  /** What scrolls near an edge. */
  scroller?: () => HTMLElement;
  /** Called with a new place. The new order has to come back, and then `letGo`
   *  is called: until then the rows are drawn where they will be. */
  drop: (from: number, to: number) => void;
}) => {
  const [lift, setLift] = createSignal<Lift | null>(null);
  let drag: AbortController | undefined;
  let dragged = false;

  const letGo = () => {
    drag?.abort();
    setLift(null);
  };
  onCleanup(letGo);

  const slot = (from: number, by: number) =>
    Math.min(
      list.last(),
      Math.max(list.first(), from + Math.round(by / list.step)),
    );

  const press = (event: PointerEvent, index: number) => {
    dragged = false;
    // One at a time: the last one may still be on its way to its place.
    if (event.button !== 0 || index < list.first() || lift()) return;
    const row = event.currentTarget as HTMLElement;
    const { pointerId, clientY: start } = event;
    const scroller = list.scroller?.();
    const top = scroller?.scrollTop ?? 0;
    let y = start;
    let frame = 0;
    drag?.abort();
    drag = new AbortController();
    const { signal } = drag;
    signal.addEventListener('abort', () => cancelAnimationFrame(frame));

    const follow = () => {
      const by = y - start + (scroller?.scrollTop ?? 0) - top;
      setLift({ from: index, by, to: slot(index, by), settling: false });
    };
    // Near an edge the list scrolls, faster the closer it gets.
    const edge = () => {
      if (!scroller) return;
      const box = scroller.getBoundingClientRect();
      const over =
        Math.min(0, y - box.top - 48) + Math.max(0, y - box.bottom + 48);
      if (over !== 0) {
        scroller.scrollTop += over * 0.2;
        follow();
      }
      frame = requestAnimationFrame(edge);
    };
    const finish = (settle: boolean) => {
      const held = lift();
      if (!held || !settle) {
        letGo();
        return;
      }
      drag?.abort();
      const { from, to } = held;
      setLift({ ...held, by: (to - from) * list.step, settling: true });
      setTimeout(() => {
        if (!lift()) return;
        if (from === to) setLift(null);
        else list.drop(from, to);
      }, SETTLE);
    };

    window.addEventListener(
      'pointermove',
      (move) => {
        y = move.clientY;
        if (!lift()) {
          if (Math.abs(y - start) < START) return;
          dragged = true;
          row.setPointerCapture(pointerId);
          frame = requestAnimationFrame(edge);
        }
        follow();
      },
      { signal },
    );
    window.addEventListener('pointerup', () => finish(true), { signal });
    window.addEventListener('pointercancel', () => finish(false), { signal });
    window.addEventListener(
      'keydown',
      (key) => {
        if (key.key !== 'Escape' || !lift()) return;
        key.stopImmediatePropagation();
        finish(false);
      },
      { signal, capture: true },
    );
  };

  /** How far a row is drawn from its place. */
  const shift = (index: number): number => {
    const held = lift();
    if (!held) return 0;
    if (index === held.from) return held.by;
    if (index > held.from && index <= held.to) return -list.step;
    if (index < held.from && index >= held.to) return list.step;
    return 0;
  };

  const state = (index: number): 'held' | 'settling' | undefined => {
    const held = lift();
    if (held?.from !== index) return undefined;
    return held.settling ? 'settling' : 'held';
  };

  return {
    lift,
    letGo,
    press,
    shift,
    state,
    /** Whether the last press became a drag, so that letting go is no click. */
    dragged: () => dragged,
  };
};
export type Reorder = ReturnType<typeof createReorder>;
