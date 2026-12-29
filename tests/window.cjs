/** A window for the tests of the interface. It is never shown, so they do not
 *  get in the way of whoever runs them. */
// oxlint-disable-next-line typescript/no-require-imports
const { app, BrowserWindow } = require('electron');

app.dock?.hide();
void app.whenReady().then(() => {
  const window = new BrowserWindow({
    show: false,
    useContentSize: true,
    webPreferences: { backgroundThrottling: false },
  });
  void window.loadURL(process.argv.find((one) => one.startsWith('http')));
});
