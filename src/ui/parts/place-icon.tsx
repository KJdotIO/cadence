import { Icon, type IconName } from './icons';

import type { JSX } from 'solid-js';

/** Unified 24×24 Lucide sidebar navigation icons. */
export function PlaceIcon(props: { name: IconName }): JSX.Element {
  return <Icon name={props.name} size={18} weight={2} />;
}
