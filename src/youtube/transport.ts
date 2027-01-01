/** Asks YouTube Music what its own page would ask, with no page. The sign-in
 *  is the session's cookies, which the sign-in window filled. */
import { createHash } from 'node:crypto';

export const ORIGIN = 'https://music.youtube.com';

type Config = {
  INNERTUBE_CONTEXT?: { client: Record<string, unknown> };
  LOGGED_IN?: boolean;
  DATASYNC_ID?: string;
  DELEGATED_SESSION_ID?: string;
  SESSION_INDEX?: string | number;
};

/** Where the object that starts at `from` ends, or -1. A brace inside a string
 *  is only a letter. */
const closing = (text: string, from: number): number => {
  let depth = 0;
  let inside = false;
  for (let at = from; at < text.length; at++) {
    const one = text[at];
    if (inside) {
      if (one === '\\') at++;
      else if (one === '"') inside = false;
    } else if (one === '"') inside = true;
    else if (one === '{') depth++;
    else if (one === '}' && --depth === 0) return at;
  }
  return -1;
};

/** The settings that the page is served with. */
export const readConfig = (html: string): Config => {
  const config = {};
  for (const call of html.matchAll(/ytcfg\.set\(\s*(?=\{)/g)) {
    const from = call.index + call[0].length;
    const to = closing(html, from);
    if (to < 0) continue;
    try {
      Object.assign(config, JSON.parse(html.slice(from, to + 1)));
    } catch {
      // Some of them are code and not data.
    }
  }
  return config;
};

export const createTransport = (session: Electron.Session) => {
  let config: Config = {};

  const signed = async (): Promise<Record<string, string>> => {
    const jar = await session.cookies.get({ url: ORIGIN });
    const secret = jar.find((one) =>
      ['SAPISID', '__Secure-3PAPISID'].includes(one.name),
    )?.value;
    if (!secret) return {};
    const time = Math.floor(Date.now() / 1000);
    const hash = createHash('sha1')
      .update(`${time} ${secret} ${ORIGIN}`)
      .digest('hex');
    return {
      authorization: `SAPISIDHASH ${time}_${hash}`,
      'x-origin': ORIGIN,
      'x-goog-authuser': String(config.SESSION_INDEX ?? 0),
      ...(config.DELEGATED_SESSION_ID && {
        'x-goog-pageid': config.DELEGATED_SESSION_ID,
      }),
    };
  };

  const send = async (url: string, init: RequestInit = {}) => {
    const reply = await session.fetch(url, {
      ...init,
      credentials: 'include',
      signal: AbortSignal.timeout(30_000),
    });
    if (!reply.ok) {
      const { pathname } = new URL(url);
      throw new Error(`YouTube answered ${reply.status} to ${pathname}`);
    }
    return reply;
  };

  return {
    /** Reads who is signed in. `null` when YouTube sends us elsewhere, as it
     *  does to ask somebody without an account to agree to cookies. */
    load: async () => {
      const reply = await send(`${ORIGIN}/`);
      config = readConfig(await reply.text());
      // The consent page has no settings. Electron doesn't say where a reply
      // came from, so this is how that is told.
      if (!config.INNERTUBE_CONTEXT) return null;
      return {
        signedIn: Boolean(config.LOGGED_IN),
        account: String(config.DATASYNC_ID ?? ''),
      };
    },
    request: async (path: string, body: object): Promise<unknown> => {
      const reply = await send(
        `${ORIGIN}/youtubei/v1${path}?prettyPrint=false`,
        {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            ...(await signed()),
          },
          body: JSON.stringify({ context: config.INNERTUBE_CONTEXT, ...body }),
        },
      );
      return reply.json();
    },
    /** For the pings that say what was listened to. */
    ping: async (url: string): Promise<void> => {
      await send(url, { headers: await signed() });
    },
    /** Sends a cover, and gives the name that a playlist can use it by. */
    upload: async (jpeg: string): Promise<string> => {
      const bytes = Buffer.from(jpeg, 'base64');
      const start = await send(
        `${ORIGIN}/playlist_image_upload/playlist_custom_thumbnail`,
        {
          method: 'POST',
          headers: {
            'content-type': 'application/x-www-form-urlencoded;charset=utf-8',
            'x-goog-upload-command': 'start',
            'x-goog-upload-protocol': 'resumable',
            'x-goog-upload-header-content-length': String(bytes.length),
            ...(await signed()),
          },
        },
      );
      const address = start.headers.get('x-goog-upload-url');
      if (!address) throw new Error('YouTube does not take the cover');
      const sent = await send(address, {
        method: 'POST',
        headers: {
          'x-goog-upload-command': 'upload, finalize',
          'x-goog-upload-offset': '0',
        },
        body: bytes,
      });
      const { encryptedBlobId } = (await sent.json()) as {
        encryptedBlobId?: string;
      };
      if (!encryptedBlobId) throw new Error('The cover did not arrive');
      return encryptedBlobId;
    },
  };
};

export type Transport = ReturnType<typeof createTransport>;
