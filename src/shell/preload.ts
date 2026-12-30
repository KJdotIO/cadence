import { contextBridge, ipcRenderer, webUtils } from 'electron';

contextBridge.exposeInMainWorld('cadence', {
  platform: process.platform,
  /** Where a file that was dropped on the window is. */
  pathOf: (file: File) => webUtils.getPathForFile(file),
  send: (name: string, args: unknown[]) =>
    ipcRenderer.invoke('command', name, args),
  // Returns nothing: `on` gives back ipcRenderer, which the page must not have.
  listen: (hear: (event: unknown) => void) => {
    ipcRenderer.on('event', (_, event) => hear(event));
  },
});
