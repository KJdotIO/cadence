/** Music and folders dragged onto the window are added to On this Mac. */
import { createSignal, type JSX, onCleanup, onMount, Show } from 'solid-js';

import { Icon } from './icons';

import { dropFolders } from '../client';

/** Files from outside, and not a row that is being moved. */
const files = (event: DragEvent) =>
  event.dataTransfer?.types.includes('Files') === true;

export function FolderDrop(): JSX.Element {
  const [over, setOver] = createSignal(false);
  onMount(() => {
    let leave: ReturnType<typeof setTimeout> | undefined;
    const hover = (event: DragEvent) => {
      // A place for a picture takes its own, and a dialog is in the way.
      if (event.defaultPrevented || !files(event)) return;
      if (document.querySelector('[role$="dialog"]')) return;
      event.preventDefault();
      clearTimeout(leave);
      setOver(true);
      // `dragover` keeps coming while the files are above the window.
      leave = setTimeout(() => setOver(false), 150);
    };
    const drop = (event: DragEvent) => {
      if (!over()) return;
      event.preventDefault();
      setOver(false);
      const dropped = [...(event.dataTransfer?.files ?? [])];
      if (dropped.length > 0) dropFolders(dropped);
    };
    window.addEventListener('dragover', hover);
    window.addEventListener('drop', drop);
    onCleanup(() => {
      clearTimeout(leave);
      window.removeEventListener('dragover', hover);
      window.removeEventListener('drop', drop);
    });
  });
  return (
    <Show when={over()}>
      <div class="drop-here" role="status">
        <span>
          <Icon name="folder" size={28} />
          Drop music or a folder to add it
        </span>
      </div>
    </Show>
  );
}
