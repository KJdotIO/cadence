import {
  createEffect,
  createMemo,
  createSignal,
  type JSX,
  on,
  onCleanup,
  onMount,
  Show,
} from 'solid-js';

import { readPlace } from '@/engine/places';

import { Icon } from './icons';
import { PlayButton } from './play-button';

import {
  canStep,
  choose,
  homes,
  scrolls,
  send,
  session,
  settings,
  step,
  takeLanding,
} from '../client';
import { calm, createFlight, spring } from '../motion';

/** A new page comes in softly. A cover on its way there is already seen. */
const appear = (scroller: HTMLElement) => {
  const parts = scroller.querySelectorAll(
    ':scope > :not(.cover), :scope > .cover > *',
  );
  for (const part of parts) {
    if (part.getAnimations().length > 0) continue;
    part.animate({ opacity: [0, 1] }, { duration: 160, easing: 'ease-out' });
  }
};

/** The keyboard starts at the heading of a new page. Without this it is
 *  nowhere, once the button that led here has gone. */
export const toHeading = (scroller: ParentNode = document) => {
  const heading = scroller.querySelector('h1');
  if (!heading) return;
  heading.tabIndex = -1;
  heading.focus({ preventScroll: true });
};

/** The cover of the page before goes back to its place on this one, if that
 *  can be seen. */
const land = (scroller: HTMLElement) => {
  const left = takeLanding();
  if (!left || calm()) return;
  const view = scroller.getBoundingClientRect();
  if (left.from.bottom < view.top) return;
  const was = homes.get(left.id);
  const far = (box: DOMRect) =>
    was ? Math.hypot(box.left - was.left, box.top - was.top) : 0;
  const [found] = [
    ...scroller.querySelectorAll<HTMLElement>(
      `[data-card="${CSS.escape(left.id)}"] .tile-art`,
    ),
  ]
    .map((home) => ({ home, box: home.getBoundingClientRect() }))
    .filter(
      ({ box }) =>
        box.left >= view.left &&
        box.right <= view.right &&
        box.top >= view.top &&
        box.bottom <= view.bottom,
    )
    .sort((a, b) => far(a.box) - far(b.box));
  if (!found) return;
  const { home, box } = found;
  // The row that it belongs to would cut it off on the way.
  const cover = new Image();
  cover.className = 'landing';
  cover.src = left.picture;
  Object.assign(cover.style, {
    left: `${box.left}px`,
    top: `${box.top}px`,
    width: `${box.width}px`,
    height: `${box.height}px`,
  });
  scroller.after(cover);
  home.style.visibility = 'hidden';
  const done = () => {
    home.style.visibility = '';
    cover.remove();
  };
  // The page can move before the cover is there.
  scroller.addEventListener('wheel', done, { once: true, passive: true });
  void createFlight({ here: 8, there: 12 })
    .fly(cover, left.from, 'here', spring.snap)
    .then(done);
};

/** The sidebar, and back and forward. */
function Steps(): JSX.Element {
  const words = () =>
    settings().slimSidebar ? 'Expand sidebar' : 'Collapse sidebar';
  return (
    <div class="steps">
      <button
        aria-label={words()}
        class="icon-button steps-sidebar"
        onClick={() => choose('slimSidebar', !settings().slimSidebar)}
        title={`${words()} (⌃⌘S)`}
        type="button"
      >
        <Icon name="sidebar" size={18} />
      </button>
      <button
        aria-label="Back"
        class="icon-button"
        disabled={!canStep(-1)}
        onClick={() => step(-1)}
        title="Back"
        type="button"
      >
        <Icon name="back" size={18} />
      </button>
      <button
        aria-label="Forward"
        class="icon-button"
        disabled={!canStep(1)}
        onClick={() => step(1)}
        title="Forward"
        type="button"
      >
        <Icon name="forward" size={18} />
      </button>
    </div>
  );
}

