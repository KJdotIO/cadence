import {
  batch,
  createEffect,
  createMemo,
  createSignal,
  For,
  type JSX,
  Match,
  on,
  onCleanup,
  Show,
  Switch,
  untrack,
} from 'solid-js';

import { BREAK, passages } from '@/engine/lyrics';

import { lineMenu } from './menus';

import { keepTime, lyrics, player, position, seek, send } from '../client';

import type { LyricLine } from '@/engine/types';

type Item =
  | ({ kind: 'line' } & LyricLine)
  | { kind: 'break'; time: number; to: number };

/** Lines, with a place for each long break between them. */
const itemsOf = (lines: LyricLine[], duration: number): Item[] => {
  const breaks: Item[] = passages(lines, duration)
    .filter((part) => !part.sung && part.to < duration)
    .filter((part) => part.to - part.from >= BREAK)
    .map((part) => ({ kind: 'break', time: part.from, to: part.to }));
  const words: Item[] = lines
    .filter((line) => line.text !== '')
    .map((line) => ({ kind: 'line', ...line }));
  return [...words, ...breaks].toSorted((a, b) => a.time - b.time);
};

/** Where the current line rests, as a share of the height. */
const ANCHOR = 0.38;
/** Movement starts a little early, so that a line arrives as it is sung. */
const LEAD = 0.2;

/**
 * Where the song is this instant. `position` steps a few times a second, which
 * would start an animation late by a different amount each time.
 */
const exact = (): number => {
  const { status, position: from, at } = player();
  return status === 'playing'
    ? from + ((Date.now() - at) * (player().speed ?? 1)) / 1000
    : from;
};

/**
 * The line being sung, filling word by word. Each word is an animation with its
 * own start, so nothing has to run while they fill.
 */
function Sung(props: { words: NonNullable<LyricLine['words']> }): JSX.Element {
  const now = untrack(exact);
  const still = untrack(() => player().status !== 'playing');
  return (
    <For each={props.words}>
      {(word) => (
        <span
          class="lyrics-word"
          style={{
            'animation-delay': `${word.time - now}s`,
            'animation-duration': `${Math.max(0.05, word.end - word.time)}s`,
            'animation-play-state': still ? 'paused' : 'running',
          }}
        >
          {word.text}
        </span>
      )}
    </For>
  );
}

/** Three dots that fill in turn while nobody sings, each breathing a little
 *  after the one before. */
function Dots(props: { from: number; to: number }): JSX.Element {
  const now = untrack(exact);
  const still = untrack(() => player().status !== 'playing');
  const each = () => (props.to - props.from) / 3;
  return (
    <For each={[0, 1, 2]}>
      {(dot) => (
        <i
          style={{
            'animation-delay': `${props.from + dot * each() - now}s, ${dot * 0.24}s`,
            'animation-duration': `${each()}s, 1.6s`,
            'animation-play-state': still ? 'paused' : 'running',
          }}
        />
      )}
    </For>
  );
}

function Timing(props: { songId: string }): JSX.Element {
  const offset = () => (lyrics()?.offset ?? 0) / 1000;
  const change = (step: number) => void send('nudgeLyrics', props.songId, step);
  return (
    <div aria-label="Lyrics timing" class="lyrics-timing" role="group">
      <button
        class="button"
        data-plain
        onClick={() => change(-1)}
        type="button"
      >
        Earlier
      </button>
      <output aria-label="Timing adjustment">
        {offset() > 0 ? '+' : ''}
        {offset().toFixed(1)} s
      </output>
      <button class="button" data-plain onClick={() => change(1)} type="button">
        Later
      </button>
      <button
        class="button"
        data-plain
        disabled={!offset()}
        onClick={() => change(0)}
        type="button"
      >
        Reset
      </button>
    </div>
  );
}

