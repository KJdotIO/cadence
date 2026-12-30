/** A song dragged from its row to a playlist in the sidebar. */
import { isLocal } from '@/engine/local';

import { say, offline, send } from '../client';

import type { Song } from '@/engine/types';

const TYPE = 'application/x-cadence-song';

export const dragSong = (event: DragEvent, song: Song): void => {
  if (!event.dataTransfer) return;
  event.dataTransfer.setData(TYPE, JSON.stringify(song));
  event.dataTransfer.effectAllowed = 'copy';
  // The cover says which song it is, without hiding the sidebar.
  const row = event.currentTarget as HTMLElement;
  const art = row.querySelector('.row-art');
  if (art) event.dataTransfer.setDragImage(art, 20, 20);
};

/** Where a dragged song goes, for a playlist that takes it. */
export type Take = (song: Song) => void;

export const toMac =
  (id: string, title: string): Take =>
  (song) => {
    void send('addToMacPlaylist', id, [song]);
    say(`Added to ${title}`);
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
      if (!event.dataTransfer?.types.includes(TYPE)) return;
      event.preventDefault();
      mark(event, true);
    },
    onDragLeave: (event: DragEvent) => {
      const to = event.relatedTarget as Node | null;
      if (!(event.currentTarget as Node).contains(to)) mark(event, false);
    },
    onDrop: (event: DragEvent) => {
      const data = event.dataTransfer?.getData(TYPE);
      if (!data) return;
      event.preventDefault();
      mark(event, false);
      take(JSON.parse(data) as Song);
    },
  };
};
