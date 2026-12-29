// The window that `run.mjs` measures: the real interface with made-up music,
// under the limits that the app itself sets.
import { app, BrowserWindow } from 'electron';

import { limitMemory } from '../../src/shell/memory.ts';

const [address, profile] = process.argv.slice(-2);
if (!process.env.NO_LIMITS) limitMemory(app);
app.setPath('userData', profile);
app.dock?.hide();
// Not awaited here: Electron is only ready once this file has run.
void app.whenReady().then(() => {
  const window = new BrowserWindow({
    width: 1280,
    height: 832,
    show: false,
    webPreferences: { backgroundThrottling: false },
  });
  void window.loadURL(address);
});
