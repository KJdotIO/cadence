import {
  createEffect,
  createSignal,
  For,
  type JSX,
  onCleanup,
  onMount,
  Show,
} from 'solid-js';

import { Icon } from './icons';
import { Wordmark } from './mark';

import { send } from '../client';
import { type Cover, wallColumns } from '../covers';

/** Drift speed in CSS pixels per second, and ease-in duration from rest. */
const DRIFT_PX_PER_SEC = 12;
const EASE_IN_MS = 1500;
/** Exact quadratic ease-in distance (v * T / 2) so velocity reaches DRIFT_PX_PER_SEC at t = T. */
const EASE_IN_PX = (DRIFT_PX_PER_SEC * EASE_IN_MS) / 2000;
const EASE_IN_CURVE = 'cubic-bezier(0.3333, 0, 0.6667, 0.3333)';

/** Vertical stagger (in tile-pitch fractions) and drift direction per column. */
const COLUMN_SPEC: readonly { dir: -1 | 1; stagger: number }[] = [
  { dir: -1, stagger: 0.56 },
  { dir: 1, stagger: 0.14 },
  { dir: -1, stagger: 0.72 },
];

/** Deterministic monochrome print grain tile at 1:1 device pixels. */
function makeGrainTile(alpha: number): HTMLCanvasElement {
  const tile = document.createElement('canvas');
  tile.width = 160;
  tile.height = 160;
  const ctx = tile.getContext('2d')!;
  const img = ctx.createImageData(160, 160);
  let s = 0x51a7c3d1;
  for (let i = 0; i < img.data.length; i += 4) {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    const v = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    const mag = Math.abs(v - 0.5) * 2;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v > 0.5 ? 255 : 0;
    img.data[i + 3] = Math.round(mag * alpha);
  }
  ctx.putImageData(img, 0, 0);
  return tile;
}

const loadImage = (src: string): Promise<HTMLImageElement> =>
  new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });

/** Pre-bakes every sleeve with its print grain and hairline edge once into a
 *  reusable raster at the rendered device pixel size (no live SVG filters). */
async function bakeSleeves(
  sleeves: Cover[],
  px: number,
  dpr: number,
  withGrain: boolean,
  signal: AbortSignal,
): Promise<Map<string, string>> {
  const canvas = document.createElement('canvas');
  canvas.width = px;
  canvas.height = px;
  const ctx = canvas.getContext('2d')!;
  const darkGrain = withGrain
    ? ctx.createPattern(makeGrainTile(24), 'repeat')
    : null;
  const paperGrain = withGrain
    ? ctx.createPattern(makeGrainTile(20), 'repeat')
    : null;
  const borderWidth = Math.max(1, Math.round(0.5 * dpr));
  const urls = new Map<string, string>();

  try {
    for (const sleeve of sleeves) {
      if (signal.aborted) break;
      const img = await loadImage(sleeve.address);
      if (signal.aborted) break;
      ctx.clearRect(0, 0, px, px);
      ctx.drawImage(img, 0, 0, px, px);
      const grain = sleeve.paper ? paperGrain : darkGrain;
      if (grain) {
        ctx.fillStyle = grain;
        ctx.fillRect(0, 0, px, px);
      }
      ctx.strokeStyle = sleeve.paper
        ? 'rgba(0, 0, 0, 0.12)'
        : 'rgba(255, 255, 255, 0.12)';
      ctx.lineWidth = borderWidth * 2;
      ctx.strokeRect(0, 0, px, px);
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, 'image/png'),
      );
      if (signal.aborted) break;
      if (blob) urls.set(sleeve.address, URL.createObjectURL(blob));
    }
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
  return urls;
}

