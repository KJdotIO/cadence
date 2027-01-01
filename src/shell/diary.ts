import { appendFileSync, statSync, writeFileSync } from 'node:fs';

import { app } from 'electron';

const MOST = 100_000;

/**
 * Notes when Cadence starts, quits and loses a part of itself, and what became
 * of ads while they are blocked. Never what was played. A start without a quit before it means that something ended Cadence
 * from outside, which leaves no other trace.
 */
export const keepDiary = (file: string): ((what: string) => void) => {
  const note = (what: string) => {
    try {
      const size = statSync(file, { throwIfNoEntry: false })?.size ?? 0;
      const line = `${new Date().toISOString()} ${process.pid} ${what}\n`;
      if (size > MOST) writeFileSync(file, line);
      else appendFileSync(file, line);
    } catch {
      // A full disk must not stop the music.
    }
  };
  note(`start ${app.getVersion()}`);
  app.on('will-quit', () => note('quit'));
  app.on('render-process-gone', (_, contents, { reason, exitCode }) =>
    note(`${contents.getType()} page gone: ${reason} ${exitCode}`),
  );
  app.on('child-process-gone', (_, { type, reason, exitCode }) =>
    note(`${type} gone: ${reason} ${exitCode}`),
  );
  for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP'] as const) {
    process.on(signal, () => {
      note(`told to stop: ${signal}`);
      app.quit();
    });
  }
  process.on('uncaughtExceptionMonitor', (error) =>
    note(`error: ${error.stack ?? error.message}`),
  );
  return note;
};
