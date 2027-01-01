import { Superseded } from '@/engine/engine';

import type { PageApi } from './page';
import type { Player } from '@/engine/types';

type Name = keyof PageApi;

/** Calls a function in YouTube's page. */
export type Call = <N extends Name>(
  name: N,
  ...args: Parameters<PageApi[N]>
) => Promise<Awaited<ReturnType<PageApi[N]>>>;

type Link = {
  call: Call;
  /** Resolves when the page can take commands. */
  ready: () => Promise<void>;
  /** Opens the page again. */
  reload: () => void;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  /** Something worth a line in the diary. */
  note?: (words: string) => void;
};

const STEP = 50;
/** Seconds that the clock may be ahead of where the song was started. */
const AHEAD = 5;

/**
 * Plays songs through YouTube's player, and believes only what it can check:
 * the right song, playing, with its clock moving. YouTube reports success for
 * songs it did not start, and for a different song from the one we asked for.
 */
export const createPlayer = (link: Link): Player => {
  const { call } = link;
  const sleep =
    link.sleep ?? ((ms: number) => new Promise((done) => setTimeout(done, ms)));
  const clock = link.now ?? Date.now;
  let turn = 0;

  /** For a command whose answer does not matter: what the player says about
   *  its song shows whether it worked. */
  const tell: Call = (name, ...args) =>
    call(name, ...args).catch(() => undefined) as never;

  const start = async (
    id: string,
    at: number,
    first: () => Promise<unknown>,
  ): Promise<void> => {
    const mine = ++turn;
    const asked = clock();
    const check = () => {
      if (mine !== turn) throw new Superseded();
    };
    await link.ready();
    check();
    let began = clock();
    await first().catch(() => undefined);

    let position: number | null = null;
    let last = 0;
    /** How long ads have held the song back. */
    let held = 0;
    for (;;) {
      await sleep(STEP);
      check();
      const now = await call('read').catch(() => null);
      check();
      // The song has not begun while an ad plays, so none of this time counts.
      if (now?.ad && held < 180_000) {
        held += STEP;
        began += STEP;
        continue;
      }
      const waited = clock() - began;
      /** Whether this moment has come, once. */
      const due = (ms: number) => {
        if (waited < ms || last >= ms) return false;
        last = ms;
        return true;
      };
      // The same song twice in a row: the first one is still at its end.
      const fresh = now && now.position < at + waited / 1000 + AHEAD;
      if (now?.id === id && now.playing && fresh) {
        if (position !== null && now.position > position) {
          link.note?.(`song started after ${clock() - asked}ms`);
          return;
        }
        ({ position } = now);
      }
      if (now?.id === id && now.refused) {
        throw new Error('YouTube will not play this song');
      }
      // The latest first. A page that hangs can take us past several at once.
      if (last === 8000 && due(14_000)) {
        await tell('pause');
        throw new Error('YouTube did not start the song');
      } else if (due(8000)) {
        link.reload();
        await link.ready();
        check();
        // However long that took, the song gets as long as it had left.
        began = clock() - 8000;
        await tell('load', id, at);
      } else if (due(6000)) {
        if (!now?.playing || now.id === id) continue;
        await tell('pause');
        throw new Error('YouTube played a different song');
      } else if (due(3000)) {
        await tell('load', id, at);
      } else if (due(1500)) {
        await (now?.id === id ? tell('resume') : tell('load', id, at));
      }
    }
  };

  return {
    play: (id, at = 0) => start(id, at, () => call('load', id, at)),
    skip: (id) => start(id, 0, () => call('skip')),
    prepare: (id) => call('prepare', id),
    resume: () => void tell('resume'),
    pause: () => {
      turn++;
      void tell('pause');
    },
    speed: (rate) => void tell('speed', rate),
    seek: (seconds) => void tell('seek', seconds),
    volume: (percent) => void tell('volume', percent),
    loop: (on) => void tell('loop', on),
  };
};
