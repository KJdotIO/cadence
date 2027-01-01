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
import { Nudge } from './nudge';
import { Transcript } from './transcript';

import {
  keepTime,
  lyrics,
  lyricsShift,
  player,
  exact,
  position,
  seek,
  send,
  settings,
} from '../client';
import { calm } from '../motion';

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

type Word = NonNullable<LyricLine['words']>[number];
const HOLD = 1.2;
/** A word this long gets all of the lift. A shorter one gets less of it. */
const FULL = 2.8;
/** However short the word, the lift is never quicker than this. */
const SLOWEST = 1.8;
/** How much of the lift a word gets, from a quarter to all of it. The last
 *  word of a line is where a voice most often lingers, so it gets more. */
const strength = (seconds: number, last: boolean) => {
  const x = Math.min(1, Math.max(0, (seconds - 1) / (FULL - 1)));
  const eased = x * x * (3 - 2 * x);
  return Math.min(1, Math.max(0.25, eased) * (last ? 1.3 : 1));
};
const SETTLE = 0.8;

/** Scripts whose letters can stand apart. Others join, so they lift whole. */
const APART =
  /^[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}\p{M}\p{N}\p{P}]+$/u;
const graphemes = new Intl.Segmenter();
const letters = (text: string) =>
  APART.test(text)
    ? Array.from(graphemes.segment(text), (part) => part.segment)
    : [text];

/** How much of the word's time the first letter takes to get to the top. */
const FIRST = 0.65;
/** Slow to leave and slow to arrive, as something that floats is. */
const DRIFT = 'cubic-bezier(0.45, 0, 0.55, 1)';
/** A number from 0 to 1 that looks like chance, and is the same after a seek. */
const chance = (seed: number) => Math.abs(Math.sin(seed * 91.7) * 4375.85) % 1;

// The rise and release share the song clock. The previous line stays
// mounted through the release, even after its normal fill has finished.
function Held(props: {
  word: Word;
  until: number;
  /** Whether it ends its line. */
  last: boolean;
  /** The fill of one letter, which has its share of the word's time. */
  fill: (text: string, time: number, length: number) => JSX.Element;
}): JSX.Element {
  const lighter = createMemo(() => settings().lighter);
  const text = () => props.word.text.trim();
  const parts = createMemo(() =>
    calm() || lighter() ? [text()] : letters(text()),
  );
  const each = () => (props.word.end - props.word.time) / parts().length;
  const lifts: HTMLSpanElement[] = [];
  const glows: HTMLSpanElement[] = [];
  createEffect(() => {
    if (calm() || lighter()) return;
    const { time, end } = props.word;
    const count = parts().length;
    const sung = props.until - time;
    // A short note goes on rising after its word, so as not to be hurried.
    const span = Math.max(SLOWEST, Math.min(end - time, sung));
    const release = Math.max(sung, span);
    const length = release + SETTLE;
    // The keyed parent handles seeks and transport changes. Unrelated
    // player reports must not restart a hold.
    const elapsed = untrack(() => exact() - delay()) - time;
    const transport = untrack(player);
    if (sung <= 0 || elapsed >= length) return;
    // The word lifts as one thing: every letter leaves the ground at once,
    // those on the left sooner to the top. They then sink a little while the
    // rest still climb, and no two go quite the same way.
    const much = strength(end - time, props.last);
    for (let i = 0; i < count; i++) {
      const share = count > 1 ? i / (count - 1) : 1;
      const one = chance(time + i);
      const other = chance(time + i + 0.5);
      // The last letter gets there as the word ends.
      const sway = (one - 0.5) * 0.16 * (1 - share);
      const top = span * (FIRST + (1 - FIRST) * share + sway);
      const height = (0.085 + 0.035 * other) * (0.35 + 0.65 * much);
      const sunk = height * (1 - (0.3 + 0.3 * one) * (1 - share));
      const frames = [0, top, release, length];
      const animate = (element: Element, values: Keyframe[]) => {
        const motion = element.animate(
          values.map((value, frame) => ({
            ...value,
            offset: frames[frame] / length,
            easing: DRIFT,
          })),
          { duration: length * 1000, fill: 'both' },
        );
        motion.playbackRate = transport.speed ?? 1;
        if (transport.status !== 'playing') motion.pause();
        motion.currentTime = elapsed * 1000;
        onCleanup(() => motion.cancel());
      };
      const up = (by: number) => ({ transform: `translateY(${-by}em)` });
      animate(lifts[i], [up(0), up(height), up(sunk), up(0)]);
      const glow = (opacity: number) => ({ opacity });
      const bright = 0.2 + 0.5 * much;
      animate(glows[i], [glow(0), glow(bright), glow(bright * 0.85), glow(0)]);
    }
  });
  return (
    <span class="lyrics-hold">
      <For each={parts()}>
        {(letter, i) => (
          <span class="lyrics-letter" ref={(element) => (lifts[i()] = element)}>
            {props.fill(letter, props.word.time + i() * each(), each())}
            <span
              aria-hidden="true"
              class="lyrics-glow"
              data-word={letter}
              ref={(element) => (glows[i()] = element)}
            />
          </span>
        )}
      </For>
    </span>
  );
}

