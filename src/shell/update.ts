import type { Install, Store, Update } from '@/engine/types';

const RELEASES_URL = 'https://api.github.com/repos/KJdotIO/cadence/releases';
/** GitHub's newest full release. It never names a beta. */
const LATEST_URL = `${RELEASES_URL}/latest`;
/** The newest releases of every kind. */
const RECENT_URL = `${RELEASES_URL}?per_page=20`;
/** Wait a short while after launch so startup stays fast. */
const FIRST_CHECK = 10_000;
const HOUR = 60 * 60 * 1000;
const TIMEOUT = 10_000;
const DISMISSED_KEY = 'dismissed-update';

export type Release = {
  version: string;
  url: string;
  /** The disk image and its signature, when the release has both. */
  files?: { dmg: string; sig: string };
};

/** What can put a release in place of the running app. */
export type Installer = {
  blocked: () => string | null;
  prepare: (
    version: string,
    files: { dmg: string; sig: string },
    onProgress: (percent: number) => void,
    onVerify?: () => void,
  ) => Promise<string>;
};

/** The first disk image that has a signature beside it. */
const signed = (assets: unknown): Release['files'] => {
  if (!Array.isArray(assets)) return undefined;
  const urls = new Map<string, string>();
  for (const asset of assets) {
    const { name, browser_download_url: url } = (asset ?? {}) as {
      name?: unknown;
      browser_download_url?: unknown;
    };
    if (typeof name === 'string' && isReleaseUrl(url)) urls.set(name, url);
  }
  for (const [name, dmg] of urls) {
    const sig = urls.get(`${name}.sig`);
    if (name.endsWith('.dmg') && sig) return { dmg, sig };
  }
  return undefined;
};

type FetchLike = (
  input: string,
  init?: RequestInit,
) => Promise<{ ok: boolean; json: () => Promise<unknown> }>;

type Version = {
  major: number;
  minor: number;
  patch: number;
  pre: string[];
};

const VERSION =
  /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/i;

const parseVersion = (raw: string): Version | null => {
  const match = VERSION.exec(raw.trim());
  if (!match) return null;
  const major = Number(match[1]);
  const minor = Number(match[2]);
  const patch = Number(match[3]);
  if (
    !Number.isSafeInteger(major) ||
    !Number.isSafeInteger(minor) ||
    !Number.isSafeInteger(patch)
  ) {
    return null;
  }
  const pre = match[4] ? match[4].split('.') : [];
  if (pre.some((part) => part.length === 0)) return null;
  return { major, minor, patch, pre };
};

const comparePre = (a: string[], b: string[]): number => {
  if (a.length === 0 && b.length === 0) return 0;
  if (a.length === 0) return 1;
  if (b.length === 0) return -1;
  const most = Math.max(a.length, b.length);
  for (let i = 0; i < most; i += 1) {
    const left = a[i];
    const right = b[i];
    if (left === undefined) return -1;
    if (right === undefined) return 1;
    if (left === right) continue;
    const leftNum = /^\d+$/.test(left);
    const rightNum = /^\d+$/.test(right);
    if (leftNum && rightNum) return Number(left) - Number(right);
    if (leftNum) return -1;
    if (rightNum) return 1;
    return left < right ? -1 : 1;
  }
  return 0;
};

const isBeta = (version: string): boolean =>
  (parseVersion(version)?.pre.length ?? 0) > 0;

/** Betas follow each other within hours. Full releases are days apart. */
export const checkEvery = (current: string): number =>
  isBeta(current) ? HOUR : 24 * HOUR;

/** True only when `latest` is a valid version strictly higher than `current`. */
export const isNewerVersion = (latest: string, current: string): boolean => {
  const next = parseVersion(latest);
  const now = parseVersion(current);
  if (!next || !now) return false;
  if (next.major !== now.major) return next.major > now.major;
  if (next.minor !== now.minor) return next.minor > now.minor;
  if (next.patch !== now.patch) return next.patch > now.patch;
  return comparePre(next.pre, now.pre) > 0;
};

