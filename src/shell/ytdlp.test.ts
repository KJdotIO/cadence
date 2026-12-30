import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { expect, test } from '@playwright/test';

import { signedBy } from './openpgp';
import { cookiesFile, createYtdlp, isOlder } from './ytdlp';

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

const fixture = (name: string) =>
  fs.readFileSync(path.join(import.meta.dirname, 'fixtures', name));
const key = fs.readFileSync(
  path.join(import.meta.dirname, '../../assets/yt-dlp-key.asc'),
  'utf8',
);

test('knows the signature of yt-dlp from a changed file', () => {
  const sums = fixture('yt-dlp-sums.txt');
  const signature = fixture('yt-dlp-sums.sig');
  expect(signedBy(sums, signature, key)).toBe(true);
  const changed = Buffer.from(sums);
  changed[0] = changed[0] === 48 ? 49 : 48;
  expect(signedBy(changed, signature, key)).toBe(false);
  expect(signedBy(sums, Buffer.from('no signature'), key)).toBe(false);
});

test('refuses a program that does not match its checksum', async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'cadence-ytdlp-'));
  const zip = Buffer.from('not what was published');
  const ytdlp = createYtdlp({
    folder,
    node: process.execPath,
    key,
    fetch: async (url) => {
      if (url.includes('api.github.com')) {
        return Response.json({ tag_name: '2026.01.01' });
      }
      if (url.endsWith('.zip')) return new Response(zip);
      return new Response(
        new Uint8Array(
          fixture(url.endsWith('.sig') ? 'yt-dlp-sums.sig' : 'yt-dlp-sums.txt'),
        ),
      );
    },
  });
  await expect(ytdlp.ready()).rejects.toThrow('checksum');
  expect(fs.readdirSync(folder)).toEqual([]);
  fs.rmSync(folder, { recursive: true });
});

test('knows an older version of yt-dlp', () => {
  expect(isOlder('2026.02.01', '2026.12.12')).toBe(true);
  expect(isOlder('2026.12.12', '2026.12.12')).toBe(false);
  expect(isOlder('2026.12.12.1', '2026.12.12')).toBe(false);
});
