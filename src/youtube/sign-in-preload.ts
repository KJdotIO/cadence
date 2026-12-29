import { contextBridge } from 'electron';

// Google would offer a passkey, which cannot work here: macOS gives a passkey
// for google.com only to apps that Google has approved, and the page waits for
// ever. Told that there are no passkeys, Google asks for the password instead.
contextBridge.executeInMainWorld({
  func: () => {
    Reflect.deleteProperty(window, 'PublicKeyCredential');
  },
});
