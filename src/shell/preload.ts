import { contextBridge, ipcRenderer, webUtils } from 'electron';

contextBridge.exposeInMainWorld('cadence', {
  platform: process.platform,
  /** Adds dropped folders. The page hands over files, never paths: only a file
   *  that somebody dropped or picked has one. */
  dropFolders: (files: File[]) =>
    ipcRenderer.send(
      'drop-folders',
      files.map((file) => webUtils.getPathForFile(file)).filter(Boolean),
    ),
  send: (name: string, args: unknown[]) =>
    ipcRenderer.invoke('command', name, args),
  // Returns nothing: `on` gives back ipcRenderer, which the page must not have.
  listen: (hear: (event: unknown) => void) => {
    ipcRenderer.on('event', (_, event) => hear(event));
  },
});
