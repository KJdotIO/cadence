import { contextBridge, ipcRenderer } from 'electron';

import { blockAds } from './ads';

// The window is opened with this when ad blocking is on. It runs before any of
// YouTube's scripts.
if (process.argv.includes('--cadence-block-ads')) {
  contextBridge.executeInMainWorld({ func: blockAds });
}

// Passes messages from our script in YouTube's page to the engine, and
// nothing in the other direction.
window.addEventListener('message', ({ source, data }) => {
  const message = (data as { cadence?: unknown } | null)?.cadence;
  if (source === window && message) ipcRenderer.send('youtube', message);
});

// YouTube keeps a script running in a process of its own, for offline pages and
// notifications. Cadence needs neither, so the page is told there is no such
// thing. It also looks for cameras and microphones, which starts another one.
contextBridge.executeInMainWorld({
  func: () => {
    const removeOld = async () => {
      const old = await navigator.serviceWorker.getRegistrations();
      await Promise.all(old.map((one) => one.unregister()));
    };
    void removeOld().catch(() => undefined);
    Reflect.deleteProperty(Navigator.prototype, 'serviceWorker');
    Reflect.deleteProperty(Navigator.prototype, 'mediaDevices');
  },
});
