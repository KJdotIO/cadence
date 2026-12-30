/**
 * Downloads one song with yt-dlp. Cadence fetches the official program from its
 * releases and checks its makers' signature and checksum. The program
 * runs YouTube's own scripts with the Node that is inside Electron, and macOS
 * tidies the file, so nothing else has to be installed.
 */
import { execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';

import { signedBy } from './openpgp';

import type { Address } from '@/youtube/stream';

const RELEASES = 'https://api.github.com/repos/yt-dlp/yt-dlp/releases/latest';
const FILES = 'https://github.com/yt-dlp/yt-dlp/releases/download';
const ZIP = 'yt-dlp_macos.zip';
const CHECK_EVERY = 24 * 60 * 60 * 1000;
const run = promisify(execFile);

type Current = { version: string; checked: number };
type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

const get = async (fetch: Fetch, url: string, timeout: number) => {
  const answer = await fetch(url, {
    headers: { 'user-agent': 'Cadence' },
    signal: AbortSignal.timeout(timeout),
  });
  if (!answer.ok) throw new Error(`${url} answered ${answer.status}`);
  return answer;
};

/** The line of a SHA2-256SUMS file for one name. */
export const checksumOf = (sums: string, name: string): string | null =>
  sums
    .split('\n')
    .map((line) => line.trim().split(/\s+/))
    .find(([, file]) => file === name)?.[0] ?? null;

/** Cookies in the format that yt-dlp reads. */
export const cookiesFile = (
  cookies: {
    domain?: string;
    path?: string;
    secure?: boolean;
    httpOnly?: boolean;
    expirationDate?: number;
    name: string;
    value: string;
  }[],
): string =>
  [
    '# Netscape HTTP Cookie File',
    ...cookies
      // Only what YouTube itself set is handed over.
      .filter(({ domain }) => /(^|\.)youtube\.com$/.test(domain ?? ''))
      .map((cookie) =>
        [
          (cookie.httpOnly ? '#HttpOnly_' : '') + cookie.domain,
          cookie.domain!.startsWith('.') ? 'TRUE' : 'FALSE',
          cookie.path ?? '/',
          cookie.secure ? 'TRUE' : 'FALSE',
          Math.floor(cookie.expirationDate ?? 0),
          cookie.name,
          cookie.value,
        ].join('\t'),
      ),
    '',
  ].join('\n');

/** Whether one version of yt-dlp, a date, came out before another. */
export const isOlder = (version: string, than: string): boolean =>
  version.localeCompare(than, 'en', { numeric: true }) < 0;

export const createYtdlp = (options: {
  /** Where the program and its cache live. */
  folder: string;
  /** Electron's own binary, which also runs scripts as Node does. */
  node: string;
  /** yt-dlp's public signing key, as it publishes it. */
  key: string;
  fetch?: Fetch;
  now?: () => number;
}) => {
  const {
    folder,
    node,
    key,
    fetch = globalThis.fetch,
    now = Date.now,
  } = options;
  const note = join(folder, 'current.json');
  const programOf = (version: string) => join(folder, version, 'yt-dlp_macos');

  const current = async (): Promise<Current | null> => {
    const saved = await readFile(note, 'utf8')
      .then((text) => JSON.parse(text) as Current)
      .catch(() => null);
    return saved && existsSync(programOf(saved.version)) ? saved : null;
  };

  const fetchVersion = async (version: string) => {
    const file = async (name: string, timeout: number) => {
      const answer = await get(fetch, `${FILES}/${version}/${name}`, timeout);
      return Buffer.from(await answer.arrayBuffer());
    };
    const [zip, sums, signature] = await Promise.all([
      file(ZIP, 5 * 60_000),
      file('SHA2-256SUMS', 30_000),
      file('SHA2-256SUMS.sig', 30_000),
    ]);
    // The checksums are trusted only with yt-dlp's own signature on them.
    if (!signedBy(sums, signature, key)) {
      throw new Error('The checksums of yt-dlp are not signed by its makers.');
    }
    const wanted = checksumOf(sums.toString(), ZIP);
    if (createHash('sha256').update(zip).digest('hex') !== wanted) {
      throw new Error('The download of yt-dlp did not match its checksum.');
    }
    const staged = join(folder, 'new');
    await rm(staged, { recursive: true, force: true });
    await mkdir(staged, { recursive: true });
    await writeFile(join(staged, ZIP), zip);
    await run('/usr/bin/ditto', ['-x', '-k', join(staged, ZIP), staged]);
    await rm(join(staged, ZIP));
    // Old checksums are signed too. The program must be the version asked for.
    const { stdout } = await run(join(staged, 'yt-dlp_macos'), ['--version']);
    if (stdout.trim() !== version) {
      throw new Error('That is not the version of yt-dlp that was asked for.');
    }
    await rm(join(folder, version), { recursive: true, force: true });
    await rename(staged, join(folder, version));
  };

  /** The program, fetched or replaced first if a newer one is out. */
  const ready = async (): Promise<string> => {
    const have = await current();
    if (have && now() - have.checked < CHECK_EVERY) {
      return programOf(have.version);
    }
    try {
      const { tag_name: version } = (await (
        await get(fetch, RELEASES, 30_000)
      ).json()) as { tag_name?: string };
      // A tag becomes part of a path and an address.
      if (!version || !/^\d{4}\.\d\d\.\d\d(\.\d+)?$/.test(version)) {
        throw new Error('GitHub did not name a version of yt-dlp.');
      }
      // Never back to an older one.
      if (have && isOlder(version, have.version)) {
        throw new Error('GitHub named an older yt-dlp than the one here.');
      }
      if (have?.version !== version) await fetchVersion(version);
      await writeFile(note, JSON.stringify({ version, checked: now() }));
      if (have && have.version !== version) {
        await rm(join(folder, have.version), { recursive: true, force: true });
      }
      return programOf(version);
    } catch (error) {
      // An older one is better than none.
      if (have) return programOf(have.version);
      throw error;
    }
  };

  /** Leaves `<id>.m4a` in `into` and answers with its path. */
  const song = async (
    id: string,
    into: string,
    asked: {
      /** A cookies file's text, when the account is used. */
      cookies?: () => Promise<string>;
      signal?: AbortSignal;
      progress?: (percent: number) => void;
    } = {},
  ): Promise<string> => {
    const program = await ready();
    // Written at the last moment, and gone as soon as the program is done.
    const jar = asked.cookies && join(into, 'cookies.txt');
    if (jar) await writeFile(jar, await asked.cookies!(), { mode: 0o600 });
    const args = [
      // Nothing of the computer's own settings, plugins or tools.
      '--ignore-config',
      '--no-plugin-dirs',
      '--ffmpeg-location',
      join(folder, 'no-ffmpeg'),
      '--cache-dir',
      join(folder, 'cache'),
      '--no-js-runtimes',
      '--js-runtimes',
      `node:${node}`,
      '--no-playlist',
      '--no-mtime',
      '--quiet',
      '--progress',
      '--newline',
      '--progress-template',
      'download:%(progress._percent_str)s',
      '-f',
      'bestaudio[ext=m4a][audio_channels<=2]/bestaudio[ext=m4a]',
      '-o',
      join(into, '%(id)s.source.%(ext)s'),
      ...(jar ? ['--cookies', jar] : []),
      `https://music.youtube.com/watch?v=${id}`,
    ];
    await new Promise<void>((done, fail) => {
      const child = spawn(program, args, {
        env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
        signal: asked.signal,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      let errors = '';
      child.stdout.on('data', (chunk: Buffer) => {
        const last = chunk
          .toString()
          .match(/[\d.]+(?=%)/g)
          ?.at(-1);
        if (last) asked.progress?.(Number(last));
      });
      child.stderr.on('data', (chunk: Buffer) => {
        errors = (errors + chunk.toString()).slice(-4000);
      });
      child.on('error', fail);
      child.on('close', (code) => {
        if (code === 0) done();
        else fail(new Error(errors.trim() || `yt-dlp stopped with ${code}`));
      });
    }).finally(() => jar && rm(jar, { force: true }));
    // YouTube serves the file in pieces, which some players can't read.
    const file = join(into, `${id}.m4a`);
    await run('/usr/bin/avconvert', [
      '-s',
      join(into, `${id}.source.m4a`),
      '-o',
      file,
      '-p',
      'PresetPassthrough',
      '--replace',
    ]);
    await rm(join(into, `${id}.source.m4a`));
    return file;
  };

  /** Where the sound of a video is, for what the usual way refuses. */
  const address = async (id: string): Promise<Address> => {
    const program = await ready();
    const { stdout } = await run(
      program,
      [
        '--ignore-config',
        '--no-plugin-dirs',
        '--cache-dir',
        join(folder, 'cache'),
        '--no-js-runtimes',
        '--js-runtimes',
        `node:${node}`,
        '--no-playlist',
        '-J',
        '-f',
        'bestaudio[ext=m4a][protocol=https][audio_channels<=2]',
        `https://music.youtube.com/watch?v=${id}`,
      ],
      {
        env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
        maxBuffer: 20_000_000,
        timeout: 60_000,
      },
    );
    const found = JSON.parse(stdout) as {
      url: string;
      ext: string;
      filesize?: number;
      http_headers?: Record<string, string>;
    };
    if (!found.filesize) throw new Error('YouTube will not play this song');
    return {
      url: found.url,
      type: found.ext === 'webm' ? 'audio/webm' : 'audio/mp4',
      size: found.filesize,
      loudness: 0,
      expires: now() + 3_600_000,
      agent: found.http_headers?.['User-Agent'],
    };
  };

  return { ready, song, address };
};

export type Ytdlp = ReturnType<typeof createYtdlp>;
