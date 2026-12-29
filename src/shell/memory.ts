import type { App } from 'electron';

/**
 * Keeps Chromium's own caches small. Must run before the app is ready.
 * `pnpm memory` checks what this does, and docs/performance.md says why.
 */
export const limitMemory = ({ commandLine }: App): void => {
  // Pictures that left the screen stay ready to draw up to this many
  // megabytes. Without a limit, those of every page you saw pile up.
  commandLine.appendSwitch('force-gpu-mem-discardable-limit-mb', '32');
  // Pages give memory back sooner, for a little less speed at heavy sums.
  commandLine.appendSwitch('js-flags', '--optimize-for-size');
};
