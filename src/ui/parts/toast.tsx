import {
  createEffect,
  createSignal,
  type JSX,
  onCleanup,
  Show,
} from 'solid-js';

import { dismiss, notice, send } from '../client';

const STAYS = 5000;
/** Undo takes longer to read and to reach. After that there is ⌘Z. */
const STAYS_TO_UNDO = 10_000;

export function Toast(): JSX.Element {
  // The words stay while it leaves.
  const [words, setWords] = createSignal({ text: '', undo: false });
  const [held, setHeld] = createSignal(false);
  createEffect(() => {
    const now = notice();
    if (!now) return;
    setWords(now);
    if (held()) return;
    const timer = setTimeout(dismiss, now.undo ? STAYS_TO_UNDO : STAYS);
    onCleanup(() => clearTimeout(timer));
  });
  return (
    <div
      class="toast"
      data-shown={notice() ? '' : undefined}
      inert={!notice()}
      onFocusIn={() => setHeld(true)}
      onFocusOut={() => setHeld(false)}
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      role="status"
    >
      <span class="clip">{words().text}</span>
      <Show when={words().undo}>
        <button
          onClick={(event) => {
            void send('undo');
            dismiss();
            // This button goes. Somebody who came with the keyboard goes back
            // to the list that it was about.
            if (event.detail === 0) {
              document
                .querySelector<HTMLElement>('.queue-list, .rows')
                ?.focus({ preventScroll: true });
            }
          }}
          type="button"
        >
          Undo
        </button>
      </Show>
    </div>
  );
}
