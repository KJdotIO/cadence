<p align="center"><img src="assets/banner.png" alt="Cadence" width="640" /></p>

Cadence is a free, open-source YouTube Music player for the Mac. Close the window and the music keeps playing, with controls in the menu bar.

Unlike a browser tab or web wrapper, Cadence doesn't run a hidden YouTube web page. It opens straight from your saved library and uses around 150 MB with the window closed.

[Download for Mac](https://github.com/KJdotIO/cadence/releases/latest/download/Cadence-arm64.dmg) · [Website](https://kjdotio.github.io/cadence/) · [All releases](https://github.com/KJdotIO/cadence/releases)

Requires a Mac with Apple silicon. Made for YouTube Music Premium; free accounts aren't supported.

![Now Playing in Cadence: a large album cover beside the queue](assets/screenshot.jpg)

## What you can do

- Use your YouTube Music library, playlists, search and radio on screens made for the Mac.
- Switch between album art and the music video in Now Playing when a song has one.
- Read timed lyrics, highlighted word by word where available, and nudge the timing if a song is off.
- Listen to podcasts, carry on where you stopped, and read transcripts and chapters.
- Download songs, albums and playlists to play offline.
- Play music files from your Mac, edit their details and keep them in playlists.
- Switch between accounts, each with its own queue and history.
- Block an artist from your radio and recommendations.
- Set a sleep timer, use light or dark, and show what you're playing on Discord.

![Timed lyrics in Cadence beside the album cover, with the line being sung lit](assets/lyrics.jpg)

## Install

Cadence isn't signed with a paid Apple certificate, so macOS blocks it the first time you open it:

1. Open the download and drag Cadence into Applications.
2. Open Cadence and close the warning.
3. Go to System Settings > Privacy & Security.
4. Click Open Anyway.

Then sign in with your Google account. If Google offers a passkey, choose Try another way, because passkeys don't work in the sign-in window.

When there's a newer release, Settings offers to install it.

## Your data

Your library, history and settings stay in a database on your Mac. Your sign-in cookies stay in Electron's browser storage on your Mac without encryption, because encrypting them requires an app signed by Apple. [PRIVACY.md](PRIVACY.md) lists what's kept and every service Cadence contacts.

## Report a problem

[Open an issue](https://github.com/KJdotIO/cadence/issues/new/choose). For a security problem, follow [SECURITY.md](SECURITY.md) instead.

## Build it yourself

You need Node.js 22 and pnpm 12, or later.

```sh
git clone https://github.com/KJdotIO/cadence.git
cd cadence
pnpm install
pnpm start
```

`pnpm demo` opens the interface in your browser with made-up music, so you don't need an account. [CONTRIBUTING.md](CONTRIBUTING.md) covers the tests and the code, and [docs/architecture.md](docs/architecture.md) and [docs/performance.md](docs/performance.md) explain how Cadence is built and how it stays light.

## Licence

[MIT](LICENSE). [CREDITS.md](CREDITS.md) lists the work Cadence relies on. Cadence isn't affiliated with YouTube or Google.