/** Only allows URLs under this repository on GitHub. */
export const isReleaseUrl = (value: unknown): value is string => {
  if (typeof value !== 'string') return false;
  try {
    const url = new URL(value);
    return (
      url.protocol === 'https:' &&
      url.hostname === 'github.com' &&
      url.port === '' &&
      url.username === '' &&
      url.password === '' &&
      url.pathname.startsWith('/KJdotIO/cadence/') &&
      !/%2e/i.test(url.pathname)
    );
  } catch {
    return false;
  }
};

/** Turns GitHub's reply into a newer release, or `null` for anything else. */
export const parseRelease = (
  body: unknown,
  current: string,
): Release | null => {
  if (!body || typeof body !== 'object') return null;
  const { tag_name, html_url, draft, prerelease, assets } = body as {
    assets?: unknown;
    tag_name?: unknown;
    html_url?: unknown;
    draft?: unknown;
    prerelease?: unknown;
  };
  // Cadence takes full releases, and Cadence Beta takes betas.
  if (draft === true || (prerelease === true) !== isBeta(current)) return null;
  if (typeof tag_name !== 'string' || !isReleaseUrl(html_url)) return null;
  if (!isNewerVersion(tag_name, current)) return null;
  const files = signed(assets);
  return {
    version: tag_name.trim().replace(/^v/i, ''),
    url: html_url,
    ...(files && { files }),
  };
};

/** The highest newer beta in a list of releases. */
const highest = (body: unknown, current: string): Release | null => {
  if (!Array.isArray(body)) return null;
  let best: Release | null = null;
  for (const item of body) {
    const since: string = best ? best.version : current;
    const newer: Release | null = parseRelease(item, since);
    if (newer) best = newer;
  }
  return best;
};

export type ReleaseCheck =
  | { status: 'update'; release: Release }
  | { status: 'current' }
  | { status: 'error' };

export type UpdateCheck =
  | { status: 'update'; update: Update }
  | { status: 'current' }
  | { status: 'error' };

/** Asks GitHub for the latest release, distinguishing up-to-date from errors. */
export const checkReleaseStatus = async (
  current: string,
  fetch: FetchLike,
  signal?: AbortSignal,
): Promise<ReleaseCheck> => {
  const timeout = AbortSignal.timeout(TIMEOUT);
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
  const beta = isBeta(current);
  try {
    const reply = await fetch(beta ? RECENT_URL : LATEST_URL, {
      signal: combined,
      headers: {
        'user-agent': 'Cadence',
        accept: 'application/vnd.github+json',
      },
      credentials: 'omit',
    });
    if (!reply.ok) return { status: 'error' };
    const body: unknown = await reply.json();
    if (beta ? !Array.isArray(body) : !body || typeof body !== 'object') {
      return { status: 'error' };
    }
    const release = beta ? highest(body, current) : parseRelease(body, current);
    return release ? { status: 'update', release } : { status: 'current' };
  } catch {
    return { status: 'error' };
  }
};

/** Asks GitHub for the latest release. Every error is silent. */
export const checkRelease = async (
  current: string,
  fetch: FetchLike,
  signal?: AbortSignal,
): Promise<Release | null> => {
  const result = await checkReleaseStatus(current, fetch, signal);
  return result.status === 'update' ? result.release : null;
};

type Options = {
  current: string;
  fetch: FetchLike;
  store: Pick<Store, 'read' | 'write'>;
  open: (url: string) => void;
  onUpdate: (update: Update | null) => void;
  installer?: Installer;
  firstDelay?: number;
  interval?: number;
};

