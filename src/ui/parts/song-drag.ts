/** A song dragged from its row to a playlist in the sidebar. */
import { isLocal } from '@/engine/local';

import { say, offline, send } from '../client';

import type { Song } from '@/engine/types';

const TYPE = 'application/x-cadence-song';

/** The song that was picked up here. What a drag carries can come from any
 *  app, so a drop takes this and never reads it. */
let held: Song | null = null;

export const dragSong = (event: DragEvent, song: Song): void => {
  if (!event.dataTransfer) return;
  held = song;
  event.dataTransfer.setData(TYPE, '');
  event.dataTransfer.effectAllowed = 'copy';
  // The cover says which song it is, without hiding the sidebar.
  const row = event.currentTarget as HTMLElement;
  const art = row.querySelector('.row-art');
  if (art) event.dataTransfer.setDragImage(art, 20, 20);
};

export const dropSong = (): void => {
  held = null;
};

/** Where a dragged song goes, for a playlist that takes it. */
export type Take = (song: Song) => void;

export const toMac =
  (id: string, title: string): Take =>
  (song) => {
    void send('addToMacPlaylist', id, [song]).then((added) =>
      say(added === 0 ? `Already in ${title}` : `Added to ${title}`),
    );
  };

/** Nothing on YouTube can take a file, or anything while offline. */
export const toYouTube =
  (id: string): Take =>
  (song) => {
    if (isLocal(song.id)) say('Files can only go in a Mac playlist.');
    else if (offline()) say('You’re offline.');
    else void send('addTo', id, song, false);
  };

/** What makes a place in the sidebar a target. */
export const takes = (take: Take | null) => {
  if (!take) return {};
  const mark = (event: DragEvent, on: boolean) =>
    (event.currentTarget as HTMLElement).toggleAttribute('data-drop', on);
  return {
    onDragOver: (event: DragEvent) => {
      if (!held || !event.dataTransfer?.types.includes(TYPE)) return;
      event.preventDefault();
      mark(event, true);
    },
    onDragLeave: (event: DragEvent) => {
      const to = event.relatedTarget as Node | null;
      if (!(event.currentTarget as Node).contains(to)) mark(event, false);
    },
    onDrop: (event: DragEvent) => {
      if (!held || !event.dataTransfer?.types.includes(TYPE)) return;
      event.preventDefault();
      mark(event, false);
      take(held);
      held = null;
    },
  };
};
