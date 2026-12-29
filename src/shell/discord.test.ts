import fs from 'node:fs';
import { createServer, type Server, type Socket } from 'node:net';
import os from 'node:os';
import path from 'node:path';

import { expect, test } from '@playwright/test';

import { createDiscord, createReader, frame } from './discord';

import type { Activity } from '@/engine/activity';

/** A pretend Discord, on a socket of its own. */
type Heard = { kind: number; body: Record<string, unknown> };
let folder: string;
let server: Server;
let heard: Heard[];
let sockets: Socket[];
test.beforeEach(async () => {
  folder = fs.mkdtempSync(path.join(os.tmpdir(), 'cad-'));
  heard = [];
  sockets = [];
  server = createServer((socket) => {
    sockets.push(socket);
    socket.on('error', () => undefined);
    socket.on(
      'data',
      createReader((kind, body) => {
        heard.push({ kind, body });
        if (kind === 0) socket.write(frame(1, { evt: 'READY' }));
      }),
    );
  });
  // Not the first number: another app may have had that.
  await new Promise<void>((done) =>
    server.listen(path.join(folder, 'discord-ipc-2'), done),
  );
});
test.afterEach(() => {
  for (const socket of sockets) socket.destroy();
  server.close();
  fs.rmSync(folder, { recursive: true, force: true });
});

const song = (details: string, start = 1000): Activity => ({
  type: 2,
  status_display_type: 2,
  details,
  details_url: 'https://music.youtube.com/watch?v=a',
  timestamps: { start, end: start + 1000 },
});
const shown = () =>
  heard
    .filter(({ body }) => body.cmd === 'SET_ACTIVITY')
    .map(({ body }) => (body.args as { activity: Activity }).activity);

test('says who it is, then what plays', async () => {
  const discord = createDiscord(folder, '42');
  discord.show(song('One'));
  await expect.poll(shown).toMatchObject([{ details: 'One' }]);
  expect(heard[0]).toEqual({ kind: 0, body: { v: 1, client_id: '42' } });
  discord.close();
});

test('waits between changes, and then shows the last one', async () => {
  const discord = createDiscord(folder);
  discord.show(song('One'));
  await expect.poll(shown).toHaveLength(1);
  // A clock that moves a little is no change.
  discord.show(song('One', 1200));
  discord.show(song('Two'));
  discord.show(song('Three'));
  await expect
    .poll(shown, { timeout: 6000 })
    .toMatchObject([{ details: 'One' }, { details: 'Three' }]);
  discord.close();
});

test('reads messages that arrive in pieces', () => {
  const read: Heard[] = [];
  const reader = createReader((kind, body) => read.push({ kind, body }));
  const all = Buffer.concat([frame(1, { a: 'ö' }), frame(3, { b: 2 })]);
  for (const byte of all) reader(Buffer.from([byte]));
  expect(read).toEqual([
    { kind: 1, body: { a: 'ö' } },
    { kind: 3, body: { b: 2 } },
  ]);
});