/** Checks GitHub shortly after launch, then as often as `checkEvery` says. */
export const createUpdater = ({
  current,
  fetch,
  store,
  open,
  onUpdate,
  installer,
  firstDelay = FIRST_CHECK,
  interval = checkEvery(current),
}: Options) => {
  let enabled = false;
  let closed = false;
  let found: Update | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let active: AbortController | null = null;

  let files: Release['files'];
  /** The new app, once it is downloaded and checked. */
  let staged: string | null = null;

  const same = (a: Update | null, b: Update | null) =>
    JSON.stringify(a) === JSON.stringify(b);

  /** What can be done with a release before anything is downloaded. */
  const offer = (release: Release): Install => {
    if (!installer || !release.files) return { step: 'manual', why: null };
    const why = installer.blocked();
    return why ? { step: 'manual', why } : { step: 'available' };
  };

  const publish = (next: Update | null) => {
    if (same(found, next)) return;
    found = next;
    onUpdate(found);
  };

  const move = (version: string, install: Install) => {
    if (found?.version === version) publish({ ...found, install });
  };

  const stop = () => {
    clearTimeout(timer);
    timer = undefined;
    active?.abort();
    active = null;
  };

  const schedule = (delay: number) => {
    clearTimeout(timer);
    if (!enabled || closed) return;
    timer = setTimeout(() => void run(), delay);
  };

  const install = async () => {
    const step = found?.install.step;
    if (!found || !installer || !files) return;
    if (step !== 'available' && step !== 'failed') return;
    const { version } = found;
    move(version, { step: 'downloading', percent: 0 });
    try {
      const app = await installer.prepare(
        version,
        files,
        (percent) => move(version, { step: 'downloading', percent }),
        () => move(version, { step: 'verifying' }),
      );
      if (found?.version !== version) return;
      staged = app;
      move(version, { step: 'ready' });
    } catch (error) {
      console.error('Update failed:', (error as Error).message);
      move(version, { step: 'failed', problem: (error as Error).message });
    }
  };

  const apply = (release: Release, force: boolean) => {
    const dismissed = force
      ? false
      : store.read<string>(DISMISSED_KEY)?.value === release.version;
    // A later check leaves a download of the same release alone.
    const kept = found?.version === release.version ? found : null;
    if (!kept) {
      staged = null;
      files = release.files;
    }
    const next: Update = {
      version: release.version,
      url: release.url,
      dismissed,
      install: kept?.install ?? offer(release),
    };
    publish(next);
    if (
      !next.dismissed &&
      (next.install.step === 'available' ||
        (force && next.install.step === 'failed'))
    ) {
      void install();
    }
  };

  const run = async () => {
    if (!enabled || closed) return;
    active?.abort();
    const controller = new AbortController();
    active = controller;
    const result = await checkReleaseStatus(current, fetch, controller.signal);
    // A check that was stopped must not set the time of the next one.
    if (controller.signal.aborted) return;
    active = null;
    if (result.status === 'update') apply(result.release, false);
    schedule(interval);
  };

  return {
    current: (): Update | null => found,
    turn: (on: boolean) => {
      if (closed || on === enabled) return;
      enabled = on;
      if (!on) {
        stop();
        publish(null);
        return;
      }
      schedule(firstDelay);
    },
    /** Checks GitHub on demand, even if automatic checks are turned off. */
    check: async (): Promise<UpdateCheck> => {
      if (closed) return { status: 'error' };
      const step = found?.install.step;
      if (
        found &&
        (step === 'downloading' || step === 'verifying' || step === 'ready')
      ) {
        if (found.dismissed) publish({ ...found, dismissed: false });
        return { status: 'update', update: found };
      }
      active?.abort();
      const controller = new AbortController();
      active = controller;
      const result = await checkReleaseStatus(
        current,
        fetch,
        controller.signal,
      );
      if (controller.signal.aborted) {
        return found
          ? { status: 'update', update: found }
          : { status: 'error' };
      }
      active = null;
      if (enabled) schedule(interval);
      if (result.status === 'update') {
        apply(result.release, true);
        return { status: 'update', update: found! };
      }
      return result;
    },
    dismiss: () => {
      if (!found || found.dismissed) return;
      store.write(DISMISSED_KEY, found.version);
      publish({ ...found, dismissed: true });
    },
    open: () => {
      if (found && isReleaseUrl(found.url)) open(found.url);
    },
    install,
    /** The app to put in place when Cadence quits to update. */
    staged: (): string | null =>
      found?.install.step === 'ready' ? staged : null,
    close: () => {
      closed = true;
      stop();
    },
  };
};
