import { t } from '@/i18n';
import { createPlugin } from '@/utils';

import type { StudioConfig } from './types';

const config: StudioConfig = {
  enabled: true,
  showLauncher: true,
  persistentTransport: true,
  cadenceShell: true,
};

export default createPlugin({
  name: () => t('plugins.studio.name'),
  description: () => t('plugins.studio.description'),
  restartNeeded: false,
  config,
  menu: async ({ getConfig, setConfig, window }) => {
    const current = await getConfig();

    return [
      {
        label: t('plugins.studio.menu.open'),
        accelerator: 'CmdOrCtrl+Shift+F',
        click() {
          window.webContents.send('peard:studio-open', 'menu');
        },
      },
      {
        label: t('plugins.studio.menu.settings'),
        accelerator: 'CmdOrCtrl+,',
        click() {
          window.webContents.send('peard:studio-settings-open');
        },
      },
      { type: 'separator' },
      {
        label: t('plugins.studio.menu.cadence-shell'),
        type: 'checkbox',
        checked: current.cadenceShell ?? true,
        click(item) {
          setConfig({ cadenceShell: item.checked });
        },
      },
      {
        label: t('plugins.studio.menu.persistent-transport'),
        type: 'checkbox',
        checked: current.persistentTransport ?? true,
        click(item) {
          setConfig({ persistentTransport: item.checked });
        },
      },
      {
        label: t('plugins.studio.menu.show-launcher'),
        type: 'checkbox',
        checked: current.showLauncher,
        click(item) {
          setConfig({ showLauncher: item.checked });
        },
      },
    ];
  },
  backend: {
    async start() {
      const { startSettingsBackend } = await import('./settings-backend');
      startSettingsBackend();
    },
    async stop() {
      const { stopSettingsBackend } = await import('./settings-backend');
      stopSettingsBackend();
    },
  },
  renderer: {
    async start({ getConfig }) {
      const { startStudio } = await import('./renderer');
      startStudio(await getConfig());
    },
    async onPlayerApiReady(api) {
      const { setStudioPlayerApi } = await import('./renderer');
      setStudioPlayerApi(api);
    },
    async onConfigChange(newConfig) {
      const { updateStudioConfig } = await import('./renderer');
      updateStudioConfig(newConfig);
    },
    async stop() {
      const { stopStudio } = await import('./renderer');
      stopStudio();
    },
  },
});
