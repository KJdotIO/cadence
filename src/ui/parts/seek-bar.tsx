import { createMemo, createSignal, For, type JSX, Show } from 'solid-js';

import { lineAt, passages, shiftLines } from '@/engine/lyrics';

import { lineMenu } from './menus';
import { createDrag } from './slider';

import {
  chapters,
  lyrics,
  lyricsShift,
  player,
  position,
  seek,
  settings,
} from '../client';
import { spokenTime, time } from '../words';

/**
 * The seek bar. It can also know where the words are: then sung passages are
 * thick and instrumental ones thin, resting on it shows the line sung there,
 * and a click lands on the start of that line.
 */
export function SeekBar(props: { class?: string }): JSX.Element {
  const [hover, setHover] = createSignal<number | null>(null);
  const [dragged, setDragged] = createSignal<number | null>(null);
  const duration = () => player().duration;
  /** Never nothing, so that an empty bar still has its line. */
  const length = () => Math.max(1, duration());
  const usable = () => player().song !== null && duration() > 0;
  const lines = createMemo(() => {
    const words = lyrics();
    return settings().seekBarWords &&
      words?.status === 'synced' &&
      words.songId === player().song?.id
      ? shiftLines(words.lines, lyricsShift())
      : [];
  });
  const parts = createMemo(() => {
    // An episode's chapters say more than the pauses in its talk.
    const named = chapters();
    const found = named.length
      ? named.map((one, i) => ({
          from: one.time,
          to: named[i + 1]?.time ?? length(),
          sung: true,
        }))
      : passages(lines(), duration());
    return found.length > 0 ? found : [{ from: 0, to: length(), sung: true }];
  });

  const chapterNear = (seconds: number) =>
    chapters().findLast((one) => one.time <= seconds);
  const lineNear = (seconds: number) => {
    // With chapters, a press goes to where you press.
    if (chapters().length) return null;
    const line = lines()[lineAt(lines(), seconds)];
    const sung = parts().find(
      (part) => seconds >= part.from && seconds < part.to,
    )?.sung;
    return line?.text && sung ? line : null;
  };

  const drag = createDrag({
    move: (fraction, moved) => {
      setHover(fraction);
      if (moved && usable()) setDragged(fraction * duration());
    },
    done: (fraction, moved) => {
      const seconds = fraction * duration();
      const line = moved ? null : lineNear(seconds);
      if (usable()) seek(line?.time ?? seconds);
      setDragged(null);
    },
    cancel: () => setDragged(null),
  });

  const now = () => dragged() ?? position();
  const share = () => (duration() > 0 ? (now() / duration()) * 100 : 0);
  const pointed = () => (hover() ?? 0) * duration();

  const Passages = () => (
    <For each={parts()}>
      {(part) => (
        <i
          data-thin={part.sung ? undefined : ''}
          style={{
            left: `${(part.from / length()) * 100}%`,
            // A hairline between passages, taken from the end of each.
            width: `calc(${((part.to - part.from) / length()) * 100}% - ${part.to < length() ? 2 : 0}px)`,
          }}
        />
      )}
    </For>
  );

  return (
    <div
      class={`seek ${props.class ?? ''}`}
      data-active={drag.active() ? '' : undefined}
    >
      <span class="seek-time">{usable() && time(now())}</span>
      <div
        aria-disabled={!usable()}
        aria-label="Position in song"
        aria-valuemax={Math.round(duration())}
        aria-valuemin="0"
        aria-valuenow={Math.round(now())}
        aria-valuetext={`${spokenTime(now())} of ${spokenTime(duration())}`}
        class="seek-bar"
        onContextMenu={(event) => {
          const { song } = player();
          if (song && usable()) lineMenu(event, song.id, pointed());
        }}
        onKeyDown={(event) => {
          const by = {
            ArrowRight: 5,
            ArrowLeft: -5,
            PageUp: 30,
            PageDown: -30,
          }[event.key];
          if (!by || event.metaKey) return;
          event.preventDefault();
          event.stopPropagation();
          seek(now() + by);
        }}
        onPointerDown={(event) => usable() && drag.start(event)}
        onPointerLeave={() => !drag.active() && setHover(null)}
        onPointerMove={(event) => {
          const box = event.currentTarget.getBoundingClientRect();
          setHover(
            Math.min(1, Math.max(0, (event.clientX - box.left) / box.width)),
          );
        }}
        role="slider"
        tabindex="0"
      >
        <div class="seek-track">
          <Passages />
        </div>
        <div
          class="seek-track seek-fill"
          style={{ 'clip-path': `inset(-8px ${100 - share()}% -8px 0)` }}
        >
          <Passages />
        </div>
        <div class="seek-thumb" style={{ left: `${share()}%` }} />
        <Show when={usable() && hover() !== null}>
          <div class="seek-tip" style={{ '--at': hover()! }}>
            <b>{time(pointed())}</b>
            <Show when={chapterNear(pointed())}>
              {(chapter) => <span class="clip">{chapter().title}</span>}
            </Show>
            <Show when={!chapters().length && lineNear(pointed())}>
              {(line) => <span class="clip">{line().text}</span>}
            </Show>
          </div>
        </Show>
      </div>
      <span class="seek-time">
        {usable() && `−${time(Math.max(0, duration() - now()))}`}
      </span>
    </div>
  );
}
