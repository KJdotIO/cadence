import { expect, test } from '@playwright/test';

import {
  checkEvery,
  checkRelease,
  checkReleaseStatus,
  createUpdater,
  isNewerVersion,
  isReleaseUrl,
  parseRelease,
} from './update';

import type { Update } from '@/engine/types';

const RELEASE_URL = 'https://github.com/KJdotIO/cadence/releases/tag/v1.0.1';

const memoryStore = (initial: Record<string, unknown> = {}) => {
  const data = new Map<string, { value: unknown; at: number }>(
    Object.entries(initial).map(([key, value]) => [key, { value, at: 0 }]),
  );
  return {
    read: <T>(key: string) =>
      (data.get(key) as { value: T; at: number } | undefined) ?? null,
    write: (key: string, value: unknown) => {
      data.set(key, { value, at: Date.now() });
    },
  };
};

test('compares release versions strictly', () => {
  expect(isNewerVersion('v1.0.1', '1.0.0')).toBe(true);
  expect(isNewerVersion('1.1.0', '1.0.9')).toBe(true);
  expect(isNewerVersion('v2.0.0', '1.9.9')).toBe(true);
  expect(isNewerVersion('v1.0.10', '1.0.2')).toBe(true);
  expect(isNewerVersion('V1.0.1', '1.0.0')).toBe(true);
  expect(isNewerVersion('v1.0.0', '1.0.0-beta.1')).toBe(true);
  expect(isNewerVersion('v1.0.0-beta.2', '1.0.0-beta.1')).toBe(true);

  expect(isNewerVersion('v1.0.0', '1.0.0')).toBe(false);
  expect(isNewerVersion('v0.9.9', '1.0.0')).toBe(false);
  expect(isNewerVersion('v1.0.0-beta.1', '1.0.0')).toBe(false);
  expect(isNewerVersion('not-a-version', '1.0.0')).toBe(false);
  expect(isNewerVersion('v1.0.1', '')).toBe(false);
  expect(isNewerVersion('v1.0', '1.0.0')).toBe(false);
});

test('allows only URLs under the Cadence GitHub repository', () => {
  expect(isReleaseUrl(RELEASE_URL)).toBe(true);
  expect(isReleaseUrl('https://github.com/KJdotIO/cadence/releases')).toBe(
    true,
  );

  expect(isReleaseUrl('http://github.com/KJdotIO/cadence/releases')).toBe(
    false,
  );
  expect(isReleaseUrl('https://github.com/KJdotIO/cadence')).toBe(false);
  expect(
    isReleaseUrl(
      'https://github.com/KJdotIO/cadence-other/releases/tag/v2.0.0',
    ),
  ).toBe(false);
  expect(isReleaseUrl('https://github.com/KJdotIO/cadence/../other/repo')).toBe(
    false,
  );
  expect(
    isReleaseUrl('https://github.com/KJdotIO/cadence/%2e%2e/other/repo'),
  ).toBe(false);
  expect(
    isReleaseUrl('https://evil.example/KJdotIO/cadence/releases/tag/v1.0.1'),
  ).toBe(false);
  expect(
    isReleaseUrl('https://user@github.com/KJdotIO/cadence/releases/tag/v1.0.1'),
  ).toBe(false);
  expect(isReleaseUrl('javascript:alert(1)')).toBe(false);
  expect(isReleaseUrl(null)).toBe(false);
});

test('parses GitHub release replies and ignores anything invalid or older', () => {
  expect(
    parseRelease({ tag_name: 'v1.0.1', html_url: RELEASE_URL }, '1.0.0'),
  ).toEqual({ version: '1.0.1', url: RELEASE_URL });

  expect(
    parseRelease({ tag_name: 'v1.0.0', html_url: RELEASE_URL }, '1.0.0'),
  ).toBeNull();
  expect(
    parseRelease(
      { tag_name: 'v1.0.1', html_url: RELEASE_URL, draft: true },
      '1.0.0',
    ),
  ).toBeNull();
  expect(
    parseRelease(
      { tag_name: 'v1.0.1', html_url: RELEASE_URL, prerelease: true },
      '1.0.0',
    ),
  ).toBeNull();
  expect(
    parseRelease(
      { tag_name: 'v1.0.1', html_url: 'https://evil.example/cadence' },
      '1.0.0',
    ),
  ).toBeNull();
  expect(parseRelease(null, '1.0.0')).toBeNull();
  expect(parseRelease('bad', '1.0.0')).toBeNull();
  expect(parseRelease({ tag_name: 123, html_url: RELEASE_URL }, '1.0.0')).toBe(
    null,
  );
});

