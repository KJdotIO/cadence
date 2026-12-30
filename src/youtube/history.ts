/** Tells YouTube what was listened to, as its page would have. Without this a
 *  play through Cadence would not reach the account's history. */
import type { Transport } from './transport';
import type { Report } from '@/engine/types';

type Tracking = {
  playbackTracking?: {
    videostatsPlaybackUrl?: { baseUrl?: string };
    videostatsWatchtimeUrl?: { baseUrl?: string };
  };
};

/** How often a long listen is reported. */
const EVERY = 30;

type Listen = {
  /** The account that was listening. It is never told under another. */
  via: Transport;
  dropped?: true;
  id: string;
  cpn: string;
  from: number;
  at: number;
  tracking: Promise<{ start?: string; watch?: string }>;
};

const LETTERS =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

export const createHistory = (
  transport: () => Transport,
  note?: (words: string) => void,
) => {
  let listen: Listen | null = null;

  const ping = async (
    one: Listen,
    which: 'start' | 'watch',
    more: Record<string, string>,
  ) => {
    const base = (await one.tracking)[which];
    if (!base || one.dropped) return;
    const url = new URL(base);
    url.hostname = 'music.youtube.com';
    for (const [key, value] of Object.entries({
      ver: '2',
      c: 'WEB_REMIX',
      cpn: one.cpn,
      ...more,
    })) {
      url.searchParams.set(key, value);
    }
    await one.via.ping(url.href);
    if (which === 'start') note?.('play added to history');
  };

  /** Says how far the listen has got. */
  const tell = (one: Listen, state: 'playing' | 'paused') => {
    if (one.at - one.from < 1) return;
    const [st, et] = [one.from.toFixed(1), one.at.toFixed(1)];
    one.from = one.at;
    void ping(one, 'watch', { st, et, cmt: et, state }).catch(() => undefined);
  };

  const begin = (id: string, position: number): Listen => {
    const cpn = Array.from(
      crypto.getRandomValues(new Uint8Array(16)),
      (byte) => LETTERS[byte % 64],
    ).join('');
    const via = transport();
    const tracking = via
      .request('/player', { videoId: id, cpn })
      .then((reply) => {
        const found = (reply as Tracking).playbackTracking;
        return {
          start: found?.videostatsPlaybackUrl?.baseUrl,
          watch: found?.videostatsWatchtimeUrl?.baseUrl,
        };
      });
    const one: Listen = {
      via,
      id,
      cpn,
      from: position,
      at: position,
      tracking,
    };
    void ping(one, 'start', {}).catch((error: unknown) =>
      note?.(`history failed: ${String(error).slice(0, 60)}`),
    );
    return one;
  };

  return {
    report: ({ id, position, playing }: Report) => {
      if (listen && listen.id !== id) {
        tell(listen, 'paused');
        listen = null;
      }
      if (!playing) {
        if (listen) tell(listen, 'paused');
        return;
      }
      listen ??= begin(id, position);
      // A jump is not listening: what came before it is closed first.
      if (position < listen.at || position - listen.at > 5) {
        tell(listen, 'playing');
        listen.from = position;
      }
      listen.at = position;
      if (listen.at - listen.from >= EVERY) tell(listen, 'playing');
    },
    pause: () => {
      if (listen) tell(listen, 'paused');
    },
    end: () => {
      if (listen) tell(listen, 'paused');
      listen = null;
    },
    /** Forgets the listen, when the account changes or goes. */
    drop: () => {
      if (listen) listen.dropped = true;
      listen = null;
    },
  };
};
