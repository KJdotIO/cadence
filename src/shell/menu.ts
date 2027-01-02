import { app, Menu } from 'electron';

import {
  explorePlace,
  homePlace,
  libraryPlace,
  searchPlace,
  settingsPlace,
} from '@/engine/places';

import type { Engine } from '@/engine/engine';

type Actions = {
  engine: Engine;
  openWindow: () => void;
  openProject: () => void;
  checkUpdates: () => void;
  /** One step larger or smaller, or back to normal without a step. */
  zoom: (by?: number) => void;
  signIn: () => void;
  addAccount: () => void;
  removeAccount: () => void;
  /** Opens a page, by its address. */
  go: (place: string) => void;
  /** Back or forward. */
  step: (by: number) => void;
  /** Opens Now Playing, with something beside the picture or without. */
  show: (panel: 'lyrics' | 'queue' | 'art') => void;
};

/** The application menu, which also gives the system its shortcuts. */
export const setMenu = ({
  engine,
  openWindow,
  openProject,
  checkUpdates,
  zoom,
  signIn,
  addAccount,
  removeAccount,
  go,
  step,
  show,
}: Actions): void => {
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      {
        label: 'Cadence',
        submenu: [
          { role: 'about' },
          {
            label: 'Check for Updates…',
            click: checkUpdates,
          },
          { type: 'separator' },
          {
            label: 'Settings…',
            accelerator: 'CmdOrCtrl+,',
            click: () => go(settingsPlace),
          },
          { type: 'separator' },
          {
            label: 'Sign In to YouTube Music…',
            click: signIn,
          },
          {
            label: 'Add Account…',
            click: addAccount,
          },
          {
            label: 'Remove Account…',
            click: removeAccount,
          },
          { type: 'separator' },
          { role: 'hide' },
          { role: 'hideOthers' },
          { type: 'separator' },
          { role: 'quit' },
        ],
      },
      { role: 'editMenu' },
      {
        label: 'Controls',
        submenu: [
          {
            label: 'Next',
            accelerator: 'CmdOrCtrl+Right',
            click: () => void engine.next(),
          },
          {
            label: 'Previous',
            accelerator: 'CmdOrCtrl+Left',
            click: () => void engine.previous(),
          },
          { type: 'separator' },
          {
            label: 'Louder',
            accelerator: 'CmdOrCtrl+Up',
            click: () => engine.setVolume(engine.snapshot().player.volume + 6),
          },
          {
            label: 'Quieter',
            accelerator: 'CmdOrCtrl+Down',
            click: () => engine.setVolume(engine.snapshot().player.volume - 6),
          },
        ],
      },
      {
        label: 'View',
        submenu: [
          {
            label: 'Search',
            accelerator: 'CmdOrCtrl+K',
            click: () => go(searchPlace()),
          },
          {
            label: 'Home',
            click: () => go(homePlace),
          },
          {
            label: 'Explore',
            click: () => go(explorePlace),
          },
          {
            label: 'Library',
            click: () => go(libraryPlace()),
          },
          {
            label: 'Back',
            accelerator: 'CmdOrCtrl+[',
            click: () => step(-1),
          },
          {
            label: 'Forward',
            accelerator: 'CmdOrCtrl+]',
            click: () => step(1),
          },
          { type: 'separator' },
          {
            label: 'Collapse or Expand Sidebar',
            accelerator: 'Ctrl+Cmd+S',
            click: () => {
              const { slimSidebar } = engine.snapshot().settings;
              engine.set('slimSidebar', !slimSidebar);
            },
          },
          {
            label: 'Now Playing',
            accelerator: 'CmdOrCtrl+Shift+F',
            click: () => show('art'),
          },
          {
            label: 'Lyrics',
            accelerator: 'Alt+CmdOrCtrl+L',
            click: () => show('lyrics'),
          },
          {
            label: 'Queue',
            accelerator: 'Alt+CmdOrCtrl+U',
            click: () => show('queue'),
          },
          { type: 'separator' },
          {
            label: 'Zoom In',
            accelerator: 'CmdOrCtrl+Plus',
            click: () => zoom(1),
          },
          {
            label: 'Zoom In',
            accelerator: 'CmdOrCtrl+=',
            click: () => zoom(1),
            visible: false,
            acceleratorWorksWhenHidden: true,
          },
          {
            label: 'Zoom Out',
            accelerator: 'CmdOrCtrl+-',
            click: () => zoom(-1),
          },
          { label: 'Actual Size', click: () => zoom() },
          { type: 'separator' },
          { role: 'togglefullscreen' },
          ...(app.isPackaged ? [] : [{ role: 'toggleDevTools' } as const]),
        ],
      },
      {
        role: 'windowMenu',
        submenu: [
          { role: 'minimize' },
          { role: 'close' },
          { type: 'separator' },
          {
            label: 'Cadence',
            accelerator: 'CmdOrCtrl+0',
            click: openWindow,
          },
        ],
      },
      {
        role: 'help',
        submenu: [
          {
            label: 'Cadence on GitHub',
            click: openProject,
          },
        ],
      },
    ]),
  );
};
