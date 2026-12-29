import { expect, test } from '@playwright/test';

import { Superseded } from '@/engine/engine';

import { type Call, createPlayer } from './player';

type Now = {
  id: string;
  playing: boolean;
  refused?: boolean;
  /** Where the clock stands still, or where it starts. */
  position?: number;
  from?: number;
};

/** YouTube's page, with a clock that only moves when the player waits. */
const setUp = (answer: (command: string, id: string) => Now | void) => {
  const calls: string[] = [];
  let now: Now = { id: 'old', playing: true };
  let position = 0;
  let time = 0;
  const call = ((name: string, ...args: unknown[]) => {
    if (name === 'read') {
      return Promise.resolve({
        refused: false,
        duration: 200,
        position,
        ...now,
      });
    }
    calls.push([name, ...args].join(' '));
    now = answer(name, args[0] as string) ?? now;
    position = now.from ?? (name === 'load' ? Number(args[1]) : position);
    return Promise.resolve();
  }) as Call;
  const player = createPlayer({
    call,
    ready: () => Promise.resolve(),
    reload: () => void calls.push('reload'),
    now: () => time,
    sleep: (ms) => {
      time += ms;
      if (now.playing) position += ms / 1000;
      return Promise.resolve();
    },
  });
  return { player, calls, time: () => time };
};

test('waits until the right song is moving', async () => {
  let stands = true;
  const { player, calls, time } = setUp((name, id) => {
    if (name === 'resume') stands = false;
    // It says that it plays, but its clock stands still.
    return { id: id || 'a', playing: true, ...(stands && { position: 30 }) };
  });
  await player.play('a', 30);
  expect(calls).toEqual(['load a 30', 'resume']);
  expect(time()).toBeGreaterThan(1500);
});

test('asks again when YouTube ignores the first request', async () => {
  let loads = 0;
  const { player, calls } = setUp((name, id) =>
    name === 'load' && ++loads === 2 ? { id, playing: true } : undefined,
  );
  await player.play('a');
  expect(calls).toEqual(['load a 0', 'load a 0']);
});

test('presses play when the right song sits still', async () => {
  const { player, calls } = setUp((name) => ({
    id: 'a',
    playing: name === 'resume',
  }));
  await player.play('a');
  expect(calls).toEqual(['load a 0', 'resume']);
});

test('never lets a different song pass for the one asked for', async () => {
  const { player, calls } = setUp(() => ({ id: 'wrong', playing: true }));
  await expect(player.play('a')).rejects.toThrow('a different song');
  expect(calls.at(-1)).toBe('pause');
});

test('says at once when YouTube refuses the song', async () => {
  const { player, time } = setUp((_, id) => ({
    id,
    playing: false,
    refused: true,
  }));
  await expect(player.play('a')).rejects.toThrow('will not play');
  expect(time()).toBeLessThanOrEqual(200);
});

test('opens the page again before it gives up', async () => {
  const { player, calls } = setUp(() => ({ id: '', playing: false }));
  await expect(player.play('a')).rejects.toThrow('did not start');
  expect(calls).toContain('reload');
  expect(calls.at(-1)).toBe('pause');
});

test('forgets a song as soon as another is wanted', async () => {
  const { player } = setUp((_, id) =>
    id === 'b' ? { id, playing: true } : undefined,
  );
  const first = expect(player.play('a')).rejects.toThrow(Superseded);
  await player.play('b');
  await first;
});

test('is not fooled by the end of the same song', async () => {
  let loads = 0;
  // The first copy plays on from 90 seconds until the song is loaded again.
  const { player, calls } = setUp((name) => {
    if (name === 'load') loads++;
    return { id: 'a', playing: true, from: loads === 0 ? 90 : 0 };
  });
  await player.skip('a');
  expect(calls).toEqual(['skip', 'resume', 'load a 0']);
});

test('opens a page that has stopped answering again', async () => {
  let time = 0;
  let hangs = true;
  const player = createPlayer({
    call: ((name: string) => {
      if (hangs) {
        time += 10_000;
        return Promise.reject(new Error('YouTube did not answer'));
      }
      const position = time / 1000 - 20;
      return Promise.resolve(
        name === 'read' ? { id: 'a', playing: true, position } : undefined,
      );
    }) as Call,
    ready: () => Promise.resolve(),
    reload: () => (hangs = false),
    now: () => time,
    sleep: (ms) => {
      time += ms;
      return Promise.resolve();
    },
  });
  await player.play('a');
  expect(time).toBeLessThan(25_000);
});
