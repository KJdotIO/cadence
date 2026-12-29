/** Loaded before the app in its tests: its windows are open, but nobody sees
 *  them and they never take the keyboard from another app. */
// Electron loads this one the old way.
// oxlint-disable-next-line typescript/no-require-imports
const { app } = require('electron');

app.dock?.hide();
app.on('browser-window-created', (_, window) => {
  window.show = () => {
    window.setOpacity(0);
    window.setIgnoreMouseEvents(true);
    window.showInactive();
  };
  window.focus = () => undefined;
});
