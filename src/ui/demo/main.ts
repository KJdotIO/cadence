import { createDemo } from './bridge';

// Must be in place before the interface starts, so it is loaded after.
const state = new URLSearchParams(location.search).get('state');
Object.assign(window, { cadence: createDemo(state) });
await import('../main');
