import { type JSX, Match, Switch } from 'solid-js';

import { Icon, type IconName } from './icons';

/**
 * The sidebar's pictures, filled and heavy as they are on the phone. Home and
 * Explore are from Phosphor Icons, MIT, © 2020 Phosphor Icons. Library is
 * Lucide's, filled.
 */
export function PlaceIcon(props: { name: IconName }): JSX.Element {
  return (
    <Switch fallback={<Icon name={props.name} size={18} weight={2.5} />}>
      <Match when={props.name === 'home'}>
        <svg
          aria-hidden="true"
          data-solid
          fill="currentColor"
          height="20"
          viewBox="0 0 256 256"
          width="20"
        >
          <path d="M224,120v96a8,8,0,0,1-8,8H160a8,8,0,0,1-8-8V164a4,4,0,0,0-4-4H108a4,4,0,0,0-4,4v52a8,8,0,0,1-8,8H40a8,8,0,0,1-8-8V120a16,16,0,0,1,4.69-11.31l80-80a16,16,0,0,1,22.62,0l80,80A16,16,0,0,1,224,120Z" />
        </svg>
      </Match>
      <Match when={props.name === 'explore'}>
        <svg
          aria-hidden="true"
          data-solid
          fill="currentColor"
          height="20"
          viewBox="0 0 256 256"
          width="20"
        >
          <path d="M128,24A104,104,0,1,0,232,128,104.11,104.11,0,0,0,128,24Zm51.58,57.79-32,64a4.08,4.08,0,0,1-1.79,1.79l-64,32a4,4,0,0,1-5.37-5.37l32-64a4.08,4.08,0,0,1,1.79-1.79l64-32A4,4,0,0,1,179.58,81.79Z" />
        </svg>
      </Match>
      <Match when={props.name === 'library'}>
        <svg
          aria-hidden="true"
          data-solid
          fill="none"
          height="19"
          stroke="currentColor"
          stroke-linecap="round"
          stroke-linejoin="round"
          stroke-width="2.5"
          viewBox="0 0 24 24"
          width="19"
        >
          <path d="M7 2h10" />
          <path d="M5 6h14" />
          <rect
            fill="currentColor"
            height="12"
            rx="2"
            width="18"
            x="3"
            y="10"
          />
        </svg>
      </Match>
    </Switch>
  );
}
