/** Holds the windows for the tests of the interface. They are never shown, so
 *  they do not get in the way of whoever runs them. */
// oxlint-disable-next-line typescript/no-require-imports
const { app } = require('electron');

app.dock?.hide();
// Each test opens a window and closes it. The app stays for the next one.
app.on('window-all-closed', () => {});
