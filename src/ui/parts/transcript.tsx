import {
  createEffect,
  createMemo,
  createSelector,
  createSignal,
  For,
  type JSX,
  on,
  Show,
} from 'solid-js';

import { paragraphs } from '@/engine/lyrics';

import { Filter, simple } from './filter';
import { lineMenu } from './menus';
import { Nudge } from './nudge';

import {
  chapters,
  keepTime,
  lyricsShift,
  position,
  say,
  seek,
  send,
} from '../client';
import { calm } from '../motion';
import { time } from '../words';

import type { LyricLine } from '@/engine/types';

/** A sentence is marked a little early, as a line of lyrics is. */
const LEAD = 0.2;
/** Where the sentence being said rests, as a share of the height. */
const ANCHOR = 0.3;

/** What is said in an episode, set out to be read, searched and copied. */
export function Transcript(props: {
  songId: string;
  lines: LyricLine[];
}): JSX.Element {
  let view!: HTMLDivElement;
  keepTime();
  // Captions have no use for the empty lines that mark a break in a song.
  const lines = createMemo(() => props.lines.filter((line) => line.text));
  const at = (seconds: number) => Math.max(0, seconds + lyricsShift() / 1000);
  const current = createMemo(() => {
    const now = position() + LEAD - lyricsShift() / 1000;
    return lines().findLastIndex((line) => line.time <= now);
  });
  const isCurrent = createSelector(current);
  const parts = createMemo(() => paragraphs(lines(), chapters()));
  const [wanted, setWanted] = createSignal('');
  const [following, setFollowing] = createSignal(true);
  const needle = () => simple(wanted().trim());
  const found = createMemo(() =>
    needle()
      ? parts().filter((part) =>
          simple(part.lines.map((line) => line.text).join(' ')).includes(
            needle(),
          ),
        )
      : parts(),
  );

  createEffect(
    on([current, parts, following, needle], (_, before) => {
      if (!following() || needle()) return;
      const line = view.querySelector<HTMLElement>('[aria-current]');
      if (!line) return;
      view.scrollTo({
        top:
          view.scrollTop +
          line.getBoundingClientRect().top -
          view.getBoundingClientRect().top -
          view.clientHeight * ANCHOR,
        behavior: before && !calm() ? 'smooth' : 'instant',
      });
    }),
  );

  const copyAll = () => {
    const text = parts()
      .map((part) =>
        [
          ...(part.title ? [part.title] : []),
          `${time(at(part.time))}  ${part.lines.map((line) => line.text).join(' ')}`,
        ].join('\n'),
      )
      .join('\n\n');
    void send('copy', text);
    say('Transcript copied');
  };

  return (
    <div
      class="lyrics transcript"
      // Escape in the search field clears it, and Now Playing stays.
      onKeyDown={(event) => {
        if (event.key === 'Escape' && event.target instanceof HTMLInputElement)
          event.preventDefault();
      }}
    >
      <div class="transcript-tools">
        <Filter
          label="Search transcript"
          onValue={setWanted}
          placeholder="Search"
          value={wanted()}
        />
        <button class="button" onClick={copyAll} type="button">
          Copy all
        </button>
      </div>
      <div
        aria-label="Transcript"
        class="transcript-view scroll"
        // Somebody reading or selecting keeps their place.
        onPointerDown={() => setFollowing(false)}
        onWheel={() => setFollowing(false)}
        ref={view}
        role="group"
        tabindex="0"
      >
        <For each={found()}>
          {(part) => (
            <section>
              <Show when={part.title}>{(title) => <h3>{title()}</h3>}</Show>
              <button
                class="transcript-time"
                onClick={() => {
                  seek(at(part.time));
                  setWanted('');
                  setFollowing(true);
                }}
                onContextMenu={(event) =>
                  lineMenu(event, props.songId, at(part.time))
                }
                title="Play from here"
                type="button"
              >
                {time(at(part.time))}
              </button>
              <p>
                <For each={part.lines}>
                  {(line, i) => (
                    <>
                      <span
                        aria-current={
                          isCurrent(part.first + i()) ? 'true' : undefined
                        }
                      >
                        <Marked needle={needle()} text={line.text} />
                      </span>{' '}
                    </>
                  )}
                </For>
              </p>
            </section>
          )}
        </For>
        <Show
          fallback={<p class="transcript-note">No matches</p>}
          when={found().length > 0}
        >
          <p class="transcript-note">
            Transcript from YouTube captions, which can be wrong
          </p>
        </Show>
      </div>
      <button
        class="button lyrics-back"
        data-plain
        data-shown={following() || needle() ? undefined : ''}
        inert={following() || !!needle()}
        onClick={() => setFollowing(true)}
        type="button"
      >
        Back to current line
      </button>
      <Nudge />
    </div>
  );
}

/** A sentence, with what was searched for picked out. A match that runs on into
 *  the next sentence shows its paragraph, unmarked. */
function Marked(props: { text: string; needle: string }): JSX.Element {
  const split = () => {
    const from = props.needle ? simple(props.text).indexOf(props.needle) : -1;
    // Removing accents must not have moved the letters.
    if (from < 0 || simple(props.text).length !== props.text.length)
      return null;
    const to = from + props.needle.length;
    return [
      props.text.slice(0, from),
      props.text.slice(from, to),
      props.text.slice(to),
    ];
  };
  return (
    <Show fallback={props.text} when={split()}>
      {(parts) => (
        <>
          {parts()[0]}
          <mark>{parts()[1]}</mark>
          {parts()[2]}
        </>
      )}
    </Show>
  );
}
