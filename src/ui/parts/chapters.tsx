import * as Menu from '@kobalte/core/dropdown-menu';
import { For, type JSX, Show } from 'solid-js';

import { Icon } from './icons';

import { chapters, position, seek } from '../client';
import { time } from '../words';

/** The part that is playing, and the way to the others. */
export function Chapters(): JSX.Element {
  const current = () =>
    chapters().findLast((one) => one.time <= position() + 0.5) ?? chapters()[0];
  return (
    <Show when={current()}>
      {(now) => (
        <Menu.Root gutter={6} placement="top-start">
          <Menu.Trigger
            aria-label={`Chapters, now ${now().title}`}
            class="chapter-now"
          >
            <span class="clip">{now().title}</span>
            <Icon name="up" size={14} />
          </Menu.Trigger>
          <Menu.Portal>
            <Menu.Content class="menu chapter-menu scroll">
              <For each={chapters()}>
                {(chapter) => (
                  <Menu.Item
                    class="menu-item"
                    data-now={chapter === now() ? '' : undefined}
                    onSelect={() => seek(chapter.time)}
                  >
                    <span class="chapter-time">{time(chapter.time)}</span>
                    <Menu.ItemLabel class="clip">
                      {chapter.title}
                    </Menu.ItemLabel>
                  </Menu.Item>
                )}
              </For>
            </Menu.Content>
          </Menu.Portal>
        </Menu.Root>
      )}
    </Show>
  );
}
