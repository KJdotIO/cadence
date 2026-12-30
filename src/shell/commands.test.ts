import { expect, test } from '@playwright/test';

import { isCommand } from './commands';

const song = { id: 'v', title: 'Song', artists: ['A'], duration: 0 };

test('takes only songs and cards that the engine can use', () => {
  expect(isCommand('playSong', [song])).toBe(true);
  expect(isCommand('playSong', [{ ...song, artists: [1, null] }])).toBe(false);
  expect(isCommand('playSong', [{ ...song, duration: 'long' }])).toBe(false);
  const card = { id: 'a', title: 'Album', kind: 'album' };
  expect(isCommand('save', [card, true])).toBe(true);
  expect(isCommand('save', [{ ...card, kind: 'toString' }, true])).toBe(false);
  expect(isCommand('openUpdate', [])).toBe(true);
  expect(isCommand('openUpdate', ['https://evil.example'])).toBe(false);
  expect(isCommand('dismissUpdate', [])).toBe(true);
  expect(isCommand('switchAccount', ['default'])).toBe(true);
  expect(isCommand('switchAccount', ['../bad'])).toBe(false);
  expect(isCommand('addAccount', [])).toBe(true);
  expect(isCommand('removeAccount', ['a1b2c3d4'])).toBe(true);
  expect(isCommand('removeAccount', [''])).toBe(false);
});
