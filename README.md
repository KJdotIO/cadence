<div align="center">

<img src="assets/icon.png" alt="Cadence" width="112" height="112" />

# Cadence

A calm, player-first macOS desktop app for YouTube Music.

[![Latest Release](https://img.shields.io/github/v/release/KJdotIO/cadence?include_prereleases&style=for-the-badge&color=ff375f)](https://github.com/KJdotIO/cadence/releases/latest)
[![License](https://img.shields.io/github/license/KJdotIO/cadence?style=for-the-badge)](https://github.com/KJdotIO/cadence/blob/master/license)

</div>

Cadence keeps YouTube Music as the catalogue, account, and playback engine while rebuilding the listening experience around it into a fast, quiet Mac app. It is a fork of [pear-devs/pear-desktop](https://github.com/pear-devs/pear-desktop) and preserves the existing plugin ecosystem and `YouTube Music` user profile so sign-in state, playlists, and integrations carry straight over.

## What makes Cadence different

- **Full-window Now Playing room** (`⌘⇧F`): cardless Tahoe-inspired layout with album-derived ambient wash, silky pause transition, continuous Previous -> Now playing -> Up next queue timeline, drag-to-reorder and keyboard queue editing (`⌥↑` / `⌥↓`, remove with Undo), GPU-scaled synced lyrics (YouTube Music, LRCLIB, Genius) with click-to-seek and smart auto-scroll, optional in-place video mirror mode (defaulting to audio artwork), one-click clean share links (stripped of `list`, `index`, and `si` tracking params), and right-click / `•••` track menus.
- **Persistent 80px transport deck**: full-width docked bottom bar with a 120fps hover-preview top-edge scrubber, always-visible tabular elapsed/remaining times, Like, shuffle/repeat, volume with scroll support, and direct Queue / Lyrics / Now Playing triggers.
- **Mac-native browsing shell**: unified 52px macOS titlebar clearing the traffic lights, SF-style sidebar icons, `⌘K` Spotlight-style search with a clean frosted popover, calm horizontal Explore tiles and monochrome Moods & genres, circular artist portraits, pinned playlist filter chips, single-border glass context menus that close on a second click, and an instant top-edge navigation progress bar.
- **Searchable two-pane Settings** (`⌘,` or toolbar gear): filter and toggle all installed plugins live, configure plugin options, and manage Cadence and desktop preferences without digging through nested OS menus.
- **Atoll Dynamic Island ready**: keeps bundle identifier `com.github.th-ch.youtube-music` and runs the local API server on `127.0.0.1:26538` out of the box so [Atoll](https://github.com/ebullioscopic/atoll) detects and controls playback automatically.
- **Discord Rich Presence pause fix**: clears Discord presence immediately on pause (`clearOnPause: true`) so Discord does not show a ticking elapsed clock while paused, and restores the live progress bar on resume.

## Install on macOS

1. Download the latest `Cadence-*-arm64.dmg` from [Releases](https://github.com/KJdotIO/cadence/releases/latest).
2. Open the DMG and drag **Cadence.app** into `/Applications`.
3. Because builds are ad-hoc signed, if macOS reports that Cadence is damaged or from an unidentified developer, clear the quarantine flag once:

```bash
xattr -cr /Applications/Cadence.app
```

Your existing `~/Library/Application Support/YouTube Music` profile (sign-in, playlists, plugin settings, and Atoll token) is reused automatically.

## Keyboard shortcuts

| Action | Shortcut |
| --- | --- |
| Open Now Playing | `⌘⇧F` (`Ctrl+Shift+F`) |
| Focus search | `⌘K` (`Ctrl+K`) |
| Open Settings | `⌘,` (`Ctrl+,`) |
| Play / Pause (in Now Playing) | `Space` |
| Seek 5 seconds (in Now Playing) | `←` / `→` |
| Reorder Up next row | `⌥↑` / `⌥↓` |
| Close overlay or menu | `Esc` |

## Development and building

Requires Node 22+ and `pnpm`.

```bash
git clone https://github.com/KJdotIO/cadence.git
cd cadence
pnpm install --frozen-lockfile
pnpm dev
```

Build a production macOS Apple Silicon DMG locally (output written to `pack/`):

```bash
pnpm dist:mac:arm64
```

Run scoped Cadence checks and unit tests:

```bash
pnpm typecheck
pnpm build
pnpm exec playwright test src/plugins/studio/model.test.ts --reporter=line
pnpm exec oxlint --type-aware src/plugins/studio src/providers/player-view-model.ts
```

For architecture notes, interaction rules, and design rationale, see [docs/studio.md](docs/studio.md) and [docs/player-ux-research.md](docs/player-ux-research.md).

## Disclaimer and credits

Cadence is an independent, unofficial desktop client built on [pear-devs/pear-desktop](https://github.com/pear-devs/pear-desktop). It is not affiliated with, authorised by, or endorsed by Google LLC or YouTube. "YouTube Music" and related marks belong to their respective owners.

Licensed under the [MIT License](license).
