import {
  createEffect,
  createSignal,
  type JSX,
  on,
  onCleanup,
  Show,
} from 'solid-js';

import { attended, dismiss, type Notice, notice } from '../client';
import { calm } from '../motion';

const STAYS = 4000;
const STAYS_LONG = 8000;
/** Undo takes longer to read and to reach. After that there is ⌘Z. */
const STAYS_TO_UNDO = 10_000;
const RESUME_FLOOR = 1500;

const stayFor = (item: Notice): number => {
  if (item.undo) return STAYS_TO_UNDO;
  if (item.tone === 'error' || item.action) return STAYS_LONG;
  return STAYS;
};

export function Toast(props: { dark?: boolean }): JSX.Element {
  let box!: HTMLDivElement;
  // The words stay while it leaves.
  const [words, setWords] = createSignal<Notice>({
    id: 0,
    text: '',
    tone: 'default',
  });
  const [hovered, setHovered] = createSignal(false);
  const [focused, setFocused] = createSignal(false);
  const EMPTY_ANNOUNCED = {
    id: 0,
    text: '',
    tone: 'default' as 'default' | 'error',
  };
  const [announced, setAnnounced] = createSignal(EMPTY_ANNOUNCED);

  let remaining = 0;
  let startedAt = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let announceFrame: number | undefined;
  let currentId = 0;

  const stopTimer = () => {
    clearTimeout(timer);
    timer = undefined;
  };

  const cancelAnnounce = () => {
    if (announceFrame !== undefined) {
      cancelAnimationFrame(announceFrame);
      announceFrame = undefined;
    }
  };

  onCleanup(() => {
    stopTimer();
    cancelAnnounce();
  });

  createEffect(
    on(notice, (now, previous) => {
      stopTimer();
      cancelAnnounce();
      if (!now) {
        currentId = 0;
        remaining = 0;
        startedAt = 0;
        setHovered(false);
        setFocused(false);
        setAnnounced(EMPTY_ANNOUNCED);
        return;
      }
      const replacing = previous !== null && previous !== undefined;
      const tone = now.tone === 'error' ? 'error' : 'default';
      const prevAnnounced = announced();
      currentId = now.id;
      remaining = stayFor(now);
      startedAt = 0;
      setWords(now);
      if (
        replacing &&
        prevAnnounced.text === now.text &&
        prevAnnounced.tone === tone
      ) {
        setAnnounced(EMPTY_ANNOUNCED);
        announceFrame = requestAnimationFrame(() => {
          announceFrame = undefined;
          if (currentId === now.id) {
            setAnnounced({ id: now.id, text: now.text, tone });
          }
        });
      } else {
        setAnnounced({ id: now.id, text: now.text, tone });
      }
      if (replacing && !calm() && box) {
        box.animate(
          [
            { opacity: 0.72, transform: 'translate(-50%, 0) scale(0.985)' },
            { opacity: 1, transform: 'translate(-50%, 0) scale(1)' },
          ],
          { duration: 140, easing: 'ease-out' },
        );
      }
    }),
  );

  const paused = () => hovered() || focused() || !attended();

  createEffect(() => {
    const now = notice();
    const isPaused = paused();
    if (!now || now.id !== currentId) {
      stopTimer();
      return;
    }
    if (isPaused) {
      if (timer !== undefined) {
        stopTimer();
        const elapsed = startedAt ? Date.now() - startedAt : 0;
        remaining = Math.max(RESUME_FLOOR, remaining - elapsed);
        startedAt = 0;
      }
      return;
    }
    if (timer !== undefined) return;
    startedAt = Date.now();
    timer = setTimeout(() => {
      timer = undefined;
      if (notice()?.id === now.id) dismiss();
    }, remaining);
    onCleanup(() => {
      if (timer !== undefined) {
        stopTimer();
        const elapsed = startedAt ? Date.now() - startedAt : 0;
        remaining = Math.max(RESUME_FLOOR, remaining - elapsed);
        startedAt = 0;
      }
    });
  });

  return (
    <>
      <div class="unseen" role="status">
        {announced().tone === 'default' ? announced().text : ''}
      </div>
      <div class="unseen" role="alert">
        {announced().tone === 'error' ? announced().text : ''}
      </div>
      <div
        class="toast"
        data-dark={props.dark ? '' : undefined}
        data-shown={notice() ? '' : undefined}
        data-tone={words().tone === 'error' ? 'error' : undefined}
        inert={!notice()}
        onFocusIn={() => setFocused(true)}
        onFocusOut={() => setFocused(false)}
        onPointerEnter={() => setHovered(true)}
        onPointerLeave={() => setHovered(false)}
        ref={box}
      >
        <Show when={words().tone === 'error'}>
          <span aria-hidden="true" class="toast-dot" />
        </Show>
        <span class="toast-text">{words().text}</span>
        <Show when={words().action}>
          {(action) => (
            <button
              onClick={(event) => {
                const { run } = action();
                run();
                dismiss();
                // This button goes. Somebody who came with the keyboard goes
                // back to the list that it was about.
                if (
                  event.detail === 0 &&
                  (words().undo ||
                    document.activeElement === event.currentTarget ||
                    document.activeElement === document.body)
                ) {
                  document
                    .querySelector<HTMLElement>('.queue-list, .rows')
                    ?.focus({ preventScroll: true });
                }
              }}
              type="button"
            >
              {action().label}
            </button>
          )}
        </Show>
      </div>
    </>
  );
}
