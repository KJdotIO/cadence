import * as Menu from '@kobalte/core/dropdown-menu';
import { For, type JSX, Show } from 'solid-js';

import { Icon } from './icons';

import type { Sort } from '@/engine/types';

export type Field = {
  by: Sort['by'];
  name: string;
  ways: [string, string];
};

export const songFields: Field[] = [
  {
    by: 'order',
    name: 'Playlist order',
    ways: ['First to last', 'Last to first'],
  },
  { by: 'title', name: 'Title', ways: ['A to Z', 'Z to A'] },
  { by: 'artist', name: 'Artist', ways: ['A to Z', 'Z to A'] },
  { by: 'album', name: 'Album', ways: ['A to Z', 'Z to A'] },
  { by: 'length', name: 'Length', ways: ['Shortest first', 'Longest first'] },
];

function Choice(props: { value: string; label: string }): JSX.Element {
  return (
    <Menu.RadioItem class="menu-item" closeOnSelect value={props.value}>
      <Menu.ItemIndicator class="menu-check" forceMount>
        <Icon name="check" size={16} />
      </Menu.ItemIndicator>
      <Menu.ItemLabel>{props.label}</Menu.ItemLabel>
    </Menu.RadioItem>
  );
}

/** How something is ordered, and which way round. Songs, unless it says so. */
export function SortMenu(props: {
  sort: Sort;
  fields?: Field[];
  onSort: (sort: Sort) => void;
}): JSX.Element {
  let trigger!: HTMLButtonElement;
  const fields = () => props.fields ?? songFields;
  const field = () =>
    fields().find(({ by }) => by === props.sort.by) ?? fields()[0];
  const way = () => field().ways[props.sort.down ? 1 : 0];
  const usual = () => props.sort.by === 'order' && !props.sort.down;
  return (
    <Menu.Root gutter={6} placement="bottom-end">
      <Menu.Trigger
        aria-label={`Sort, now by ${field().name}, ${way()}`}
        class="sort"
        data-chosen={usual() ? undefined : ''}
        ref={trigger}
        title="Sort"
      >
        <Icon name="sort" size={18} />
        <Show when={!usual()}>
          <span class="clip">{field().name}</span>
        </Show>
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content
          class="menu"
          onCloseAutoFocus={() => {
            // After a click, space must pause the music and not open this again.
            queueMicrotask(() => {
              if (!trigger.matches(':focus-visible')) trigger.blur();
            });
          }}
        >
          <Menu.RadioGroup
            aria-label="Sort by"
            onChange={(by) => props.onSort({ by, down: false })}
            value={props.sort.by}
          >
            <For each={fields()}>
              {({ by, name }) => <Choice label={name} value={by} />}
            </For>
          </Menu.RadioGroup>
          <Menu.Separator class="menu-line" />
          <Menu.RadioGroup
            aria-label="Direction"
            onChange={(value) =>
              props.onSort({ ...props.sort, down: value === 'down' })
            }
            value={props.sort.down ? 'down' : 'up'}
          >
            <Choice label={field().ways[0]} value="up" />
            <Choice label={field().ways[1]} value="down" />
          </Menu.RadioGroup>
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}
