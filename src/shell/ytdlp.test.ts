import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { expect, test } from '@playwright/test';

import { checksumOf, cookiesFile, createYtdlp } from './ytdlp';

test('hands over the cookies of YouTube and no others', () => {
  const file = cookiesFile([
    {
      domain: '.youtube.com',
      name: 'SID',
      value: 'one',
      path: '/',
      secure: true,
      httpOnly: true,
      expirationDate: 1_900_000_000.5,
    },
    { domain: 'music.youtube.com', name: 'PREF', value: 'two' },
    { domain: '.google.com', name: 'OTHER', value: 'no' },
    { domain: '.notyoutube.com', name: 'BAD', value: 'no' },
  ]);
  expect(file).toBe(
    '# Netscape HTTP Cookie File\n' +
      '#HttpOnly_.youtube.com\tTRUE\t/\tTRUE\t1900000000\tSID\tone\n' +
      'music.youtube.com\tFALSE\t/\tFALSE\t0\tPREF\ttwo\n',
  );
});

test('refuses a program that does not match its checksum', async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'cadence-ytdlp-'));
  const zip = Buffer.from('not what was published');
  const sums = `${createHash('sha256').update('other').digest('hex')}  yt-dlp_macos.zip\n`;
  expect(checksumOf(sums, 'yt-dlp_macos.zip')).toHaveLength(64);
  const ytdlp = createYtdlp({
    folder,
    node: process.execPath,
    fetch: async (url) =>
      url.includes('api.github.com')
        ? Response.json({ tag_name: '2026.01.01' })
        : new Response(url.endsWith('.zip') ? zip : sums),
  });
  await expect(ytdlp.ready()).rejects.toThrow('checksum');
  expect(fs.readdirSync(folder)).toEqual([]);
  fs.rmSync(folder, { recursive: true });
});