test('sends no cookies or identifiers and silences 404, rate limits, offline and bad JSON', async () => {
  let seen: { input: string; init?: RequestInit } | null = null;
  const found = await checkRelease('1.0.0', async (input, init) => {
    seen = { input, init };
    return {
      ok: true,
      json: async () => ({ tag_name: 'v1.1.0', html_url: RELEASE_URL }),
    };
  });
  expect(found).toEqual({ version: '1.1.0', url: RELEASE_URL });
  expect(seen!.input).toBe(
    'https://api.github.com/repos/KJdotIO/cadence/releases/latest',
  );
  expect(seen!.init?.credentials).toBe('omit');
  expect(seen!.init?.headers).toEqual({
    'user-agent': 'Cadence',
    accept: 'application/vnd.github+json',
  });

  // 404 (no releases yet) or 403/429 (rate limited)
  expect(
    await checkRelease('1.0.0', async () => ({
      ok: false,
      json: async () => ({ message: 'Not Found' }),
    })),
  ).toBeNull();

  // Offline / network error
  expect(
    await checkRelease('1.0.0', async () => {
      throw new Error('ERR_INTERNET_DISCONNECTED');
    }),
  ).toBeNull();

  // Malformed JSON
  expect(
    await checkRelease('1.0.0', async () => ({
      ok: true,
      json: async () => {
        throw new SyntaxError('Unexpected token');
      },
    })),
  ).toBeNull();
});

test('remembers dismissed versions, opens the release URL, and stops when turned off', async () => {
  const store = memoryStore();
  const opened: string[] = [];
  const updates: (Update | null)[] = [];
  let tag = 'v1.0.1';
  let url = RELEASE_URL;

  const updater = createUpdater({
    current: '1.0.0',
    store,
    open: (target) => opened.push(target),
    onUpdate: (update) => updates.push(update),
    fetch: async () => ({
      ok: true,
      json: async () => ({ tag_name: tag, html_url: url }),
    }),
    firstDelay: 5,
    interval: 60_000,
  });

  updater.turn(true);
  await expect
    .poll(() => updater.current())
    .toMatchObject({ version: '1.0.1', url: RELEASE_URL, dismissed: false });

  updater.open();
  expect(opened).toEqual([RELEASE_URL]);

  updater.dismiss();
  expect(updater.current()).toMatchObject({
    version: '1.0.1',
    url: RELEASE_URL,
    dismissed: true,
  });
  expect(store.read<string>('dismissed-update')?.value).toBe('1.0.1');

  // Turning the check off clears the notice.
  updater.turn(false);
  expect(updater.current()).toBeNull();
  expect(updates.at(-1)).toBeNull();

  // Turning it back on keeps the same version dismissed.
  updater.turn(true);
  await expect
    .poll(() => updater.current())
    .toMatchObject({ version: '1.0.1', url: RELEASE_URL, dismissed: true });

  // A still newer version shows again.
  tag = 'v1.0.2';
  url = 'https://github.com/KJdotIO/cadence/releases/tag/v1.0.2';
  updater.turn(false);
  updater.turn(true);
  await expect
    .poll(() => updater.current())
    .toMatchObject({ version: '1.0.2', url, dismissed: false });

  updater.close();
});

const release = (tag: string, extra: Record<string, unknown> = {}) => ({
  tag_name: tag,
  html_url: `https://github.com/KJdotIO/cadence/releases/tag/${tag}`,
  ...extra,
});

test('a beta is offered the highest newer beta and nothing else', async () => {
  let asked = '';
  const found = await checkRelease('1.1.0-beta.1', async (input) => {
    asked = input;
    return {
      ok: true,
      json: async () => [
        release('v1.2.0'),
        release('v1.3.0-beta.1', { prerelease: true, draft: true }),
        release('v1.1.0-beta.3', { prerelease: true }),
        release('v1.1.0-beta.2', { prerelease: true }),
      ],
    };
  });
  expect(found?.version).toBe('1.1.0-beta.3');
  expect(asked).toBe(
    'https://api.github.com/repos/KJdotIO/cadence/releases?per_page=20',
  );
});

test('a beta asks every hour and a full release once a day', () => {
  expect(checkEvery('1.1.1-beta.1')).toBe(60 * 60 * 1000);
  expect(checkEvery('1.1.1')).toBe(24 * 60 * 60 * 1000);
});

