import type { Store, Update } from '@/engine/types';

const RELEASES_URL = 'https://api.github.com/repos/KJdotIO/cadence/releases';
/** GitHub's newest full release. It never names a beta. */
const LATEST_URL = `${RELEASES_URL}/latest`;
/** The newest releases of every kind. */
const RECENT_URL = `${RELEASES_URL}?per_page=20`;
/** Wait a short while after launch so startup stays fast. */
const FIRST_CHECK = 10_000;
const CHECK_EVERY = 24 * 60 * 60 * 1000;
const TIMEOUT = 10_000;
const DISMISSED_KEY = 'dismissed-update';

export type Release = {
  version: string;
  url: string;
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
  betas = false,
): Release | null => {
  if (!body || typeof body !== 'object') return null;
  const { tag_name, html_url, draft, prerelease } = body as {
    tag_name?: unknown;
    html_url?: unknown;
    draft?: unknown;
    prerelease?: unknown;
  };
  if (draft === true || (prerelease === true && !betas)) return null;
  if (typeof tag_name !== 'string' || !isReleaseUrl(html_url)) return null;
  if (!isNewerVersion(tag_name, current)) return null;
  return { version: tag_name.trim().replace(/^v/i, ''), url: html_url };
};

/** The highest newer version in a list of releases, betas included. */
const highest = (body: unknown, current: string): Release | null => {
  if (!Array.isArray(body)) return null;
  let best: Release | null = null;
  for (const item of body) {
    const since: string = best ? best.version : current;
    const newer: Release | null = parseRelease(item, since, true);
    if (newer) best = newer;
  }
  return best;
};

/** Asks GitHub for the latest release. Every error is silent. */
export const checkRelease = async (
  current: string,
  fetch: FetchLike,
  signal?: AbortSignal,
  betas = false,
): Promise<Release | null> => {
  const timeout = AbortSignal.timeout(TIMEOUT);
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
  try {
    const reply = await fetch(betas ? RECENT_URL : LATEST_URL, {
      signal: combined,
      headers: {
        'user-agent': 'Cadence',
        accept: 'application/vnd.github+json',
      },
      credentials: 'omit',
    });
    if (!reply.ok) return null;
    const body: unknown = await reply.json();
    return betas ? highest(body, current) : parseRelease(body, current);
  } catch {
    return null;
  }
};

type Options = {
  current: string;
  fetch: FetchLike;
  store: Pick<Store, 'read' | 'write'>;
  open: (url: string) => void;
  onUpdate: (update: Update | null) => void;
  firstDelay?: number;
  interval?: number;
};

/** Checks GitHub shortly after launch, then once a day, when enabled. */
export const createUpdater = ({
  current,
  fetch,
  store,
  open,
  onUpdate,
  firstDelay = FIRST_CHECK,
  interval = CHECK_EVERY,
}: Options) => {
  let enabled = false;
  let beta = false;
  let closed = false;
  let found: Update | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let active: AbortController | null = null;

  const same = (a: Update | null, b: Update | null) =>
    a === b ||
    (a !== null &&
      b !== null &&
      a.version === b.version &&
      a.url === b.url &&
      a.dismissed === b.dismissed);

  const publish = (next: Update | null) => {
    if (same(found, next)) return;
    found = next;
    onUpdate(found);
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

  const run = async () => {
    if (!enabled || closed) return;
    active?.abort();
    const controller = new AbortController();
    active = controller;
    const release = await checkRelease(current, fetch, controller.signal, beta);
    // A check that was stopped must not set the time of the next one.
    if (controller.signal.aborted) return;
    active = null;
    if (release) {
      const dismissed =
        store.read<string>(DISMISSED_KEY)?.value === release.version;
      publish({ ...release, dismissed });
    }
    schedule(interval);
  };

  return {
    current: (): Update | null => found,
    turn: (on: boolean, betas = false) => {
      if (closed || (on === enabled && betas === beta)) return;
      const starting = on && !enabled;
      enabled = on;
      beta = betas;
      stop();
      publish(null);
      // Somebody who changes which releases they want is waiting to see.
      if (on) schedule(starting ? firstDelay : 0);
    },
    dismiss: () => {
      if (!found || found.dismissed) return;
      store.write(DISMISSED_KEY, found.version);
      publish({ ...found, dismissed: true });
    },
    open: () => {
      if (found && isReleaseUrl(found.url)) open(found.url);
    },
    close: () => {
      closed = true;
      stop();
    },
  };
};
