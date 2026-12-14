import { render } from 'solid-js/web';

import { HeadphonesIcon } from './icons';

import type { JSX } from 'solid-js';

function StudioLauncher(props: { onOpen: () => void }): JSX.Element {
  return (
    <button
      aria-label="Open Now Playing"
      class="studio-launcher"
      onClick={() => props.onOpen()}
      title="Open Now Playing (⌘⇧F)"
      type="button"
    >
      <HeadphonesIcon size={15} />
      <span>Now Playing</span>
    </button>
  );
}

export function mountStudioLauncher(
  mount: HTMLElement,
  onOpen: () => void,
): () => void {
  return render(() => <StudioLauncher onOpen={onOpen} />, mount);
}