test('downloads and verifies silently in the background, and retries on demand', async () => {
  const base = 'https://github.com/KJdotIO/cadence/releases/download/v9.0.0';
  const asset = (name: string) => ({
    name,
    browser_download_url: `${base}/${name}`,
  });
  const body = {
    tag_name: 'v9.0.0',
    html_url: 'https://github.com/KJdotIO/cadence/releases/tag/v9.0.0',
    assets: [asset('Cadence.dmg'), asset('Cadence.dmg.sig')],
  };
  expect(parseRelease(body, '1.0.0')?.files).toEqual({
    dmg: `${base}/Cadence.dmg`,
    sig: `${base}/Cadence.dmg.sig`,
  });
  const unsigned = { ...body, assets: [asset('Cadence.dmg')] };
  expect(parseRelease(unsigned, '1.0.0')?.files).toBeUndefined();

  let attempts = 0;
  const steps: string[] = [];
  const updater = createUpdater({
    current: '1.0.0',
    fetch: async () => ({ ok: true, json: async () => body }),
    store: { read: () => null, write: () => undefined },
    open: () => undefined,
    onUpdate: (next) => {
      if (next) steps.push(next.install.step);
    },
    installer: {
      blocked: () => null,
      prepare: async (_version, _files, onProgress, onVerify) => {
        onProgress(50);
        onProgress(100);
        onVerify?.();
        if (++attempts === 1) throw new Error('The download failed.');
        return '/staged/Cadence.app';
      },
    },
    firstDelay: 0,
  });
  updater.turn(true);
  // Automatic check triggers silent download & verification immediately.
  await expect
    .poll(() => updater.current()?.install)
    .toEqual({
      step: 'failed',
      problem: 'The download failed.',
    });
  expect(steps).toContain('downloading');
  expect(steps).toContain('verifying');
  expect(updater.staged()).toBeNull();

  await updater.install();
  expect(updater.current()?.install.step).toBe('ready');
  expect(updater.staged()).toBe('/staged/Cadence.app');
  updater.close();
});

test('does not auto-download a dismissed release and supports on-demand check', async () => {
  const base = 'https://github.com/KJdotIO/cadence/releases/download/v9.0.0';
  const asset = (name: string) => ({
    name,
    browser_download_url: `${base}/${name}`,
  });
  let currentBody: unknown = {
    tag_name: 'v9.0.0',
    html_url: 'https://github.com/KJdotIO/cadence/releases/tag/v9.0.0',
    assets: [asset('Cadence.dmg'), asset('Cadence.dmg.sig')],
  };
  let prepared = 0;
  const updater = createUpdater({
    current: '1.0.0',
    fetch: async () => ({ ok: true, json: async () => currentBody }),
    store: memoryStore({ 'dismissed-update': '9.0.0' }),
    open: () => undefined,
    onUpdate: () => undefined,
    installer: {
      blocked: () => null,
      prepare: async (_version, _files, _onProgress, onVerify) => {
        prepared += 1;
        onVerify?.();
        return '/staged/Cadence.app';
      },
    },
    firstDelay: 0,
  });

  updater.turn(true);
  await expect.poll(() => updater.current()?.version).toBe('9.0.0');
  expect(updater.current()?.dismissed).toBe(true);
  expect(updater.current()?.install.step).toBe('available');
  expect(prepared).toBe(0);

  // On-demand check distinguishes current, error, and update found.
  currentBody = {
    tag_name: 'v1.0.0',
    html_url: 'https://github.com/KJdotIO/cadence/releases/tag/v1.0.0',
  };
  expect(await updater.check()).toEqual({ status: 'current' });

  // HTTP / network failure reports error instead of current.
  expect(
    await checkReleaseStatus('1.0.0', async () => ({
      ok: false,
      json: async () => ({ message: 'Server Error' }),
    })),
  ).toEqual({ status: 'error' });
  expect(
    await checkReleaseStatus('1.0.0', async () => {
      throw new Error('ERR_INTERNET_DISCONNECTED');
    }),
  ).toEqual({ status: 'error' });

  let failFetch = true;
  const offlineUpdater = createUpdater({
    current: '1.0.0',
    fetch: async () => {
      if (failFetch) throw new Error('ERR_INTERNET_DISCONNECTED');
      return {
        ok: true,
        json: async () => ({
          tag_name: 'v9.0.0',
          html_url: 'https://github.com/KJdotIO/cadence/releases/tag/v9.0.0',
        }),
      };
    },
    store: memoryStore(),
    open: () => undefined,
    onUpdate: () => undefined,
    firstDelay: 60_000,
  });
  expect(await offlineUpdater.check()).toEqual({ status: 'error' });
  failFetch = false;
  const found = await offlineUpdater.check();
  expect(found).toMatchObject({
    status: 'update',
    update: { version: '9.0.0' },
  });

  offlineUpdater.close();
  updater.close();
});
