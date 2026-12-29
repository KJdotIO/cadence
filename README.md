<p align="center"><img src="assets/banner.png" alt="Cadence" width="640" /></p>

Cadence is a YouTube Music player for the Mac.

![Now Playing in Cadence: a large album cover beside the queue](assets/screenshot.jpg)

## Install

Download Cadence from the [releases page](https://github.com/KJdotIO/cadence/releases). It needs a Mac with Apple silicon, and it's made for YouTube Music Premium.

Cadence isn't signed with a paid Apple certificate, so macOS blocks it the first time:

1. Open Cadence and close the warning.
2. Go to System Settings > Privacy & Security.
3. Click Open Anyway.

If Google offers a passkey when you sign in, choose Try another way. Passkeys don't work in the sign-in window.

## Build it yourself

You need Node.js 22 and pnpm 12, or later.

```sh
git clone https://github.com/KJdotIO/cadence.git
cd cadence
pnpm install
pnpm start
```

`pnpm demo` opens the interface in your browser with made-up music. You don't need an account for that. [CONTRIBUTING.md](CONTRIBUTING.md) covers the tests and the code.

## Privacy

[PRIVACY.md](PRIVACY.md) lists what's kept on your Mac and which services Cadence contacts.

## Licence

[MIT](LICENSE). [CREDITS.md](CREDITS.md) lists the work Cadence relies on. Cadence isn't affiliated with YouTube or Google.
