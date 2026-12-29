import * as Dialog from '@kobalte/core/dialog';
import { type JSX, Show } from 'solid-js';

import { Icon } from './icons';

import type { Artist } from '@/engine/types';

/** A card with a photo and the first lines. It opens to all of them. */
export function AboutArtist(props: {
  artist: Artist;
  photo: string | undefined;
  words: string;
}): JSX.Element {
  let card!: HTMLButtonElement;
  const Photo = () => (
    <Show when={props.photo}>
      {(photo) => (
        <img
          alt=""
          class="about-photo"
          crossorigin="anonymous"
          draggable={false}
          loading="lazy"
          src={photo()}
        />
      )}
    </Show>
  );
  return (
    <section class="shelf">
      <Dialog.Root>
        <Dialog.Trigger
          aria-label={`About ${props.artist.title}. Read more`}
          class="about-card"
          ref={card}
        >
          <Photo />
          <span class="about-text">
            <span class="about-title">About {props.artist.title}</span>
            <Show when={props.artist.audience}>
              <span class="about-audience">{props.artist.audience}</span>
            </Show>
            <span class="about-words">{props.words}</span>
            <span class="about-open">Read more</span>
          </span>
        </Dialog.Trigger>
        <Dialog.Portal>
          <Dialog.Overlay class="veil" />
          <div class="dialog-place">
            <Dialog.Content
              class="dialog"
              onCloseAutoFocus={(event) => {
                event.preventDefault();
                card.focus({ preventScroll: true });
                // After a click, space must pause the music.
                if (!card.matches(':focus-visible')) card.blur();
              }}
            >
              <div class="dialog-scroll scroll">
                <div class="dialog-top">
                  <Photo />
                  <Dialog.Title class="dialog-title">
                    {props.artist.title}
                  </Dialog.Title>
                </div>
                <Dialog.Description as="div" class="dialog-words">
                  {props.words}
                </Dialog.Description>
              </div>
              <Dialog.CloseButton class="icon-button dialog-close">
                <Icon name="close" size={18} />
              </Dialog.CloseButton>
            </Dialog.Content>
          </div>
        </Dialog.Portal>
      </Dialog.Root>
    </section>
  );
}
