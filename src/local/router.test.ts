import { expect, test } from '@playwright/test';

import { withCopies } from './router';

import type { Player } from '@/engine/types';

test('plays a copy under the name that was asked for', async () => {
  const played: (string | null)[] = [];
  const inner = {
    play: async (id: string) => void played.push(id),
    skip: async (id: string) => void played.push(id),
    prepare: async (id: string | null) => void played.push(id),
  } as unknown as Player;
  const router = withCopies(inner, (id) =>
    id === 'kept0000000' ? 'local:1' : null,
  );

  await router.player.play('kept0000000');
  expect([router.active(), router.asked('local:1')]).toEqual([
    'local',
    'kept0000000',
  ]);
  await router.player.prepare('other000000');
  await router.player.skip('other000000');
  expect(router.active()).toBe('youtube');
  expect(router.asked('local:1')).toBe('local:1');
  expect(played).toEqual(['local:1', 'other000000', 'other000000']);
});
