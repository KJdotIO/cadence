/** A song dragged from its row to a playlist in the sidebar. */
import { isLocal } from '@/engine/local';

import { say, offline, send } from '../client';
import { calm } from '../motion';

import type { Song } from '@/engine/types';

const TYPE = 'application/x-cadence-song';

/** The song that was picked up here. What a drag carries can come from any
 *  app, so a drop takes this and never reads it. */
let held: Song | null = null;
/** Its cover, which flies into the playlist when it is dropped. */
let picture: Node | null = null;

export const dragSong = (event: DragEvent, song: Song): void => {
  if (!event.dataTransfer) return;
  held = song;
  event.dataTransfer.setData(TYPE, '');
  event.dataTransfer.effectAllowed = 'copy';
  // The cover says which song it is, without hiding the sidebar.
  const row = event.currentTarget as HTMLElement;
  const art = row.querySelector('.row-art');
  if (art) event.dataTransfer.setDragImage(art, 20, 20);
  picture = art?.cloneNode(true) ?? null;
};

export const dropSong = (): void => {
  held = null;
};

const EASE = 'cubic-bezier(0.22, 1, 0.36, 1)';
const SIDE = 40;

/** The cover goes from the pointer into the playlist, which takes it in. */
const fly = (x: number, y: number, into: Element | null): void => {
  if (!picture || !into || calm()) return;
  const flying = document.createElement('div');
  flying.className = 'drop-flying';
  flying.append(picture);
  document.body.append(flying);
  const end = into.getBoundingClientRect();
  const at = (left: number, top: number, scale: number) =>
    `translate(${left - SIDE / 2}px, ${top - SIDE / 2}px) scale(${scale})`;
  const middle = [end.left + end.width / 2, end.top + end.height / 2] as const;
  const flight = flying.animate(
    [
      { transform: at(x, y, 1.1), opacity: 1 },
      { transform: at(...middle, 0.8), opacity: 1, offset: 0.75 },
      { transform: at(...middle, 0.4), opacity: 0 },
    ],
    // It stays gone until it is removed, and never jumps back.
    { duration: 420, easing: EASE, fill: 'forwards' },
  );
  void flight.finished.finally(() => {
    flying.remove();
    into.animate(
      [{ scale: '1.12' }, { scale: '1.24', offset: 0.4 }, { scale: '1' }],
      { duration: 360, easing: EASE },
    );
  });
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
    if (isLocal(song.id)) {
      say('Files can only go in a Mac playlist.', { tone: 'error' });
    } else if (offline()) say('You’re offline.', { tone: 'error' });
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
      const row = event.currentTarget as HTMLElement;
      fly(event.clientX, event.clientY, row.querySelector('.art'));
    },
  };
};
