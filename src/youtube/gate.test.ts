import { expect, test } from '@playwright/test';

import { createGate } from './gate';

const outcome = (work: Promise<void>) =>
  work.then(
    () => 'went on',
    () => 'dropped',
  );

test('requests wait through a reload, and go on after it', async () => {
  const gate = createGate();
  gate.open();
  await gate.ready();
  gate.close();
  let done = false;
  const late = gate.ready().then(() => (done = true));
  await new Promise((next) => setImmediate(next));
  expect(done).toBe(false);
  gate.open();
  await late;
});

test('requests of one account are not sent for the next', async () => {
  const gate = createGate();
  const old = outcome(gate.ready());
  gate.drop();
  const fresh = outcome(gate.ready());
  gate.open();
  expect(await old).toBe('dropped');
  expect(await fresh).toBe('went on');
});
