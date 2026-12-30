import { contextBridge, ipcRenderer, webUtils } from 'electron';

contextBridge.exposeInMainWorld('cadence', {
  platform: process.platform,
  /** Adds dropped folders and songs. The page hands over files, never paths: only a file
   *  that somebody dropped or picked has one. */
  dropFolders: (files: File[]) => {
    // Nothing of the page's own is called: a thing that only looks like a list
    // could answer with any path.
    if (!Array.isArray(files)) return;
    const paths: string[] = [];
    for (let i = 0; i < files.length && i < 200; i++) {
      const path = webUtils.getPathForFile(files[i]);
      if (path) paths.push(path);
    }
    ipcRenderer.send('drop-folders', paths);
  },
  send: (name: string, args: unknown[]) =>
    ipcRenderer.invoke('command', name, args),
  // Returns nothing: `on` gives back ipcRenderer, which the page must not have.
  listen: (hear: (event: unknown) => void) => {
    ipcRenderer.on('event', (_, event) => hear(event));
  },
});
