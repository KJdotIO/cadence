import { createUniqueId, type JSX, Show } from 'solid-js';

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
