import { createSignal } from 'solid-js';

/** Springs without bounce, written out as curves the browser can run alone. */
const curve =
  'linear(0,.055,.175,.31,.445,.56,.66,.74,.80,.85,.89,.92,.94,.956,.968,.977,.983,.988,.991,.994,1)';

export const spring = { snap: 360, room: 500, curve } as const;

const still = matchMedia('(prefers-reduced-motion: reduce)');
/** Whether macOS is set to reduce motion. */
const [calm, setCalm] = createSignal(still.matches);
export { calm };
still.addEventListener('change', () => setCalm(still.matches));

type Box = { left: number; top: number; width: number };

const place = (from: Box, to: Box) =>
  `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / to.width})`;

/**
 * Moves one element between its own place and another, such as artwork between
 * the bar and the room. It always starts from where the element is on screen,
 * so it can turn round halfway.
 */
export const createFlight = (radius: { here: number; there: number }) => {
  let flying: Animation | null = null;

  const fly = async (
    element: HTMLElement,
    from: Box | 'here',
    to: Box | 'here',
    duration: number,
  ): Promise<boolean> => {
    const live = flying && element.getBoundingClientRect();
    const corner = live && getComputedStyle(element).borderRadius;
    flying?.cancel();
    const home = element.getBoundingClientRect();
    const start = live ?? (from === 'here' ? home : from);
    const end = to === 'here' ? home : to;
    // Corners are drawn before the element is scaled, so they are divided by
    // the scale to look right at each end.
    const round = (box: Box, wanted: number) =>
      `${(wanted * home.width) / box.width}px`;
    const animation = element.animate(
      [
        {
          transform: place(start, home),
          borderRadius:
            corner ??
            round(start, from === 'here' ? radius.here : radius.there),
        },
        {
          transform: place(end, home),
          borderRadius: round(end, to === 'here' ? radius.here : radius.there),
        },
      ],
      { duration, easing: curve, fill: 'both' },
    );
    flying = animation;
    try {
      await animation.finished;
    } catch {
      // Another flight took over.
      return false;
    }
    if (flying !== animation) return false;
    flying = null;
    // At home there is nothing left to hold in place.
    if (to === 'here') animation.cancel();
    return true;
  };
  const stop = () => {
    flying?.cancel();
    flying = null;
  };
  return { fly, stop };
};
