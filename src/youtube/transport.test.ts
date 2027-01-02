import { expect, test } from '@playwright/test';

import { readConfig } from './transport';

test('reads the settings, whatever their words contain', () => {
  const page = `<script>ytcfg.set({"LOGGED_IN":true,"WORDS":"a }); b \\" {"});
    ytcfg.set({d: function () {}});
    ytcfg.set("NAME", 1);
    ytcfg.set({"SESSION_INDEX":"1","INNERTUBE_CONTEXT":{"client":{}}});</script>`;
  expect(readConfig(page)).toEqual({
    LOGGED_IN: true,
    WORDS: 'a }); b " {',
    SESSION_INDEX: '1',
    INNERTUBE_CONTEXT: { client: {} },
  });
});
