import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('cadence', {
  platform: process.platform,
  send: (name: string, args: unknown[]) =>
    ipcRenderer.invoke('command', name, args),
  // Returns nothing: `on` gives back ipcRenderer, which the page must not have.
  listen: (hear: (event: unknown) => void) => {
    ipcRenderer.on('event', (_, event) => hear(event));
  },
});
