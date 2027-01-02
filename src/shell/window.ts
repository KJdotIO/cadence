import { join } from 'node:path';

import { BrowserWindow, nativeTheme, screen } from 'electron';

import type { ShellEvent } from './commands';
import type { EngineEvent, Store } from '@/engine/types';

/** The script that connects Cadence's own pages to the shell. */
export const preload = join(import.meta.dirname, '../preload/ui.cjs');

/** Shows Cadence's interface in a window, and nothing from elsewhere. */
export const loadView = (target: BrowserWindow, view: 'main' | 'mini') => {
  const dev = process.env.ELECTRON_RENDERER_URL;
  if (dev) void target.loadURL(`${dev}?view=${view}`);
  else {
    const file = join(import.meta.dirname, '../ui/index.html');
    void target.loadFile(file, { query: { view } });
  }
  target.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  target.webContents.on('will-navigate', (event) => event.preventDefault());
};

type Around = {
  store: Store;
  onFocus: () => void;
  onClosed: () => void;
  /** Cadence is on its way out. */
  quitting: () => boolean;
};

/** A window that stays hidden this long is closed. */
const REST = 2 * 60_000;

/** The main window. It comes and goes while the music carries on. */
/** Larger, for somebody who needs it. Smaller would be too small to read. */
const ZOOMS = [1, 1.1, 1.25, 1.5, 1.75, 2];

export const createMainWindow = ({
  store,
  onFocus,
  onClosed,
  quitting,
}: Around) => {
  let window: BrowserWindow | null = null;
  /** Whether its page is there to hear anything. */
  let listening = false;
  /** What a window that is still opening does first. */
  let first: ShellEvent | null = null;

  const create = (): BrowserWindow => {
    const saved = store.read<Electron.Rectangle>('window')?.value;
    const onScreen =
      saved &&
      screen
        .getAllDisplays()
        .some(
          ({ workArea }) =>
            saved.x < workArea.x + workArea.width - 80 &&
            saved.x + saved.width > workArea.x + 80 &&
            saved.y >= workArea.y - 10 &&
            saved.y < workArea.y + workArea.height - 80,
        );
    const opened = new BrowserWindow({
      width: 1200,
      height: 800,
      ...(onScreen && saved),
      minWidth: 760,
      minHeight: 520,
      show: false,
      title: 'Cadence',
      titleBarStyle: 'hiddenInset',
      trafficLightPosition: { x: 18, y: 18 },
      backgroundColor: nativeTheme.shouldUseDarkColors ? '#0b0b0e' : '#f5f5f7',
      webPreferences: { preload },
    });
    opened.once('ready-to-show', () => opened.show());
    opened.on('focus', onFocus);
    // Hidden, it goes on holding what it drew, about 150 MB. Opening it again
    // is quick, and the engine knows where it was. A minimised one stays.
    let resting: ReturnType<typeof setTimeout> | undefined;
    opened.on('show', () => clearTimeout(resting));
    opened.on('hide', () => {
      clearTimeout(resting);
      resting = setTimeout(() => {
        const busy = opened.getChildWindows().length > 0;
        if (!busy && !opened.isVisible() && !opened.isMinimized()) {
          opened.close();
        }
      }, REST);
    });
    opened.on('close', () => store.write('window', opened.getNormalBounds()));
    opened.on('closed', () => {
      clearTimeout(resting);
      window = null;
      listening = false;
      first = null;
      onClosed();
    });
    opened.webContents.on('did-finish-load', () => zoom(0));
    // A crashed interface is drawn again from the engine's state, but not for
    // ever when it crashes at once.
    let crashed = 0;
    opened.webContents.on('render-process-gone', () => {
      listening = false;
      const again = Date.now() - crashed < 10_000;
      crashed = Date.now();
      // A new page would keep Cadence open.
      if (!again && !quitting()) opened.reload();
    });
    loadView(opened, 'main');
    return opened;
  };

  /** One step larger or smaller, or back to normal without a step. */
  const zoom = (by?: number) => {
    const saved = store.read<number>('zoom')?.value ?? 1;
    const at = Math.max(0, ZOOMS.indexOf(saved)) + (by ?? -ZOOMS.length);
    const to = ZOOMS[Math.min(ZOOMS.length - 1, Math.max(0, at))];
    store.write('zoom', to);
    window?.webContents.setZoomFactor(to);
  };

  const open = () => {
    if (!window) {
      window = create();
      return;
    }
    if (window.webContents.isCrashed()) window.reload();
    if (window.isMinimized()) window.restore();
    window.show();
    window.focus();
  };

  const send = (event: EngineEvent | ShellEvent) =>
    window?.webContents.send('event', event);

  return {
    /** The window itself, while there is one. */
    get: () => window,
    open,
    zoom,
    send,
    /** Opens the window and tells it something. */
    tell: (event: ShellEvent) => {
      open();
      if (listening) send(event);
      else first = event;
    },
    /** Its page listens from now on. Gives back what it was opened for. */
    opened: () => {
      listening = true;
      const event = first;
      first = null;
      return event;
    },
  };
};
