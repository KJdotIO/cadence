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
  const strip = (data: any): any => {
    if (!data || typeof data !== 'object') return data;
    if (Array.isArray(data)) {
      for (const one of data) strip(one);
      return data;
    }
    for (const one of [data, data.playerResponse]) {
      if (!one || typeof one !== 'object') continue;
      for (const field of fields) delete one[field];
    }
    return data;
  };

  const parse = JSON.parse;
  JSON.parse = function (this: unknown, ...args: [string]) {
    return strip(parse.apply(this, args));
  };
  const json = page.Response.prototype.json;
  page.Response.prototype.json = async function (this: unknown) {
    return strip(await json.call(this));
  };
  // The first answer is written into the page itself.
  let first: unknown;
  Object.defineProperty(page, 'ytInitialPlayerResponse', {
    configurable: true,
    get: () => first,
    set: (value: unknown) => {
      first = strip(value);
    },
  });
}
