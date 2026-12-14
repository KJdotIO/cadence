<div align="center">

<img src="site/assets/icon-256.png" alt="Cadence app icon" width="88" height="88" />

# Cadence

A calm, player-first YouTube Music desktop app for macOS.

[Website](https://kjdotio.github.io/cadence/) · [Download for macOS](https://github.com/KJdotIO/cadence/releases/latest) · [MIT Licence](license)

</div>

<p align="center">
  <img src="site/assets/now-playing-lyrics.webp" alt="Cadence macOS YouTube Music Now Playing view with cover artwork and synced lyrics from LRCLIB" width="100%" />
</p>

Cadence keeps YouTube Music as the catalogue, account, and playback engine while replacing the interface around it with a Mac-native player. It is built on [pear-devs/pear-desktop](https://github.com/pear-devs/pear-desktop) and reads the same `~/Library/Application Support/YouTube Music` profile, so your sign-in, playlists, plugins, and Atoll pairing carry over when you launch it.

## What is included

- A full-window Now Playing view (`⌘⇧F`) with an ambient backdrop derived from the cover art, hover-time scrubbing, synced lyrics from LRCLIB, YouTube Music, and Genius (click any line to seek, scroll ahead to pause auto-scroll), an editable queue with drag and keyboard reordering (`⌥↑` / `⌥↓`), right-click track menus, optional in-place video mode, and clean share links stripped of playlist and tracking parameters.
- A persistent 80px bottom transport bar docked across Home, Explore, Library, albums, and playlists, with elapsed and remaining times, like, shuffle, repeat, volume, and direct triggers for Queue, Lyrics, and Now Playing.
- A reworked macOS browsing shell with a full-height sidebar, crisp stroke icons, `⌘K` search, circular artist portraits, sticky album and playlist headers, and single-border menus that close when you click their trigger again.
- A searchable two-pane Settings dialog (`⌘,` or the toolbar gear) for toggling and configuring all 40 built-in plugins inside the window.
- Out-of-the-box [Atoll](https://github.com/ebullioscopic/atoll) Dynamic Island support using the `com.github.th-ch.youtube-music` bundle identifier and the local API server on `127.0.0.1:26538`.
- Fixed Discord Rich Presence that clears on pause (`clearOnPause: true`) so Discord stops showing a ticking elapsed timer while playback is paused.

<table>
  <tr>
    <td><img src="site/assets/album-shell.webp" alt="Cadence macOS browsing shell with sticky album view, full-height sidebar, and bottom transport bar" /></td>
    <td><img src="site/assets/settings.webp" alt="Cadence searchable two-pane plugin Settings window on macOS" /></td>
  </tr>
</table>

## Install on macOS

Built for Apple Silicon Macs (arm64) running macOS 13 or later.

1. Download `Cadence-*-arm64.dmg` from [Releases](https://github.com/KJdotIO/cadence/releases/latest).
2. Open the disk image and drag `Cadence.app` into `/Applications`.
3. Because builds are not Apple notarised yet, clear the macOS quarantine flag once in Terminal before opening it:

```bash
xattr -cr /Applications/Cadence.app
```

## Keyboard shortcuts

| Action | Shortcut |
| --- | --- |
| Open or close Now Playing | `⌘⇧F` (`Ctrl+Shift+F`) |
| Focus search | `⌘K` (`Ctrl+K`) |
| Open Settings | `⌘,` (`Ctrl+,`) |
| Play or pause (in Now Playing) | `Space` |
| Seek 5 seconds (in Now Playing) | `←` / `→` |
| Reorder queue row | `⌥↑` / `⌥↓` |
| Close overlay or menu | `Esc` |

## Development and building

Requires Node 22+ and `pnpm`.

```bash
git clone https://github.com/KJdotIO/cadence.git
cd cadence
pnpm install --frozen-lockfile
pnpm dev
```

Build a macOS Apple Silicon DMG locally (written to `pack/`):

```bash
pnpm dist:mac:arm64
```

Run Cadence type checks, build, unit tests, and linting:

```bash
pnpm typecheck
pnpm build
pnpm exec playwright test src/plugins/studio/model.test.ts --reporter=line
pnpm exec oxlint --type-aware src/plugins/studio src/providers/player-view-model.ts
```

For architecture notes and design rationale, see [docs/studio.md](docs/studio.md) and [docs/player-ux-research.md](docs/player-ux-research.md).

## Disclaimer and credits

Cadence is an independent, unofficial desktop client built on [pear-devs/pear-desktop](https://github.com/pear-devs/pear-desktop). It is not affiliated with, authorised by, or endorsed by Google LLC or YouTube. "YouTube Music" and related marks belong to their respective owners.

Licensed under the [MIT Licence](license).