/** First run, before anybody has signed in to YouTube Music. */
export function Welcome(): JSX.Element {
  const [online, setOnline] = createSignal(navigator.onLine);
  const [userPaused, setUserPaused] = createSignal(false);
  const [hidden, setHidden] = createSignal(document.hidden);
  const [focused, setFocused] = createSignal(document.hasFocus());
  const [reduced, setReduced] = createSignal(
    window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  );
  const [bitmaps, setBitmaps] = createSignal<Map<string, string>>(new Map());

  let wallEl: HTMLDivElement | undefined;
  const trackEls: (HTMLDivElement | undefined)[] = [];
  let animations: Animation[] = [];
  let loopLength = 0;
  let aborted = false;

  const shouldRun = () => !reduced() && !userPaused() && !hidden() && focused();

  const stopAnimations = () => {
    for (const anim of animations) anim.cancel();
    animations = [];
  };

  const applyStaticPositions = (runHeight: number) => {
    const pitch = runHeight / wallColumns[0].length;
    trackEls.forEach((el, i) => {
      if (!el) return;
      const { stagger } = COLUMN_SPEC[i];
      el.style.transform = `translate3d(0, ${-Math.round(stagger * pitch)}px, 0)`;
    });
  };

  const startWall = () => {
    stopAnimations();
    const first = trackEls[0];
    if (!first) return;
    const runHeight = first.scrollHeight / 2;
    if (runHeight <= 0) return;
    loopLength = runHeight;

    if (reduced()) {
      applyStaticPositions(runHeight);
      return;
    }

    const pitch = runHeight / wallColumns[0].length;
    const cruiseMs = (runHeight / DRIFT_PX_PER_SEC) * 1000;

    trackEls.forEach((el, i) => {
      if (!el) return;
      el.style.transform = '';
      const { dir, stagger } = COLUMN_SPEC[i];
      const base = -stagger * pitch;
      // Moving down starts one full loop higher so both ends always stay covered.
      const startY = dir === 1 ? base - runHeight : base;
      const midY = startY + dir * EASE_IN_PX;
      const endY = midY + dir * runHeight;

      const easeIn = el.animate(
        [
          { transform: `translate3d(0, ${startY}px, 0)` },
          { transform: `translate3d(0, ${midY}px, 0)` },
        ],
        {
          duration: EASE_IN_MS,
          easing: EASE_IN_CURVE,
          fill: 'forwards',
        },
      );

      if (!shouldRun()) easeIn.pause();
      animations[i] = easeIn;

      easeIn.onfinish = () => {
        if (aborted || animations[i] !== easeIn) return;
        const cruise = el.animate(
          [
            { transform: `translate3d(0, ${midY}px, 0)` },
            { transform: `translate3d(0, ${endY}px, 0)` },
          ],
          {
            duration: cruiseMs,
            easing: 'linear',
            iterations: Infinity,
          },
        );
        easeIn.cancel();
        if (!shouldRun()) cruise.pause();
        animations[i] = cruise;
      };
    });
  };

  createEffect(() => {
    const running = shouldRun();
    if (reduced()) {
      stopAnimations();
      if (loopLength > 0) applyStaticPositions(loopLength);
      return;
    }
    if (animations.length === 0 && loopLength > 0) {
      startWall();
      return;
    }
    for (const anim of animations) {
      if (running) anim.play();
      else anim.pause();
    }
  });

  onMount(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    const onVis = () => setHidden(document.hidden);
    const onFocus = () => setFocused(true);
    const onBlur = () => setFocused(false);
    const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onMotion = (e: MediaQueryListEvent) => setReduced(e.matches);

    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('focus', onFocus);
    window.addEventListener('blur', onBlur);
    motionQuery.addEventListener('change', onMotion);

    const controller = new AbortController();
    const contrastQuery = window.matchMedia(
      '(prefers-contrast: more), (forced-colors: active)',
    );
    const tileEl = wallEl?.querySelector('.welcome-sleeve');
    const tileCss = tileEl ? tileEl.getBoundingClientRect().width : 324;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const px = Math.min(Math.max(Math.round(tileCss * dpr), 256), 1080);

    void bakeSleeves(
      wallColumns.flat(),
      px,
      dpr,
      !contrastQuery.matches,
      controller.signal,
    ).then((urls) => {
      if (controller.signal.aborted) {
        for (const url of urls.values()) URL.revokeObjectURL(url);
        return;
      }
      setBitmaps(urls);
    });

    startWall();

    let lastHeight = loopLength;
    const observer = new ResizeObserver(() => {
      const next = (trackEls[0]?.scrollHeight ?? 0) / 2;
      if (next > 0 && Math.abs(next - lastHeight) > 2) {
        lastHeight = next;
        startWall();
      }
    });
    if (wallEl) observer.observe(wallEl);

    onCleanup(() => {
      aborted = true;
      controller.abort();
      observer.disconnect();
      stopAnimations();
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('blur', onBlur);
      motionQuery.removeEventListener('change', onMotion);
      for (const url of bitmaps().values()) URL.revokeObjectURL(url);
    });
  });

  const srcFor = (sleeve: Cover) =>
    bitmaps().get(sleeve.address) ?? sleeve.address;

  return (
    <main class="welcome drag">
      <div class="welcome-left">
        <div class="welcome-body">
          <h1 class="welcome-wordmark">
            <Wordmark />
            <span class="unseen">Cadence</span>
          </h1>
          <p class="welcome-copy">
            Your YouTube Music, in an app of its own. You sign in with Google,
            and Cadence doesn’t read your password.
          </p>
          <div class="welcome-actions">
            <button
              class="button welcome-sign-in"
              data-main
              data-plain
              onClick={() => void send('signIn')}
              type="button"
            >
              Sign in to YouTube Music
            </button>
          </div>
          <p class="welcome-note" role="status">
            {online() ? '' : 'You’re offline. Connect to sign in.'}
          </p>
        </div>
      </div>

      <div class="welcome-wall" ref={wallEl}>
        <div aria-hidden="true" class="welcome-columns">
          <For each={wallColumns}>
            {(column, colIndex) => (
              <div class="welcome-column">
                <div
                  class="welcome-track"
                  ref={(el) => {
                    trackEls[colIndex()] = el;
                  }}
                >
                  <For each={[0, 1]}>
                    {() => (
                      <div class="welcome-run">
                        <For each={column}>
                          {(sleeve) => (
                            <div class="welcome-sleeve">
                              <img
                                alt=""
                                decoding="async"
                                src={srcFor(sleeve)}
                              />
                            </div>
                          )}
                        </For>
                      </div>
                    )}
                  </For>
                </div>
              </div>
            )}
          </For>
        </div>

        <Show when={!reduced()}>
          <button
            aria-label={
              userPaused() ? 'Play wall animation' : 'Pause wall animation'
            }
            class="welcome-toggle"
            onClick={() => setUserPaused((p) => !p)}
            type="button"
          >
            <Icon name={userPaused() ? 'play' : 'pause'} size={14} />
          </button>
        </Show>
      </div>
    </main>
  );
}
