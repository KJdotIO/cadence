/**
 * Runs inside YouTube's page before any of its own scripts, when somebody has
 * turned ad blocking on. YouTube's answers say which ads to play: those parts
 * are taken out before the player reads them. It must stand alone, because its
 * source text is what reaches the page.
 */

/* oxlint-disable typescript/no-explicit-any, typescript/no-unsafe-assignment, typescript/no-unsafe-member-access, typescript/no-unsafe-call, typescript/no-unsafe-return, typescript/no-unsafe-argument */

export function blockAds(): void {
  const page = window as any;
  // What the script of the player looks for, as a second line of defence.
  page.cadenceBlockAds = true;

  const fields = [
    'adPlacements',
    'playerAds',
    'adSlots',
    'adBreakHeartbeatParams',
  ];
  /** Says where ad instructions were found, for the diary. */
  const tell = (via: string) =>
    page.postMessage?.(
      { cadence: { type: 'ad-removed', via } },
      page.location?.origin,
    );
  const strip = (data: any, via: string): any => {
    if (!data || typeof data !== 'object') return data;
    if (Array.isArray(data)) {
      for (const one of data) strip(one, via);
      return data;
    }
    let found = false;
    for (const one of [data, data.playerResponse]) {
      if (!one || typeof one !== 'object') continue;
      for (const field of fields) {
        if (one[field] === undefined) continue;
        found = true;
        delete one[field];
      }
    }
    if (found) tell(via);
    return data;
  };

  const parse = JSON.parse;
  JSON.parse = function (this: unknown, ...args: [string]) {
    return strip(parse.apply(this, args), 'parse');
  };
  const json = page.Response.prototype.json;
  page.Response.prototype.json = async function (this: unknown) {
    return strip(await json.call(this), 'fetch');
  };
  // A request can also be told to read the answer by itself.
  const request = page.XMLHttpRequest?.prototype;
  const response =
    request && Object.getOwnPropertyDescriptor(request, 'response');
  if (response?.get) {
    Object.defineProperty(request, 'response', {
      ...response,
      get(this: any) {
        const value = response.get!.call(this);
        return this.responseType === 'json' ? strip(value, 'request') : value;
      },
    });
  }
  // The first answer is written into the page itself.
  let first: unknown;
  Object.defineProperty(page, 'ytInitialPlayerResponse', {
    configurable: true,
    get: () => first,
    set: (value: unknown) => {
      first = strip(value, 'page');
    },
  });
}
