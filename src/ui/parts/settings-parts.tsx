import {
  createEffect,
  createSignal,
  createUniqueId,
  type JSX,
  onCleanup,
  Show,
} from 'solid-js';

import { choose, settings } from '../client';

import type { Settings } from '@/engine/settings';

export function Group(props: {
  title: string;
  headingRef?: (el: HTMLHeadingElement) => void;
  children: JSX.Element;
}): JSX.Element {
  const id = createUniqueId();
  return (
    <section aria-labelledby={id} class="settings-group">
      <h2
        id={id}
        ref={props.headingRef}
        tabIndex={props.headingRef ? -1 : undefined}
      >
        {props.title}
      </h2>
      <div class="settings-card">{props.children}</div>
    </section>
  );
}

/** What it is called and what it does. */
export function Words(props: { title: string; about?: string }): JSX.Element {
  return (
    <span class="settings-words">
      <span>{props.title}</span>
      <Show when={props.about}>
        <small>{props.about}</small>
      </Show>
    </span>
  );
}

type Flags = {
  [Name in keyof Settings]: Settings[Name] extends boolean ? Name : never;
}[keyof Settings];

/** The whole row turns it on or off. */
export function Toggle(props: {
  name: Flags;
  title: string;
  about?: string;
  children?: JSX.Element;
}): JSX.Element {
  return (
    <label class="settings-row">
      <Words about={props.about} title={props.title} />
      <input
        checked={settings()[props.name]}
        class="switch"
        onChange={(event) => choose(props.name, event.currentTarget.checked)}
        role="switch"
        type="checkbox"
      />
      {props.children}
    </label>
  );
}

/** Asks once more, in the same place, before something is gone for good. */
export function Sure(props: {
  label: string;
  /** What it is about, where the label alone does not say. */
  name?: string;
  again: string;
  disabled?: boolean;
  onSure: () => void;
  /** In place of the look that it has in Settings. */
  class?: string;
}): JSX.Element {
  const [asking, setAsking] = createSignal(false);
  let button!: HTMLButtonElement;
  // It asks until there is an answer. Anything else that you do is a no.
  const elsewhere = (event: Event) => {
    if (!button.contains(event.target as Node)) setAsking(false);
  };
  createEffect(() => {
    if (!asking()) return;
    const stop = new AbortController();
    const { signal } = stop;
    document.addEventListener('pointerdown', elsewhere, { signal });
    document.addEventListener('focusin', elsewhere, { signal });
    onCleanup(() => stop.abort());
  });
  return (
    <button
      aria-label={asking() ? undefined : props.name}
      class={props.class ?? 'button settings-button'}
      data-asking={asking() ? '' : undefined}
      data-plain
      disabled={props.disabled}
      onClick={() => {
        if (asking()) props.onSure();
        setAsking(!asking());
      }}
      onKeyDown={(event) => event.key === 'Escape' && setAsking(false)}
      ref={button}
      type="button"
    >
      {asking() ? props.again : props.label}
    </button>
  );
}
