import { expect, test } from '@playwright/test';

import { readSettings } from './settings';

/** Every release must leave these off until somebody turns them on. */
test('leaves the risky choices off for somebody new', () => {
  expect(readSettings(undefined).blockAds).toBe(false);
  expect(readSettings(undefined).downloadCookies).toBe(false);
  expect(readSettings({ downloadCookies: 'yes' }).downloadCookies).toBe(false);
});
