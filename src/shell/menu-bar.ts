import { readFileSync } from 'node:fs';

import trayImage from '@assets/trayTemplate.png?asset';
import trayImage2x from '@assets/trayTemplate@2x.png?asset';
import { BrowserWindow, Menu, nativeImage, screen, Tray } from 'electron';

import { loadView, preload } from './window';

import type { Engine } from '@/engine/engine';
import type { EngineEvent, PlayerState } from '@/engine/types';

/** The icon in the menu bar, and the small player that opens from it. */
export const createMenuBar = (engine: () => Engine, openWindow: () => void) => {
  let tray: Tray | null = null;
  let mini: BrowserWindow | null = null;
  let hiddenAt = 0;

  const createMini = () => {
    const created = new BrowserWindow({
      width: 320,
      height: 424,
      show: false,
      frame: false,
      resizable: false,
      movable: false,
      minimizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      type: 'panel',
      transparent: true,
      hasShadow: true,
      webPreferences: { preload },
    });
    created.setVisibleOnAllWorkspaces(true, {
      visibleOnFullScreen: true,
      skipTransformProcessType: true,
    });
    created.on('blur', () => created.hide());
    // Once closed for a minute, it gives its memory back.
    let ending: ReturnType<typeof setTimeout> | undefined;
    created.on('hide', () => {
      hiddenAt = Date.now();
      clearTimeout(ending);
      ending = setTimeout(() => created.destroy(), 60_000);
    });
    created.on('show', () => clearTimeout(ending));
    created.on('closed', () => {
      clearTimeout(ending);
      mini = null;
    });
    // The next click makes a new one.
    created.webContents.on('render-process-gone', () => created.destroy());
    loadView(created, 'mini');
    return created;
  };

  const toggleMini = (bounds: Electron.Rectangle) => {
    // The click that closes it also takes its focus away first.
    if (mini?.isVisible() || Date.now() - hiddenAt < 200) {
      mini?.hide();
      return;
    }
    // A second click before it is there takes the first one back.
    if (mini?.webContents.isLoading()) {
      mini.destroy();
      return;
    }
    const target = (mini ??= createMini());
    const { workArea } = screen.getDisplayMatching(bounds);
    const [width] = target.getSize();
    const x = Math.round(bounds.x + bounds.width / 2 - width / 2);
    target.setPosition(
      Math.min(
        Math.max(x, workArea.x + 8),
        workArea.x + workArea.width - width - 8,
      ),
      Math.round(bounds.y + bounds.height + 4),
    );
    const show = () => {
      target.webContents.send('event', { type: 'refresh' });
      target.show();
    };
    if (target.webContents.isLoading()) {
      target.webContents.once('did-finish-load', show);
    } else show();
  };

  const icon = nativeImage.createFromPath(trayImage);
  if (icon.getScaleFactors().length < 2) {
    icon.addRepresentation({
      scaleFactor: 2,
      width: 18,
      height: 18,
      buffer: readFileSync(trayImage2x),
    });
  }
  icon.setTemplateImage(true);
  const showSong = ({ song }: PlayerState) => {
    tray?.setToolTip(
      song ? `${song.title}, ${song.artists.join(', ')}` : 'Cadence',
    );
  };
  const trayMenu = () => {
    const { player } = engine().snapshot();
    return Menu.buildFromTemplate([
      {
        label: player.status === 'playing' ? 'Pause' : 'Play',
        enabled: player.song !== null,
        click: () => void engine().toggle(),
      },
      { label: 'Next', click: () => void engine().next() },
      { label: 'Previous', click: () => void engine().previous() },
      { type: 'separator' },
      { label: 'Open Cadence', click: openWindow },
      { label: 'Quit', role: 'quit' },
    ]);
  };

  return {
    isMini: (window: BrowserWindow | null) =>
      window !== null && window === mini,
    isOn: () => tray !== null,
    hideMini: () => mini?.hide(),
    turn: (on: boolean) => {
      if (on === (tray !== null)) return;
      if (on) {
        tray = new Tray(icon);
        tray.on('click', (_, bounds) => toggleMini(bounds));
        tray.on('right-click', () => tray?.popUpContextMenu(trayMenu()));
        showSong(engine().snapshot().player);
      } else {
        tray?.destroy();
        tray = null;
        mini?.destroy();
      }
    },
    hear: (event: EngineEvent) => {
      if (event.type === 'player') showSong(event.player);
      if (!mini?.isVisible()) return;
      if (event.type === 'playlist' || event.type === 'detail') return;
      mini.webContents.send('event', forMini(event));
    },
  };
};

/** The small player shows how the queue plays, and none of its songs. */
const forMini = (event: EngineEvent) =>
  event.type === 'queue'
    ? {
        ...event,
        queue: {
          ...event.queue,
          entries: [],
          unshuffled: event.queue.unshuffled && [],
        },
      }
    : event;