function Timed(props: {
  songId: string;
  lines: LyricLine[];
  source?: string;
}): JSX.Element {
  let view!: HTMLDivElement;
  let column!: HTMLDivElement;
  keepTime();
  // The player reports often. Only a new length may build the lines again:
  // new lines have no place to glide from.
  const duration = createMemo(() => player().duration);
  const items = createMemo(() => itemsOf(props.lines, duration()));
  const current = createMemo(() => {
    const now = position() + LEAD;
    return items().findLastIndex((item) => item.time <= now);
  });

  const [following, setFollowing] = createSignal(true);
  const [focused, setFocused] = createSignal<number | null>(null);
  let offset = 0;

  /** One for each item, and then the note at the end. */
  const elements = () => [...column.children] as HTMLElement[];
  const target = (index: number) => {
    const element = elements()[Math.max(0, index)];
    if (!element) return 0;
    return (
      element.offsetTop + element.offsetHeight / 2 - view.clientHeight * ANCHOR
    );
  };

  /**
   * Moves the page. Every line that is in view before, after or on the way
   * glides, and those below the current one set off slightly later.
   */
  const place = (to: number, move: boolean) => {
    const from = Math.min(offset, to) - 100;
    const until = Math.max(offset, to) + view.clientHeight + 100;
    offset = to;
    const now = current();
    const all = elements();
    // Read everything first: writing in between would lay out the page again.
    const seen = all.map(
      ({ offsetTop: top, offsetHeight: tall }) =>
        move && top + tall > from && top < until,
    );
    for (const [i, element] of all.entries()) {
      element.style.transition = seen[i] ? '' : 'none';
      element.style.transitionDelay = seen[i]
        ? `${Math.min(6, Math.max(0, i - now)) * 28}ms`
        : '';
      element.style.transform = `translateY(${-to}px)`;
    }
  };

  createEffect(
    on(
      () => [current(), items(), following()] as const,
      ([index, , follow], before) => {
        if (follow) place(target(index), before !== undefined);
      },
    ),
  );

  createEffect(() => {
    const watcher = new ResizeObserver(() => {
      if (following()) place(target(current()), false);
    });
    watcher.observe(view);
    onCleanup(() => watcher.disconnect());
  });

  const scroll = (by: number) => {
    setFollowing(false);
    const last = elements().at(-1);
    const end = last ? last.offsetTop - view.clientHeight * ANCHOR : 0;
    place(
      Math.min(end, Math.max(-view.clientHeight * ANCHOR, offset + by)),
      false,
    );
  };

  /** The line that Tab goes to: in a break, the one after it. */
  const stop = createMemo(() => {
    const now = Math.max(0, current());
    const isLine = (item: Item) => item.kind === 'line';
    const next = items().findIndex((item, i) => i >= now && isLine(item));
    return focused() ?? (next < 0 ? items().findLastIndex(isLine) : next);
  });
  const focusNext = (step: 1 | -1) => {
    const all = items();
    let to = stop() + step;
    while (all[to]?.kind === 'break') to += step;
    if (!all[to]) return;
    setFocused(to);
    setFollowing(false);
    place(target(to), true);
    elements()[to].focus({ preventScroll: true });
  };

  /** Changes when the fill has to start again: after a seek or a pause. */
  const stamp = () => `${player().at} ${player().status}`;

  return (
    <div class="lyrics">
      <div
        aria-label="Lyrics"
        class="lyrics-view"
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown') focusNext(1);
          else if (event.key === 'ArrowUp') focusNext(-1);
          else return;
          event.preventDefault();
          event.stopPropagation();
        }}
        onWheel={(event) => scroll(event.deltaY)}
        ref={view}
        role="group"
      >
        <div class="lyrics-column" ref={column}>
          <For each={items()}>
            {(item, i) =>
              item.kind === 'line' ? (
                <button
                  aria-current={i() === current() ? 'true' : undefined}
                  class="lyrics-line"
                  onClick={() => {
                    // Together, so that the page goes straight to this line.
                    batch(() => {
                      setFocused(null);
                      seek(item.time);
                      setFollowing(true);
                    });
                  }}
                  onContextMenu={(event) =>
                    lineMenu(event, props.songId, item.time)
                  }
                  tabindex={i() === stop() ? 0 : -1}
                  type="button"
                >
                  <span>
                    <Show
                      fallback={item.text}
                      when={i() === current() && item.words}
                    >
                      {(words) => (
                        <Show keyed when={stamp()}>
                          <Sung words={words()} />
                        </Show>
                      )}
                    </Show>
                  </span>
                </button>
              ) : (
                <div
                  aria-hidden="true"
                  class="lyrics-break"
                  data-now={i() === current() ? '' : undefined}
                >
                  <span>
                    <b>
                      <Show
                        fallback={
                          <>
                            <i />
                            <i />
                            <i />
                          </>
                        }
                        when={i() === current()}
                      >
                        <Show keyed when={stamp()}>
                          <Dots from={item.time} to={item.to} />
                        </Show>
                      </Show>
                    </b>
                  </span>
                </div>
              )
            }
          </For>
          <Show when={props.source}>
            {(source) => <p class="lyrics-from">Lyrics from {source()}</p>}
          </Show>
        </div>
      </div>
      <button
        class="button lyrics-back"
        data-plain
        data-shown={following() ? undefined : ''}
        inert={following()}
        onClick={() => {
          setFocused(null);
          setFollowing(true);
        }}
        type="button"
      >
        Back to current line
      </button>
      <Timing songId={props.songId} />
    </div>
  );
}

export function Lyrics(): JSX.Element {
  const words = () => {
    const now = lyrics();
    return now?.songId === player().song?.id ? now : null;
  };
  return (
    <Switch>
      <Match when={words()?.status === 'synced' && words()}>
        {(found) => (
          // A new song starts with a new view, at its own first line.
          <Show keyed when={found().songId}>
            <Timed
              lines={found().lines}
              songId={found().songId}
              source={found().source}
            />
          </Show>
        )}
      </Match>
      <Match when={words()?.status === 'plain' && words()}>
        {(found) => (
          <div class="lyrics-plain scroll" tabindex="0">
            <p class="lyrics-note">These lyrics aren’t timed.</p>
            <For each={found().lines}>
              {(line) => <p>{line.text || '\u00A0'}</p>}
            </For>
            <Show when={found().source}>
              {(source) => <p class="lyrics-from">Lyrics from {source()}</p>}
            </Show>
          </div>
        )}
      </Match>
      <Match when={words()?.status === 'none'}>
        <div class="message">
          <strong>No lyrics for this song</strong>
        </div>
      </Match>
      <Match when={words()?.status === 'error'}>
        <div class="message">
          <strong>Lyrics didn’t load</strong>
          <span>Check your connection and try again.</span>
          <button
            class="button"
            data-plain
            onClick={() => void send('retryLyrics')}
            type="button"
          >
            Try again
          </button>
        </div>
      </Match>
      <Match when={player().song}>
        <div aria-hidden="true" class="bones lyrics-bones">
          <For each={[72, 54, 88, 40, 66]}>
            {(width) => <div class="bone" style={{ width: `${width}%` }} />}
          </For>
        </div>
      </Match>
    </Switch>
  );
}
