import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { mock } from 'node:test';

import { expect, test } from '@playwright/test';

import { openStore } from './store';

let folder: string;
let file: string;
test.beforeEach(() => {
  folder = fs.mkdtempSync(path.join(os.tmpdir(), 'cadence-store-'));
  file = path.join(folder, 'saved.db');
});
test.afterEach(() => fs.rmSync(folder, { recursive: true, force: true }));

test('lets go of the oldest pages, and keeps what is yours', () => {
  mock.timers.enable({ apis: ['Date'] });
  const first = openStore(file);
  for (const key of ['settings', 'playlist:a', 'detail:b', 'lyrics3:c']) {
    first.write(key, 'x'.repeat(1000));
    mock.timers.tick(1000);
  }
  first.close();
  mock.timers.reset();

  const second = openStore(file, 2500);
  const kept = ['settings', 'playlist:a', 'detail:b', 'lyrics3:c'].filter(
    (key) => second.read(key),
  );
  expect(kept).toEqual(['settings', 'detail:b', 'lyrics3:c']);
  second.close();
});

test('puts a damaged file aside and starts a new one', () => {
  fs.writeFileSync(file, 'not a database at all');
  const store = openStore(file);
  store.write('volume', 50);
  store.close();
  expect(fs.readFileSync(`${file}.damaged`, 'utf8')).toMatch(/^not a/);
  const again = openStore(file);
  expect(again.read('volume')?.value).toBe(50);
  again.close();
});

test('works from memory where nothing can be saved', () => {
  const store = openStore(path.join(folder, 'missing', 'saved.db'));
  store.write('volume', 50);
  expect(store.read('volume')?.value).toBe(50);
  store.close();
});

test('goes on when saved data is damaged or busy', () => {
  const store = openStore(file);
  const other = new DatabaseSync(file);
  other.exec("INSERT INTO saved VALUES ('playing', '{half', 0)");
  expect(store.read('playing')).toBeNull();
  other.exec('BEGIN EXCLUSIVE');
  store.write('volume', 50);
  other.exec('ROLLBACK');
  other.close();
  // What could not be saved is lost, and the next one is saved again.
  expect(store.read('volume')).toBeNull();
  store.write('volume', 60);
  expect(store.read('volume')?.value).toBe(60);
  store.close();
});