/** The frame that every page shares: the bar on top, and what scrolls. */
export function Page(props: {
  id: string;
  /** There is something to scroll, so its place can be restored. */
  ready: boolean;
  /** Shown on top once the heading has gone, and as the name of the window. */
  title?: string;
  /** How far down that is, on a page that does not start with a cover. */
  after?: number;
  onPlay?: () => void;
  /** What this page is about is what plays, or what is paused. */
  here?: boolean;
  /** The page starts with a photo, under the buttons. */
  over?: boolean;
  /** Takes the place of the title. */
  field?: JSX.Element;
  tools?: JSX.Element;
  /** A photo at the top. It scrolls with the page, but it also lies
   * under the scrollbar, which nothing inside the scroller can. */
  behind?: JSX.Element;
  scroller?: (element: HTMLDivElement) => void;
  children: JSX.Element;
}): JSX.Element {
  let scroller!: HTMLDivElement;
  const [scrolled, setScrolled] = createSignal(false);
  onMount(() => props.scroller?.(scroller));
  createEffect(() => {
    document.title = props.title ? `${props.title} · Cadence` : 'Cadence';
  });

  // Back to where this page was left.
  const arrived = createMemo(() => props.ready && props.id);
  createEffect(
    on(arrived, (id) => {
      if (id) {
        queueMicrotask(() => {
          scroller.scrollTop = scrolls.get(id) ?? 0;
          land(scroller);
          if (document.activeElement === document.body) toHeading(scroller);
        });
      }
    }),
  );
  createEffect(
    on(
      () => props.id,
      (id, before) => {
        if (id !== before && !props.ready) {
          scroller.scrollTop = 0;
          setScrolled(false);
        }
        const to = readPlace(id);
        // Search opens at once, and its field stays as it is.
        if (to.kind === 'search' && (before || !to.query)) return;
        // The buttons that were pressed there stay as they are too.
        if (to.kind === 'library' && before) return;
        queueMicrotask(() => appear(scroller));
      },
    ),
  );

  return (
    <main class="page">
      <Show when={props.behind}>
        <div class="page-behind">{props.behind}</div>
      </Show>
      <header
        class="toolbar drag"
        data-over={props.over ? '' : undefined}
        data-scrolled={scrolled() ? '' : undefined}
      >
        <Steps />
        <Show
          fallback={
            <div class="toolbar-title" inert={!scrolled()}>
              <Show when={props.onPlay}>
                <PlayButton
                  here={props.here ?? false}
                  onPlay={() => props.onPlay?.()}
                  small={props.title ?? ''}
                />
              </Show>
              <span class="clip">{props.title}</span>
            </div>
          }
          when={props.field}
        >
          {props.field}
        </Show>
        {props.tools}
      </header>
      <div
        class="page-scroll scroll"
        onScroll={(event) => {
          // A page that is still moving when it goes says that it is at 0.
          if (!event.currentTarget.isConnected) return;
          const top = event.currentTarget.scrollTop;
          const cover = scroller.querySelector<HTMLElement>('.cover, .hero');
          // Its buttons end 28 pixels above its edge, and the toolbar is 52.
          setScrolled(top > (props.after ?? (cover?.offsetHeight ?? 0) - 80));
          if (props.ready) scrolls.set(props.id, top);
        }}
        ref={scroller}
      >
        {props.children}
      </div>
    </main>
  );
}

/** In place of a page that did not load. */
export function PageError(props: {
  what: string;
  command: 'refreshPlaylist' | 'refreshDetail';
  id: string;
}): JSX.Element {
  return (
    <div class="message page-message" role="alert">
      <strong>{props.what} didn’t load</strong>
      <span>
        {session() === 'offline'
          ? 'You’re offline and this isn’t saved.'
          : 'Something went wrong on YouTube Music’s side.'}
      </span>
      <button
        class="button"
        data-plain
        onClick={() => void send(props.command, props.id)}
        type="button"
      >
        Try again
      </button>
    </div>
  );
}

/** Long words about an album, short until somebody wants more. */
export function About(props: { title: string; words: string }): JSX.Element {
  let text!: HTMLParagraphElement;
  const [open, setOpen] = createSignal(false);
  const [long, setLong] = createSignal(false);
  onMount(() => {
    const watcher = new ResizeObserver(() => {
      if (!open()) setLong(text.scrollHeight > text.clientHeight + 1);
    });
    watcher.observe(text);
    onCleanup(() => watcher.disconnect());
  });
  return (
    <section class="about">
      <h2>{props.title}</h2>
      <p data-open={open() ? '' : undefined} ref={text}>
        {props.words}
      </p>
      <Show when={long()}>
        <button class="more" onClick={() => setOpen(!open())} type="button">
          {open() ? 'Show less' : 'Show more'}
        </button>
      </Show>
    </section>
  );
}
