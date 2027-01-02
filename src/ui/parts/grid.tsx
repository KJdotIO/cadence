import { type JSX, Show, untrack } from 'solid-js';

import { Page } from './page';
import { recommended, Tiles, Waiting } from './shelf';

import { details, openDetail } from '../client';

import type { Grid } from '@/engine/types';

/** All of a shelf. Made anew for each, so `id` never changes. */
export function GridPage(props: { id: string; title: string }): JSX.Element {
  const id = untrack(() => props.id);
  const grid = () => (details()[id]?.detail as Grid | undefined) ?? null;
  void openDetail(id);
  return (
    <Page after={70} id={id} ready={grid() !== null} title={props.title}>
      <h1 class="page-title">{props.title}</h1>
      <Show fallback={<Waiting id={id} what="This page" />} when={grid()}>
        {(found) => <Tiles cards={found().cards.filter(recommended)} />}
      </Show>
    </Page>
  );
}
