import { runInNewContext } from 'node:vm';

import { expect, test } from '@playwright/test';

import { blockAds } from './ads';

test('takes the ads out of what YouTube answers', async () => {
  class Response {
    async json() {
      return { playerResponse: { adSlots: [1], videoDetails: 'kept' } };
    }
  }
  const window: Record<string, unknown> = { Response };
  const outside = { window };
  const answer = (await runInNewContext(
    `(${blockAds.toString()})();
     window.ytInitialPlayerResponse = { playerAds: [1], kept: 1 };
     (async () => [
       JSON.parse('{"adPlacements":[1],"adBreakHeartbeatParams":"x","a":2}'),
       await new window.Response().json(),
       window.ytInitialPlayerResponse,
       JSON.parse('[{"playerResponse":{"playerAds":[]}}, null, 3]'),
     ])()`,
    outside,
  )) as unknown;
  expect(JSON.parse(JSON.stringify(answer))).toEqual([
    { a: 2 },
    { playerResponse: { videoDetails: 'kept' } },
    { kept: 1 },
    [{ playerResponse: {} }, null, 3],
  ]);
});

test('reads an answer for a request without its ads, and says so', () => {
  class Response {
    async json() {
      return {};
    }
  }
  class XMLHttpRequest {
    responseType = 'json';
    get response() {
      return { playerResponse: { playerAds: [1], kept: 1 } };
    }
  }
  const said: unknown[] = [];
  const window = {
    Response,
    XMLHttpRequest,
    postMessage: (message: unknown) => said.push(message),
    location: { origin: '' },
  };
  const answer = runInNewContext(
    `(${blockAds.toString()})(); new window.XMLHttpRequest().response`,
    { window },
  ) as unknown;
  expect(JSON.parse(JSON.stringify(answer))).toEqual({
    playerResponse: { kept: 1 },
  });
  expect(JSON.parse(JSON.stringify(said))).toEqual([
    { cadence: { type: 'ad-removed', via: 'request' } },
  ]);
});
