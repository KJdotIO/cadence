import { connect, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { Activity } from '@/engine/activity';

/** Cadence, as Discord knows it. It is public. */
const APP = '1587520180454559806';

/** Discord takes five changes in twenty seconds. */
const PAUSE = 4000;
/** Discord may be opened later than Cadence. */
const AGAIN = 20_000;

/** The kinds of message, by number. */
const HELLO = 0;
const MESSAGE = 1;
const CLOSE = 2;
const PING = 3;
const PONG = 4;

export const frame = (kind: number, body: unknown): Buffer => {
  const text = Buffer.from(JSON.stringify(body));
  const head = Buffer.alloc(8);
  head.writeUInt32LE(kind, 0);
  head.writeUInt32LE(text.length, 4);
  return Buffer.concat([head, text]);
};

/** Cuts what arrives into messages, wherever it was split on the way. */
export const createReader = (
  hear: (kind: number, body: Record<string, unknown>) => void,
) => {
  let rest: Buffer = Buffer.alloc(0);
  return (piece: Buffer): void => {
    rest = Buffer.concat([rest, piece]);
    while (rest.length >= 8) {
      const end = 8 + rest.readUInt32LE(4);
      if (rest.length < end) return;
      const kind = rest.readUInt32LE(0);
      const text = rest.toString('utf8', 8, end);
      rest = rest.subarray(end);
      hear(kind, JSON.parse(text) as Record<string, unknown>);
    }
  };
};

/** The same, but for the few milliseconds by which a player's clock moves. */
const same = (a: Activity | null, b: Activity | null): boolean => {
  const drift = Math.abs(
    (a?.timestamps?.start ?? 0) - (b?.timestamps?.start ?? 0),
  );
  const rest = (one: Activity | null) =>
    JSON.stringify({ ...one, timestamps: Boolean(one?.timestamps) });
  return drift < 1500 && rest(a) === rest(b);
};

/** Tells the Discord app on this computer what plays. Nothing goes to a server
 *  of ours, and without Discord nothing happens. */
export const createDiscord = (folder = tmpdir(), app = APP, pause = PAUSE) => {
  let wanted: Activity | null = null;
  let shown: Activity | null = null;
  let socket: Socket | null = null;
  let ready = false;
  let sent = 0;
  let count = 0;
  let sending: ReturnType<typeof setTimeout> | undefined;
  let trying: ReturnType<typeof setTimeout> | undefined;

  const send = () => {
    clearTimeout(sending);
    if (!ready || same(wanted, shown)) return;
    const wait = sent + pause - Date.now();
    if (wait > 0) {
      sending = setTimeout(send, wait);
      return;
    }
    sent = Date.now();
    shown = wanted;
    socket?.write(
      frame(MESSAGE, {
        cmd: 'SET_ACTIVITY',
        args: { pid: process.pid, activity: wanted },
        nonce: String(++count),
      }),
    );
  };

  const lost = () => {
    socket = null;
    ready = false;
    shown = null;
    clearTimeout(sending);
    clearTimeout(trying);
    if (wanted) trying = setTimeout(open, AGAIN);
  };

  /** Every Discord that is open has the next free number. */
  const open = (number = 0) => {
    const opening = connect(join(folder, `discord-ipc-${number}`));
    socket = opening;
    let there = false;
    opening.on('connect', () => {
      there = true;
      opening.write(frame(HELLO, { v: 1, client_id: app }));
    });
    const read = createReader((kind, body) => {
      if (kind === PING) opening.write(frame(PONG, body));
      else if (kind === CLOSE) opening.end();
      else if (body.evt === 'READY') {
        ready = true;
        send();
      }
    });
    opening.on('data', (piece) => {
      try {
        read(Buffer.from(piece));
      } catch {
        opening.destroy();
      }
    });
    // What went wrong does not matter. `close` always follows.
    opening.on('error', () => undefined);
    opening.on('close', () => {
      if (socket !== opening) return;
      if (!there && number < 9 && wanted) open(number + 1);
      else lost();
    });
  };

  const close = () => {
    wanted = null;
    clearTimeout(sending);
    clearTimeout(trying);
    // Discord takes it away when nobody is there any more.
    socket?.end();
  };

  return {
    /** Shows it, or takes away what is there. */
    show: (activity: Activity | null | undefined): void => {
      if (activity === undefined) return;
      wanted = activity;
      if (socket) send();
      else if (wanted) {
        clearTimeout(trying);
        open();
      }
    },
    close,
  };
};