function Sung(props: { words: Word[]; until: number }): JSX.Element {
  const now = untrack(() => exact() - delay());
  const still = untrack(() => player().status !== 'playing');
  const speed = untrack(() => player().speed ?? 1);
  return (
    <For each={props.words}>
      {(word, index) => {
        const fill = (text: string, time: number, length: number) => (
          <span
            class="lyrics-word"
            style={{
              'animation-delay': `${(time - now) / speed}s`,
              'animation-duration': `${Math.max(0.05, length) / speed}s`,
              'animation-play-state': still ? 'paused' : 'running',
            }}
          >
            {text}
          </span>
        );
        if (
          word.end - word.time < HOLD ||
          !word.text.trim() ||
          /\s/.test(word.text.trim())
        )
          return fill(word.text, word.time, word.end - word.time);
        // Spaces stay outside the transformed box so the line can wrap there.
        return (
          <>
            {word.text.startsWith(' ') ? ' ' : ''}
            <Held
              fill={fill}
              last={index() === props.words.length - 1}
              until={props.until}
              word={word}
            />
            {word.text.endsWith(' ') ? ' ' : ''}
          </>
        );
      }}
    </For>
  );
}

/** Three dots that fill in turn while nobody sings, each breathing a little
 *  after the one before. */
function Dots(props: { from: number; to: number }): JSX.Element {
  const now = untrack(() => exact() - delay());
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

const delay = () => lyricsShift() / 1000;
const seekTime = (time: number) => Math.max(0, time + delay());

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
    const now = position() + LEAD - delay();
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
      () => [current(), items(), following(), delay()] as const,
      ([index, , follow, adjustment], before) => {
        if (before && adjustment !== before[3]) return;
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
  const stamp = () =>
    `${player().at} ${player().status} ${player().speed} ${delay()}`;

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
                  // A word in separate letters would be read letter by letter.
                  aria-label={item.text}
                  class="lyrics-line"
                  onClick={() => {
                    // Together, so that the page goes straight to this line.
                    batch(() => {
                      setFocused(null);
                      seek(seekTime(item.time));
                      setFollowing(true);
                    });
                  }}
                  onContextMenu={(event) =>
                    lineMenu(event, props.songId, seekTime(item.time))
                  }
                  tabindex={i() === stop() ? 0 : -1}
                  type="button"
                >
                  <span>
                    <Show
                      fallback={item.text}
                      when={
                        (i() === current() ||
                          (i() + 1 === current() &&
                            item.words?.some(
                              (word) => word.end - word.time >= HOLD,
                            ))) &&
                        item.words
                      }
                    >
                      {(words) => (
                        <Show keyed when={stamp()}>
                          <Sung
                            until={
                              items()[i() + 1]
                                ? items()[i() + 1].time - LEAD
                                : (item.end ?? duration())
                            }
                            words={words()}
                          />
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
      <Nudge />
    </div>
  );
}

const CAPTIONS = 'YouTube captions';

export function Lyrics(): JSX.Element {
  const words = () => {
    const now = lyrics();
    return now?.songId === player().song?.id ? now : null;
  };
  return (
    <Switch>
      <Match
        when={
          words()?.status === 'synced' &&
          words()?.source === CAPTIONS &&
          words()
        }
      >
        {(found) => (
          <Show keyed when={found().songId}>
            <Transcript lines={found().lines} songId={found().songId} />
          </Show>
        )}
      </Match>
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
          <strong>
            {player().song?.kind === 'episode'
              ? 'No transcript for this episode'
              : 'No lyrics for this song'}
          </strong>
        </div>
      </Match>
      <Match when={words()?.status === 'error'}>
        <div class="message">
          <strong>
            {player().song?.kind === 'episode' ? 'The transcript' : 'Lyrics'}{' '}
            didn’t load
          </strong>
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
