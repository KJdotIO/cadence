import { expect, test } from '@playwright/test';

import {
  list,
  pass,
  schedule,
  settle,
  setUp,
  song,
  useClock,
} from '@/engine/test-kit';

import { createGate } from './gate';
import { type Call, createPlayer } from './player';

import type { Engine } from '@/engine/engine';

/**
 * The engine and the player together, with a pretend page of YouTube Music in
 * place of the real one. What counts is what somebody would hear.
 */

useClock();

const LENGTH = 20;

const listen = (songs = 'abc') => {
  /** Every start of a song, and where it started. */
  const heard: string[] = [];
  const page = {
    id: '',
    at: 0,
    playing: false,
    lined: null as string | null,
    /** Does not start the next song that it is given. */
    stuck: false,
  };
  const begin = (id: string, at: number) => {
    Object.assign(page, { id, at, lined: null, playing: !page.stuck });
    page.stuck = false;
    if (page.playing) heard.push(`${id} from ${at}`);
  };
  const call = (async (name: string, value: string, at: number) => {
    if (name === 'load') begin(value, at);
    else if (name === 'skip') begin(page.lined ?? 'suggestion', 0);
    else if (name === 'prepare') page.lined = value;
    else if (name === 'pause') page.playing = false;
    else if (name === 'resume') page.playing = true;
    else if (name === 'seek') page.at = Number(value);
    const { id, playing, at: position } = page;
    return { id, playing, position, duration: LENGTH, refused: false };
  }) as unknown as Call;

  const gate = createGate();
  const player = createPlayer({
    sleep: (ms) => new Promise<void>((done) => schedule(done, ms)),
    call,
    ready: gate.ready,
    reload: () => {},
  });
  const { engine } = setUp({
    player,
    catalogue: { playlist: async (id) => list(id, songs) },
  });
  engine.setSession('ready');

  /** Lets the page play, and tell about it, five times a second. */
  const wait = async (seconds: number) => {
    for (let i = 0; i < seconds * 5; i++) {
      pass(0.2);
      if (page.playing) {
        page.at += 0.2;
        if (page.at > LENGTH - 0.35) {
          if (page.lined) begin(page.lined, 0);
          else {
            page.playing = false;
            engine.ended();
          }
        }
      }
      const { id, playing, at: position } = page;
      if (id) engine.report({ id, playing, position, duration: LENGTH });
      await settle();
    }
  };
  const play = (key: string) => {
    void engine.playList('p', `key-${key}`, false);
    return wait(1);
  };
  return { engine, page, heard, gate, wait, play };
};
const current = (engine: Engine) => engine.snapshot().player.song?.id;

test('plays one song after the other, each of them once', async () => {
  const { engine, heard, gate, wait, play } = listen();
  gate.open();
  await play('a');
  await wait(LENGTH);
  expect(current(engine)).toBe('b');
  await wait(2 * LENGTH + 5);
  expect(heard).toEqual(['a from 0', 'b from 0', 'c from 0']);
  expect(engine.snapshot().player.status).toBe('paused');
});

test('plays what was asked for before YouTube was ready', async () => {
  const { engine, heard, gate, wait, play } = listen();
  await play('b');
  await wait(10);
  expect(engine.snapshot().player.status).toBe('loading');
  expect(heard).toEqual([]);
  gate.open();
  await wait(1);
  expect(heard).toEqual(['b from 0']);
  expect(engine.snapshot().player.status).toBe('playing');
});

test('pauses, seeks and plays on without starting the song again', async () => {
  const { engine, page, heard, gate, wait, play } = listen();
  gate.open();
  await play('a');
  await wait(4);
  engine.pause();
  const { position } = engine.snapshot().player;
  await wait(60);
  expect(engine.snapshot().player.position).toBe(position);
  engine.seek(12);
  await engine.resume();
  await wait(2);
  expect(page.at).toBeGreaterThan(13);
  expect(heard).toEqual(['a from 0']);
});

test('next goes to the song that is lined up, or to any other', async () => {
  const { engine, heard, gate, wait, play } = listen();
  gate.open();
  await play('a');
  await wait(3);
  void engine.next();
  // At once again, before the one after it is lined up.
  await wait(1);
  void engine.next();
  await wait(1);
  expect(heard).toEqual(['a from 0', 'b from 0', 'c from 0']);
  expect(current(engine)).toBe('c');
});

test('plays the song that was put next after another was lined up', async () => {
  const { engine, heard, gate, wait, play } = listen();
  gate.open();
  await play('a');
  await wait(5);
  engine.add([song('x')], false);
  await wait(LENGTH);
  expect(heard).toEqual(['a from 0', 'x from 0']);
  expect(current(engine)).toBe('x');
});

test('plays the same song twice when it is in the queue twice', async () => {
  const { engine, heard, gate, wait, play } = listen('ab');
  gate.open();
  await play('a');
  engine.add([song('a')], false);
  const { uid } = engine.snapshot().player;
  await wait(LENGTH);
  expect(current(engine)).toBe('a');
  expect(engine.snapshot().player.uid).not.toBe(uid);
  await wait(LENGTH);
  expect(heard).toEqual(['a from 0', 'a from 0', 'b from 0']);
});

test('starts the song again when YouTube did not', async () => {
  const { page, heard, gate, play, wait } = listen();
  gate.open();
  page.stuck = true;
  await play('a');
  expect(heard).toEqual([]);
  await wait(3);
  expect(page).toMatchObject({ id: 'a', playing: true });
});
