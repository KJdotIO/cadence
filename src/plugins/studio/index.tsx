import { t } from '@/i18n';
import { createPlugin } from '@/utils';

import type { StudioConfig } from './types';

const config: StudioConfig = {
  enabled: true,
  showLauncher: true,
};

export default createPlugin({
  name: () => t('plugins.studio.name'),
  description: () => t('plugins.studio.description'),
  restartNeeded: false,
  config,
  menu: async ({ getConfig, setConfig, window }) => {
    const config = await getConfig();

    return [
      {
        label: t('plugins.studio.menu.open'),
        accelerator: 'CmdOrCtrl+Shift+F',
        click() {
          window.webContents.send('peard:studio-open', 'menu');
        },
      },
      { type: 'separator' },
      {
        label: t('plugins.studio.menu.show-launcher'),
        type: 'checkbox',
        checked: config.showLauncher,
        click(item) {
          setConfig({ showLauncher: item.checked });
        },
      },
    ];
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
      const { setStudioLauncherVisible } = await import('./renderer');
      setStudioLauncherVisible(newConfig.showLauncher);
    },
    async stop() {
      const { stopStudio } = await import('./renderer');
      stopStudio();
    },
  },
});
