import { type JSX, onCleanup } from 'solid-js';

import { Icon } from './icons';

/** Accents do not matter when looking for something. */
export const simple = (text: string): string =>
  text.normalize('NFD').replaceAll(/\p{M}/gu, '').toLowerCase();

/** The field that narrows down what is on a page. ⌘F goes to it. */
export function Filter(props: {
  /** "Filter this playlist" */
  label: string;
  value: string;
  onValue: (value: string) => void;
  /** The down arrow, to go on to what was found. */
  onDown?: () => void;
  placeholder?: string;
}): JSX.Element {
  let field!: HTMLInputElement;
  const find = (event: KeyboardEvent) => {
    if (event.key.toLowerCase() !== 'f' || !(event.metaKey || event.ctrlKey))
      return;
    if (event.shiftKey) return;
    event.preventDefault();
    field.focus();
    field.select();
  };
  window.addEventListener('keydown', find);
  onCleanup(() => window.removeEventListener('keydown', find));
  return (
    <label class="filter">
      <Icon name="search" size={16} />
      <input
        aria-label={props.label}
        onInput={(event) => props.onValue(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            props.onValue('');
            field.blur();
          } else if (event.key === 'ArrowDown' && props.onDown) {
            event.preventDefault();
            props.onDown();
          }
        }}
        placeholder={props.placeholder ?? 'Filter'}
        ref={field}
        spellcheck={false}
        type="text"
        value={props.value}
      />
    </label>
  );
}
