import { createSignal, type JSX } from 'solid-js';

/** Follows the pointer exactly, from the press until the release. */
export const createDrag = (options: {
  move: (fraction: number, moved: boolean) => void;
  done: (fraction: number, moved: boolean) => void;
  cancel?: () => void;
}) => {
  const [active, setActive] = createSignal(false);
  const start = (event: PointerEvent & { currentTarget: HTMLElement }) => {
    if (event.button !== 0) return;
    const element = event.currentTarget;
    const box = element.getBoundingClientRect();
    const from = event.clientX;
    let moved = false;
    const at = (x: number) =>
      Math.min(1, Math.max(0, (x - box.left) / box.width));
    element.setPointerCapture(event.pointerId);
    setActive(true);
    options.move(at(from), false);

    const stop = new AbortController();
    const hear = (type: string, run: (x: number) => void) =>
      element.addEventListener(
        type,
        (now) => run((now as PointerEvent).clientX),
        { signal: stop.signal },
      );
    const finish = () => {
      stop.abort();
      setActive(false);
    };
    hear('pointermove', (x) => {
      moved ||= Math.abs(x - from) > 3;
      options.move(at(x), moved);
    });
    hear('pointerup', (x) => {
      finish();
      options.done(at(x), moved);
    });
    hear('pointercancel', () => {
      finish();
      options.cancel?.();
    });
  };
  return { active, start };
};

export function Slider(props: {
  label: string;
  value: number;
  onChange: (value: number) => void;
}): JSX.Element {
  const drag = createDrag({
    move: (fraction) => props.onChange(fraction * 100),
    done: () => undefined,
  });
  const step = (by: number) =>
    props.onChange(Math.min(100, Math.max(0, props.value + by)));
  return (
    <div
      aria-label={props.label}
      aria-valuemax="100"
      aria-valuemin="0"
      aria-valuenow={Math.round(props.value)}
      aria-valuetext={`${Math.round(props.value)}%`}
      class="slider"
      data-active={drag.active() ? '' : undefined}
      onKeyDown={(event) => {
        const by = {
          ArrowRight: 5,
          ArrowUp: 5,
          ArrowLeft: -5,
          ArrowDown: -5,
          Home: -100,
          End: 100,
        }[event.key];
        if (!by || event.metaKey) return;
        event.preventDefault();
        event.stopPropagation();
        step(by);
      }}
      onPointerDown={drag.start}
      onWheel={(event) => step(event.deltaY < 0 ? 2 : -2)}
      role="slider"
      tabindex="0"
    >
      <div class="slider-track">
        <div
          class="slider-fill"
          style={{ transform: `scaleX(${props.value / 100})` }}
        />
      </div>
      <div class="slider-thumb" style={{ left: `${props.value}%` }} />
    </div>
  );
}
